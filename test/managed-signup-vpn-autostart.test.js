// The automatic Centrio VPN connection on first start: it must land on a server where Telegram and WhatsApp
// open, and reconnect fast to the server that worked last time.
const test = require('node:test')
const assert = require('node:assert/strict')
const { createManagedSignupVpn } = require('../main/services/managed-signup-vpn')

const OWNER = 'user-1'
const SUB = 'https://sub.example/s/1'

function setup({ verdicts, pings = {}, remembered = null, stages = [] }) {
    const names = Object.keys(verdicts)
    let running = null
    const started = []
    const measured = []
    const saved = []
    const vpn = createManagedSignupVpn({
        accountId: () => OWNER,
        readAccess: async () => ({ status: 200, data: {
            accountId: OWNER, subscriptionUrl: SUB, expiresAt: new Date(Date.now() + 86400000).toISOString()
        } }),
        readPaidAccess: null,
        currentToken: () => 'token',
        fetchServers: async () => names.map(name => ({ link: 'vless://' + name, parsed: { name, outbound: { type: 'vless' } } })),
        engineActive: () => running !== null,
        startEngine: async parsed => { running = parsed.name; started.push(parsed.name); return 1080 },
        stopEngine: async () => { running = null },
        probe: async () => verdicts[running],
        useProxy: async () => {},
        changed: () => {},
        measureProfiles: async (servers, { onResult }) => {
            measured.push(servers.length)
            for (const { id, parsed } of servers) if (pings[parsed.name] !== undefined) onResult(id, pings[parsed.name])
        },
        lastServer: owner => owner === OWNER ? remembered : null,
        rememberServer: (owner, link) => saved.push([owner, link]),
        onStage: stage => stages.push(stage),
        schedule: () => null,
        cancel: () => {}
    })
    return { vpn, started, measured, saved, running: () => running }
}

const activeName = (result) => {
    const id = result.data?.activeServerId
    return result.data?.servers.find(server => server.id === id)?.name ?? null
}

test('the fastest server that opens the messengers is chosen and remembered', async () => {
    const t = setup({ verdicts: { fast: true, slow: true }, pings: { fast: 40, slow: 300 } })
    const result = await t.vpn.autostart('token', OWNER, 'trial')
    assert.equal(activeName(result), 'fast')
    assert.deepEqual(t.saved, [[OWNER, 'vless://fast']])
})

test('a server that reaches Centrio but not the messengers is skipped automatically', async () => {
    const t = setup({ verdicts: { moscow: 'limited', minsk: true }, pings: { moscow: 20, minsk: 90 } })
    const result = await t.vpn.autostart('token', OWNER, 'trial')
    assert.equal(activeName(result), 'minsk')
    assert.deepEqual(t.started, ['moscow', 'minsk'])
})

test('when every server is limited, the first limited one is kept rather than none', async () => {
    const t = setup({ verdicts: { a: 'limited', b: false }, pings: { a: 20, b: 30 } })
    const result = await t.vpn.autostart('token', OWNER, 'trial')
    assert.equal(result.success, true)
    assert.equal(activeName(result), 'a')
    assert.deepEqual(t.saved, [], 'a limited server is not remembered')
})

test('the remembered server is tried first and no latency scan delays it', async () => {
    const t = setup({ verdicts: { fast: true, home: true }, pings: { fast: 10, home: 200 }, remembered: 'vless://home' })
    const result = await t.vpn.autostart('token', OWNER, 'trial')
    assert.equal(activeName(result), 'home')
    assert.deepEqual(t.measured, [])
})

test('a remembered server that stopped working falls back to the fastest of the others', async () => {
    const t = setup({ verdicts: { gone: false, far: true, near: true }, pings: { far: 300, near: 50 }, remembered: 'vless://gone' })
    const result = await t.vpn.autostart('token', OWNER, 'trial')
    assert.equal(activeName(result), 'near')
    assert.deepEqual(t.started, ['gone', 'near'])
})

test('a person may pick a limited server by hand', async () => {
    const t = setup({ verdicts: { moscow: 'limited' } })
    const list = await t.vpn.list('token', 'trial')
    const id = list.data.servers[0].id
    const result = await t.vpn.connect('token', id, 'trial')
    assert.equal(result.success, true)
    assert.equal(t.running(), 'moscow')
    assert.equal(result.data.activeLimited, true, 'the panel shows it in yellow')
})

test('the panel hears when the messengers are being checked', async () => {
    const stages = []
    const t = setup({ verdicts: { minsk: true }, stages })
    const result = await t.vpn.autostart('token', OWNER, 'trial')
    assert.equal(result.data.activeLimited, false)
    assert.deepEqual(stages, ['connecting', 'checking'])
})
