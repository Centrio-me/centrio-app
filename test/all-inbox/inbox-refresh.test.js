'use strict'
const test = require('node:test')
const assert = require('node:assert/strict')
const vm = require('node:vm')
const { CURRENT } = require('../../renderer/all-inbox/tab-home')
const { adapterFor } = require('../../renderer/all-inbox/adapters')
const max = adapterFor('https://web.max.ru/')
const flush = () => new Promise(resolve => setImmediate(resolve))

function node() {
    const classes = new Set()
    const el = new EventTarget()
    Object.defineProperty(el, 'children', { get() { return this.childNodes } })
    return Object.assign(el, {
        childNodes: [], style: { setProperty() {} }, dataset: {},
        classList: {
            add: c => classes.add(c), remove: c => classes.delete(c), contains: c => classes.has(c),
            toggle: (c, on) => on ? classes.add(c) : classes.delete(c)
        },
        append(...items) {
            for (const item of items) {
                if (item.fragment) this.append(...item.childNodes)
                else {
                    if (typeof item === 'object') item.parentNode = this
                    this.childNodes.push(item)
                }
            }
        },
        remove() {
            if (global.document.activeElement === this) global.document.activeElement = global.document.body
            const siblings = this.parentNode.childNodes
            siblings.splice(siblings.indexOf(this), 1)
            this.parentNode = null
        },
        insertBefore(next, ref) {
            if (next.parentNode) next.remove()
            this.childNodes.splice(ref ? this.childNodes.indexOf(ref) : this.childNodes.length, 0, next)
            next.parentNode = this
        },
        focus() { global.document.activeElement = this },
        replaceChildren(...items) {
            if (this.childNodes.includes(global.document.activeElement)) global.document.activeElement = global.document.body
            this.childNodes = []
            this.append(...items)
        },
        replaceWith(next) {
            const siblings = this.parentNode.childNodes
            siblings.splice(siblings.indexOf(this), 1, next)
            next.parentNode = this.parentNode
        },
        setAttribute() {}, before() {}, prepend() {}, querySelector: () => null, querySelectorAll: () => []
    })
}

// Keep the panel, list refresh, navigation and adapter code real. Supply only
// the DOM surface they touch and the tab's asynchronous script results.
function fixture(t, execute, layout = {}) {
    let hooks, current
    const clicks = []
    const m = { id: 'm1', name: 'MAX', url: 'https://web.max.ru/' }
    const state = { activeMessengers: [m], activeTabId: 'm2', ...layout }
    const list = node(), panel = node(), tab = node(), switches = [], wakes = []
    tab.id = 'webview-m1'
    panel.querySelector = s => s === '.ai-list' ? list : null
    tab.executeJavaScript = async code => execute(code)
    tab.getURL = () => m.url
    tab.sendInputEvent = e => clicks.push(e.type)
    const elements = { allInboxBtn: node(), allInboxPanel: panel, contentArea: node(), 'webview-m1': tab }
    global.document = Object.assign(node(), {
        getElementById: id => elements[id], createElement: node, createDocumentFragment: () => Object.assign(node(), { fragment: true }),
        createTextNode: node, body: node()
    })
    global.window = new EventTarget()
    global.CSS = { escape: s => s }
    global.requestAnimationFrame = () => 1
    global.cancelAnimationFrame = () => {}
    t.mock.method(global, 'setTimeout', () => 1)
    t.mock.method(global, 'setInterval', () => 1)
    t.mock.method(global, 'clearInterval', () => {})
    t.mock.method(require('../../renderer/team-toast'), 'showTeamNotice', () => {})
    t.mock.method(require('../../renderer/all-inbox/panel-resize'), 'attachPanelResize', () => ({ placeEdge() {} }))
    t.mock.method(require('../../renderer/all-inbox/chat-controller'), 'createChatController', handlers => {
        hooks = handlers
        return {
            open(chat) { current = { ...chat } }, isOpen: () => !!current,
            close() { handlers.onHidden(current); current = null }
        }
    })
    const path = require.resolve('../../renderer/all-inbox/all-inbox')
    t.after(() => {
        delete global.document; delete global.window; delete global.CSS
        delete global.requestAnimationFrame; delete global.cancelAnimationFrame; delete require.cache[path]
    })
    const inbox = require(path).createAllInbox({ state, switchTab: id => { switches.push(id); state.activeTabId = id },
        wakeTab: id => { wakes.push(id); state.sleepingTabs.delete(id) } })
    inbox.setOpen(true)
    return { inbox, tab, clicks, list, hooks, selected: () => current, switches, wakes, state, elements }
}

