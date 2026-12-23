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
    const ctx = vm.createContext({ ...window, window, document, Promise, Date, Math, String, Number, Array, Object, JSON, setTimeout, clearTimeout, URL, Blob: class {}, fetch: async () => ({ ok: false }) })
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

test('WhatsApp: only a confirmed, identical unread snapshot survives a new page in this account', async () => {
    const disk = new Map()
    function restart(me, n = 1) {
        const chat = chatOf(CHAT, [msg(n, { body: 'private text' })], [], { t: 10, unreadCount: 1 })
        const w = fakeWhatsApp({ [CHAT]: chat })
        w.ctx.window.localStorage = { getItem: k => disk.get(k), setItem: (k, v) => disk.set(k, v) }
        w.modules.WAWebUserPrefsMeUser = { getMaybeMePnUser: () => wid(me) }
        return { w, chat }
    }
    const me = '11111@c.us'
    const first = restart(me)
    assert.equal(await first.w.run(wa.READ(CHAT)), true)
    const again = restart(me)
    assert.equal((await again.w.list())[0].unread, 0)
    assert.equal((await again.w.run(wa.HISTORY(CHAT))).readTarget, null)
    assert.equal((await restart('22222@c.us').w.list())[0].unread, 1)
    assert.doesNotMatch(JSON.stringify([...disk]), /private text|79990001122|11111@/)
    const newer = restart(me, 2)
    assert.equal((await newer.w.list())[0].unread, 1)
    newer.w.modules.WAWebUpdateUnreadChatAction.sendSeen = async () => false
    assert.equal(await newer.w.run(wa.READ(CHAT)), false)
    assert.equal((await restart(me, 2).w.list())[0].unread, 1)
})

test('WhatsApp: WhatsApp clearing the badge cancels the receipt even for the same last message', async () => {
    const disk = new Map()
    const chat = chatOf(CHAT, [msg(1)], [], { t: 10, unreadCount: 1 })
    const w = fakeWhatsApp({ [CHAT]: chat })
    w.ctx.window.localStorage = { getItem: k => disk.get(k), setItem: (k, v) => disk.set(k, v) }
    w.modules.WAWebUserPrefsMeUser = { getMaybeMePnUser: () => wid('11111@c.us') }
    await w.run(wa.READ(CHAT))
    chat.unreadCount = 0
    await w.list()
    chat.unreadCount = 1
    assert.equal((await w.list())[0].unread, 1)
})

test('WhatsApp: polling does not re-read every unread preview and writes a batch of cleared badges only once', async () => {
    const chats = {}
    let lookups = 0, writes = 0
    for (let i = 1; i <= 20; i++) {
        const key = (10000 + i) + '@c.us'
        const chat = chats[key] = chatOf(key, [msg(i)], [], { t: i, unreadCount: 1 })
        chat.msgs.last = () => { lookups++; return chat.list.at(-1) }
    }
    const w = fakeWhatsApp(chats)
    w.ctx.window.localStorage = { getItem: () => null, setItem: () => { writes++ } }
    w.modules.WAWebUserPrefsMeUser = { getMaybeMePnUser: () => wid('11111@c.us') }
    assert.equal((await w.list()).length, 20)
    assert.equal(lookups, 20)
    for (const key of Object.keys(chats).slice(0, 3)) {
        assert.equal(await w.run(wa.READ(key)), true)
        chats[key].unreadCount = 0
    }
    writes = 0
    await w.list()
    assert.equal(writes, 1)
    await w.list()
    assert.equal(writes, 1)
})

