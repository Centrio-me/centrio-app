'use strict'
// Where a click on a notification opens the messenger (3.7.2, user request):
// - the messenger is already on screen in the split -> just move the focus to its pane, the split stays;
// - the person chose "open in preset X" for this messenger -> open that preset and focus the pane;
// - the person chose "own window" -> its own window;
// - otherwise as before: the full window.
const test = require('node:test')
const assert = require('node:assert/strict')
const { pickNotificationTarget, normalizeChoice } = require('../renderer/notif-target')

const presets = [
    { id: 'p1', name: 'Работа', layout: '3col', memberIds: ['tg', 'wa', 'max'] },
    { id: 'p2', name: 'Созвоны', layout: '2x2', memberIds: ['max', 'meet', 'tg', 'wa'] },
]
const base = { splitMode: false, activeTabId: 'mail', activeMessengers: [] }

test('a messenger already visible in the split only gets the focus', () => {
    const state = { splitMode: true, splitLayout: '3col', activeTabId: 'tg', splitZoneIds: ['tg', 'wa', 'max'], splitZoneFocus: 0 }
    assert.deepEqual(pickNotificationTarget({ state, id: 'max', choice: '', presets }), { kind: 'pane' })
})

test('the visible pane wins even over a saved choice', () => {
    const state = { splitMode: true, splitLayout: '2col', activeTabId: 'tg', splitTabId: 'wa', splitFocus: 'left' }
    assert.deepEqual(pickNotificationTarget({ state, id: 'wa', choice: 'window', presets }), { kind: 'pane' })
})

test('a detached messenger uses its existing window, even when its placeholder is in the split', () => {
    const state = { splitMode: true, splitLayout: '3col', activeTabId: 'tg', splitZoneIds: ['tg', 'wa', 'max'], detachedTabs: new Set(['wa']) }
    for (const choice of ['', 'window', 'preset:p2']) {
        assert.deepEqual(pickNotificationTarget({ state, id: 'wa', choice, presets }), { kind: 'window' })
    }
    assert.deepEqual(pickNotificationTarget({ state, id: 'tg', presets }), { kind: 'pane' })
    state.detachedTabs.delete('wa')
    assert.deepEqual(pickNotificationTarget({ state, id: 'wa', presets }), { kind: 'pane' })
})

test('the bell and a system notification reveal a split pane before focusing it, or restore its window', (t) => {
    const { EventEmitter } = require('node:events')
    const { bindWindowUi } = require('../renderer/window-bind')
    const { createDetachedApi } = require('../renderer/detached-windows')
    const state = { splitMode: true, splitLayout: '3col', activeTabId: 'tg', splitZoneIds: ['tg', 'wa', 'max'], detachedTabs: new Set() }
    const actions = []
    const ipcRenderer = new EventEmitter()
    const detached = createDetachedApi({
        state,
        getMessengerById: id => ({ id }),
        invokeIpc: async (method, id) => actions.push([method, id])
    })
    global.window = {}
    global.document = Object.assign(new EventTarget(), { getElementById: () => null })
    t.after(() => { delete global.document; delete global.window })
    global.document.addEventListener('centrio-switch-request', e => actions.push(['switch', e.detail.id]))
    bindWindowUi({
        state, ipcRenderer, store: { get: () => ({}) },
        getSplitApi: () => ({ focusPresetMember: id => actions.push(['focus', id]) }),
        detachMessenger: detached.detach,
        switchTab: () => assert.fail('must not replace a pane'),
        exitSplitMode: () => assert.fail('must not close the split')
    })
    global.window.__centrioOpenForNotification('wa')
    assert.deepEqual(actions, [['switch', 'wa'], ['focus', 'wa']])
    actions.length = 0
    state.detachedTabs.add('wa')
    ipcRenderer.emit('notification-clicked-id', 'wa')
    assert.deepEqual(actions, [['detached:focus', 'wa']])
})

test('a late or differently serialized notification cannot dismantle a three-pane workspace', t => {
    const { EventEmitter } = require('node:events')
    const { bindWindowUi } = require('../renderer/window-bind')
    const state = {
        splitMode: true, splitLayout: 'custom', activeTabId: '901',
        splitZoneIds: ['901', 'centrio:split:inbox', 'centrio:split:notes'], splitZoneFocus: 1,
        activeMessengers: [{ id: '901', url: 'https://telemost.yandex.ru/' }]
    }
    const ipcRenderer = new EventEmitter()
    const actions = []
    global.window = {}
    global.document = Object.assign(new EventTarget(), { getElementById: () => null })
    t.after(() => { delete global.document; delete global.window })
    bindWindowUi({
        state, ipcRenderer, store: { get: () => ({}) },
        getSplitApi: () => ({ focusPresetMember: id => actions.push(['focus', id]) }),
        switchTab: id => actions.push(['switch', id]),
        exitSplitMode: () => actions.push(['exit'])
    })
    ipcRenderer.emit('notification-clicked-id', { messengerId: 901 })
    global.window.__centrioOpenForNotification('removed')
    assert.deepEqual(actions, [['focus', '901']])
})

test('"open in preset" opens that preset', () => {
    assert.deepEqual(pickNotificationTarget({ state: base, id: 'wa', choice: 'preset:p2', presets }), { kind: 'preset', presetId: 'p2' })
})

test('a preset that was deleted or no longer holds the messenger falls back to the full window', () => {
    assert.deepEqual(pickNotificationTarget({ state: base, id: 'wa', choice: 'preset:gone', presets }), { kind: 'tab' })
    assert.deepEqual(pickNotificationTarget({ state: base, id: 'meet', choice: 'preset:p1', presets }), { kind: 'tab' })
})

test('"own window" opens the messenger in its own window', () => {
    assert.deepEqual(pickNotificationTarget({ state: base, id: 'tg', choice: 'window', presets }), { kind: 'window' })
})

test('no choice: the full window as before', () => {
    assert.deepEqual(pickNotificationTarget({ state: base, id: 'tg', choice: undefined, presets }), { kind: 'tab' })
})

test('choices are normalised: unknown values become the default', () => {
    assert.equal(normalizeChoice('window'), 'window')
    assert.equal(normalizeChoice('preset:p1'), 'preset:p1')
    assert.equal(normalizeChoice('preset:'), '')
    assert.equal(normalizeChoice('javascript:alert(1)'), '')
    assert.equal(normalizeChoice(42), '')
})
