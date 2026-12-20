// Standalone account modal using a temporary profile, a mock of the cloud and intercepted checkout URLs.
// Run with electron scripts/studio-check/plans.cjs. PLANS_SHOTS enables visual snapshots.
'use strict'
const { app, BrowserWindow } = require('electron')
if (app.isPackaged) throw Error('Development only')
const path = require('node:path')
const fs = require('node:fs')
const os = require('node:os')
const { pathToFileURL } = require('node:url')
const root = path.resolve(__dirname, '../..')
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'centrio-plans-qa-'))
app.setPath('userData', tmp)
app.setPath('sessionData', tmp)
app.disableHardwareAcceleration()
const shots = process.env.PLANS_SHOTS
if (shots) fs.mkdirSync(shots, { recursive: true })

function setup() {
    const { createCloudUiApi } = require('./renderer/cloud-ui')
    const { bindCloudUi } = require('./renderer/cloud-bind')
    const { bindCabinetAccount } = require('./renderer/cloud-account')
    const { setCurrentLanguage, tGet, applyI18n } = require('./renderer/i18n')
    document.getElementById('startupSplash')?.remove()
    document.querySelector('.app-logo').src = 'assets/logo.png'
    const q = (s) => document.querySelector(s)
    const exists = (s) => !!q(s)?.getClientRects().length
    const click = (s) => {
        if (!exists(s)) throw Error('Cannot click ' + s)
        q(s).click()
    }
    const check = (result, message) => {
        if (!result) throw Error(message)
    }
    const expiry = new Date(Date.now() + 17 * 86400000).toISOString()
    const orgSummary = {
        orgId: 'demo',
        orgName: 'Команда',
        orgRole: 'MEMBER',
        orgProSeat: true,
        orgSeatLimit: 5,
        orgSeatsUsed: 5,
        orgDaysLeft: 17,
        orgSeatState: 'active',
        orgSeatsExpiresAt: expiry,
        orgUltraUntil: expiry
    }
    const profiles = {
        free: { plan: 'FREE' },
        pro: { plan: 'PRO' },
        year: { plan: 'PRO_YEAR' },
        ultra: { plan: 'PRO', proUltra: { status: 'active', expiresAt: expiry } },
        expired: { plan: 'PRO', proUltra: { expiresAt: '2020-01-01T00:00:00.000Z' } },
        trial: { plan: 'PRO', signupVpnTrial: { status: 'active', devices: 1, expiresAt: expiry } },
        team: { plan: 'FREE', orgSummary },
        owner: { plan: 'TEAM', orgSummary: { ...orgSummary, orgRole: 'OWNER' } },
        both: { plan: 'PRO', orgSummary },
        personalInTeam: {
            plan: 'PRO',
            proUltra: { expiresAt: expiry },
            orgSummary: { ...orgSummary, orgProSeat: false, orgUltraUntil: null }
        }
    }
    let user
    const cloudStore = { getUser: () => user, isLoggedIn: () => true }
    const opened = []
    const api = createCloudUiApi({
        tGet,
        cloudStore,
        getUserInitial: () => 'А',
        getLocalStats: () => ({ messengers: 3, folders: 1 }),
        getCloudStats: async () => null,
        getAutoRenewStatus: async () => ({ hasMethod: true, autoRenew: false })
    })
    bindCloudUi({ tGet, cloudStore, ...api, cloudApi: {}, openUrl: (url) => opened.push(url) })
    bindCabinetAccount({
        tGet,
        authorizedInvoke: async (channel) => {
            if (channel === 'api-payments-list') return { data: [] }
            if (channel === 'api-payments-auto-renew-status') return { data: { hasMethod: true, autoRenew: false } }
            throw Error('Unexpected request ' + channel)
        }
    })
    window.checkPlans = async (name, theme, language, studio) => {
        if (exists('#closeCloudModalBtn')) click('#closeCloudModalBtn')
        if (studio) document.documentElement.dataset.studio = '4'
        else delete document.documentElement.dataset.studio
        document.documentElement.dataset.theme = theme
        setCurrentLanguage(language)
        applyI18n()
        user = {
            id: 'fixture',
            name: 'Александра',
            email: 'demo@example.test',
            planExpiresAt: expiry,
            ...profiles[name]
        }
        api.openCloudProfile()
        click('[data-lk-tab=subscription]')
        await document.fonts.ready
        await new Promise((resolve) => setTimeout(resolve, 16))
        const teamOnly = ['team', 'owner'].includes(name)
        const ultra = name === 'ultra' || name === 'personalInTeam'
        const quoted = ultra || name === 'trial'
        check(exists('#lkPersonalPlans') !== teamOnly, 'personal plans')
        check(exists('#lkTeamPlanHint') === teamOnly, 'team information')
        if (teamOnly) {
            check(q('#lkTeamPlanHint').textContent.includes('TEAM Ultra'), 'team label')
            click('#lkTeamPlanHint button')
            check(exists('#teamManageBtn') === (name === 'owner'), 'team management')
            click('[data-lk-tab=subscription]')
            return
        }
        check(exists('#planCardUltra') === (name !== 'both'), 'team membership')
        check(
            q('.lk-plan-card.is-current').dataset.plan === (quoted ? 'ULTRA' : name === 'free' ? 'FREE' : 'PRO'),
            'active plan'
        )
        if (quoted) {
            check(!exists('#lkAutoRenewBtn'), 'standard renewal on Ultra')
            check(
                q('#planCardUltra .lk-plan-badge').textContent ===
                    tGet(name === 'trial' ? 'cloud.planTrial' : 'cloud.planCurrent'),
                'trial label'
            )
        }
        const digits = (s) => Number(q(s).textContent.replace(/\D/g, ''))
        for (const term of ['annual', 'monthly']) {
            check(q('[data-term][aria-pressed=true]').dataset.term === term, 'period')
            const yearly = term === 'annual'
            check(digits('#planCardPro .lk-price') === (yearly ? 133 : 199), 'pro price')
            check(digits('#planCardUltra .lk-price') === (yearly ? 374 : 449), 'ultra price')
            check(digits('#lkUltraTraffic') === (yearly ? 468 : 39), 'traffic')
            check(digits('#planCardPro .lk-total') === (yearly ? 1590 : 0), 'pro total')
            check(digits('#planCardUltra .lk-total') === (yearly ? 4490 : 0), 'ultra total')
            for (const plan of ['pro', 'ultra']) {
                const selector = plan === 'pro' ? '#planBuyProBtn' : '#planBuyUltraBtn'
                const allow = !ultra && (name !== 'both' || plan === 'pro')
                check(exists(selector) === allow, selector + ' availability')
                if (!allow) continue
                click(selector)
                const prefix = language === 'ru' ? '' : '/en'
                check(
                    opened.pop() ===
                        'https://centrio.me' + prefix + '/dashboard?tab=subscription&plan=' + plan + '&period=' + term,
                    'checkout URL'
                )
            }
            const overflow = Array.from(document.querySelectorAll('#lkPersonalPlans *,#cpScrollArea')).filter(
                (el) => el.clientWidth > 0 && el.scrollWidth - el.clientWidth > 2
            )
            check(!overflow.length, 'overflow ' + overflow.map((el) => el.className))
            if (yearly) {
                click('[data-term=monthly]')
                api.openCloudProfile()
                check(q('#lkPersonalPlans').dataset.period === 'monthly', 'refresh reset')
            }
        }
        click('[data-term=annual]')
        check(digits('#planCardUltra .lk-total') === 4490, 'back to annual')
        if (studio && language === 'ru' && innerWidth >= 800 && name !== 'both') {
            const bounds = q('#planCardUltra').getBoundingClientRect()
            check(bounds.bottom <= q('#cpScrollArea').getBoundingClientRect().bottom + 1, 'Ultra card below fold')
        }
    }
}

