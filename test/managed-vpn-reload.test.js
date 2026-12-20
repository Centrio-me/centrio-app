const test = require('node:test')
const assert = require('node:assert/strict')
const { createManagedCatalogCache } = require('../main/services/managed-vpn-catalog-cache')
const { createManagedSignupVpn } = require('../main/services/managed-signup-vpn')
const { hexProfileKey } = require('../server-src/src/lib/hex-profile-key')

function profile(name) {
    return { link: 'link-' + name, parsed: { name, outbound: { type: 'vless', server: name + '.example', server_port: 443 } } }
}

function fixture() {
    const old = profile('old')
    const fresh = profile('fresh')
    const state = { now: Date.now(), profiles: [old], verified: [fresh], calls: 0, grants: 0, running: false, old, fresh,
        changes: [], owner: 'owner', blocked: false }
    const now = () => state.now
    const cache = createManagedCatalogCache({
        now, fetchServers: async () => {
            state.calls++
            if (state.offline) throw new Error('unavailable')
            return state.profiles
        }
    })
    const vpn = createManagedSignupVpn({
        now, accountId: () => state.owner, currentToken: () => 'token',
        isAutostartBlocked: () => state.blocked,
        setAutostartDisabled: (_, disabled) => { state.blocked = disabled },
        readPaidAccess: async () => {
            state.grants++
            if (state.revoked) return { status: 200, data: { success: false, data: { status: 'not_enabled' } } }
            return { status: 200, serverTime: state.serverTime, data: { success: true, data: {
                status: 'active', accountId: 'owner', subscriptionUrl: 'https://api.relayhub.surf/sub/fixture',
                expiresAt: new Date(now() + 86400000).toISOString(),
                catalogHealth: { checkedAt: state.checkedAt ?? now(), keys: state.verified.map(p => hexProfileKey(p.parsed)) }
            } } }
        },
        fetchServers: cache.read, schedule: () => null, cancel: () => {},
        measureProfiles: (entries, options) => state.measure?.(entries, options),
        engineActive: () => state.running, startEngine: async () => { state.running = true; return 1080 },
        stopEngine: async () => { state.running = false }, probe: async port => {
            assert.equal(port, 1080)
            return state.probe ? state.probe() : true
        },
        changed: recovery => state.changes.push(recovery ?? null), useProxy: async () => {}
    })
    return { state, vpn, list: force => vpn.list('token', 'paid', force), connect: id => vpn.connect('token', id, 'paid') }
}

test('catalog age uses the API clock, while stale checks are still rejected', async () => {
    const { state, list } = fixture()
    state.profiles = [state.fresh]
    state.serverTime = state.now - 3600000
    state.checkedAt = state.serverTime - 30000
    assert.equal((await list()).data.servers.length, 1)
    state.checkedAt -= 400000
    assert.equal((await list()).data.servers.length, 0)
})

test('a different provider pool gets a real local tunnel check before listing, with a second check on connect', async () => {
    const { state, list, connect } = fixture()
    state.profiles = [state.old, profile('silent')]
    state.measure = (entries, { onResult }) => {
        for (const { id, parsed } of entries) onResult(id, parsed.name === 'old' ? 45 : null)
    }
    const result = await list()
    assert.equal(result.success, true)
    assert.deepEqual(result.data.servers.map(row => [row.name, row.pingMs]), [['old', 45]])
    assert.equal(JSON.stringify(result).includes('link-old'), false)
    const id = result.data.servers[0].id
    let checks = 0
    state.probe = () => { checks++; return true }
    assert.ok((await connect(id)).success)
    assert.equal(checks, 1)
    assert.equal(state.grants, 2)
})