test('a WhatsApp notification arriving before the local chat list gets one fresh lookup', async t => {
    let reads = 0
    const f = fixture(t, () => ++reads === 2 ? [{ key: '123@lid', title: 'Chat' }] : [])
    await flush()
    reads = 0
    f.tab.getURL = () => 'https://web.whatsapp.com/'
    const tick = []
    global.setTimeout.mock.mockImplementation((fn, ms) => { if (ms > 0 && ms < 1000) tick.push(fn); return 1 })
    const opening = f.inbox.openNotification({ messengerId: 'm1', peer: '123@lid' })
    await flush()
    assert.equal(f.selected(), undefined)
    assert.equal(tick.length, 1)
    tick[0]()
    await opening
    assert.equal(f.selected().key, '123@lid')
    assert.equal(reads, 2)
    assert.deepEqual(f.clicks, [])
})

test('a WhatsApp notification cannot reopen the panel after the person cancels the lookup', async t => {
    let reads = 0
    const f = fixture(t, code => { if (code.includes('__waStore')) reads++; return [] })
    await flush()
    reads = 0
    f.tab.getURL = () => 'https://web.whatsapp.com/'
    const tick = []
    global.setTimeout.mock.mockImplementation((fn, ms) => { if (ms > 0 && ms < 1000) tick.push(fn); return 1 })
    const opening = f.inbox.openNotification({ messengerId: 'm1', peer: '123@lid' })
    await flush()
    assert.equal(tick.length, 1)
    f.inbox.setOpen(false)
    tick[0]()
    await opening
    assert.equal(reads, 1)
    assert.ok(!f.selected())
})

test('a late empty list cannot put a closed tab back into warm layout', async t => {
    let finish
    const late = new Promise(resolve => { finish = resolve })
    const f = fixture(t, () => late)
    f.inbox.setOpen(false)
    finish([])
    await flush()
    assert.equal(f.tab.classList.contains('inbox-warm'), false)
    assert.equal(f.list.childNodes.length, 0)
})

test('MAX in a secondary split pane keeps the folder selected by the user', async t => {
    let clicks = 0
    const folder = { className: 'button', click: () => clicks++ }
    const ctx = { window: { __ciMx: { ws: {} } }, document: {
        querySelector: s => s.includes('foldersViewport') ? folder : null, querySelectorAll: () => []
    } }
    fixture(t, code => vm.runInNewContext(code, ctx), { splitMode: true, splitTabId: 'm1', splitLayout: '2col' })
    await flush()
    assert.equal(clicks, 0)
})

test('closing the panel stops an in-progress background scan of a virtual MAX list', async t => {
    const timers = []
    const box = { scrollTop: 0, scrollHeight: 5000, clientHeight: 300 }
    const ctx = { window: { __ciMx: { ws: {} } }, setTimeout: fn => timers.push(fn), document: {
        querySelector: s => s.includes('button.cell') ? { closest: () => box } : null,
        querySelectorAll: () => []
    } }
    const f = fixture(t, code => vm.runInNewContext(code, ctx))
    await flush()
    assert.ok(box.scrollTop > 0)
    f.inbox.setOpen(false)
    const stopped = box.scrollTop
    for (const tick of timers.splice(0)) tick()
    assert.equal(box.scrollTop, stopped)
})

