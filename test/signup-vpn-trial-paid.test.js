const test = require('node:test')
const assert = require('node:assert/strict')
const { bindSignupVpnTrialStatus } = require('../renderer/signup-vpn-trial')

const NOW = Date.parse('2026-12-12T12:00:00Z')

function setup({ trial, paid = false } = {}) {
    const card = { hidden: true }
    const status = { textContent: '' }
    const state = { paid }
    const layouts = []
    const binder = bindSignupVpnTrialStatus({
        card, status,
        getAccountId: () => 'user-1',
        getLanguage: () => 'ru',
        fetchTrial: async () => ({ success: true, data: { trial } }),
        tGet: key => key,
        onLayout: () => layouts.push(card.hidden),
        watchInBackground: true,
        isPaidActive: () => state.paid,
        schedule: () => null,
        cancel: () => {},
        now: () => NOW
    })
    return { card, status, state, binder, layouts }
}

const expiredTrial = { status: 'expired', expiresAt: '2026-12-09T17:13:21.000Z', devices: 1 }

test('истёкший пробный доступ показывается, если платного доступа нет', async () => {
    const { card, status, binder } = setup({ trial: expiredTrial })
    await binder.open()
    assert.equal(card.hidden, false)
    assert.equal(status.textContent, 'network.vpnTrialExpired')
})

test('при активном платном доступе карточка пробного скрыта', async () => {
    const { card, binder } = setup({ trial: expiredTrial, paid: true })
    await binder.open()
    assert.equal(card.hidden, true)
})

test('платный доступ появился после показа карточки: она скрывается и возвращается', async () => {
    const { card, state, binder } = setup({ trial: expiredTrial })
    await binder.open()
    assert.equal(card.hidden, false)

    state.paid = true
    binder.paidChanged()
    assert.equal(card.hidden, true)

    state.paid = false
    binder.paidChanged()
    assert.equal(card.hidden, false)
})

test('paidChanged до первой загрузки статуса не показывает пустую карточку', () => {
    const { card, binder } = setup({ trial: expiredTrial })
    binder.paidChanged()
    assert.equal(card.hidden, true)
})

test('без isPaidActive поведение прежнее', async () => {
    const card = { hidden: true }
    const status = { textContent: '' }
    const binder = bindSignupVpnTrialStatus({
        card, status, getAccountId: () => 'user-1', getLanguage: () => 'ru',
        fetchTrial: async () => ({ success: true, data: { trial: expiredTrial } }),
        tGet: key => key, watchInBackground: true, schedule: () => null, cancel: () => {}, now: () => NOW
    })
    await binder.open()
    assert.equal(card.hidden, false)
})
