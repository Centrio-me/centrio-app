'use strict'
const test = require('node:test')
const assert = require('node:assert/strict')
const chatView = require('../../renderer/all-inbox/chat-view')

// Keep the real controller, adapters and timeline. Drive the interval by hand and
// capture what would be drawn without opening an Electron window or a live tab.
function fixture(t, service, read, onReopen) {
    let actions, poll
    const drawn = []
    const view = {
        showReactions: () => true,
        show() {}, hide() {}, setOpening() {}, setMismatch() {}, setCanWrite() {}, setSubtitle() {},
        isReading: () => false, isAtBottom: () => false,
        update: rows => drawn.push(rows.filter(r => r.type === 'msg').map(r => r.id))
    }
    t.mock.method(chatView, 'createChatView', handlers => { actions = handlers; return view })
    t.mock.method(global, 'setTimeout', () => 1)
    t.mock.method(global, 'setInterval', fn => { poll = fn; return 1 })
    t.mock.method(global, 'clearInterval', () => {})
    global.window = {}
    global.document = { addEventListener() {} }
    const path = require.resolve('../../renderer/all-inbox/chat-controller')
    t.after(() => { delete global.window; delete global.document; delete require.cache[path] })
    const { createChatController } = require(path)
    let tab = { executeJavaScript: async code => read(code) }
    const state = { activeTabId: 'm1' }
    const controller = createChatController({
        host: {}, state, webviewOf: () => tab, onReopen
    })
    controller.open({ id: 'm1::42', key: '42', title: 'Group', messengerId: 'm1' }, service)
    return { actions, poll, drawn, view, controller, state, replaceTab: extra => { tab = { ...tab, ...extra } } }
}

const history = id => ({ messages: [{ id, text: id, time: '10:00' }], title: 'Group', atEnd: true })

test('after reconnection fresh history wins over a stalled answer from the same webview', async t => {
    let finish, count = 0
    const f = fixture(t, 'telegram', code => {
        if (!code.includes('__ciSentImages')) return null
        if (++count === 2) return new Promise(resolve => { finish = resolve })
        return history(String(count))
    })
    await f.poll()
    const late = f.poll()
    await f.controller.recover('other')
    assert.equal(count, 2)
    await f.controller.recover('m1')
    finish(history('stale'))
    await late
    assert.deepEqual(f.drawn, [['1'], ['3']])
})

test('empty startup snapshots after changing a VPN keep the conversation intact', async t => {
    const queue = [history('first'), { messages: [] }, { messages: [] }, history('next')]
    const f = fixture(t, 'telegram', code => code.includes('__ciSentImages') ? queue.shift() : null)
    await f.poll()
    await f.controller.recover()
    await f.poll()
    await f.poll()
    assert.deepEqual(f.drawn, [['first'], ['next']])
})

test('an incompatible history record cannot wipe a good conversation or break the next update', async t => {
    const queue = [history('first'), { messages: [null] }, { messages: [{ wrong: 1 }] }, history('next')]
    const f = fixture(t, 'telegram', code => code.includes('__ciSentImages') ? queue.shift() : null)
    for (let i = 0; i < 4; i++) await f.poll()
    assert.deepEqual(f.drawn, [['first'], ['next']])
})

test('a late read receipt must not confirm a different chat or start redundant read requests', async t => {
    let finish, calls = 0, confirmed = 0
    const f = fixture(t, 'telegram', code => {
        if (code.includes('__ciSentImages')) return { ...history('7'), readTarget: 7 }
        calls++
        return new Promise(resolve => { finish = resolve })
    })
    f.view.isReading = () => true
    f.view.confirmRead = () => { confirmed++ }
    global.document.hasFocus = () => false
    const now = Date.now()
    t.mock.method(Date, 'now', () => now)
    await f.poll()
    Date.now.mock.mockImplementation(() => now + 5000)
    await f.poll()
    assert.equal(calls, 1)
    f.controller.open({ id: 'm1::43', key: '43', title: 'next', messengerId: 'm1' }, 'telegram')
    finish(true)
    await flushTasks()
    assert.equal(confirmed, 0)
})

test('data reads stay on their selected account while the primary webview keeps its own tab', async t => {
    const f = fixture(t, 'max', () => history('A'))
    f.state.activeTabId = 'm2'
    await f.poll()
    assert.deepEqual(f.drawn, [['A']])
    assert.ok(f.controller.isOpen())
})

for (const service of ['telegram', 'whatsapp', 'max']) {
    test(service + ' keeps the last good history through a temporary empty response and loading state', async t => {
        const reads = [history('a'), { messages: [], atEnd: true }, { messages: [], picturesLoading: true }, history('b')]
        const f = fixture(t, service, () => reads.shift())
        for (let i = 0; i < 4; i++) await f.poll()
        assert.deepEqual(f.drawn, [['a'], ['b']])
    })
}

