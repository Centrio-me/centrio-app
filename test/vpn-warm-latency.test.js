const test = require('node:test')
const assert = require('node:assert/strict')
const { measureWarmLatency } = require('../main/services/vpn-tunnel-latency')

function simulate(times) {
    let clock = 0
    const controller = new AbortController()
    const requests = []
    const session = { fetch: async (url, opts) => {
        requests.push([url, opts])
        const time = times.shift()
        if (time === 'abort') controller.abort()
        if (!Number.isFinite(time)) throw Error('network')
        clock += time
        return new Response('{}', { status: 200 })
    } }
    return { requests, run: () => measureWarmLatency(session, 'https://api.centrio.me/health', controller.signal, () => clock) }
}

test('a cold handshake and a single outlier do not inflate the reported latency', async () => {
    const t = simulate([3167, 93, 980, 89])
    assert.equal(await t.run(), 93)
    assert.equal(t.requests.length, 4)
    for (const [, options] of t.requests) {
        assert.equal(options.cache, 'no-store')
        assert.equal(options.credentials, 'omit')
        assert.equal(options.redirect, 'error')
    }
})

test('a failed warmup, interrupted scan or missing warm samples cannot produce a fake number', async () => {
    for (const times of [[null, 4, 5, 6], [10, 15, 'abort'], [1800, null, null, null]]) {
        assert.equal(await simulate(times).run(), null)
    }
    assert.equal(await simulate([200, 18, null, 22]).run(), 20)
})

test('messenger checks require a successful page, even after a same-site redirect', async () => {
    const { reachesMessenger } = require('../main/services/vpn-messenger-check')
    const check = (...responses) => reachesMessenger({ fetch: async (_, options) => {
        assert.equal(options.redirect, 'manual')
        const [status, location] = responses.shift()
        return new Response('', { status, headers: location ? { location } : {} })
    } }, 'https://web.whatsapp.com/')
    assert.equal(await check([302, '/web'], [200]), true)
    for (const reply of [[503], [403], [302], [302, '/'], [302, 'http://web.whatsapp.com/'], [301, 'https://other.test/']]) {
        assert.equal(await check(reply, [200]), false)
    }
})
