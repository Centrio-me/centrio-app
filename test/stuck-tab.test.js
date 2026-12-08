'use strict'
// node --test test/stuck-tab.test.js
const test = require('node:test')
const assert = require('node:assert/strict')
const { EventEmitter } = require('node:events')
const { watchedMessenger, noteLaunchVersion, stuckVerdict, watchFirstLoad, VERSION_KEY } = require('../main/services/stuck-tab')

const memoryStore = (initial = {}) => {
    const data = { ...initial }
    return { get: (k, d) => (k in data ? data[k] : d), set: (k, v) => { data[k] = v }, data }
}
const quietLog = () => { const lines = []; return { lines, info: (m) => lines.push(m), warn: (m) => lines.push(m) } }
const fakeContents = () => {
    const c = new EventEmitter()
    c.reloads = 0
    c.destroyed = false
    c.reload = () => { c.reloads += 1 }
    c.isDestroyed = () => c.destroyed
    return c
}

test('only WhatsApp and Telegram pages are watched', () => {
    assert.equal(watchedMessenger('https://web.whatsapp.com/'), 'WhatsApp')
    assert.equal(watchedMessenger('https://web.telegram.org/k/'), 'Telegram')
    assert.equal(watchedMessenger('https://web.max.ru/'), null)
    assert.equal(watchedMessenger('https://evil.example/web.whatsapp.com'), null)
    assert.equal(watchedMessenger(''), null)
})

test('the first launch of a version is told once and remembered', () => {
    const store = memoryStore({ [VERSION_KEY]: '3.16.0' })
    assert.deepEqual(noteLaunchVersion(store, '3.16.1'), { changed: true, previous: '3.16.0' })
    assert.equal(store.data[VERSION_KEY], '3.16.1')
    assert.deepEqual(noteLaunchVersion(store, '3.16.1'), { changed: false, previous: '3.16.1' })
})

test('a store that never kept a version counts as a new version', () => {
    assert.deepEqual(noteLaunchVersion(memoryStore(), '3.16.1'), { changed: true, previous: null })
})

test('a stuck tab is reloaded only on the first launch of a version, and only once', () => {
    const base = { firstLaunchOfVersion: true, settled: false, reloaded: false, destroyed: false }
    assert.equal(stuckVerdict(base), 'reload')
    assert.equal(stuckVerdict({ ...base, firstLaunchOfVersion: false }), 'leave')
    assert.equal(stuckVerdict({ ...base, settled: true }), 'leave')
    assert.equal(stuckVerdict({ ...base, reloaded: true }), 'leave')
    assert.equal(stuckVerdict({ ...base, destroyed: true }), 'leave')
})

const launch = (changed) => () => ({ changed, previous: '3.16.0', version: '3.16.1' })
const wait = (ms) => new Promise((r) => setTimeout(r, ms))

test('WhatsApp stuck on its loading screen after an update is reloaded once', async () => {
    const contents = fakeContents()
    const log = quietLog()
    const watch = watchFirstLoad(contents, { url: 'https://web.whatsapp.com/', launch: launch(true), log, stuckMs: 10 })
    contents.emit('did-start-loading')
    watch.onLoginState('unknown')
    await wait(30)
    assert.equal(contents.reloads, 1)
    contents.emit('did-start-loading')
    await wait(30)
    assert.equal(contents.reloads, 1, 'never a second time')
    watch.onLoginState('in')
    assert.match(log.lines.join('\n'), /reloading once[\s\S]*chats shown .* after the reload/)
})

test('a page that showed its chats or its QR code in time is left alone', async () => {
    for (const reading of ['in', 'out']) {
        const contents = fakeContents()
        const watch = watchFirstLoad(contents, { url: 'https://web.whatsapp.com/', launch: launch(true), log: quietLog(), stuckMs: 10 })
        contents.emit('did-start-loading')
        watch.onLoginState(reading)
        await wait(30)
        assert.equal(contents.reloads, 0)
    }
})

test('on an ordinary launch a stuck page is only written to the log', async () => {
    const contents = fakeContents()
    const log = quietLog()
    watchFirstLoad(contents, { url: 'https://web.telegram.org/k/', launch: launch(false), log, stuckMs: 10 })
    contents.emit('did-start-loading')
    await wait(30)
    assert.equal(contents.reloads, 0)
    assert.match(log.lines[0], /Telegram: .* left as it is/)
})

test('other messengers and closed tabs are never reloaded', async () => {
    const max = fakeContents()
    watchFirstLoad(max, { url: 'https://web.max.ru/', launch: launch(true), log: quietLog(), stuckMs: 10 })
    max.emit('did-start-loading')
    const closed = fakeContents()
    watchFirstLoad(closed, { url: 'https://web.whatsapp.com/', launch: launch(true), log: quietLog(), stuckMs: 10 })
    closed.emit('did-start-loading')
    closed.destroyed = true
    closed.emit('destroyed')
    await wait(30)
    assert.equal(max.reloads + closed.reloads, 0)
})
