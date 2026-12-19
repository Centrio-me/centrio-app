'use strict'
const test = require('node:test')
const assert = require('node:assert/strict')
const { readChoices, saveChoices } = require('../renderer/studio-guide')

function fixture(pro = true) {
    const data = {
        rightbarLayout: { hidden: ['notes'] },
        settings: { showTabs: false, passwordManager: false, language: 'en' },
        extensionsState: { split: false, adblock: true }
    }
    const store = {
        get: (key) => data[key],
        set: (key, value) => {
            data[key] = value
        }
    }
    const calls = []
    const controls = {
        store,
        hasEffectivePro: () => pro,
        applySettings: (settings) => calls.push(['tabs', settings.showTabs]),
        togglePanel: (id, on) => calls.push([id, on]),
        onExtensionToggle: (id, on) => calls.push([id, on]),
        busy: () => false
    }
    return { data, calls, controls, before: readChoices(store) }
}

test('guide reads existing choices and leaves unrelated or concurrently synced settings intact', () => {
    const { data, calls, controls, before } = fixture()
    assert.deepEqual(before, {
        showTabs: false,
        split: false,
        passwords: false,
        notes: false,
        todos: true,
        quickReplies: true
    })
    data.settings.language = 'ru'
    data.extensionsState.translate = true
    saveChoices(before, { ...before, split: true, notes: true, showTabs: true }, controls)
    assert.deepEqual(data.settings, { language: 'ru', showTabs: true, passwordManager: false })
    assert.deepEqual(data.extensionsState, { adblock: true, translate: true, split: true })
    assert.deepEqual(calls, [
        ['tabs', true],
        ['split', true],
        ['notes', true]
    ])
})
test('on a Free plan the guide never writes PRO-only toggles, even after a plan change mid-tour', () => {
    const { data, calls, controls, before } = fixture(false)
    saveChoices(
        before,
        { ...before, split: true, todos: false, notes: true, quickReplies: false, passwords: true },
        controls
    )
    assert.deepEqual(calls, [['passwords', true]])
    assert.equal(data.extensionsState.split, false)
})
test('applying an untouched guide preserves settings and panels in use are never removed', () => {
    const { calls, controls, before } = fixture()
    saveChoices(before, { ...before }, controls)
    assert.deepEqual(calls, [])
    const live = { ...before, split: true }
    saveChoices(
        live,
        { ...live, todos: false, split: false },
        { ...controls, busy: (id) => id === 'todos' || id === 'split' }
    )
    assert.deepEqual(calls, [])
})