test('WhatsApp: twelve acknowledged messages plus a new one are one unread in the list and at open', async () => {
    const disk = new Map()
    const start = () => {
        const chat = chatOf(CHAT, Array.from({ length: 12 }, (_, i) => msg(i + 1)), [], { t: 10, unreadCount: 12 })
        const w = fakeWhatsApp({ [CHAT]: chat })
        w.ctx.window.localStorage = { getItem: k => disk.get(k), setItem: (k, v) => disk.set(k, v) }
        w.modules.WAWebUserPrefsMeUser = { getMaybeMePnUser: () => wid('11111@c.us') }
        return { w, chat }
    }
    assert.equal(await start().w.run(wa.READ(CHAT)), true)
    const { w, chat } = start()
    chat.list.push(msg(13))
    chat.unreadCount = 13
    assert.equal((await w.list())[0].unread, 1)
    const first = await w.run(wa.HISTORY(CHAT))
    assert.equal(first.unreadCount, 1)
    assert.ok(first.readTarget)
    chat.list.push(msg(14, { id: { _serialized: 'true_' + CHAT + '_own', fromMe: true } }), msg(15))
    chat.unreadCount = 14
    assert.equal((await w.list())[0].unread, 2)
    assert.equal((await w.run(wa.HISTORY(CHAT))).unreadCount, 2)
    assert.equal(await w.run(wa.READ(CHAT, 0, first.readTarget)), false)
    assert.equal(w.calls.seen.length, 0)
    assert.equal(chat.unreadCount, 14)
    assert.equal(await w.run(wa.READ(CHAT)), true)
    assert.equal((await w.list())[0].unread, 0)
})

test('WhatsApp: a settled zero followed by a stale 13 uses the last known message without hiding real unread arrivals', async () => {
    const chat = chatOf(CHAT, [msg(12)], [], { t: 10, unreadCount: 0 })
    const w = fakeWhatsApp({ [CHAT]: chat })
    assert.equal((await w.list())[0].unread, 0)
    chat.unreadCount = 13
    chat.list.push(msg(13))
    assert.equal((await w.list())[0].unread, 1)
    chat.list.push(...Array.from({ length: 12 }, (_, i) => msg(i + 14)))
    assert.equal((await w.list())[0].unread, 13)
})

test('WhatsApp: preserve the reported unread count when the old boundary is missing or the read failed', async () => {
    for (const failed of [false, true]) {
        const chat = chatOf(CHAT, [msg(12)], [], { t: 10, unreadCount: 12 })
        const w = fakeWhatsApp({ [CHAT]: chat })
        w.modules.WAWebUpdateUnreadChatAction.sendSeen = async () => !failed
        assert.equal(await w.run(wa.READ(CHAT)), !failed)
        if (!failed) chat.list.length = 0
        chat.list.push(msg(13))
        chat.unreadCount = 13
        assert.equal((await w.list())[0].unread, 13)
        assert.equal((await w.run(wa.HISTORY(CHAT))).unreadCount, 13)
    }
})