test('a partial MAX scan that started below the top keeps chats above it', () => {
    const timers = []
    const box = { scrollTop: 700, scrollHeight: 1000, clientHeight: 300 }
    const cell = { closest: () => box }
    const ctx = { window: { __ciMx: { ws: {} }, __ciMaxChats: { A: { at: 1, row: { title: 'A' } } } },
        setTimeout: fn => timers.push(fn), document: {
            querySelector: s => s.includes('button.cell') ? cell : null, querySelectorAll: () => []
        } }
    vm.runInNewContext(max.listScript({ sweep: true }), ctx)
    while (timers.length) timers.shift()()
    const rows = vm.runInNewContext(max.listScript({ sweep: false }), ctx)
    assert.equal(rows[0]?.title, 'A')
})

test('a canceled MAX lookup stops scrolling while the next data chat opens', async t => {
    const timers = []
    const box = { scrollTop: 500, clientHeight: 300 }
    const cell = { getBoundingClientRect: () => ({ top: 0, left: 0, right: 100, height: 40, width: 100 }) }
    const ctx = { window: {}, innerWidth: 800, setTimeout: fn => timers.push(fn), document: {
        querySelector: s => s.includes('button.cell') ? cell : box, querySelectorAll: () => []
    } }
    const f = fixture(t, code => {
        if (code === CURRENT.max) return '/1'
        if (code === max.locate('A') || code === max.STOP_LOCATE) return vm.runInNewContext(code, ctx)
        return [{ key: 'A', title: 'A' }, { key: 'B', title: 'B' }]
    })
    await flush()
    await f.inbox.openNotification({ messengerId: 'm1', title: 'A' })
    const locating = f.hooks.onReopen(f.selected(), 1)
    await flush()
    assert.equal(box.scrollTop, 0)
    await f.inbox.openNotification({ messengerId: 'm1', title: 'B' })
    const stopped = box.scrollTop
    for (const tick of timers.splice(0)) tick()
    assert.equal(box.scrollTop, stopped)
    await locating
})

test('a late locate result cannot click a chat after a second notification selected another one', async t => {
    const rows = [{ key: 'A', title: 'A' }, { key: 'B', title: 'B' }]
    let finish
    const late = new Promise(resolve => { finish = resolve })
    const f = fixture(t, code => code === CURRENT.max ? '/1' : code === max.locate('A') ? late : rows)
    await flush()
    await f.inbox.openNotification({ messengerId: 'm1', title: 'A' })
    const locating = f.hooks.onReopen(f.selected(), 1)
    await flush()
    await f.inbox.openNotification({ messengerId: 'm1', title: 'B' })
    assert.equal(f.selected().title, 'B')
    finish({ x: 25, y: 40 })
    await locating
    assert.deepEqual(f.clicks, [])
})

test('reading a chat by id does not restore over a manual selection in the underlying tab', async t => {
    let ref = '/1', restored = false
    const f = fixture(t, code => {
        if (code === CURRENT.max) return ref
        if (code === max.navigate('/1')) restored = true
        return [{ key: 'A', title: 'A' }]
    })
    await flush()
    await f.inbox.openNotification({ messengerId: 'm1', title: 'A' })
    assert.equal(f.selected().title, 'A')
    ref = '/2'
    f.inbox.setOpen(false)
    await flush()
    assert.equal(restored, false)
})

test('a keyboard-selected row stays focused when a different chat updates', async t => {
    let unread = 0
    const f = fixture(t, () => [{ key: 'A', title: 'A' }, { key: 'B', title: 'B', unread }])
    await flush()
    const [selected, other] = f.list.children
    assert.equal(selected.title, 'A')
    global.document.activeElement = selected
    unread = 2
    await f.inbox.refresh()
    assert.notEqual(f.list.children[1], other)
    assert.equal(global.document.activeElement, selected)
})

test('a chat moving to the top leaves the row being read mounted and focused', async t => {
    let rows = ['A', 'B', 'C'].map(title => ({ key: title, title }))
    const f = fixture(t, () => rows)
    await flush()
    const [a, b, c] = f.list.children
    b.focus()
    const removed = t.mock.method(b, 'remove')
    const reset = t.mock.method(f.list, 'replaceChildren')
    rows = [rows[2], rows[0], rows[1]]
    await f.inbox.refresh()
    assert.deepEqual(f.list.children.map(el => el.title), ['C', 'A', 'B'])
    assert.equal(f.list.children[0], c)
    assert.equal(f.list.children[1], a)
    assert.equal(global.document.activeElement, b)
    assert.equal(removed.mock.callCount(), 0)
    assert.equal(reset.mock.callCount(), 0)
})

