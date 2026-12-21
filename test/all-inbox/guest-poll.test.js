'use strict'
const test = require('node:test')
const assert = require('node:assert/strict')
const { EventEmitter } = require('node:events')
const { watchGuestPoll } = require('../../main/services/guest-poll')

const flush = () => new Promise(resolve => setImmediate(resolve))
function setup(t, read) {
    t.mock.timers.enable({ apis: ['setInterval', 'setTimeout', 'Date'] })
    const page = Object.assign(new EventEmitter(), {
        isDestroyed: () => false, executeJavaScript: t.mock.fn(read)
    })
    const seen = []
    watchGuestPoll(page, { script: 'read()', interval: 5000, onTitle: true, accept: value => seen.push(value) })
    return { seen, page, count: () => page.executeJavaScript.mock.callCount() }
}

test('title changes coalesce and reach the account before the five second fallback', async t => {
    const { page, count } = setup(t, () => 1)
    await flush()
    for (let i = 0; i < 100; i++) page.emit('page-title-updated')
    t.mock.timers.tick(500)
    await flush()
    assert.equal(count(), 2)
    page.emit('page-title-updated')
    page.emit('destroyed')
    t.mock.timers.tick(15000)
    assert.equal(count(), 2)
})
test('a hung guest can recover and its old badge never replaces a newer one', async t => {
    let finish, i = 0
    const { seen, count } = setup(t, () => ++i === 1 ? new Promise(resolve => { finish = resolve }) : 2)
    t.mock.timers.tick(15000)
    await flush()
    assert.equal(count(), 2)
    finish(99)
    await flush()
    assert.deepEqual(seen, [2])
})
test('a new document is polled immediately and cannot inherit an old answer', async t => {
    let finish, i = 0
    const { page, seen } = setup(t, () => ++i === 1 ? new Promise(resolve => { finish = resolve }) : 7)
    page.emit('dom-ready')
    await flush()
    finish(55)
    await flush()
    assert.deepEqual(seen, [7])
})
test('a guest which throws synchronously still has a working fallback', async t => {
    let i = 0
    const { seen } = setup(t, () => { if (!i++) throw Error('loading'); return 3 })
    t.mock.timers.tick(5000)
    await flush()
    assert.deepEqual(seen, [3])
})