test('local fallback never replaces an empty or stale health decision or includes a failed row alongside valid matches', async () => {
    const { state, list } = fixture()
    let calls = 0
    state.measure = () => { calls++ }
    state.checkedAt = state.now - 410000
    assert.equal((await list()).data.servers.length, 0)
    state.checkedAt = state.now
    state.verified = []
    assert.equal((await list()).data.servers.length, 0)
    state.verified = [state.fresh]
    state.profiles.push(state.fresh)
    assert.deepEqual((await list(true)).data.servers.map(row => row.name), ['fresh'])
    assert.equal(calls, 0)
})

test('switching a locally verified VPN to a broken route restores the previous working route', async () => {
    const { state, list, connect } = fixture()
    state.profiles = [state.old, profile('other')]
    state.measure = (entries, { onResult }) => entries.forEach(entry => onResult(entry.id, 30))
    const [a, b] = (await list()).data.servers
    assert.equal((await connect(a.id)).success, true)
    let attempts = 0
    state.probe = () => ++attempts > 1
    const result = await connect(b.id)
    assert.equal(result.success, false)
    assert.equal(result.data.activeServerId, a.id)
    assert.equal(state.running, true)
    assert.equal(result.data.servers.length, 2)
})

test('a partial monitor recovery still allows rollback to the locally rechecked running route', async () => {
    const { state, list, connect } = fixture()
    const other = profile('other')
    state.profiles = [state.old, other]
    state.measure = (entries, { onResult }) => entries.forEach(entry => onResult(entry.id, 30))
    const [a, b] = (await list()).data.servers
    assert.equal((await connect(a.id)).success, true)
    state.verified = [other]
    state.now += 130000
    assert.equal((await list()).data.activeServerId, a.id)
    let attempts = 0
    state.probe = () => ++attempts > 1
    const result = await connect(b.id)
    assert.equal(result.success, false)
    assert.equal(result.data.activeServerId, a.id)
    assert.equal(state.running, true)
})

test('local results cannot outlive the account, grant or route verification window', async () => {
    for (const change of ['owner', 'revoked', 'expired', 'empty']) {
        const { state, list, connect } = fixture()
        state.measure = (entries, { onResult }) => {
            onResult(entries[0].id, 12)
            if (change === 'owner') state.owner = 'other'
        }
        const result = await list()
        if (change === 'owner') {
            assert.equal(result.success, false)
            assert.equal(result.data, undefined)
            continue
        }
        assert.ok(result.success)
        if (change === 'revoked') state.revoked = true
        if (change === 'expired') state.now += 181000
        if (change === 'empty') state.verified = []
        assert.equal((await connect(result.data.servers[0].id)).success, false)
        assert.equal(state.running, false)
    }
})

test('unexpected engine exit can recover after a fresh grant, explicit disconnect stays off', async () => {
    const { state, vpn } = fixture()
    state.profiles = [state.fresh]
    const start = () => vpn.autostart('token', 'owner', 'paid')
    assert.ok((await start()).data.activeServerId)
    state.running = false
    await vpn.engineExited()
    assert.deepEqual(state.changes.at(-1), { owner: 'owner', source: 'paid' })
    assert.ok((await start()).data.activeServerId)
    assert.equal(state.grants, 2)
    await vpn.disconnect('owner')
    assert.equal(state.changes.at(-1), null)
    await start()
    assert.equal(state.running, false)
})

test('revocation and cross-account engine exits never request reconnection', async () => {
    const { state, vpn, list } = fixture()
    state.profiles = [state.fresh]
    await vpn.autostart('token', 'owner', 'paid')
    state.revoked = true
    await list(true)
    assert.equal(state.running, false)
    assert.equal(state.changes.at(-1), null)
    state.revoked = false
    await vpn.autostart('token', 'owner', 'paid')
    state.owner = 'another'
    state.running = false
    await vpn.engineExited()
    assert.equal(state.changes.at(-1), null)
})