test('scrolling to the end of a complete list never preloads future pages', async t => {
    let count = 10
    const f = fixture(t, () => Array.from({ length: count }, (_, i) => ({ key: String(i), title: 'Row ' + i })))
    await flush()
    Object.assign(f.list, { scrollTop: 100, scrollHeight: 500, clientHeight: 400 })
    for (let i = 0; i < 10; i++) f.list.dispatchEvent(new Event('scroll'))
    count = 400
    await f.inbox.refresh()
    assert.equal(f.list.children.length, 120)
    f.list.dispatchEvent(new Event('scroll'))
    assert.equal(f.list.children.length, 240)
})

test('leaving an unchanged list keeps keyboard focus', async t => {
    const f = fixture(t, () => [{ key: 'A', title: 'A' }])
    await flush()
    const [selected] = f.list.children
    assert.equal(selected.title, 'A')
    global.document.activeElement = selected
    f.list.dispatchEvent(new Event('pointermove'))
    f.list.dispatchEvent(new Event('pointerleave'))
    assert.equal(global.document.activeElement, selected)
})

test('clicking the same row twice does not reset the conversation', async t => {
    const f = fixture(t, () => [{ key: 'A', title: 'A' }])
    await flush()
    const [selected] = f.list.children
    selected.dispatchEvent(new Event('click'))
    const first = f.selected()
    assert.equal(first.title, 'A')
    selected.dispatchEvent(new Event('click'))
    assert.ok(f.selected() === first)
})

for (const domain of ['web.max.ru', 'web.telegram.org', 'web.whatsapp.com']) {
    test(domain + ' conversations do not switch the underlying tab, explicit open still does', async t => {
        const f = fixture(t, () => [{ key: '123', title: 'A' }, { key: '456', title: 'B' }])
        f.tab.getURL = () => 'https://' + domain + '/'
        await flush()
        for (const row of f.list.children) row.dispatchEvent(new Event('click'))
        assert.equal(f.selected()?.title, 'B')
        assert.deepEqual(f.switches, [])
        assert.equal(f.state.activeTabId, 'm2')
        assert.ok(f.tab.classList.contains('inbox-chat-host'))
        f.hooks.onOpenTab(f.selected())
        assert.deepEqual(f.switches, ['m1'])
    })
}

test('a sleeping messenger wakes once in the background without displacing a pane', async t => {
    const f = fixture(t, () => [{ key: 'A', title: 'A' }], { sleepingTabs: new Set(), splitMode: true })
    await flush()
    f.state.sleepingTabs.add('m1')
    f.list.children[0].dispatchEvent(new Event('click'))
    assert.deepEqual(f.wakes, ['m1'])
    assert.deepEqual(f.switches, [])
    assert.equal(f.selected()?.title, 'A')
})

test('a stalled account cannot block refreshes in a different account', async t => {
    let rows = [{ key: 'A', title: 'A' }]
    const f = fixture(t, () => rows)
    await flush()
    let finish, slowReads = 0
    const slow = new Promise(resolve => { finish = resolve })
    f.elements['webview-m2'] = Object.assign(node(), {
        getURL: f.tab.getURL, executeJavaScript: async () => { slowReads++; return slow }
    })
    f.state.activeMessengers.push({ id: 'm2', name: 'Work', url: f.tab.getURL() })
    const first = f.inbox.refresh()
    await flush()
    rows = [{ key: 'B', title: 'B' }]
    await f.inbox.refresh('m1')
    assert.equal(f.list.children[0].title, 'B')
    assert.equal(slowReads, 1)
    finish([{ key: 'Other', title: 'Other' }])
    await first
    assert.deepEqual(f.list.children.map(c => c.dataset.id).sort(), ['m1::B', 'm2::Other'])
})

