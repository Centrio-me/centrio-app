// TEAM Ultra: who of a team gets Centrio VPN, and keeping each employee's subscription in step with the team's
// payment. An employee is entitled while their team has the VPN paid (lib/team-ultra-plan.js ultraEndsAt) and they
// sit on a paid seat (lib/org.js getProSeatHolderIds). One TeamVpnAccess row per employee subscription:
//   issuing  → the row exists, the provider subscription may or may not (an answer can be lost);
//   active   → Hex renewals are 3–30 days. Keep the actual provider expiry for future credit,
//              but cap employee access at the paid team end;
//   revoked  → frozen at the provider (left the team / lost the seat / the team stopped paying).
// activeKey is unique while a row is issuing or active, so one employee never holds two subscriptions.

const { ultraEndsAt } = require('./team-ultra-plan')
const { MIN_STEP_DAYS, MAX_STEP_DAYS } = require('./team-vpn-hex')

const DAY_MS = 24 * 60 * 60 * 1000
const EXTEND_BEFORE_MS = 3 * DAY_MS
const STALE_ISSUING_MS = 60 * 60 * 1000

const ORG_SELECT = { id: true, seatLimit: true, seatsExpiresAt: true, ultraUntil: true }

function renewalDays(endsAt, expiresAt, now) {
    const remaining = Math.ceil((endsAt.getTime() - Math.max(expiresAt.getTime(), now.getTime())) / DAY_MS)
    if (remaining <= 0) return 0
    if (remaining <= MAX_STEP_DAYS) return Math.max(MIN_STEP_DAYS, remaining)
    // Leave at least one valid final step instead of paying for 30 + 3 to cover 31 or 32 days.
    return Math.min(MAX_STEP_DAYS, remaining - MIN_STEP_DAYS)
}

