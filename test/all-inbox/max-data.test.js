// «Все мессенджеры» 4.0: a MAX chat is read and written by its id through MAX's own server, asked over the page's socket
// (data/max-socket.js, data/max-data.js) — here with a stand-in of MAX's server behind a fake socket.
const test = require('node:test')
const assert = require('node:assert/strict')
const vm = require('node:vm')
const { chatAdapterFor } = require('../../renderer/all-inbox/chat-adapters')

const mx = chatAdapterFor('max')
const ME = 1001, OLEG = 2002, BIG = '115623648203093036'

function fakeMax({ chats, history = [], hidden = [], names = {}, path = '/77' } = {}) {
    const asked = []
    const words = { asks: 0 }
    const listeners = []
    class WebSocket {
        constructor() { this.url = 'wss://api.oneme.ru/websocket'; this.readyState = 1 }
        addEventListener(type, fn) { if (type === 'message') listeners.push(fn) }
        send(data) {
            const f = ctx.__mxFrame(data)
            if (!f || f.seq < 60000) return
            asked.push({ opcode: f.opcode, payload: JSON.parse(JSON.stringify(f.payload)) })
            const answer = ({
                53: () => ({ chats: chats || [
                    { id: 77, type: 'DIALOG', participants: { [ME]: 1, [OLEG]: 1765180000000 } },
                    { id: 88, type: 'DIALOG', participants: { [ME]: 1, 3003: 1 } },
                    { id: -500, type: 'CHAT', title: 'Работа', participants: { [ME]: 1, [OLEG]: 1 } }
                ], marker: null }),
                48: (p) => ({ chats: hidden.filter((c) => p.chatIds.includes(c.id)) }),
                32: (p) => ({ contacts: p.contactIds.map((id) => ({ id, names: names[id] ? [{ name: names[id], type: 'ONEME' }] : id === OLEG ? [{ name: 'Олег Т', type: 'ONEME' }] : [{ firstName: 'Анна', type: 'ONEME' }, { name: 'Аня', type: 'CUSTOM' }] })) }),
                49: () => ({ messages: history }),
                64: () => ({ message: { id: 1 } }),
                202: () => (++words.asks > 1 ? { transcription: 'привет всем', transcriptionStatus: 1 } : { transcriptionStatus: 0 }),
                67: () => ({ message: {} }), 66: () => ({}), 178: () => ({ reactionInfo: {} }), 179: () => ({}), 50: () => ({})
            })[f.opcode]
            const body = ctx.__mxPack(answer ? answer(f.payload) : { error: 'unknown' })
            const u = new Uint8Array(10 + body.length)
            u[0] = 10; u[1] = 1; u[2] = f.seq >> 8; u[3] = f.seq & 255; u[4] = f.opcode >> 8; u[5] = f.opcode & 255
            u[7] = body.length >> 16; u[8] = (body.length >> 8) & 255; u[9] = body.length & 255
            u.set(body, 10)
            setTimeout(() => listeners.forEach((fn) => fn({ data: u.buffer })), 1)
        }
    }
    const window = { location: { pathname: path } }
    window.window = window
    const ctx = vm.createContext({ ...window, window, WebSocket, Event: class { constructor(t) { this.type = t } }, dispatchEvent: () => true, document: { createElement: () => ({}) },
        TextEncoder, TextDecoder, BigInt, DataView, Uint8Array, ArrayBuffer, Promise, Date, Math, String, Number, Array, Object, JSON, setTimeout, fetch: async () => ({ ok: false }) })
    window.dispatchEvent = () => true
    // the helpers in the page, then MAX's own first send on its socket (a ping), which lets our hook find it
    vm.runInContext(`${require('../../renderer/all-inbox/data/max-socket').MAX_SOCKET}; __mxSock(true);`, ctx)
    const page = new WebSocket(); page.send(new Uint8Array([10, 0, 0, 1, 0, 1, 0, 0, 0, 0]))
    const run = async (code) => { const v = await vm.runInContext(code, ctx); return v === undefined ? v : JSON.parse(JSON.stringify(v)) }
    return { run, asked, ctx }
}

