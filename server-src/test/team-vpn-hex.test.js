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
    assert.equal(post[2].managed_devices, true)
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

const expiry = new Date('2027-01-07T10:00:00Z')
const renewal = { accessId: 'row1', userId: 'u1', subscriptionId: 'sub1', days: 3, expiresAt: expiry }
const quoted = { success: true, subscription_id: 'sub1', days: 3, charge_minor: 12, end_date_after: '2027-01-10T10:00:00Z' }
const pricePlan = [/^GET \/plans$/, () => reply(200, {
    success: true, currency: 'USD', plans: [{ plan_uuid: PLAN, days: 30, devices: 5, price_minor: 116 }]
})]
const missingOperation = [/^GET \/operations\//, () => reply(404, { error_code: 'operation_not_found' })]
const quoteRoute = /^GET \/subscriptions\/sub1\/renew-quote\?days=3$/
const renewRoute = /^POST \/subscriptions\/sub1\/renew-custom$/
const provider = fetchImpl => createTeamVpnHex({ mode: 'live', apiKey: KEY, planId: PLAN, fetchImpl, clock: () => expiry.getTime() - 60000 })

test('extending sets the exact quoted ceiling without padding', async () => {
    const fetchImpl = fakeFetch([
        plans(),
        [/^GET \/operations\//, () => reply(404, { error_code: 'operation_not_found' })],
        [/^GET \/subscriptions\/sub1\/renew-quote\?days=10$/, () => reply(200, { ...quoted, days: 10, charge_minor: 50, end_date_after: '2027-01-17T10:00:00Z' })],
        [renewRoute, (_p, init) => reply(200, { success: true, custom_id: JSON.parse(init.body).custom_id, charged_minor: 50, days_added: 10, subscription: subscription({ end_date: '2027-01-17T10:00:00Z' }) })]
    ])
    const sub = await provider(fetchImpl).extend({ ...renewal, days: 10 })
    assert.equal(sub.expiresAt.toISOString(), '2027-01-17T10:00:00.000Z')
    const post = fetchImpl.calls.find(c => c[0] === 'POST')
    assert.equal(post[2].max_charge_minor, 50)
})

test('one renewal step can only be 3 to 30 whole days, checked before any request', async () => {
    const fetchImpl = fakeFetch([])
    const hex = provider(fetchImpl)
    for (const days of [0, 1, 2, 3.5, 31, 400]) {
        await assert.rejects(hex.extend({ ...renewal, days }), { code: 'invalid_access' })
    }
    assert.equal(fetchImpl.calls.length, 0)
})

test('an overpriced, mismatched or stale quote cannot reach the payment endpoint', async () => {
    for (const over of [{ charge_minor: 13 }, { charge_minor: 0 }, { charge_minor: 11.6 }, { days: 4 },
        { subscription_id: 'wrong' }, { end_date_after: '2027-01-11T10:00:00Z' }, { success: false }, { currency: 'EUR' }]) {
        const fetchImpl = fakeFetch([pricePlan, missingOperation, [quoteRoute, () => reply(200, { ...quoted, ...over })]])
        await assert.rejects(provider(fetchImpl).extend(renewal), { code: 'hex_quote_unverified' })
        assert.equal(fetchImpl.calls.some(c => c[0] === 'POST'), false)
    }
})

test('the previous expiry identifies a paid operation even if the team paid for another month during recovery', async () => {
    let result
    const fetchImpl = fakeFetch([pricePlan,
        [/^GET \/operations\//, path => result && path.endsWith(result.custom_id)
            ? reply(200, { success: true, operation: { custom_id: result.custom_id, status: 'done', result } })
            : reply(404, { error_code: 'operation_not_found' })],
        [quoteRoute, () => reply(200, quoted)],
        [renewRoute, (_p, init) => {
            result = { success: true, custom_id: JSON.parse(init.body).custom_id, charged_minor: 12, days_added: 3,
                subscription: subscription({ end_date: quoted.end_date_after }) }
            throw new Error('answer lost')
        }]
    ])
    const hex = provider(fetchImpl)
    const sub = await hex.extend(renewal)
    assert.equal(sub.chargedUsdMinor, 12)
    assert.equal(sub.expiresAt.toISOString(), '2027-01-10T10:00:00.000Z')
    assert.deepEqual(await hex.extend({ ...renewal, days: 29 }), sub)
    const posts = fetchImpl.calls.filter(c => c[0] === 'POST')
    assert.equal(posts.length, 1)
    assert.equal(posts[0][2].days, 3)
    assert.equal(posts[0][2].max_charge_minor, 12)
    assert.equal(fetchImpl.calls.filter(c => c[1].includes('renew-quote')).length, 1)
})

test('a provider charge or subscription outside the agreed renewal is rejected', async () => {
    for (const over of [{ charged_minor: 13 }, { days_added: 4 }, { subscription: subscription() },
        { subscription: subscription({ status: 'frozen', end_date: quoted.end_date_after }) }]) {
        const fetchImpl = fakeFetch([pricePlan, missingOperation, [quoteRoute, () => reply(200, quoted)],
            [renewRoute, (_p, init) => reply(200, { success: true, custom_id: JSON.parse(init.body).custom_id,
                charged_minor: 12, days_added: 3, subscription: subscription({ end_date: quoted.end_date_after }), ...over })]])
        await assert.rejects(provider(fetchImpl).extend(renewal), { code: 'hex_response_unverified' })
    }
})

test('after the old expiry an already-paid extension is recovered before making any more requests to buy', async () => {
    const active = subscription({ end_date: quoted.end_date_after })
    const fetchImpl = fakeFetch([pricePlan,
        [/^GET \/subscriptions\/sub1$/, () => reply(200, { success: true, subscription: active })],
        [/^GET \/operations\//, path => {
            const id = path.split('/').pop()
            const result = { success: true, custom_id: id, charged_minor: 12, days_added: 3, subscription: active }
            return reply(200, { success: true, operation: { custom_id: id, status: 'done', result } })
        }]
    ])
    const sub = await provider(fetchImpl).read(renewal)
    assert.equal(sub.chargedUsdMinor, 12)
    assert.equal(fetchImpl.calls.some(c => c[0] === 'POST'), false)
})

test('a different plan period cannot inflate renewal costs or change the initial purchase', async () => {
    const fetchImpl = fakeFetch([[/^GET \/plans$/, () => reply(200, { success: true, currency: 'USD',
        plans: [{ plan_uuid: PLAN, days: 14, devices: 5, price_minor: 116 }] })]])
    const hex = provider(fetchImpl)
    await assert.rejects(hex.issue(renewal), { code: 'hex_plan_unverified' })
    await assert.rejects(hex.extend(renewal), { code: 'hex_plan_unverified' })
    assert.equal(fetchImpl.calls.some(c => c[0] === 'POST'), false)
})
