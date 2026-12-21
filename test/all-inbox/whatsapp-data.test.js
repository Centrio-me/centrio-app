// «Все мессенджеры» 4.0: a WhatsApp chat is read from WhatsApp's own store by its id (data/whatsapp-data.js), with a
// small stand-in of the store.
const test = require('node:test')
const assert = require('node:assert/strict')
const vm = require('node:vm')
const { chatAdapterFor } = require('../../renderer/all-inbox/chat-adapters')
const { adapterFor } = require('../../renderer/all-inbox/adapters')

const wa = chatAdapterFor('whatsapp').data
const CHAT = '79990001122@c.us'
const GROUP = '120363000@g.us'

const wid = (s) => ({ _serialized: s, server: s.split('@')[1], user: s.split('@')[0] })
const msg = (n, extra = {}) => ({ id: { _serialized: `false_${CHAT}_M${n}`, id: `M${n}`, fromMe: false }, type: 'chat', body: `m${n}`, t: 1765180800 + n, ack: 0, ...extra })

function fakeWhatsApp(chats, { send = true } = {}) {
    const calls = { loadEarlier: 0, loadRecent: 0, sent: [], seen: [] }
    const contacts = { 'p1@c.us': { name: 'Олег' } }
    const C = {
        Chat: { get: (id) => chats[id] || null, getActive: () => null, getModelsArray: () => Object.values(chats) },
        Contact: { get: (id) => contacts[id && id._serialized || id] || null },
        Reactions: { get: () => null }
    }
    const modules = {
        WAWebCollections: C,
        WAWebChatLoadMessages: {
            loadEarlierMsgs: async ({ chat }) => { calls.loadEarlier++; const more = chat.older.splice(-20); chat.list.unshift(...more); if (!chat.older.length) chat.msgs.msgLoadState.noEarlierMsgs = true },
            loadRecentMsgs: async () => { calls.loadRecent++ }
        },
        WAWebUpdateUnreadChatAction: { sendSeen: async (o) => { calls.seen.push(o.chat.id._serialized) } }
    }
    if (send) modules.WAWebSendTextMsgChatAction = { sendTextMsgToChat: async (chat, text, opts) => { calls.sent.push({ chat: chat.id._serialized, text, quoted: opts.quotedMsg ? opts.quotedMsg.id.id : null }) } }
    const window = { require: (n) => { if (!(n in modules)) throw new Error('no ' + n); return modules[n] } }
    window.window = window
    const document = { querySelector: (sel) => (String(sel).includes('#pane-side') ? {} : null), querySelectorAll: () => [] }
    const ctx = vm.createContext({ ...window, window, document, Promise, Date, Math, String, Number, Array, Object, JSON, setTimeout, URL, Blob: class {}, fetch: async () => ({ ok: false }) })
    const run = async (code) => { const v = await vm.runInContext(code, ctx); return v === undefined ? v : JSON.parse(JSON.stringify(v)) }
    const list = () => run(adapterFor('https://web.whatsapp.com/').LIST)
    return { run, calls, modules, list, document, ctx }
}

function chatOf(id, list, older = [], extra = {}) {
    const chat = { id: wid(id), list, older, unreadCount: 0, ...extra }
    chat.msgs = { msgLoadState: { noEarlierMsgs: !older.length }, getModelsArray: () => chat.list, last: () => chat.list.at(-1), get length() { return chat.list.length } }
    return chat
}

test('WhatsApp: lost confirmation after handing over media cannot trigger a second upload', async () => {
    const w = fakeWhatsApp({ [CHAT]: chatOf(CHAT, []) })
    Object.assign(w.ctx, { File: class {}, atob: () => 'x' })
    let attempts = 0
    w.modules.WAWebMediaOpaqueData = { createFromData: () => ({}) }
    w.modules.WAWebPrepRawMedia = { prepRawMedia: () => ({
        waitForPrep() {}, sendToChat: async () => { attempts++; throw Error('lost acknowledgement') }
    }) }
    const code = wa.SEND_FILES(CHAT, [{ name: 'a.png', data: 'eA==', mime: 'image/png' }], 'test', false)
    assert.equal(await w.run(code), 'unsure')
    assert.equal(attempts, 1)
    w.modules.WAWebMediaOpaqueData.createFromData = () => { throw Error('preparation failed') }
    assert.equal(await w.run(code), 'failed')
    assert.equal(attempts, 1)
})

test('WhatsApp: a confirmed read clears the stale row and mentions only until the next message', async () => {
    const chat = chatOf(CHAT, [msg(1)], [], { t: 10, unreadCount: 1, unreadMentionCount: 1 })
    const w = fakeWhatsApp({ [CHAT]: chat })
    assert.equal((await w.list())[0].unread, 1)
    assert.equal(await w.run(wa.READ(CHAT)), true)
    const [row] = await w.list()
    assert.equal(row.unread, 0)
    assert.equal(row.mentions, 0)
    assert.equal(await w.run(wa.READ(CHAT)), false)
    chat.list.push(msg(2, { body: 'm1' }))
    assert.equal((await w.list())[0].unread, 1)
})

