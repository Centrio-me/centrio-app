const test = require('node:test')
const assert = require('node:assert/strict')
const { getVisibleMessengerIds, getFocusedMessengerId } = require('../renderer/focused-messenger')
const { describeTitlebar } = require('../renderer/titlebar-tabs')
const { toolId, toolKey, allowedMembers, placeTools } = require('../renderer/split-members')
const base = { activeTabId: 'tg', splitMode: true, splitLayout: '2col', splitFocus: 'right' }

test('the header follows the actual tool, hiding the background messenger in unified mode', () => {
    const state = { ...base, activeMessengers: [{ id: 'tg', name: 'Telegram' }], splitTabId: toolId('todos') }
    assert.deepEqual(describeTitlebar(state, key => key).map(x => x.name), ['Telegram', 'todos'])
    const all = describeTitlebar({ ...state, splitInboxPrimary: true }, key => key)
    assert.deepEqual(all.map(x => [x.name, x.focused]), [['inbox', false], ['todos', true]])
})

test('a utility is never treated as a webview for focus, notifications or zoom', () => {
    const state = { ...base, splitTabId: toolId('notes') }
    assert.deepEqual(getVisibleMessengerIds(state), ['tg'])
    assert.equal(getFocusedMessengerId(state), null)
    assert.equal(getFocusedMessengerId({ ...state, splitFocus: 'left' }), 'tg')
    assert.deepEqual(getVisibleMessengerIds({ ...state, splitInboxPrimary: true }), [])
    assert.equal(getFocusedMessengerId({ ...state, splitInboxPrimary: true, splitFocus: 'left' }), null)
    const grid = { ...base, splitLayout: '3col', splitZoneFocus: 1, splitZoneIds: ['tg', toolId('todos'), 'wa'] }
    assert.deepEqual(getVisibleMessengerIds(grid), ['tg', 'wa'])
    assert.equal(getFocusedMessengerId(grid), null)
    assert.equal(getFocusedMessengerId({ ...grid, splitZoneFocus: 2 }), 'wa')
})

test('an empty focused cell does not send actions to the primary messenger', () => {
    assert.equal(getFocusedMessengerId({ ...base, splitTabId: null }), null)
    assert.equal(getFocusedMessengerId({ ...base, splitLayout: '3col', splitZoneFocus: 2, splitZoneIds: ['tg', 'wa', null] }), null)
})

test('only known and enabled tools can return from a preset, never as the anchor messenger', () => {
    const ids = [toolId('notes'), 'removed', 'tg', toolId('passwords'), toolId('notes'), 'centrio:split:unknown', 'tg']
    assert.deepEqual(allowedMembers(ids, [{ id: 'tg' }], k => k !== 'passwords'), ['tg', toolId('notes')])
    assert.deepEqual(allowedMembers(ids, [], () => true), [])
    assert.deepEqual(allowedMembers(null, [], () => true), [])
    assert.equal(toolKey('centrio:split:constructor'), null)
    assert.equal(toolKey('org:notes'), null)
})

test('a single live instance of each tool follows its own cell in all layouts', () => {
    const grid = { ...base, splitLayout: 'custom', splitInboxPrimary: true,
        splitZoneIds: ['tg', toolId('todos'), toolId('notes'), toolId('todos'), toolId('inbox')] }
    assert.deepEqual([...placeTools(grid)], [['inbox', 0], ['todos', 1], ['notes', 2]])
    assert.deepEqual([...placeTools({ ...base, splitTabId: toolId('passwords') })], [['passwords', 1]])
    assert.equal(placeTools({ ...grid, splitMode: false }).size, 0)
})