app.whenReady()
    .then(async () => {
        const fixture = path.join(tmp, 'index.html')
        fs.writeFileSync(
            fixture,
            fs
                .readFileSync(path.join(root, 'index.html'), 'utf8')
                .replace('<head>', '<head><base href="' + pathToFileURL(root + '/').href + '">')
                .replace('<script src="./bundle.js"></script>', '')
        )
        const code = require('esbuild').buildSync({
            stdin: { contents: '(' + setup.toString() + ')()', resolveDir: root },
            bundle: true,
            format: 'iife',
            platform: 'browser',
            write: false
        }).outputFiles[0].text
        const win = new BrowserWindow({
            show: false,
            width: 1440,
            height: 900,
            frame: false,
            useContentSize: true,
            webPreferences: { backgroundThrottling: false, contextIsolation: true, nodeIntegration: false }
        })
        const web = win.webContents
        web.session.webRequest.onBeforeRequest((d, cb) => cb({ cancel: /^https?:/.test(d.url) }))
        await win.loadFile(fixture)
        await web.insertCSS('*,*::before,*::after{transition:none!important;animation-duration:0s!important}')
        await web.executeJavaScript(code)
        let count = 0
        for (const [w, h, theme, lang, studio] of [
            [1440, 900, 'dock', 'ru', true],
            [1100, 720, 'light', 'ru', true],
            [900, 630, 'embedded', 'ru', true],
            [800, 600, 'dock', 'ru', true],
            [990, 700, 'light', 'en', false],
            ...['en', 'de', 'es', 'fr', 'it', 'zh'].map((l) => [990, 700, 'light', l, true])
        ]) {
            win.setContentSize(w, h)
            for (const name of lang === 'ru'
                ? ['pro', 'ultra', 'year', 'free', 'trial', 'team', 'owner', 'both', 'expired', 'personalInTeam']
                : ['pro', 'trial']) {
                const context = [name, theme, lang, studio]
                try {
                    await web.executeJavaScript('window.checkPlans(...' + JSON.stringify(context) + ')')
                    count++
                } catch (e) {
                    console.error({ w, h, context })
                    throw e
                }
                if (shots && ['team', 'pro', 'trial', 'ultra', 'free'].includes(name) && lang === 'ru') {
                    await web.capturePage()
                    await new Promise((r) => setTimeout(r, 120))
                    const image = await web.capturePage()
                    fs.writeFileSync(
                        path.join(shots, w + '-' + name + '.png'),
                        image.resize({ width: Math.min(w, 1050) }).toPNG()
                    )
                }
            }
        }
        console.log('Plans OK', count)
        app.exit(0)
    })
    .catch((e) => {
        console.error(e)
        app.exit(1)
    })
