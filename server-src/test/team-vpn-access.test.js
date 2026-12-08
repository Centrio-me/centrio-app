const test = require('node:test')
const assert = require('node:assert/strict')
const { createTeamVpnAccess } = require('../src/lib/team-vpn-access')

const DAY = 24 * 60 * 60 * 1000
const T0 = new Date('2026-12-08T10:00:00Z').getTime()

function world({ org, members, now = T0 }) {
    const state = { now, rows: [], hexCalls: [], org, members }
    let seq = 0
    const matches = (row, where) => Object.entries(where).every(([k, v]) => {
        if (v && typeof v === 'object' && !(v instanceof Date)) {
            if ('in' in v) return v.in.includes(row[k])
            if ('gt' in v) return row[k] > v.gt
        }
        return row[k] === v
    })
    const prisma = {
        orgMember: {
            findFirst: async ({ where }) => state.members.includes(where.userId) ? { organization: state.org } : null
        },
        organization: {
            findMany: async () => (state.org.ultraUntil > new Date(state.now) && state.org.seatsExpiresAt > new Date(state.now)) ? [state.org] : []
        },
        teamVpnAccess: {
            findUnique: async ({ where }) => state.rows.find(r => r.activeKey === where.activeKey) || null,
            findMany: async ({ where }) => state.rows.filter(r => matches(r, where)),
            count: async ({ where }) => state.rows.filter(r => matches(r, where)).length,
            create: async ({ data }) => {
                if (state.rows.some(r => r.activeKey && r.activeKey === data.activeKey)) throw Object.assign(new Error('dup'), { code: 'P2002' })
                const row = { id: 'row' + (++seq), createdAt: new Date(state.now), updatedAt: new Date(state.now), chargedUsdMinor: 0, ...data }
                state.rows.push(row)
                return row
            },
            update: async ({ where, data }) => {
                const row = state.rows.find(r => r.id === where.id)
                for (const [k, v] of Object.entries(data)) row[k] = v && typeof v === 'object' && 'increment' in v ? row[k] + v.increment : v
                return { ...row }
            }
        }
    }
    const hex = {
        mode: 'live',
        issue: async ({ accessId, userId }) => {
            state.hexCalls.push(['issue', accessId, userId])
            return { id: 'sub-' + accessId, status: 'active', subscriptionUrl: 'https://api.relayhub.surf/sub/' + accessId, expiresAt: new Date(state.now + 30 * DAY), chargedUsdMinor: 150 }
        },
        extend: async ({ accessId, days, step }) => {
            state.hexCalls.push(['extend', accessId, days, step])
            const row = state.rows.find(r => r.id === accessId)
            return { id: row.subscriptionId, status: 'active', subscriptionUrl: row.subscriptionUrl, expiresAt: new Date(row.expiresAt.getTime() + days * DAY), chargedUsdMinor: 5 * days }
        },
        read: async () => { throw new Error('unexpected read') },
        freeze: async ({ subscriptionId }) => { state.hexCalls.push(['freeze', subscriptionId]); return { status: 'frozen' } },
        findIssued: async () => null
    }
    const service = createTeamVpnAccess({
        prisma, hex, clock: () => new Date(state.now),
        getProSeatHolderIds: async org => new Set(state.members.slice(0, org.seatLimit)),
        log: { warn() {} }
    })
    return { state, service }
}

const ultraOrg = (days = 30) => ({ id: 'org1', seatLimit: 5, seatsExpiresAt: new Date(T0 + days * DAY), ultraUntil: new Date(T0 + days * DAY) })

test('an employee of a TEAM Ultra team gets a VPN subscription once, however often the app asks', async () => {
    const { state, service } = world({ org: ultraOrg(), members: ['u1', 'u2'] })
    const first = await service.ensure('u1')
    assert.equal(first.accountId, 'u1')
    assert.match(first.subscriptionUrl, /^https:\/\/api\.relayhub\.surf\/sub\//)
    await service.ensure('u1')
    assert.equal(state.hexCalls.filter(c => c[0] === 'issue').length, 1)
})

test('the VPN end shown to the app never goes past what the team paid for', async () => {
    const { service } = world({ org: ultraOrg(10), members: ['u1'] })
    const access = await service.ensure('u1')
    assert.equal(access.expiresAt, new Date(T0 + 10 * DAY).toISOString())
})

test('people outside TEAM Ultra, or past the paid seats, get nothing', async () => {
    const plain = world({ org: { ...ultraOrg(), ultraUntil: null }, members: ['u1'] })
    assert.equal(await plain.service.ensure('u1'), null)
    const outsider = world({ org: ultraOrg(), members: ['u1'] })
    assert.equal(await outsider.service.ensure('u9'), null)
    const overSeats = world({ org: { ...ultraOrg(), seatLimit: 1 }, members: ['u1', 'u2'] })
    assert.equal(await overSeats.service.ensure('u2'), null)
    assert.equal(overSeats.state.hexCalls.length, 0)
})

test('the periodic pass opens subscriptions for the whole team at once', async () => {
    const { state, service } = world({ org: ultraOrg(), members: ['u1', 'u2', 'u3'] })
    const result = await service.reconcile()
    assert.equal(result.issued, 3)
    assert.equal(state.rows.filter(r => r.status === 'active').length, 3)
})

test('a subscription is extended a few days before it runs out, in steps up to the paid end', async () => {
    const { state, service } = world({ org: ultraOrg(365), members: ['u1'] })
    await service.ensure('u1')
    state.now = T0 + 28 * DAY
    const result = await service.reconcile()
    assert.equal(result.extended, 1)
    const extend = state.hexCalls.find(c => c[0] === 'extend')
    assert.equal(extend[2], 30)
})

test('an employee who leaves the team has the subscription frozen', async () => {
    const { state, service } = world({ org: ultraOrg(), members: ['u1', 'u2'] })
    await service.reconcile()
    state.members = ['u1']
    const result = await service.reconcile()
    assert.equal(result.revoked, 1)
    assert.ok(state.hexCalls.some(c => c[0] === 'freeze'))
    const row = state.rows.find(r => r.userId === 'u2')
    assert.equal(row.status, 'revoked')
    assert.equal(row.activeKey, null)
})

test('when the team stops paying for the VPN, every subscription is frozen', async () => {
    const { state, service } = world({ org: ultraOrg(5), members: ['u1', 'u2'] })
    await service.reconcile()
    state.now = T0 + 6 * DAY
    const result = await service.reconcile()
    assert.equal(result.revoked, 2)
})

test('an owner who keeps replacing employees hits the monthly subscription cap', async () => {
    const { state, service } = world({ org: { ...ultraOrg(), seatLimit: 1 }, members: ['a'] })
    let issued = 0
    for (let i = 0; i < 10; i++) {
        state.members = ['m' + i]
        try { if (await service.ensure('m' + i)) issued++ } catch (error) { assert.equal(error.code, 'team_vpn_issue_limit') }
        await service.reconcile({ maxIssues: 0 })
    }
    assert.equal(issued, 4)
})