function createTeamVpnAccess({ prisma, hex, getProSeatHolderIds, clock = () => new Date(), log = console }) {
    const mode = hex.mode
    const activeKey = (orgId, userId) => `${mode}:${orgId}:${userId}`

    /** { org, endsAt } when the user is entitled to the team VPN right now, otherwise null. */
    async function entitlement(userId) {
        const membership = await prisma.orgMember.findFirst({
            where: { userId, status: 'ACTIVE' },
            select: { organization: { select: ORG_SELECT } }
        })
        const org = membership?.organization
        const endsAt = org ? ultraEndsAt(org, clock()) : null
        if (!endsAt) return null
        const holders = await getProSeatHolderIds(org)
        return holders.has(userId) ? { org, endsAt } : null
    }

    async function openRow(org, userId) {
        const key = activeKey(org.id, userId)
        const existing = await prisma.teamVpnAccess.findUnique({ where: { activeKey: key } })
        if (existing) return existing
        // Owner churning employees costs a new subscription each time: cap new subscriptions per team per month.
        const recent = await prisma.teamVpnAccess.count({
            where: { orgId: org.id, mode, createdAt: { gt: new Date(clock().getTime() - 30 * DAY_MS) } }
        })
        if (recent >= Math.max(1, org.seatLimit) * 2 + 2) {
            const error = new Error('team_vpn_issue_limit')
            error.code = 'team_vpn_issue_limit'
            throw error
        }
        try {
            return await prisma.teamVpnAccess.create({
                data: { orgId: org.id, userId, mode, activeKey: key, status: 'issuing' }
            })
        } catch (error) {
            if (error?.code !== 'P2002') throw error
            return prisma.teamVpnAccess.findUnique({ where: { activeKey: key } })
        }
    }

    // The app and the periodic job can receive the same successful operation concurrently.
    // Only the first writer for this expiry can increment cost. Never reopen a revoked row.
    const version = row => ({ id: row.id, activeKey: row.activeKey, status: row.status, expiresAt: row.expiresAt })
    async function saveSubscription(row, sub, charged = 0) {
        try {
            return await prisma.teamVpnAccess.update({
                where: version(row),
                data: {
                    status: 'active', subscriptionId: sub.id, subscriptionUrl: sub.subscriptionUrl, expiresAt: sub.expiresAt,
                    chargedUsdMinor: { increment: charged }, lastError: null
                }
            })
        } catch (error) {
            if (error?.code !== 'P2025') throw error
            const current = await prisma.teamVpnAccess.findUnique({ where: { activeKey: row.activeKey } })
            return current?.id === row.id && current.status === 'active' ? current : null
        }
    }

    async function closeRow(row, status = 'revoked') {
        return prisma.teamVpnAccess.update({ where: { id: row.id }, data: { status, activeKey: null } })
    }

    /** Buy only an outstanding paid period within the renewal window. */
    async function settle(row, endsAt) {
        if (row.status === 'issuing') {
            const sub = await hex.issue({ accessId: row.id, userId: row.userId })
            row = await saveSubscription(row, sub, sub.chargedUsdMinor)
            if (!row) return null
        }
        const now = clock()
        if (row.expiresAt <= now) {
            // Ran out at the provider (it should not, we extend ahead): read it back before deciding.
            const current = await hex.read({
                userId: row.userId, subscriptionId: row.subscriptionId, accessId: row.id, expiresAt: row.expiresAt
            })
            if (current.status === 'active' && current.expiresAt > now) {
                row = await saveSubscription(row, current, current.chargedUsdMinor)
                if (!row) return null
            } else if (current.status !== 'expired') {
                throw Object.assign(new Error('team_vpn_inactive'), { code: 'team_vpn_inactive' })
            }
            // If expired, renew this same subscription. Closing the row would cause a fresh
            // 30-day purchase in reconcile() even with only one paid day left.
        }
        const short = row.expiresAt.getTime() - now.getTime() < EXTEND_BEFORE_MS
        const days = short ? renewalDays(endsAt, row.expiresAt, now) : 0
        if (days) {
            const sub = await hex.extend({
                accessId: row.id, userId: row.userId, subscriptionId: row.subscriptionId, days,
                expiresAt: row.expiresAt
            })
            row = await saveSubscription(row, sub, sub.chargedUsdMinor)
        }
        return row
    }

    /**
     * The employee's VPN for the desktop app: { accountId, subscriptionUrl, expiresAt } — or null when the user is
     * not entitled (not in a TEAM Ultra team / not on a paid seat). Throws when entitled but the provider fails.
     */
    async function ensure(userId) {
        const entitled = await entitlement(userId)
        if (!entitled) return null
        const row = await openRow(entitled.org, userId)
        let settled
        try { settled = await settle(row, entitled.endsAt) } catch (error) {
            const code = String(error?.code || 'error').slice(0, 64)
            settled = await prisma.teamVpnAccess.update({ where: version(row), data: { lastError: code } }).catch(() => null)
            // A failed advance renewal must not interrupt days that have already been paid for.
            if (settled?.status !== 'active' || settled.expiresAt <= clock() || !code.startsWith('hex_')) throw error
        }
        if (!settled?.subscriptionUrl || settled.expiresAt <= clock() || entitled.endsAt <= clock()) return null
        const expiresAt = settled.expiresAt < entitled.endsAt ? settled.expiresAt : entitled.endsAt
        return { accountId: userId, subscriptionUrl: settled.subscriptionUrl, expiresAt: expiresAt.toISOString() }
    }

    async function revoke(row) {
        let subscriptionId = row.subscriptionId
        if (!subscriptionId) {
            // An issue whose answer was lost may still have opened a subscription.
            const found = await hex.findIssued({ accessId: row.id, userId: row.userId })
            if (!found && clock().getTime() - row.createdAt.getTime() < STALE_ISSUING_MS) return false
            subscriptionId = found?.id
        }
        if (subscriptionId) await hex.freeze({ userId: row.userId, subscriptionId })
        await closeRow(row, 'revoked')
        return true
    }

    /**
     * The periodic pass: freezes subscriptions of people who are no longer entitled, extends the rest ahead of time,
     * and opens subscriptions for entitled employees who do not have one yet (they get the VPN at once, before they
     * even open the panel). Bounded per pass; the next pass continues.
     */
    async function reconcile({ maxRows = 100, maxIssues = 20 } = {}) {
        const result = { revoked: 0, extended: 0, issued: 0, failed: 0 }
        const rows = await prisma.teamVpnAccess.findMany({
            where: { mode, status: { in: ['issuing', 'active'] } }, orderBy: { updatedAt: 'asc' }, take: maxRows
        })
        for (const row of rows) {
            try {
                const entitled = await entitlement(row.userId)
                if (!entitled || entitled.org.id !== row.orgId) {
                    if (await revoke(row)) result.revoked++
                    continue
                }
                const before = row.expiresAt?.getTime()
                const settled = await settle(row, entitled.endsAt)
                if (settled && before && settled.expiresAt.getTime() > before) result.extended++
            } catch (error) {
                result.failed++
                log.warn?.('[TEAM Ultra] subscription check failed', row.id, error?.code || 'error')
            }
        }
        const now = clock()
        const orgs = await prisma.organization.findMany({
            where: { ultraUntil: { gt: now }, seatsExpiresAt: { gt: now } }, select: ORG_SELECT
        })
        let issues = 0
        for (const org of orgs) {
            if (issues >= maxIssues) break
            const holders = [...await getProSeatHolderIds(org)]
            if (!holders.length) continue
            const open = await prisma.teamVpnAccess.findMany({
                where: { orgId: org.id, mode, status: { in: ['issuing', 'active'] } }, select: { userId: true }
            })
            const has = new Set(open.map(r => r.userId))
            for (const userId of holders) {
                if (has.has(userId) || issues >= maxIssues) continue
                issues++
                try {
                    if (await ensure(userId)) result.issued++
                } catch (error) {
                    result.failed++
                    log.warn?.('[TEAM Ultra] could not open a subscription', org.id, error?.code || 'error')
                }
            }
        }
        return result
    }

    return { entitlement, ensure, reconcile, revoke }
}

module.exports = { createTeamVpnAccess }