const msg = (id, extra = {}) => ({ id, sender: OLEG, time: 1765180800000 + Number(String(id).slice(-3)), text: 'm' + id, type: 'USER', ...extra })

test('max data: a chat named in Centrio\'s list is found by its name and read by MAX\'s id', async () => {
    const f = fakeMax({ history: [
        msg(BIG, { sender: ME, text: 'жирный текст', elements: [{ type: 'STRONG', from: 0, length: 6 }], reactionInfo: { counters: [{ reaction: '👍', count: 2 }], yourReaction: '👍' } }),
        msg(5, { link: { type: 'REPLY', message: { sender: ME, text: 'вопрос' } } }),
        msg(6, { text: '', link: { type: 'FORWARD', message: { sender: 3003, text: 'переслано' } } }),
        msg(7, { status: 'REMOVED' }),
        msg(8, { text: '', attaches: [{ _type: 'FILE', name: 'a.pdf', size: 2048, fileId: 9 }] })
    ] })
    const r = await f.run(mx.data.HISTORY('Олег Т'))
    assert.equal(r.title, 'Олег Т')
    const h = f.asked.find((a) => a.opcode === 49).payload
    assert.equal(h.chatId, 77)
    const byId = Object.fromEntries(r.messages.map((m) => [m.id, m]))
    assert.deepEqual(Object.keys(byId).sort(), [BIG, '5', '6', '8'].sort())
    assert.equal(byId[BIG].out, true)
    assert.equal(byId[BIG].read, false)
    assert.equal(byId[BIG].marked, '**жирный** текст')
    assert.deepEqual(byId[BIG].reactions, [{ e: '👍', n: '2', mine: true }])
    assert.equal(byId['5'].out, false)
    assert.equal(byId['5'].reply, 'вопрос')
    assert.equal(byId['6'].text, 'переслано')
    assert.equal(byId['6'].forwarded, 'Аня')
    assert.equal(byId['8'].kind, 'file')
    assert.equal(byId['8'].size, '2 КБ')
})

test('max data: a name MAX does not know falls back to the tab', async () => {
    const f = fakeMax()
    assert.deepEqual(await f.run(mx.data.HISTORY('Кто-то другой')), { fallback: true, messages: null })
    assert.equal((await f.run(mx.data.HISTORY('Аня'))).title, 'Аня')
    assert.equal((await f.run(mx.data.HISTORY('Работа'))).title, 'Работа')
})

test('max data: a message goes to the chat by its id, with its marks and the message it answers', async () => {
    const f = fakeMax()
    assert.equal(await f.run(mx.data.SEND('Олег Т', 'привет всем', { replyTo: BIG, entities: [{ _: 'messageEntityBold', offset: 0, length: 6 }] })), true)
    const s = f.asked.find((a) => a.opcode === 64).payload
    assert.equal(s.chatId, 77)
    assert.equal(s.message.text, 'привет всем')
    assert.deepEqual(s.message.elements, [{ type: 'STRONG', from: 0, length: 6 }])
    assert.deepEqual(s.message.link, { type: 'REPLY', messageId: BIG })
    assert.ok(s.message.cid > 0)
})