test('force reload checks the grant, fetches rotated endpoints immediately and only returns checked servers', async () => {
    const { state, list } = fixture()
    assert.equal((await list()).errorCode, 'VPN_MANAGED_NO_MATCH')
    state.profiles = [state.old, state.fresh]
    assert.equal((await list()).data.servers.length, 0)
    const answer = await list(true)
    assert.equal(answer.success, true)
    assert.deepEqual(answer.data.servers.map(server => server.name), ['fresh'])
    assert.equal(state.grants, 3)
    assert.equal(state.calls, 2)
    assert.equal(JSON.stringify(answer).includes('link-fresh'), false)
})

test('a cached list with no checked matches recovers automatically without waiting ten minutes', async () => {
    const { state, list } = fixture()
    await list()
    state.profiles = [state.fresh]
    state.now += 20000
    await list()
    assert.equal(state.calls, 1)
    state.now += 75000
    assert.equal((await list()).data.servers[0].name, 'fresh')
    assert.equal(state.calls, 2)
})

test('refresh cannot falsely report success or drop a working tunnel on a failed or empty download', async () => {
    const { state, list, connect } = fixture()
    state.profiles = [state.fresh]
    const id = (await list()).data.servers[0].id
    assert.equal((await connect(id)).success, true)
    state.profiles = []
    for (const offline of [false, true]) {
        state.offline = offline
        const answer = await list(true)
        assert.equal(answer.success, false)
        assert.equal(answer.errorCode, 'VPN_MANAGED_DOWNLOAD_FAILED')
        assert.equal(answer.data.activeServerId, id)
        assert.equal(state.running, true)
    }
    state.offline = false
    state.profiles = [state.fresh, state.old]
    assert.equal((await list(true)).data.activeServerId, id)
    state.verified = [state.old]
    assert.equal((await list(true)).data.activeServerId, id)
    assert.equal(state.running, true)
    state.profiles = [state.old]
    assert.equal((await list(true)).data.activeServerId, null)
    assert.equal(state.running, false)
})

test('a monitor miss keeps only a working active route and never authorizes new connections', async () => {
    const { state, list, connect, vpn } = fixture()
    state.profiles = [state.fresh, state.old]
    const id = (await list()).data.servers[0].id
    await connect(id)
    state.verified = []
    let probes = 0
    state.probe = () => ++probes > 1
    state.now += 40000
    const result = await list()
    assert.equal(probes, 2)
    assert.equal(result.data.activeServerId, id)
    assert.deepEqual(result.data.servers.map(s => s.name), ['fresh'])
    assert.equal(state.changes.some(change => change?.source === 'paid'), false)
    await vpn.disconnect(state.owner)
    assert.equal((await connect(id)).success, false)
    assert.equal(state.running, false)
    assert.equal((await list()).data.servers.length, 0)
})

test('a confirmed local failure triggers recovery even when the monitor still likes the route', async () => {
    const { state, list, connect } = fixture()
    state.profiles = [state.fresh]
    const id = (await list()).data.servers[0].id
    await connect(id)
    let attempts = 0
    state.probe = () => { attempts++; return false }
    state.now += 80000
    await list()
    assert.equal(attempts, 2)
    assert.equal(state.running, false)
    assert.equal(state.changes.at(-1)?.source, 'paid')
})

test('loss of entitlement always closes a locally working tunnel', async () => {
    const { state, list, connect } = fixture()
    state.profiles = [state.fresh]
    await connect((await list()).data.servers[0].id)
    state.revoked = true
    await list()
    assert.equal(state.running, false)
    assert.equal(state.changes.some(c => c?.source === 'paid'), false)
})

test('a late probe cannot put a route back after sign out', async () => {
    const { state, list, connect, vpn } = fixture()
    state.profiles = [state.fresh]
    await connect((await list()).data.servers[0].id)
    state.verified = []
    state.probe = async () => { await vpn.invalidate(); return true }
    const result = await list()
    assert.equal(result.success, false)
    assert.equal(state.running, false)
    assert.equal(vpn.hasActive(), false)
})
