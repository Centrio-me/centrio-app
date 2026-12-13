const test = require('node:test')
const assert = require('node:assert/strict')
const { listDelay, shouldPollThread, createPoller, LIST_OPEN_MS, LIST_IDLE_MS, LIST_AWAY_MS, LIST_HIDDEN_MS } = require('../renderer/ticket-poll')

test('list delay: open panel is fastest, hidden window slowest', () => {
    assert.equal(listDelay({ panelOpen: true }), LIST_OPEN_MS)
    assert.equal(listDelay({}), LIST_IDLE_MS)
    assert.equal(listDelay({ panelOpen: true, away: true }), LIST_AWAY_MS)
    assert.equal(listDelay({ panelOpen: true, away: true, hidden: true }), LIST_HIDDEN_MS)
    assert.ok(LIST_OPEN_MS >= 20000 && LIST_HIDDEN_MS > LIST_AWAY_MS && LIST_AWAY_MS > LIST_IDLE_MS)
})

test('thread poll only while the thread is visible', () => {
    assert.equal(shouldPollThread({ panelOpen: true, away: false, hasThread: true }), true)
    assert.equal(shouldPollThread({ panelOpen: false, away: false, hasThread: true }), false) // cabinet closed
    assert.equal(shouldPollThread({ panelOpen: true, away: true, hasThread: true }), false)   // window covered
    assert.equal(shouldPollThread({ panelOpen: true, away: false, hasThread: false }), false)
    assert.equal(shouldPollThread(), false)
})

function fakeTimers() {
    const q = []
    return {
        q,
        setTimer: (fn, ms) => { const t = { fn, ms }; q.push(t); return t },
        clearTimer: (t) => { const i = q.indexOf(t); if (i >= 0) q.splice(i, 1) }
    }
}

test('poller plans the next run only after the task finished, never overlaps', async () => {
    const tm = fakeTimers()
    let release, calls = 0
    const poller = createPoller({
        task: () => { calls++; return new Promise((r) => { release = r }) },
        delay: () => 5, ...tm
    })
    poller.start(); poller.start()
    assert.equal(tm.q.length, 1)
    const first = tm.q.shift(); first.fn()
    assert.equal(calls, 1)
    assert.equal(tm.q.length, 0)   // nothing queued while the request is in flight
    release(); await new Promise((r) => setImmediate(r))
    assert.equal(tm.q.length, 1)
})

test('poller survives a throwing task and stop() cancels the pending timer', async () => {
    const tm = fakeTimers()
    const poller = createPoller({ task: async () => { throw new Error('boom') }, delay: () => 1, ...tm })
    poller.start()
    tm.q.shift().fn()
    await new Promise((r) => setImmediate(r))
    assert.equal(tm.q.length, 1)
    poller.stop()
    assert.equal(tm.q.length, 0)
    assert.equal(poller.isRunning(), false)
})

test('poller re-reads the delay on every run', async () => {
    const tm = fakeTimers()
    let d = 20000
    const poller = createPoller({ task: async () => {}, delay: () => d, ...tm })
    poller.start()
    assert.equal(tm.q[0].ms, 20000)
    d = 120000
    tm.q.shift().fn()
    await new Promise((r) => setImmediate(r))
    assert.equal(tm.q[0].ms, 120000)
})
