// «Все мессенджеры» 4.0: a WhatsApp chat is read from WhatsApp's own store by its id (data/whatsapp-data.js), with a
// small stand-in of the store.
const test = require('node:test')
const assert = require('node:assert/strict')
const vm = require('node:vm')
const { chatAdapterFor } = require('../../renderer/all-inbox/chat-adapters')

const wa = chatAdapterFor('whatsapp').data
const CHAT = '79990001122@c.us'
const GROUP = '120363000@g.us'

const wid = (s) => ({ _serialized: s, server: s.split('@')[1], user: s.split('@')[0] })
const msg = (n, extra = {}) => ({ id: { _serialized: `false_${CHAT}_M${n}`, id: `M${n}`, fromMe: false }, type: 'chat', body: `m${n}`, t: 1765180800 + n, ack: 0, ...extra })

function fakeWhatsApp(chats, { send = true } = {}) {
    const calls = { loadEarlier: 0, loadRecent: 0, sent: [], seen: [] }
    const contacts = { 'p1@c.us': { name: 'Олег' } }
    const C = {
        Chat: { get: (id) => chats[id] || null, getActive: () => null },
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
    const document = { querySelector: (sel) => (String(sel).includes('#pane-side') ? {} : null) }
    const ctx = vm.createContext({ ...window, window, document, Promise, Date, Math, String, Number, Array, Object, JSON, setTimeout, URL, Blob: class {}, fetch: async () => ({ ok: false }) })
    const run = async (code) => { const v = await vm.runInContext(code, ctx); return v === undefined ? v : JSON.parse(JSON.stringify(v)) }
    return { run, calls }
}

function chatOf(id, list, older = [], extra = {}) {
    const chat = { id: wid(id), list, older, unreadCount: 0, ...extra }
    chat.msgs = { msgLoadState: { noEarlierMsgs: !older.length }, getModelsArray: () => chat.list, get length() { return chat.list.length } }
    return chat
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
