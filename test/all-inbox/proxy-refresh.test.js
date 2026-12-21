'use strict'
const test = require('node:test')
const assert = require('node:assert/strict')
const { createProxyRefresh } = require('../../renderer/proxy-refresh')

function setup(t) {
    t.mock.timers.enable({ apis: ['setTimeout'] })
    const state = { activeMessengers: [{ id: 'm1' }, { id: 'm2' }], activeTabId: 'm1' }
    const views = {}
    for (const { id } of state.activeMessengers) views[id] = {
        isConnected: true, getURL: () => 'about:blank', reload: t.mock.fn(), dataset: {}
    }
    const refresh = createProxyRefresh(state, id => views[id])
    return { views, state, refresh }
}
test('reset and connect run one reload for the active page and leave other tabs alone', t => {
    const { views, refresh } = setup(t)
    refresh({})
    refresh({ messengerIds: ['m1'] })
    refresh({ messengerIds: [] })
    t.mock.timers.tick(1000)
    assert.equal(views.m1.reload.mock.callCount(), 1)
    assert.equal(views.m2.reload.mock.callCount(), 0)
})
test('changing tabs before the network settles does not reload another conversation', t => {
    const { views, state, refresh } = setup(t)
    refresh({ messengerIds: ['m1'] })
    state.activeTabId = 'm2'
    t.mock.timers.tick(1000)
    assert.equal(views.m1.reload.mock.callCount(), 0)
    assert.equal(views.m2.reload.mock.callCount(), 0)
})
test('a replaced guest or an attaching background page cannot trigger a late reload', t => {
    const { views, refresh } = setup(t)
    const previous = views.m1
    views.m2.getURL = () => { throw Error('loading') }
    refresh()
    views.m1 = { ...previous, reload: t.mock.fn() }
    t.mock.timers.tick(1000)
    assert.equal(previous.reload.mock.callCount(), 0)
    assert.equal(views.m1.reload.mock.callCount(), 0)
})