test('max data: edit, delete and reactions go by MAX\'s message id', async () => {
    const f = fakeMax({ history: [msg(BIG, { sender: ME, text: 'было' })] })
    await f.run(mx.data.HISTORY('Олег Т'))
    const peer = (code) => `(function () { window.__ciPeerOverride = "Олег Т"; try { return ${code}; } finally { window.__ciPeerOverride = 0; } })()`
    assert.equal(await f.run(peer(mx.EDIT(BIG, 'стало', []))), true)
    assert.deepEqual(f.asked.find((a) => a.opcode === 67).payload, { chatId: 77, messageId: BIG, text: 'стало', elements: [], attachments: [] })
    assert.equal(await f.run(peer(mx.DELETE(BIG, true))), true)
    assert.deepEqual(f.asked.find((a) => a.opcode === 66).payload, { chatId: 77, messageIds: [BIG], forMe: false })
    assert.equal(await f.run(peer(mx.REACT(BIG, '🔥'))), true)
    assert.deepEqual(f.asked.find((a) => a.opcode === 178).payload, { chatId: 77, messageId: BIG, reaction: { reactionType: 'EMOJI', id: '🔥' } })
    assert.equal(await f.run(peer(mx.EDIT('404', 'x', []))), false)
})

test('max data: the words of a voice message, asked again while MAX is still working on them', async () => {
    const f = fakeMax({ history: [msg(BIG, { text: '', attaches: [{ _type: 'AUDIO', audioId: 555, duration: 3000, url: 'https://x' }] })] })
    await f.run(mx.data.HISTORY('Олег Т'))
    const peer = (code) => `(function () { window.__ciPeerOverride = "Олег Т"; try { return ${code}; } finally { window.__ciPeerOverride = 0; } })()`
    assert.equal(await f.run(peer(mx.TRANSCRIBE(BIG))), 'привет всем')
    const asks = f.asked.filter((a) => a.opcode === 202)
    assert.equal(asks.length, 2)
    assert.deepEqual(asks[0].payload, { chatId: 77, messageId: BIG, mediaId: 555 })
})

test('max data: a photo already shown stays when MAX gives it a new address (no «Фото загружается…» blinking)', async () => {
    const f = fakeMax({ history: [msg(900, { text: '', attaches: [{ _type: 'PHOTO', baseUrl: 'https://i.oneme.ru/i?r=new-signature', width: 10, height: 10 }] })] })
    let fetched = 0
    f.ctx.fetch = async () => { fetched++; return { ok: false } }
    // the picture as the last read of the history brought it, under the address MAX gave then
    f.ctx.window.__centrioInboxImages = { 'mx:900': { src: 'https://i.oneme.ru/i?r=old-signature', data: 'data:image/jpeg;base64,AAAA', busy: false, tries: 1 } }
    const r = await f.run(mx.data.HISTORY('Олег Т'))
    const photo = r.messages.find((m) => m.id === '900')
    assert.equal(photo.kind, 'photo')
    assert.equal(photo.media, 'data:image/jpeg;base64,AAAA')
    assert.equal(fetched, 0)
})

test('max data: a name written a little differently (case, «ё», spaces, emoji) still finds the chat', async () => {
    const f = fakeMax({ history: [msg(1)] })
    assert.equal((await f.run(mx.data.HISTORY('олег  т'))).title, 'Олег Т')
    assert.equal((await f.run(mx.data.HISTORY('Олег Т 🔥'))).title, 'Олег Т')
})

test('max data: a chat MAX\'s list has not given is found as the chat open in the tab', async () => {
    const SASHA = 4004
    const f = fakeMax({ history: [msg(1)], path: '/99', names: { [SASHA]: 'Алекс Фрол' }, hidden: [{ id: 99, type: 'DIALOG', participants: { [ME]: 1, [SASHA]: 1 } }] })
    const r = await f.run(mx.data.HISTORY('Алекс Фрол'))
    assert.equal(r.title, 'Алекс Фрол')
    assert.equal(f.asked.filter((a) => a.opcode === 49).pop().payload.chatId, 99)
})

test('max data: one message of an unknown shape is left out, the chat still shows', async () => {
    const f = fakeMax({ history: [msg(1), msg(2, { attaches: [null] }), msg(3)] })
    const r = await f.run(mx.data.HISTORY('Олег Т'))
    assert.deepEqual(r.messages.map((m) => m.id), ['1', '3'])
})
