const test = require('node:test')
const assert = require('node:assert/strict')
const { createTeamVpnHex } = require('../src/lib/team-vpn-hex')

const PLAN = '11111111-2222-3333-4444-555555555555'
const KEY = 'hex_live_0123456789abcdef'

function reply(status, payload) {
    const body = new Response(JSON.stringify(payload)).body
    return { status, ok: status >= 200 && status < 300, redirected: false, body, headers: new Headers({ 'x-sandbox': 'false' }) }
}

function subscription(over = {}) {
    return {
        subscription_id: 'sub1', external_user_id: 'team-u1', plan_uuid: PLAN, devices: 5, is_trial: false, status: 'active',
        created_at: '2026-12-08T10:00:00Z', end_date: '2027-01-07T10:00:00Z', subscription_url: 'https://api.relayhub.surf/sub/abc', ...over
    }
}

function fakeFetch(routes) {
    const calls = []
    const fn = async (url, init) => {
        const path = url.replace('https://api.relayhub.surf/api/v1/vpn', '')
        calls.push([init.method, path, init.body ? JSON.parse(init.body) : undefined])
        for (const [pattern, handler] of routes) if (pattern.test(init.method + ' ' + path)) return handler(path, init)
        throw new Error('no route ' + path)
    }
    fn.calls = calls
    return fn
}

const plans = (devices = 5) => [/^GET \/plans$/, () => reply(200, { success: true, currency: 'USD', plans: [{ plan_uuid: PLAN, days: 30, devices, price_minor: 150 }] })]

test('opening a subscription pays at most the plan price and checks the answer', async () => {
    const fetchImpl = fakeFetch([
        plans(),
        [/^GET \/operations\//, () => reply(404, { error_code: 'operation_not_found' })],
        [/^POST \/subscriptions$/, (_p, init) => reply(200, { success: true, custom_id: JSON.parse(init.body).custom_id, charged_minor: 150, subscription: subscription() })]
    ])
    const hex = createTeamVpnHex({ mode: 'live', apiKey: KEY, planId: PLAN, fetchImpl })
    const sub = await hex.issue({ accessId: 'row1', userId: 'u1' })
    assert.equal(sub.id, 'sub1')
    assert.equal(sub.chargedUsdMinor, 150)
    const post = fetchImpl.calls.find(c => c[0] === 'POST')
    assert.equal(post[2].max_charge_minor, 150)
    assert.equal(post[2].external_user_id, 'team-u1')
})

test('a retry after a lost answer reuses the subscription the provider already opened', async () => {
    let customId
    const fetchImpl = fakeFetch([
        plans(),
        [/^GET \/operations\//, (path) => {
            customId = path.split('/').pop()
            return reply(200, { success: true, operation: { custom_id: customId, operation: 'subscription.create', status: 'done', subscription_id: 'sub1',
                result: { success: true, custom_id: customId, charged_minor: 150, subscription: subscription() } } })
        }]
    ])
    const hex = createTeamVpnHex({ mode: 'live', apiKey: KEY, planId: PLAN, fetchImpl })
    const sub = await hex.issue({ accessId: 'row1', userId: 'u1' })
    assert.equal(sub.id, 'sub1')
    assert.equal(fetchImpl.calls.filter(c => c[0] === 'POST').length, 0)
})

test('a plan that is not the 5-device one is refused before any payment', async () => {
    const fetchImpl = fakeFetch([plans(2)])
    const hex = createTeamVpnHex({ mode: 'live', apiKey: KEY, planId: PLAN, fetchImpl })
    await assert.rejects(hex.issue({ accessId: 'row1', userId: 'u1' }), { code: 'hex_plan_unverified' })
    assert.equal(fetchImpl.calls.filter(c => c[0] === 'POST').length, 0)
})

test('a subscription of another person or with another device count is not accepted', async () => {
    const fetchImpl = fakeFetch([
        plans(),
        [/^GET \/operations\//, () => reply(404, { error_code: 'operation_not_found' })],
        [/^POST \/subscriptions$/, (_p, init) => reply(200, { success: true, custom_id: JSON.parse(init.body).custom_id, charged_minor: 150, subscription: subscription({ external_user_id: 'team-u2' }) })]
    ])
    const hex = createTeamVpnHex({ mode: 'live', apiKey: KEY, planId: PLAN, fetchImpl })
    await assert.rejects(hex.issue({ accessId: 'row1', userId: 'u1' }), { code: 'hex_response_unverified' })
})

test('extending pays for the days added, priced from the 30-day plan', async () => {
    const fetchImpl = fakeFetch([
        plans(),
        [/^GET \/operations\//, () => reply(404, { error_code: 'operation_not_found' })],
        [/^POST \/subscriptions\/sub1\/renew-custom$/, (_p, init) => reply(200, { success: true, custom_id: JSON.parse(init.body).custom_id, charged_minor: 50, days_added: 10, subscription: subscription({ end_date: '2027-01-17T10:00:00Z' }) })]
    ])
    const hex = createTeamVpnHex({ mode: 'live', apiKey: KEY, planId: PLAN, fetchImpl })
    const sub = await hex.extend({ accessId: 'row1', userId: 'u1', subscriptionId: 'sub1', days: 10, step: 'x' })
    assert.equal(sub.expiresAt.toISOString(), '2027-01-17T10:00:00.000Z')
    const post = fetchImpl.calls.find(c => c[0] === 'POST')
    assert.equal(post[2].max_charge_minor, 51)
})
