'use strict'
// A messenger tab whose page process died (sleep, a GPU reset, low memory) comes back by itself instead of staying black
const test = require('node:test')
const assert = require('node:assert/strict')
const { recoveryDelay, MAX_RECOVERIES, watchTab, watchInitialLoad } = require('../renderer/tab-recovery')

function failedFirstLoad(t) {
    t.mock.timers.enable({ apis: ['setTimeout'] })
    const calls = []
    const view = Object.assign(new EventTarget(), { isConnected: true, loadURL: url => calls.push(url) })
    const emit = (name, data) => view.dispatchEvent(Object.assign(new Event(name), data))
    watchInitialLoad(view, { url: 'about:blank' })
    emit('did-fail-load', { errorCode: -105, isMainFrame: true })
    // Chromium also finishes loading its local error page.
    emit('dom-ready')
    emit('did-finish-load')
    return { view, emit, calls }
}

for (const event of ['did-start-navigation', 'did-navigate', 'render-process-gone', 'removed']) {
    test('initial retry cannot replace a newer page or compete with crash recovery: ' + event, t => {
        const { emit, view, calls } = failedFirstLoad(t)
        if (event === 'removed') view.isConnected = false
        else emit(event, { isMainFrame: true })
        t.mock.timers.tick(1500)
        assert.deepEqual(calls, [])
    })
}

test('a failed initial load still retries once after the Chromium error page and subframe activity', t => {
    const { emit, calls } = failedFirstLoad(t)
    emit('did-start-navigation', { isMainFrame: false })
    t.mock.timers.tick(999)
    assert.deepEqual(calls, [])
    t.mock.timers.tick(30000)
    assert.deepEqual(calls, ['about:blank'])
})

test('a later main-frame failure leaves an established conversation alone', t => {
    t.mock.timers.enable({ apis: ['setTimeout'] })
    t.mock.method(console, 'warn', () => {})
    const view = Object.assign(new EventTarget(), { isConnected: true, loadURL: t.mock.fn() })
    watchInitialLoad(view, { url: 'about:blank' })
    view.dispatchEvent(new Event('did-navigate'))
    view.dispatchEvent(new Event('did-finish-load'))
    view.dispatchEvent(Object.assign(new Event('did-fail-load'), { isMainFrame: true, errorCode: -105 }))
    t.mock.timers.tick(30000)
    assert.equal(view.loadURL.mock.callCount(), 0)
})

test('an aborted load or broken iframe cannot schedule a reload', t => {
    t.mock.timers.enable({ apis: ['setTimeout'] })
    const view = Object.assign(new EventTarget(), { isConnected: true, loadURL: t.mock.fn() })
    watchInitialLoad(view, { url: 'about:blank' })
    view.dispatchEvent(Object.assign(new Event('did-fail-load'), { isMainFrame: true, errorCode: -3 }))
    view.dispatchEvent(Object.assign(new Event('did-fail-load'), { isMainFrame: false, errorCode: -105 }))
    t.mock.timers.tick(30000)
    assert.equal(view.loadURL.mock.callCount(), 0)
})

for (const event of ['dom-ready', 'did-start-loading', 'clean-exit', 'removed', 'still crashed']) {
    test('a pending crash recovery checks the tab before reloading: ' + event, t => {
        const view = Object.assign(new EventTarget(), { isConnected: true })
        let reloads = 0
        t.mock.timers.enable({ apis: ['setTimeout'] })
        watchTab(view, () => { reloads++ })
        view.dispatchEvent(new Event('render-process-gone'))
        if (event === 'removed') view.isConnected = false
        else if (event === 'clean-exit') view.dispatchEvent(Object.assign(new Event('render-process-gone'), { reason: event }))
        else if (event !== 'still crashed') view.dispatchEvent(new Event(event))
        t.mock.timers.tick(1500)
        assert.equal(reloads, event === 'still crashed' ? 1 : 0)
    })
}

test('a tab that crashed is reloaded soon, a little later each time', () => {
    assert.equal(recoveryDelay([], 'crashed', 0), 1000)
    assert.equal(recoveryDelay([0], 'oom', 5000), 4000)
    assert.equal(recoveryDelay([0, 5000], 'killed', 10000), 16000)
})

test('a tab closed on purpose is left alone', () => {
    assert.equal(recoveryDelay([], 'clean-exit', 0), null)
})

test('a tab that keeps crashing is not reloaded in a loop: a few times in ten minutes, then it waits for the person', () => {
    const recent = Array.from({ length: MAX_RECOVERIES }, (_, i) => i * 1000)
    assert.equal(recoveryDelay(recent, 'crashed', 60000), null)
    assert.equal(recoveryDelay(recent, 'crashed', 11 * 60000), 1000)
})