test('one tab coalesces many read receipts into one follow-up during a slow refresh', async t => {
    let reads = 0, finish
    const slow = new Promise(resolve => { finish = resolve })
    const f = fixture(t, () => ++reads === 2 ? slow : [{ key: 'A', title: 'A', unread: reads === 1 ? 1 : 0 }])
    await flush()
    const first = f.inbox.refresh()
    for (let i = 0; i < 10; i++) f.hooks.onRead('m1')
    assert.equal(reads, 2)
    finish([{ key: 'A', title: 'A', unread: 1 }])
    await first
    await flush()
    assert.equal(reads, 3)
})

test('a late answer cannot resurrect a removed personal account in TEAM strict mode', async t => {
    let finish
    const late = new Promise(resolve => { finish = resolve })
    const f = fixture(t, () => late)
    f.state.orgStrict = true
    finish([{ key: 'Private', title: 'Private' }])
    await flush()
    assert.equal(f.list.children.some(row => row.title === 'Private'), false)
})

test('a transient empty list keeps the last snapshot without relaying out its webview', async t => {
    let rows = [{ key: 'X', title: 'X' }]
    const f = fixture(t, () => rows)
    await flush()
    rows = []
    await f.inbox.refresh()
    assert.equal(f.list.children[0].title, 'X')
    assert.equal(f.tab.classList.contains('inbox-warm'), false)
})

test('a muted account can get a new message while its badge stays unchanged', async t => {
    let reads = 0
    const f = fixture(t, code => {
        if (code === max.STOP_SWEEP) return
        reads++
        return [{ key: 'X', title: 'X' }]
    })
    await flush()
    const emit = id => global.document.dispatchEvent(Object.assign(new Event('inbox-message'), { detail: { messengerId: id } }))
    emit('unknown')
    for (let i = 0; i < 100; i++) emit('m1')
    await flush()
    assert.equal(reads, 2)
    f.inbox.setOpen(false)
    emit('m1')
    await flush()
    assert.equal(reads, 2)
})

test('network recovery replaces an outstanding list request, never the active tab', async t => {
    let finish, n = 0
    const f = fixture(t, () => {
        n++
        return n === 1 ? new Promise(resolve => { finish = resolve }) : [{ key: 'Y', title: 'Current' }]
    })
    await flush()
    global.window.dispatchEvent(new Event('offline'))
    global.window.dispatchEvent(new Event('online'))
    await flush()
    finish([{ key: 'X', title: 'Old' }])
    await flush()
    assert.equal(f.list.children[0]?.dataset.id, 'm1::Y')
    assert.deepEqual(f.switches, [])
    f.inbox.setOpen(false)
})

test('the live unread signal only refreshes the changing account, and stops on close', async t => {
    let reads = 0
    const f = fixture(t, () => { reads++; return [{ key: 'X', title: 'X' }] }, { unreadCounts: { m1: 0 } })
    await flush()
    const changed = () => global.document.dispatchEvent(Object.assign(new Event('unread-count-changed'), { detail: { messengerId: 'm1' } }))
    changed()
    f.state.unreadCounts.m1 = 1
    changed()
    changed()
    await flush()
    assert.equal(reads, 2)
    f.inbox.setOpen(false)
    const afterClose = reads
    f.state.unreadCounts.m1 = 2
    changed()
    await flush()
    assert.equal(reads, afterClose)
})

test('sign-out removes held rows and an in-flight reply cannot restore them', async t => {
    let rows = [{ key: 'X', title: 'X' }], finish
    const f = fixture(t, () => rows, { loginStates: { m1: 'in' } })
    await flush()
    f.list.children[0].dispatchEvent(new Event('click'))
    f.list.dispatchEvent(new Event('pointermove'))
    rows = new Promise(resolve => { finish = resolve })
    const pending = f.inbox.refresh()
    f.state.loginStates.m1 = 'out'
    global.document.dispatchEvent(Object.assign(new Event('login-state-changed'), { detail: { messengerId: 'm1', state: 'out' } }))
    finish([{ key: 'X', title: 'X' }])
    await pending
    assert.ok(!f.selected())
    assert.equal(f.list.children.some(row => row.title === 'X'), false)
})