test('empty history is accepted after confirmation, so a deleted last message does disappear', async t => {
    const reads = [history('a'), { messages: [], atStart: true, atEnd: true }, { messages: [], atStart: true, atEnd: true }]
    const f = fixture(t, 'max', () => reads.shift())
    await f.poll()
    await f.poll()
    assert.deepEqual(f.drawn, [['a']])
    await f.poll()
    assert.deepEqual(f.drawn, [['a'], []])
})

test('webview starting up can throw synchronously without breaking the following read', async t => {
    const f = fixture(t, 'max', () => history('ok'))
    f.replaceTab({ executeJavaScript() { throw new Error('not attached') } })
    await f.poll()
    f.replaceTab({ executeJavaScript: async () => history('ok') })
    await f.poll()
    assert.deepEqual(f.drawn, [['ok']])
})

test('a late read before a manual reload cannot replace the loading view', async t => {
    let finish
    const old = new Promise(resolve => { finish = resolve })
    const reads = [old, history('new')]
    const f = fixture(t, 'telegram', () => reads.shift())
    const pending = f.poll()
    f.actions.onReloadTab()
    finish(history('old'))
    await pending
    await f.poll()
    assert.deepEqual(f.drawn, [['new']])
})

test('a late delete cannot be addressed to the next chat when the same message id exists there', async t => {
    let requests = 0
    const f = fixture(t, 'max', () => { requests++; return true })
    const deletion = f.actions.onDelete({ id: '9' }, false)
    f.controller.open({ id: 'm1::99', key: '99', messengerId: 'm1' }, 'max')
    await flushTasks()
    assert.equal(requests, 0)
    assert.equal(await deletion, false)
})

const flushTasks = () => new Promise(resolve => setImmediate(resolve))

test('transcription requests share one call per message and ignore late answers in another conversation', async t => {
    const requests = []
    const f = fixture(t, 'telegram', () => new Promise(resolve => requests.push(resolve)))
    const a = f.actions.onTranscribe('9')
    const b = f.actions.onTranscribe('9')
    assert.equal(requests.length, 1)
    f.controller.open({ id: 'm1::43', key: '43', title: 'second', messengerId: 'm1' }, 'telegram')
    const c = f.actions.onTranscribe('9')
    assert.equal(requests.length, 2)
    requests[0]('Старое сообщение')
    requests[1]('Новое сообщение')
    assert.deepEqual(await Promise.all([a, b, c]), [null, null, 'Новое сообщение'])
})

for (const kind of ['picture', 'video']) {
    test(kind + ' shares an outstanding download in the same chat and ignores a late answer after navigation', async t => {
        const requests = []
        const f = fixture(t, 'max', () => new Promise(resolve => requests.push(resolve)))
        const get = () => kind === 'picture' ? f.actions.onPicture('p9') : f.actions.onMedia('9', 'v7')
        const a = get(), b = get()
        assert.equal(requests.length, 1)
        f.controller.open({ id: 'm1::43', key: '43', title: 'second', messengerId: 'm1' }, 'max')
        const c = get()
        assert.equal(requests.length, 2)
        for (const resolve of requests) resolve(kind === 'picture' ? 'data:image/png;base64,QQ==' : { data: 'data:video/mp4;base64,QQ==' })
        assert.ok(!await a)
        assert.ok(!await b)
        assert.ok(await c)
        const retry = get()
        assert.equal(requests.length, 3)
        requests[2](null)
        assert.ok(!await retry)
    })
}