test('WhatsApp: a manual unread mark and synchronous legacy sendSeen are supported', async () => {
    const chat = chatOf(CHAT, [msg(1)], [], { t: 10, unreadCount: -1 })
    const w = fakeWhatsApp({ [CHAT]: chat })
    w.modules.WAWebUpdateUnreadChatAction.sendSeen = (value) => {
        if (value !== chat) throw Error('expected chat')
    }
    assert.equal((await w.list())[0].unread, 1)
    assert.equal(await w.run(wa.READ(CHAT)), true)
    assert.equal((await w.list())[0].unread, 0)
    chat.unreadCount = 0
    await w.list()
    chat.unreadCount = -1
    assert.equal((await w.list())[0].unread, 1)
})

test('WhatsApp: a failed read is retried and an old receipt cannot clear a new message', async () => {
    const chat = chatOf(CHAT, [msg(1)], [], { t: 10, unreadCount: 1 })
    const w = fakeWhatsApp({ [CHAT]: chat })
    const action = w.modules.WAWebUpdateUnreadChatAction
    action.sendSeen = async () => false
    assert.equal(await w.run(wa.READ(CHAT)), false)
    assert.equal((await w.list())[0].unread, 1)
    action.sendSeen = async () => { chat.list.push(msg(2)) }
    assert.equal(await w.run(wa.READ(CHAT)), true)
    assert.equal((await w.list())[0].unread, 1)
})

test('WhatsApp: a newer message between drawing and marking is not marked as read', async () => {
    const chat = chatOf(CHAT, [msg(1)], [], { t: 10, unreadCount: 1 })
    const w = fakeWhatsApp({ [CHAT]: chat })
    const { readTarget } = await w.run(wa.HISTORY(CHAT))
    chat.list.push(msg(2))
    assert.equal(await w.run(wa.READ(CHAT, 0, readTarget)), false)
    assert.equal(w.calls.seen.length, 0)
})

test('WhatsApp: overlapping polls share the pending read, a rejection leaves the badge intact', async () => {
    const chat = chatOf(CHAT, [msg(1)], [], { t: 10, unreadCount: 1 })
    const w = fakeWhatsApp({ [CHAT]: chat })
    let reject, requests = 0
    const pending = new Promise((resolve, fail) => { reject = fail })
    w.modules.WAWebUpdateUnreadChatAction.sendSeen = () => { requests++; return pending }
    const first = w.run(wa.READ(CHAT))
    assert.equal(await w.run(wa.READ(CHAT)), false)
    assert.equal(requests, 1)
    assert.equal((await w.list())[0].unread, 1)
    reject(new Error('offline'))
    assert.equal(await first, false)
    assert.equal((await w.list())[0].unread, 1)
})

for (const source of ['history', 'page']) {
    test(`WhatsApp ${source}: quotes show text, captions or attachment labels, never the thumbnail bytes`, async () => {
        const jpeg = '/9j/4AAQSkZJRgAB' + 'A'.repeat(160)
        const cases = [
            [{ type: 'image', body: jpeg, id: { fromMe: true } }, 'Фото'],
            [{ type: 'image', body: jpeg, caption: 'Снимок' }, 'Снимок'],
            [{ type: 'image', body: jpeg, caption: '  ' }, 'Фото'],
            [{ body: jpeg }, 'Фото'],
            [{ type: 'video', body: jpeg }, 'Видео'],
            [{ type: 'ptv', body: jpeg }, 'Видео'],
            [{ type: 'sticker', body: 'encoded' }, 'Стикер'],
            [{ type: 'document', body: jpeg, filename: 'plan.pdf' }, '📄 plan.pdf'],
            [{ type: 'ptt', body: 'encoded' }, 'Голосовое сообщение'],
            [{ type: 'chat', body: '/9j/ — это текст' }, '/9j/ — это текст'],
            [{ type: 'chat', body: 'я'.repeat(150) }, 'я'.repeat(140)],
            [{ body: 'Текст' }, 'Текст'],
            [null, '']
        ]
        const chat = chatOf(CHAT, cases.map(([quotedMsg], i) => msg(i + 1, { quotedMsg, quotedStanzaID: 'quoted' + i })))
        const w = fakeWhatsApp({ [CHAT]: chat })
        if (source === 'page') {
            w.modules.WAWebCollections.Chat.getActive = () => chat
            const rows = chat.list.map(m => ({ querySelector: sel => sel === '[data-id]' ? { getAttribute: () => m.id.id } : null }))
            const main = { querySelector: () => null, querySelectorAll: sel => sel === '[role=row]' ? rows : [] }
            w.document.querySelector = sel => sel.includes('#main') ? main : null
        }
        const { messages } = await w.run(source === 'history' ? wa.HISTORY(CHAT) : chatAdapterFor('whatsapp').CHAT)
        assert.deepEqual(messages.map(m => m.reply), cases.map(([, expected]) => expected))
        assert.equal(messages[0].replyTitle, 'Вы')
        assert.equal(messages[0].replyId, 'quoted0')
        assert.equal(messages[0].text, 'm1')
    })
}

