const test = require('node:test')
const assert = require('node:assert/strict')
const { createPersonalVpn } = require('../main/services/personal-vpn')

function fixture() {
    const state = { active: false, port: 43210, routes: [], saved: [], owner: 'user1' }
    const vpn = {
        getStatus: () => ({ active: state.active, port: state.port, name: 'custom' }),
        startProxy: async () => { state.active = true; return state.port },
        stopProxy: async () => { state.active = false }
    }
    const personal = createPersonalVpn({
        vpn, probe: port => new Promise(resolve => { state.checked = port; state.finish = resolve }),
        route: async port => { state.routes.push(port); if (state.rejectRoutes && port) throw Error('route error') },
        remember: link => state.saved.push(link), getOwner: () => state.owner
    })
    return { personal, state, vpn }
}

test('a listening port only becomes active after validation, including a non-default port', async () => {
    const { personal, state } = fixture()
    const pending = personal.connect({}, 'profile')
    await Promise.resolve()
    assert.equal(personal.status().active, false)
    assert.equal(personal.status().checking, true)
    assert.deepEqual(state.routes, [])
    assert.equal(state.checked, state.port)
    state.finish(true)
    assert.equal((await pending).active, true)
    assert.deepEqual(state.routes, [state.port])
    assert.deepEqual(state.saved, ['profile'])
})

for (const failure of ['network', 'engine', 'account', 'routes']) {
    test('a failed personal connection never commits the startup preference — ' + failure, async () => {
        const { personal, state } = fixture()
        const pending = personal.connect({}, 'do-not-remember')
        await Promise.resolve()
        if (failure === 'engine') state.active = false
        if (failure === 'account') state.owner = 'user2'
        if (failure === 'routes') state.rejectRoutes = true
        state.finish(failure !== 'network')
        await assert.rejects(pending)
        assert.equal(personal.status().active, false)
        assert.deepEqual(state.routes, failure === 'routes' ? [state.port, null] : [])
        assert.deepEqual(state.saved, [])
        assert.equal(!!personal.status().personalFailed, failure !== 'account')
        if (failure === 'network') assert.equal(personal.status().personalFailureCode, 'VPN_PERSONAL_UNREACHABLE')
        if (failure === 'account') assert.equal(personal.status().personalFailureCode, undefined)
    })
}

test('known launch failures survive reopening the panel without exposing raw VPN errors', async () => {
    const { personal, vpn } = fixture()
    vpn.startProxy = async () => { throw Object.assign(Error('private details'), { code: 'VPN_START_TIMEOUT' }) }
    await assert.rejects(personal.connect({}, 'sensitive'))
    assert.equal(personal.status().personalFailureCode, 'VPN_START_TIMEOUT')
    assert.ok(!JSON.stringify(personal.status()).includes('private'))
    personal.markFailed({ code: 'private details' })
    assert.ok(!JSON.stringify(personal.status()).includes('private'))
    personal.reset()
    assert.equal(personal.status().personalFailureCode, undefined)
    assert.equal(personal.status().personalFailed, undefined)
})
