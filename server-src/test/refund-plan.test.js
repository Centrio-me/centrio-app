const test = require('node:test')
const assert = require('node:assert/strict')
const { planAfterRefund } = require('../src/lib/refund-plan')

const now = new Date(Date.UTC(2026, 11, 7))

test('refunding the only month takes PRO away', () => {
    const r = planAfterRefund({ plan: 'PRO', planExpiresAt: new Date(Date.UTC(2027, 0, 5)) }, { months: 1 }, now)
    assert.equal(r.plan, 'FREE')
    assert.equal(r.autoRenew, false)
})

test('refunding one of several paid periods keeps the rest', () => {
    const r = planAfterRefund({ plan: 'PRO', planExpiresAt: new Date(Date.UTC(2027, 11, 7)) }, { months: 1 }, now)
    assert.equal(r.plan, 'PRO')
    assert.equal(r.planExpiresAt.toISOString(), new Date(Date.UTC(2027, 10, 7)).toISOString())
})

test('payments in days are rolled back by days', () => {
    const r = planAfterRefund({ plan: 'PRO', planExpiresAt: new Date(Date.UTC(2026, 11, 20)) }, { months: 0, days: 30 }, now)
    assert.equal(r.plan, 'FREE')
})

test('TEAM users and zero-length payments are left alone', () => {
    assert.equal(planAfterRefund({ plan: 'TEAM', planExpiresAt: new Date(Date.UTC(2027, 0, 1)) }, { months: 1 }, now), null)
    assert.equal(planAfterRefund({ plan: 'PRO', planExpiresAt: new Date(Date.UTC(2027, 0, 1)) }, { months: 0 }, now), null)
})