test('a chat is read from the store by its id, not from the page', async () => {
    const chat = chatOf(CHAT, [msg(1), msg(2, { id: { _serialized: `true_${CHAT}_M2`, id: 'M2', fromMe: true }, ack: 3, body: '*жирный*' }), { id: { _serialized: 'e2e' }, type: 'e2e_notification', t: 1 }], [], { contact: { name: 'Аня' } })
    const w = fakeWhatsApp({ [CHAT]: chat })
    const r = await w.run(wa.HISTORY(CHAT))
    assert.equal(r.title, 'Аня')
    assert.deepEqual(r.messages.map((m) => m.text), ['m1', '*жирный*'])
    assert.equal(r.messages[1].out, true)
    assert.equal(r.messages[1].read, true)
    assert.equal(r.messages[1].fmt, 'wa')
    assert.equal(r.atStart, true)
})

test('a chat never opened is filled with WhatsApp\'s own loading of earlier messages', async () => {
    const older = Array.from({ length: 50 }, (_, i) => msg(i + 1))
    const chat = chatOf(CHAT, [msg(100)], older, { contact: { name: 'Аня' } })
    const w = fakeWhatsApp({ [CHAT]: chat })
    await w.run(wa.HISTORY(CHAT))
    await new Promise((r) => setTimeout(r, 20))
    assert.equal(w.calls.loadRecent, 1)
    assert.equal(w.calls.loadEarlier, 1)
    await new Promise((r) => setTimeout(r, 1600))
    const r = await w.run(wa.HISTORY(CHAT))
    assert.ok(r.messages.length > 20)
    assert.equal(r.atStart, false)
})

test('in a group the author is named and events are notes', async () => {
    const chat = chatOf(GROUP, [
        { id: { _serialized: 'g1', id: 'g1' }, type: 'gp2', subtype: 'add', author: 'p1@c.us', t: 5 },
        msg(2, { id: { _serialized: 'g2', id: 'g2', fromMe: false }, author: 'p1@c.us' })
    ], [], { isGroup: true, formattedTitle: 'Команда', groupMetadata: { size: 4 } })
    const w = fakeWhatsApp({ [GROUP]: chat })
    const r = await w.run(wa.HISTORY(GROUP))
    assert.equal(r.title, 'Команда')
    assert.equal(r.subtitle, '4 участн.')
    assert.equal(r.messages[0].kind, 'service')
    assert.match(r.messages[0].text, /^Олег добавил/)
    assert.equal(r.messages[1].author, 'Олег')
})

test('sending goes to the chat by its id, a reply as WhatsApp\'s quote', async () => {
    const chat = chatOf(CHAT, [msg(1)])
    const w = fakeWhatsApp({ [CHAT]: chat })
    assert.equal(await w.run(wa.SEND(CHAT, 'привет', { replyTo: `false_${CHAT}_M1` })), true)
    assert.deepEqual(w.calls.sent[0], { chat: CHAT, text: 'привет', quoted: 'M1' })
})

test('without WhatsApp\'s sending the window is told to type it instead', async () => {
    const w = fakeWhatsApp({ [CHAT]: chatOf(CHAT, [msg(1)]) }, { send: false })
    assert.equal(await w.run(wa.SEND(CHAT, 'привет')), 'missing')
})

test('reading is only sent when something is unread', async () => {
    const w = fakeWhatsApp({ [CHAT]: chatOf(CHAT, [msg(1)], [], { unreadCount: 2 }), b: chatOf('b@c.us', [msg(1)]) })
    assert.equal(await w.run(wa.READ(CHAT)), true)
    assert.equal(await w.run(wa.READ('b@c.us')), false)
    assert.deepEqual(w.calls.seen, [CHAT])
})

test('WhatsApp still starting (no chat list drawn) is not asked for its modules at all', async () => {
    let asked = 0
    const window = { require: () => { asked++; throw new Error('too early') } }
    window.window = window
    const document = { querySelector: () => null }
    const ctx = vm.createContext({ ...window, window, document, Promise, Date, Math, String, Number, Array, Object, JSON, setTimeout })
    assert.equal(await vm.runInContext(wa.HISTORY(CHAT), ctx), null)
    assert.equal(vm.runInContext(wa.TAB_CHAT, ctx), '')
    const { whatsappList } = require('../../renderer/all-inbox/whatsapp')
    const { AVATAR_HELPER } = require('../../renderer/all-inbox/adapters')
    document.querySelectorAll = () => []
    assert.deepEqual(JSON.parse(JSON.stringify(vm.runInContext(whatsappList({ AVATAR_HELPER }).LIST, ctx))), [])
    assert.equal(asked, 0)
})
