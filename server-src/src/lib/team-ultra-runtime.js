// TEAM Ultra runtime (2026-12-08): plugs employees' Centrio VPN into the PRO Ultra endpoints the desktop app already
// uses, so the app needs no new API:
//   GET /api/payments/ultra/access — an employee entitled through TEAM Ultra gets their own subscription here
//                                     (anyone else falls through to PRO Ultra's handler);
//   profile(user)                  — /api/auth/me and login carry proUltra: { expiresAt, team: true } for them.
// Off unless CENTRIO_TEAM_ULTRA_HEX_PLAN (the provider's 5-device, 30-day plan) is set.

const { createTeamVpnHex } = require('./team-vpn-hex')
const { createTeamVpnAccess } = require('./team-vpn-access')

const RECONCILE_INTERVAL_MS = 5 * 60 * 1000
const PLAN_ID = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i

function teamUltraSettings(env) {
    const planId = env.CENTRIO_TEAM_ULTRA_HEX_PLAN
    if (!planId) return null
    if (!PLAN_ID.test(planId)) throw new TypeError('Invalid TEAM Ultra plan')
    const mode = env.CENTRIO_PRO_ULTRA_MODE
    if (!['test', 'live'].includes(mode)) throw new TypeError('TEAM Ultra needs CENTRIO_PRO_ULTRA_MODE')
    const devices = env.CENTRIO_TEAM_ULTRA_DEVICES ? Number(env.CENTRIO_TEAM_ULTRA_DEVICES) : 5
    return { mode, planId, devices, apiKey: env.CENTRIO_PRO_ULTRA_HEX_KEY }
}

/** proUltra for a TEAM Ultra seat holder, from the org summary login/me already carries. Pure. */
function teamUltraProfile(user, now = Date.now()) {
    const org = user?.orgSummary
    const until = org?.orgProSeat === true && typeof org.orgUltraUntil === 'string' ? Date.parse(org.orgUltraUntil) : NaN
    if (!(until > now)) return null
    return { ...user, proUltra: { expiresAt: new Date(until).toISOString(), team: true } }
}

function attachTeamUltra(app, { prisma, authenticate, readCatalogHealth, publicCatalog, env = process.env, log = console }) {
    const settings = teamUltraSettings(env)
    if (!settings) return null
    const { getProSeatHolderIds } = require('./org')
    const hex = createTeamVpnHex(settings)
    const access = createTeamVpnAccess({ prisma, hex, getProSeatHolderIds, log })

    app.get('/api/payments/ultra/access', authenticate, async (req, res, next) => {
        let granted
        try { granted = await access.ensure(req.user.id) } catch (error) {
            log.warn('[TEAM Ultra] access failed', error?.code || 'error')
            return res.status(503).json({ success: false, data: { status: 'unavailable' } })
        }
        if (!granted) return next()
        let catalog = {}
        try { if (readCatalogHealth) catalog = { catalogHealth: publicCatalog(await readCatalogHealth()) } } catch {}
        res.set('Cache-Control', 'no-store')
        return res.json({ success: true, data: { status: 'active', ...granted, ...catalog } })
    })

    let running = false
    const timer = setInterval(async () => {
        if (running) return
        running = true
        try {
            const result = await access.reconcile()
            if (result.issued || result.revoked || result.failed) log.log('[TEAM Ultra] reconcile', JSON.stringify(result))
        } catch { log.warn('[TEAM Ultra] reconcile failed') } finally { running = false }
    }, RECONCILE_INTERVAL_MS)
    timer.unref?.()

    return { profile: teamUltraProfile, access, stop: () => clearInterval(timer) }
}

module.exports = { attachTeamUltra, teamUltraProfile, teamUltraSettings }