test('WhatsApp: a partial or unavailable history must not reduce the count or remove other chats', async () => {
    const chat = chatOf(CHAT, [msg(1)], [], { t: 10, unreadCount: 0 })
    const w = fakeWhatsApp({ [CHAT]: chat, [GROUP]: chatOf(GROUP, [msg(2)], [], { t: 5, name: 'Group' }) })
    await w.list()
    chat.list.push(msg(2))
    chat.unreadCount = 13
    chat.lastReceivedKey = msg(3).id
    assert.equal((await w.run(wa.HISTORY(CHAT))).atEnd, false)
    assert.equal((await w.list())[0].unread, 13)
    chat.lastReceivedKey = msg(2).id
    assert.equal((await w.run(wa.HISTORY(CHAT))).atEnd, true)
    chat.msgs.getModelsArray = () => { throw Error('loading') }
    const rows = await w.list()
    assert.equal(rows[0].unread, 13)
    assert.equal(rows[1].key, GROUP)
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

test('WhatsApp: a disappearing chat can use the phone key of its last incoming message when its contact only has a LID', async () => {
    const { mergeInbox } = require('../../renderer/all-inbox/merge')
    const { notifiedChat } = require('../../renderer/all-inbox/notice')
    const key = '4312@lid'
    const chat = chatOf(key, [msg(1)], [], { t: 10, name: 'Чат', ephemeralDuration: 86400,
        lastReceivedKey: { id: 'M1', remote: wid(CHAT) } })
    const w = fakeWhatsApp({ [key]: chat, [GROUP]: chatOf(GROUP, [], [], { t: 9, name: 'Чат' }) })
    const rows = mergeInbox([{ messenger: { id: 'wa', service: 'whatsapp' }, chats: await w.list() }], Date.now())
    const pick = extra => notifiedChat(rows, 'whatsapp', { messengerId: 'wa', title: 'Чат', ...extra })?.key
    assert.equal(pick({ peer: CHAT }), key)
    assert.equal(pick({ messageId: 'M1' }), key)
    assert.equal(pick({ messageId: 'M1', peer: '111111@c.us' }), undefined)
    assert.equal(pick({ peer: GROUP, messageId: 'M1' }), undefined)
})

test('WhatsApp: an exact store match can open a disappearing chat even when no messages remain in its list', async () => {
    const adapter = adapterFor('https://web.whatsapp.com/')
    const { mergeInbox } = require('../../renderer/all-inbox/merge')
    const { notifiedChat } = require('../../renderer/all-inbox/notice')
    const key = '4312@lid'
    const chat = chatOf(key, [], [], { name: 'Чат', ephemeralDuration: 86400 })
    const w = fakeWhatsApp({ [key]: chat })
    w.modules.WAWebCollections.Chat.get = id => id === CHAT || id === key ? chat : null
    assert.deepEqual(await w.list(), [])
    const notice = { messengerId: 'wa', peer: CHAT }
    const script = adapter.listScript ? adapter.listScript({ notice }) : adapter.LIST
    const chats = await w.run(script)
    const rows = mergeInbox([{ messenger: { id: 'wa', service: 'whatsapp' }, chats }], Date.now())
    assert.equal(notifiedChat(rows, 'whatsapp', notice)?.key, key)
    assert.deepEqual(await w.list(), [])
})

test('WhatsApp: an attachment quote with a short stanza resolves to the exact earlier message', async () => {
    const { quoteRow } = require('../../renderer/all-inbox/notice')
    const chat = chatOf(CHAT, [msg(1, { type: 'image', body: '' }),
        msg(2, { quotedMsg: { type: 'image' }, quotedStanzaId: 'M1' })])
    const w = fakeWhatsApp({ [CHAT]: chat })
    const rows = (await w.run(wa.HISTORY(CHAT))).messages.map(m => ({ ...m, type: 'msg' }))
    assert.equal(rows[1].reply, 'Фото')
    assert.equal(quoteRow(rows, rows[1]), rows[0])
})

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

test('WhatsApp: a time-only refresh cannot resurrect three acknowledged messages', async () => {
    const chat = chatOf(CHAT, [msg(1), msg(2), msg(3)], [], { t: 10, lastReceivedKey: msg(3).id, unreadCount: 3 })
    const w = fakeWhatsApp({ [CHAT]: chat })
    const { readTarget } = await w.run(wa.HISTORY(CHAT))
    await w.run(wa.READ(CHAT, null, readTarget))
    chat.t++
    assert.equal((await w.list())[0].unread, 0)
    chat.lastReceivedKey = msg(4).id
    assert.equal((await w.list())[0].unread, 3)
    assert.equal((await w.run(wa.HISTORY(CHAT))).atEnd, false)
})

test('WhatsApp: re-fetch the missing tail after priming, without polling recent history on every tick', async () => {
    const chat = chatOf(CHAT, [msg(1)], [], { t: 10 })
    const w = fakeWhatsApp({ [CHAT]: chat })
    await w.run(wa.HISTORY(CHAT))
    await new Promise(resolve => setImmediate(resolve))
    chat.unreadCount = 3
    chat.lastReceivedKey = msg(4).id
    w.ctx.window.__ciWaData[CHAT].askedAt = 0
    w.modules.WAWebChatLoadMessages.loadRecentMsgs = async () => {
        w.calls.loadRecent++
        chat.list.push(msg(2), msg(3), msg(4))
    }
    const pending = await w.run(wa.HISTORY(CHAT))
    assert.equal(pending.atEnd, false)
    await new Promise(resolve => setImmediate(resolve))
    const fresh = await w.run(wa.HISTORY(CHAT))
    assert.equal(fresh.atEnd, true)
    assert.equal(w.calls.loadRecent, 2)
    assert.equal(await w.run(wa.READ(CHAT, null, fresh.readTarget)), true)
    assert.equal((await w.list())[0].unread, 0)
})

test('WhatsApp: a timestamp-less disappearing chat can be found by a verified phone alias', async () => {
    const chat = chatOf('4312@lid', [], [], { name: 'Чат', contact: { phoneNumber: wid(CHAT) } })
    const w = fakeWhatsApp({ '4312@lid': chat })
    const list = peer => w.run(adapterFor('https://web.whatsapp.com/').listScript({ notice: { peer } }))
    assert.deepEqual(await list('55555555@c.us'), [])
    assert.equal((await list(CHAT))[0]?.key, '4312@lid')
    assert.deepEqual(await w.list(), [])
})

test('WhatsApp: a photo missing mediaData initially upgrades from a blurred thumbnail when its blob arrives', async () => {
    const photo = msg(1, { type: 'image', body: '/9j/AAAA', mimetype: 'image/jpeg' })
    const w = fakeWhatsApp({ [CHAT]: chatOf(CHAT, [photo]) })
    w.ctx.Blob = Blob
    w.ctx.createImageBitmap = async () => ({ width: 800, height: 600, close() {} })
    w.document.createElement = () => ({ getContext: () => ({ drawImage() {} }), toDataURL: () => 'data:image/jpeg;base64,BBBB' })
    const preview = async () => (await w.run(wa.HISTORY(CHAT))).messages[0]?.media
    assert.equal(await preview(), 'data:image/jpeg;base64,/9j/AAAA')
    await new Promise(resolve => setImmediate(resolve))
    photo.mediaData = { mediaBlob: new Blob(['image']) }
    await preview()
    await new Promise(resolve => setImmediate(resolve))
    assert.equal(await preview(), 'data:image/jpeg;base64,BBBB')
    assert.equal(w.ctx.window.__ciWaFullBusy, 0)
})

test('WhatsApp: a cached static thumbnail gives way to the photo opened in WhatsApp', async () => {
    const photo = msg(1, { type: 'image', mediaData: { staticUrl:'blob:thumb' }, mimetype:'image/jpeg' })
    const w = fakeWhatsApp({ [CHAT]: chatOf(CHAT, [photo]) })
    w.ctx.Blob = Blob
    w.ctx.fetch = async () => ({ ok:true, blob:async () => new Blob(['thumb']) })
    w.ctx.createImageBitmap = async blob => ({ width:800, height:600, tag:await blob.text(), close() {} })
    let last
    w.document.createElement = () => ({
        getContext: () => ({ drawImage(bitmap) { last = bitmap.tag } }),
        toDataURL: () => 'data:image/jpeg;base64,' + last
    })
    const preview = async () => (await w.run(wa.HISTORY(CHAT))).messages[0]?.media
    const tick = () => new Promise(resolve => setImmediate(resolve))
    await preview()
    await tick()
    assert.equal(await preview(), 'data:image/jpeg;base64,thumb')
    photo.mediaData.mediaBlob = { _blob:new Blob(['original']) }
    assert.equal(await preview(), 'data:image/jpeg;base64,thumb')
    await tick()
    assert.equal(await preview(), 'data:image/jpeg;base64,original')
})