for (const service of ['telegram', 'whatsapp', 'max']) {
    test(service + ' sends text only once when delivery confirmation is lost', async t => {
        let sends = 0
        const f = fixture(t, service, code => {
            if (code.includes('__ciSentImages')) return history('ready')
            if (/sendTextMsgToChat|sendText\(o\)|__mxAsk\(64,/.test(code)) { sends++; return null }
            return false
        })
        global.setTimeout.mock.mockImplementation((fn, ms) => { if (ms < 1000) queueMicrotask(fn); return 1 })
        await f.poll()
        const answer = await f.actions.onSend('only once')
        assert.equal(sends, 1)
        assert.equal(answer, 'unsure')
    })
}

test('a replaced webview can answer immediately while its predecessor has not settled', async t => {
    let finish
    const old = new Promise(resolve => { finish = resolve })
    const f = fixture(t, 'max', () => old)
    const waiting = f.poll()
    f.replaceTab({ executeJavaScript: async () => history('fresh') })
    await f.poll()
    assert.deepEqual(f.drawn, [['fresh']])
    finish(history('late'))
    await waiting
    assert.deepEqual(f.drawn, [['fresh']])
})

test('a burst of notifications during a history read queues just one refresh for the active account', async t => {
    let finish, reads = 0
    const old = new Promise(resolve => { finish = resolve })
    const f = fixture(t, 'max', () => ++reads === 1 ? old : history('new'))
    const waiting = f.poll()
    for (let i = 0; i < 50; i++) f.controller.refresh?.('m1')
    assert.equal(reads, 1)
    finish(history('old'))
    await waiting
    await flushTasks()
    f.controller.refresh?.('m2')
    await flushTasks()
    assert.equal(reads, 2)
    assert.deepEqual(f.drawn.at(-1), ['new'])
})

test('a queued refresh never restarts a closed conversation', async t => {
    let finish, reads = 0
    const old = new Promise(resolve => { finish = resolve })
    const f = fixture(t, 'max', () => { reads++; return old })
    const waiting = f.poll()
    f.controller.refresh?.('m1')
    f.controller.close()
    finish(history('old'))
    await waiting
    await flushTasks()
    assert.equal(reads, 1)
    assert.deepEqual(f.drawn, [])
})

test('a send interrupted by changing chats never appears in the next conversation', async t => {
    const f = fixture(t, 'max', () => true)
    const sending = f.actions.onSend('only for the first chat')
    f.controller.open({ id: 'm1::99', key: '99', messengerId: 'm1' }, 'max')
    await flushTasks()
    assert.deepEqual(f.drawn, [])
    assert.equal(await sending, false)
})

test('a Telegram topic cannot inherit the previous topic’s composer and selected reply', async t => {
    const f = fixture(t, 'telegram', () => history('X'))
    const opened = []
    f.view.show = (chat, service, thread) => opened.push([chat.id, service, thread])
    await f.actions.onTopic(27)
    assert.deepEqual(opened, [['m1::42', 'telegram', 27]])
})

test('Telegram starts reading a selected topic immediately and drops the late previous topic', async t => {
    let finish
    const old = new Promise(resolve => { finish = resolve })
    const reads = [old, history('new')]
    const f = fixture(t, 'telegram', () => reads.shift())
    const pending = f.poll()
    await f.actions.onTopic(2)
    await new Promise(resolve => setImmediate(resolve))
    assert.deepEqual(f.drawn, [['new']])
    finish(history('old'))
    await pending
    assert.deepEqual(f.drawn, [['new']])
})

test('the down arrow in a Telegram data chat leaves the tab’s own scroll position alone', async t => {
    let writes = 0
    const f = fixture(t, 'telegram', () => { writes++; return null })
    f.actions.onNewest()
    assert.equal(writes, 0)
})

test('MAX does not start a second navigation while the first is still locating the row', async t => {
    let now = 100000, attempts = 0, finish
    t.mock.method(Date, 'now', () => now)
    const first = new Promise(resolve => { finish = resolve })
    const reads = [{ fallback: true }, { messages: [], title: 'Another' }]
    const f = fixture(t, 'max', () => reads.shift(), () => { attempts++; return first })
    const pending = f.poll()
    await new Promise(resolve => setImmediate(resolve))
    now += 4500
    const second = f.poll()
    await new Promise(resolve => setImmediate(resolve))
    finish(true)
    await Promise.all([pending, second])
    assert.equal(attempts, 1)
})

test('MAX keeps a confirmed conversation when a later list lookup temporarily misses it', async t => {
    const reads = [history('first'), { fallback: true }, history('next')]
    const opened = []
    const f = fixture(t, 'max', () => reads.shift(), chat => opened.push(chat.id))
    await f.poll()
    await f.poll()
    await f.poll()
    assert.deepEqual(opened, [])
    assert.deepEqual(f.drawn, [['first'], ['next']])
})

for (const service of ['max', 'instagram']) {
    test(`${service} ignores a late read from a replaced webview`, async t => {
        let finish
        const late = new Promise(resolve => { finish = resolve })
        const opened = []
        const f = fixture(t, service, () => late, chat => opened.push(chat.id))
        const pending = f.poll()
        f.replaceTab()
        finish(service === 'max' ? { fallback: true } : history('old'))
        await pending
        assert.deepEqual(opened, [])
        assert.deepEqual(f.drawn, [])
    })
}

test('MAX forward navigation highlights the exact post and restores the original split conversation', async t => {
    const post = '115623648203093036'
    const reads = [history('9'), { peer: '-660', mid: post, title: 'Канал', time: 1765180800700 }, history(post), history('9')]
    const f = fixture(t, 'max', () => reads.shift())
    const restored = [], shown = [], highlighted = []
    f.state.activeMessengers = [{ id: 'm1' }]
    Object.assign(f.view, {
        locating() {}, flash: assert.fail, capturePosition: () => ({ top: 345 }),
        show: (chat, service) => shown.push([chat.key, service]),
        restorePosition: s => restored.push(s.top), revealPost: id => highlighted.push(id)
    })
    await f.poll()
    await f.actions.onLink(null, '9')
    assert.deepEqual(highlighted, [post])
    assert.equal(f.actions.onBack(), true)
    assert.deepEqual(restored, [345])
    assert.deepEqual(shown, [['-660', 'max'], ['42', 'max']])
})
