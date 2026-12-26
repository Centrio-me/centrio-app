// «Все мессенджеры» 4.0: a MAX chat is read and written by its id through MAX's own server, asked over the page's socket
// (data/max-socket.js, data/max-data.js) — here with a stand-in of MAX's server behind a fake socket.
const test = require('node:test')
const assert = require('node:assert/strict')
const vm = require('node:vm')
const { chatAdapterFor } = require('../../renderer/all-inbox/chat-adapters')
const { adapterFor } = require('../../renderer/all-inbox/adapters')

const mx = chatAdapterFor('max')
const ME = 1001, OLEG = 2002, BIG = '115623648203093036'

function fakeMax({ chats, history = [], hidden = [], names = {}, path = '/77', read = () => ({}), video = () => ({}), file = () => ({}) } = {}) {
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
                49: () => typeof history === 'function' ? history() : { messages: history },
                83: video,
                88: file,
                64: () => ({ message: { id: 1 } }),
                80: () => ({ url: 'https://up.oneme.ru/upload?photoIds=7' }),
                87: () => ({ info: [{ url: 'https://fu.oneme.ru/file', fileId: 55, token: 't' }] }),
                202: () => (++words.asks > 1 ? { transcription: 'привет всем', transcriptionStatus: 1 } : { transcriptionStatus: 0 }),
                67: () => ({ message: {} }), 66: () => ({}), 178: () => ({ reactionInfo: {} }), 179: () => ({}), 50: read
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
        TextEncoder, TextDecoder, BigInt, DataView, Uint8Array, ArrayBuffer, Promise, Date, Math, String, Number, Array, Object, JSON, setTimeout, clearTimeout, fetch: async () => ({ ok: false }) })
    window.dispatchEvent = () => true
    // the helpers in the page, then MAX's own first send on its socket (a ping), which lets our hook find it
    vm.runInContext(`${require('../../renderer/all-inbox/data/max-socket').MAX_SOCKET}; __mxSock(true);`, ctx)
    const page = new WebSocket(); page.send(new Uint8Array([10, 0, 0, 1, 0, 1, 0, 0, 0, 0]))
    const run = async (code) => { const v = await vm.runInContext(code, ctx); return v === undefined ? v : JSON.parse(JSON.stringify(v)) }
    // MAX's own news, as its server pushes them (cmd 0)
    const push = (opcode, payload) => {
        const body = ctx.__mxPack(payload)
        const u = new Uint8Array(10 + body.length)
        u[0] = 10; u[1] = 0; u[4] = opcode >> 8; u[5] = opcode & 255
        u[7] = body.length >> 16; u[8] = (body.length >> 8) & 255; u[9] = body.length & 255
        u.set(body, 10)
        listeners.forEach((fn) => fn({ data: u.buffer }))
    }
    return { run, asked, ctx, push }
}

const msg = (id, extra = {}) => ({ id, sender: OLEG, time: 1765180800000 + Number(String(id).slice(-3)), text: 'm' + id, type: 'USER', ...extra })

test('MAX releases the timeout after an answer instead of retaining each callback', async () => {
    const f = fakeMax()
    const live = new Set()
    f.ctx.setTimeout = fn => { live.add(fn); return fn }
    f.ctx.clearTimeout = fn => live.delete(fn)
    await f.run('__mxAsk(50, {}, 8000)')
    assert.equal(live.size, 0)
})

test('max data: a chat named in Centrio\'s list is found by its name and read by MAX\'s id', async () => {
    const f = fakeMax({ history: [
        msg(BIG, { sender: ME, text: 'жирный текст', elements: [{ type: 'STRONG', from: 0, length: 6 }], reactionInfo: { counters: [{ reaction: '👍', count: 2 }], yourReaction: '👍' } }),
        msg(5, { link: { type: 'REPLY', messageId: BIG, message: { sender: ME, text: 'вопрос' } } }),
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
    assert.equal(byId['5'].replyId, BIG)
    assert.equal(byId['6'].text, 'переслано')
    assert.equal(byId['6'].forwarded, 'Аня')
    assert.equal(byId['8'].kind, 'file')
    assert.equal(byId['8'].size, '2 КБ')
})

function maxRows(f) {
    const row = { key: 'Олег Т', title: 'Олег Т', unread: '1', preview: 'Привет', time: '10:00' }
    f.ctx.window.__ciMaxChats = { 'Олег Т': { row }, 'Аня': { row: { key: 'Аня', title: 'Аня', unread: '2' } } }
    f.ctx.document.querySelector = () => null
    f.ctx.document.querySelectorAll = () => []
    const script = adapterFor('https://web.max.ru/').listScript({ sweep: false })
    return async () => (await f.run(script)).map(c => Number(c.unread))
}

test('MAX: a title containing s resolves to the same conversation as the chat list', async () => {
    const f = fakeMax({ history: [msg(1)], names: { [OLEG]: 'Boss Smith' } })
    const result = await f.run(mx.data.HISTORY('Boss Smith'))
    assert.equal(result.title, 'Boss Smith')
    assert.equal(await f.run(mx.data.READ('Boss Smith', 0, result.readTarget)), true)
    assert.equal(f.asked.find(a => a.opcode === 50).payload.chatId, 77)
})

test('MAX: a failed receipt stays unread, a retry clears only its own cached row', async () => {
    let attempts = 0
    const f = fakeMax({ history: [msg(BIG)], read: () => ++attempts === 1 ? { error: 'temporary' } : {} })
    const rows = maxRows(f)
    await f.run(mx.data.HISTORY('Олег Т'))
    assert.equal(await f.run(mx.data.READ('Олег Т')), false)
    assert.deepEqual(await rows(), [1, 2])
    assert.equal(await f.run(mx.data.READ('Олег Т')), true)
    assert.deepEqual(await rows(), [0, 2])
    assert.equal(await f.run(mx.data.READ('Олег Т')), false)
    assert.equal(attempts, 2)
    f.push(128, { chatId: 77, message: msg(2) })
    assert.deepEqual(await rows(), [1, 2])
})

test('MAX: an incoming message invalidates an in-flight receipt even with unchanged preview', async () => {
    const f = fakeMax({ history: [msg(1)], read: () => {
        f.push(128, { chatId: 77, message: msg(2) })
        return {}
    } })
    const rows = maxRows(f)
    await f.run(mx.data.HISTORY('Олег Т'))
    await f.run(mx.data.READ('Олег Т'))
    assert.deepEqual(await rows(), [1, 2])
})

test('MAX: concurrent reads send just one receipt and do not round message ids', async () => {
    const f = fakeMax({ history: [msg(BIG)] })
    await f.run(mx.data.HISTORY('Олег Т'))
    const code = mx.data.READ('Олег Т')
    const results = await Promise.all([f.run(code), f.run(code)])
    assert.deepEqual(results, [true, false])
    const sent = f.asked.filter(a => a.opcode === 50)
    assert.equal(sent.length, 1)
    assert.equal(String(sent[0].payload.messageId), BIG)
})

test('MAX: a stale history cannot mark a message which arrived after drawing', async () => {
    const f = fakeMax({ history: [msg(1)] })
    const { readTarget } = await f.run(mx.data.HISTORY('Олег Т'))
    f.push(128, { chatId: 77, message: msg(2) })
    assert.equal(await f.run(mx.data.READ('Олег Т', 0, readTarget)), false)
    assert.equal(f.asked.filter(a => a.opcode === 50).length, 0)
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

test('MAX retains a good snapshot through malformed and transient empty responses and retries until confirmed', async () => {
    const responses = [{ messages: [msg(9)] }, {}, { messages: [] }, { messages: [msg(10)] }]
    const f = fakeMax({ history: () => responses.shift() })
    const ids = async () => (await f.run(mx.data.HISTORY('Олег Т'))).messages.map(m => m.id)
    assert.deepEqual(await ids(), ['9'])
    f.push(128, { chatId: 77, message: msg(10) })
    assert.deepEqual(await ids(), ['9'])
    assert.deepEqual(await ids(), ['9'])
    assert.deepEqual(await ids(), ['10'])
})

test('MAX forwarded videos keep separate playable attachments under the same message', async () => {
    const { buildTimeline, signature } = require('../../renderer/all-inbox/timeline')
    const attaches = [31, 32].map(videoId => ({ _type: 'VIDEO', duration: videoId === 31 ? 13000 : 13, videoId }))
    const link = { type: 'FORWARD', chatId: -500, message: { id: 8, attaches } }
    const f = fakeMax({ names: { [OLEG]: 'Тест' }, history: [msg(BIG, { link })],
        video: p => p.chatId === 77 ? { error: 'unavailable' } : { MP4_720: 'https://test.invalid/' + p.videoId } })
    const { messages } = await f.run(mx.data.HISTORY('Тест'))
    const rows = buildTimeline(messages, Date.now())
    const album = rows.find(r => r.id === BIG).album
    assert.deepEqual(album.map(a => [a.video, a.mid, a.videoId, a.duration]), [[true, BIG, '31', '0:13'], [true, BIG, '32', '0:13']])
    const before = signature(rows)
    album.reverse()
    assert.notEqual(signature(rows), before)
    f.ctx.window.__ciPeerOverride = 'Тест'
    const urls = []
    f.ctx.fetch = async url => {
        urls.push(url)
        return { ok: true, blob: async () => new Blob(['0000ftypisom'], { type: 'application/octet-stream' }) }
    }
    f.ctx.FileReader = class { readAsDataURL(blob) { this.result = 'data:' + blob.type + ';base64,AAAA'; this.onload() } }
    for (const tile of album) {
        const got = await f.run(mx.MEDIA(tile.mid, tile.videoId))
        assert.match(got.data, /^data:video\/mp4;/)
    }
    assert.equal(await f.run(mx.MEDIA(BIG, '404')), null)
    assert.deepEqual(urls, ['https://test.invalid/32', 'https://test.invalid/31'])
    assert.deepEqual(f.asked.filter(q => q.opcode === 83).map(q => q.payload), [32, 31].flatMap(videoId => [
        { chatId: 77, messageId: BIG, videoId }, { chatId: -500, messageId: 8, videoId }
    ]))
})

test('MAX resolves the dynamic URL for the selected forwarded clip after the primary rendition expires', async () => {
    const link = { type: 'FORWARD', chatId: -500, messageId: 8, message: { attaches: [31, 32].map(videoId => ({ _type: 'VIDEO', videoId })) } }
    const f = fakeMax({ history: [msg(BIG, { link })], video: p => p.videoId === 32
        ? { MP4_720: 'https://test.invalid/expired', dynamicUrl: 'https://test.invalid/clip32' } : {} })
    await f.run(mx.data.HISTORY('Олег Т'))
    f.ctx.window.__ciPeerOverride = 'Олег Т'
    f.ctx.fetch = async url => ({ ok: url === 'https://test.invalid/clip32', blob: async () => new Blob(['0000ftypisom'], { type: 'video/mp4' }) })
    f.ctx.FileReader = class { readAsDataURL(blob) { this.result = 'data:' + blob.type + ';base64,AAAA'; this.onload() } }
    assert.equal((await f.run(mx.MEDIA(BIG, '32')))?.mime, 'video/mp4')
    assert.equal(await f.run(mx.MEDIA(BIG, '31')), null)
})

test('MAX uses integer file IDs and keeps the original chat paired with its message when downloading a forwarded spreadsheet', async () => {
    const fileId = '115623648203093038'
    const link = { type: 'FORWARD', chatId: -500, message: { id: 8, attaches: [{ _type: 'FILE', fileId: { i64: fileId }, name: 'Смета.xlsx' }] } }
    const f = fakeMax({ history: [msg(BIG, { link })], file: p => p.chatId === -500 && p.messageId === 8
        ? { url: 'https://test.invalid/sheet' } : { error: 'wrong pair' } })
    await f.run(mx.data.HISTORY('Олег Т'))
    f.ctx.window.__ciPeerOverride = 'Олег Т'
    f.ctx.fetch = async url => ({ ok: url === 'https://test.invalid/sheet', blob: async () => new Blob(['PK']) })
    f.ctx.FileReader = class { readAsDataURL(blob) { this.result = 'data:' + blob.type + ';base64,UEs='; this.onload() } }
    const got = await f.run(mx.FILE(BIG))
    assert.equal(got?.name, 'Смета.xlsx')
    assert.match(got.data, /^data:application\/octet-stream;base64,/)
    assert.deepEqual(f.asked.filter(q => q.opcode === 88).map(q => q.payload), [
        { chatId: 77, messageId: BIG, fileId }, { chatId: -500, messageId: 8, fileId }
    ])
})

test('MAX preserves the sign of a forwarded album message when a tile is opened', async () => {
    const { buildTimeline } = require('../../renderer/all-inbox/timeline')
    const f = fakeMax({ history: [msg(-34, { link: { type: 'FORWARD', message: { id: 8,
        attaches: [31, 32].map(videoId => ({ _type: 'VIDEO', videoId })) } } })] })
    const history = await f.run(mx.data.HISTORY('Олег Т'))
    const row = buildTimeline(history.messages, Date.now()).find(r => r.id === '-34')
    assert.deepEqual(row?.album?.map(a => a.mid), ['-34', '-34'])
})

test('MAX skips an oversized stream and retries the same attachment at a smaller resolution', async () => {
    const f = fakeMax({ names: { [OLEG]: 'Тест' }, history: [msg(BIG, { attaches: [{ _type: 'VIDEO', videoId: 31 }] })],
        video: () => ({ MP4_360: 'https://test.invalid/small', MP4_720: 'https://test.invalid/large', MP4_1080: 'http://test.invalid/invalid' }) })
    const urls = []
    f.ctx.fetch = async url => {
        urls.push(url)
        if (url.endsWith('large')) return { ok: true, headers: { get: () => '2000000000' }, blob: () => assert.fail('oversized') }
        return { ok: true, blob: async () => new Blob(['sample'], { type: 'video/mp4' }) }
    }
    f.ctx.FileReader = class { readAsDataURL(blob) { this.result = 'data:' + blob.type + ';base64,AAAA'; this.onload() } }
    await f.run(mx.data.HISTORY('Тест'))
    f.ctx.window.__ciPeerOverride = 'Тест'
    assert.equal((await f.run(mx.MEDIA(BIG))).mime, 'video/mp4')
    assert.deepEqual(urls, ['https://test.invalid/large', 'https://test.invalid/small'])
})

test('MAX resolves a forwarded video with the source id on the link and a missing thumbnail', async () => {
    const link = { type: 'FORWARD', chatId: -500, messageId: 88, message: { attaches: [
        { _type: 'VIDEO', videoId: 31, duration: 12000 }, { _type: 'VIDEO', videoId: 32, duration: 13000 }
    ] } }
    const f = fakeMax({ history: [msg(BIG, { link })], video: p => p.chatId === -500 && p.messageId === 88 && p.videoId === 32
        ? { MP4_360: 'https://test.invalid/b' } : { error: 'unavailable' } })
    const { messages } = await f.run(mx.data.HISTORY('Олег Т'))
    f.ctx.window.__ciPeerOverride = 'Олег Т'
    f.ctx.fetch = async url => ({ ok: url === 'https://test.invalid/b', blob: async () => new Blob(['0000ftypisom'], { type: 'video/mp4' }) })
    f.ctx.FileReader = class { readAsDataURL(blob) { this.result = 'data:' + blob.type + ';base64,AAAA'; this.onload() } }
    assert.equal((await f.run(mx.MEDIA(BIG, '32')))?.mime, 'video/mp4')
    assert.deepEqual(messages[0].album.map(a => a.duration), ['0:12', '0:13'])
    assert.equal(await f.run(mx.MEDIA(BIG, '31')), null)
})

test('MAX resolves the original chat on the attached message and passes a playable MIME type to the viewer', async () => {
    const link = { type: 'FORWARD', message: { id: 501, chatId: -500, attaches: [{ _type: 'VIDEO', videoId: 31 }] } }
    const f = fakeMax({ history: [msg(BIG, { link })], video: p => p.chatId === -500 && p.messageId === 501
        ? { MP4_720: 'https://test.invalid/31' } : { error: 'unavailable' } })
    await f.run(mx.data.HISTORY('Олег Т'))
    f.ctx.window.__ciPeerOverride = 'Олег Т'
    f.ctx.fetch = async () => ({ ok: true, blob: async () => new Blob(['0000ftypisom'], { type: 'video/mp4; codecs="avc1.42E01E"' }) })
    f.ctx.FileReader = class { readAsDataURL(blob) { this.result = 'data:' + blob.type + ';base64,AAAA'; this.onload() } }
    assert.equal((await f.run(mx.MEDIA(BIG)))?.data, 'data:video/mp4;base64,AAAA')
})

test('MAX skips an expired video link serving an error page with an MP4 content type', async () => {
    const link = { type: 'FORWARD', chatId: -500, messageId: 88, message: { attaches: [{ _type: 'VIDEO', videoId: 31 }] } }
    const f = fakeMax({ history: [msg(BIG, { link })], video: p => p.chatId === 77
        ? { MP4_720: 'https://test.invalid/expired' } : { url: 'https://test.invalid/clip' } })
    await f.run(mx.data.HISTORY('Олег Т'))
    f.ctx.window.__ciPeerOverride = 'Олег Т'
    const tried = []
    f.ctx.fetch = async url => {
        tried.push(url)
        const body = url.endsWith('/expired') ? '<html>Link expired</html>' : '0000ftypisom'
        return { ok: true, blob: async () => new Blob([body], { type: 'video/mp4' }) }
    }
    f.ctx.FileReader = class { readAsDataURL(blob) { this.result = 'data:' + blob.type + ';base64,AAAA'; this.onload() } }
    assert.equal((await f.run(mx.MEDIA(BIG)))?.mime, 'video/mp4')
    assert.deepEqual(tried, ['https://test.invalid/expired', 'https://test.invalid/clip'])
})

test('MAX preserves the exact single video in a forwarded message with an audio attachment', async () => {
    const { buildTimeline } = require('../../renderer/all-inbox/timeline')
    const link = { type: 'FORWARD', chatId: -500, messageId: 88, message: { attaches: [
        { _type: 'VIDEO', videoId: 31 }, { _type: 'AUDIO' }
    ] } }
    const f = fakeMax({ history: [msg(BIG, { link })], video: () => ({ url: 'https://test.invalid/clip' }) })
    const history = await f.run(mx.data.HISTORY('Олег Т'))
    const row = buildTimeline(history.messages, Date.now()).find(r => r.id === BIG)
    assert.equal(row.kind, 'video')
    assert.equal(row.videoId, '31')
    f.ctx.window.__ciPeerOverride = 'Олег Т'
    f.ctx.fetch = async () => ({ ok: true, blob: async () => new Blob(['0000ftypisom'], { type: 'video/mp4' }) })
    f.ctx.FileReader = class { readAsDataURL(blob) { this.result = 'data:' + blob.type + ';base64,AAAA'; this.onload() } }
    assert.equal((await f.run(mx.MEDIA(row.id, row.videoId)))?.mime, 'video/mp4')
})

test('MAX keeps a video between two photos, and a single video stays a video', async () => {
    const v = { _type: 'VIDEO', videoId: 42, duration: 13 }
    const photo = id => ({ _type: 'PHOTO', photoId: id, baseUrl: 'https://test.invalid/' + id })
    const f = fakeMax({ names: { [OLEG]: 'Тест' }, history: [msg(9, { attaches: [photo(1), v, photo(2)] }), msg(10, { attaches: [v] })] })
    const { messages } = await f.run(mx.data.HISTORY('Тест'))
    assert.deepEqual(messages.find(m => m.id === '9').album.map(a => a.video ? a.videoId : a.picture), ['mx:9:1', '42', 'mx:9:2'])
    assert.equal(messages.find(m => m.id === '10').kind, 'video')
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

test('max data: photos and files go by MAX\'s own uploads; photos share a message, each file is one of its own', async () => {
    const f = fakeMax()
    const posted = []
    Object.assign(f.ctx, { atob: (b) => Buffer.from(b, 'base64').toString('binary'), Blob: class { constructor(parts, o) { this.size = parts[0].length; this.type = o.type } }, FormData: class { append(k, v, n) { this.k = k; this.n = n } } })
    f.ctx.fetch = async (url, opts) => {
        posted.push({ url, field: opts.body && opts.body.k, range: opts.headers && opts.headers['Content-Range'] })
        if (/up\.oneme/.test(url)) return { ok: true, json: async () => ({ photos: { 7: { token: 'ph-tok' } } }) }
        setTimeout(() => f.push(136, { fileId: 55 }), 5)
        return { ok: true }
    }
    const files = [{ name: 'a.png', mime: 'image/png', data: 'AAAA' }, { name: 'c.jpg', mime: 'image/jpeg', data: 'AAAA' }, { name: 'b.pdf', mime: 'application/pdf', data: 'AAAA' }]
    assert.equal(await f.run(mx.data.SEND_FILES('Олег Т', files, '~~смотри~~', false, BIG)), true)
    assert.deepEqual(posted.map((p) => p.field || p.range), ['file', 'file', '0-2/3'])
    const sends = f.asked.filter((a) => a.opcode === 64).map((a) => a.payload)
    assert.equal(sends.length, 2)
    assert.equal(sends[0].chatId, 77)
    assert.equal(sends[0].message.text, 'смотри')
    assert.deepEqual(sends[0].message.elements, [{ type: 'STRIKETHROUGH', from: 0, length: 6 }])
    assert.deepEqual(sends[1].message.elements, [])
    assert.deepEqual(sends[0].message.attaches, [{ _type: 'PHOTO', photoToken: 'ph-tok' }, { _type: 'PHOTO', photoToken: 'ph-tok' }])
    assert.deepEqual(sends[0].message.link, { type: 'REPLY', messageId: BIG })
    // the file goes alone, without the words and the answer
    assert.equal(sends[1].message.text, '')
    assert.deepEqual(sends[1].message.attaches, [{ _type: 'FILE', fileId: 55 }])
    assert.equal(sends[1].message.link, undefined)
})

test('max data: a failed upload sends nothing and says so (the tab\'s way may be tried)', async () => {
    const f = fakeMax()
    Object.assign(f.ctx, { atob: (b) => Buffer.from(b, 'base64').toString('binary'), Blob: class { constructor(parts, o) { this.size = parts[0].length; this.type = o.type } }, FormData: class { append() {} } })
    f.ctx.fetch = async () => ({ ok: false, status: 500 })
    assert.equal(await f.run(mx.data.SEND_FILES('Олег Т', [{ name: 'a.png', mime: 'image/png', data: 'AAAA' }], '', false, '')), 'failed')
    assert.equal(f.asked.filter((a) => a.opcode === 64).length, 0)
})

test('MAX resolves the original channel and exact 64-bit post from the current forwarded message', async () => {
    const { buildTimeline } = require('../../renderer/all-inbox/timeline')
    const link = { type: 'FORWARD', chatId: -660, messageId: { i64: BIG }, message: { text: 'пост', time: 1765180800700 } }
    const f = fakeMax({ history: [msg(7, { link })], hidden: [{ id: -660, type: 'CHANNEL', title: 'Новости' }] })
    const rows = buildTimeline((await f.run(mx.data.HISTORY('Олег Т'))).messages, Date.now())
    assert.equal(rows.find(r => r.id === '7').maxForward, true)
    assert.deepEqual(await f.run(mx.data.SOURCE('Олег Т', '7')), { peer: '-660', mid: BIG, title: 'Новости', time: 1765180800700 })
    assert.equal(await f.run(mx.data.SOURCE('Олег Т', '8')), null)
    const group = fakeMax({ history: [msg(7, { link })], hidden: [{ id: -660, type: 'CHAT', title: 'Чужая группа' }] })
    await group.run(mx.data.HISTORY('Олег Т'))
    assert.equal(await group.run(mx.data.SOURCE('Олег Т', '7')), null)
})

test('MAX: a historic post uses its own range and cannot acknowledge newer messages', async () => {
    const f = fakeMax({ history: [msg(7)] })
    const old = await f.run(mx.data.HISTORY('Олег Т', 0, 1765180800700))
    assert.equal(old.atEnd, false)
    assert.equal(old.readTarget, null)
    assert.equal(f.asked.find(a => a.opcode === 49).payload.from, 1765180800701)
    assert.equal(await f.run(mx.data.READ('Олег Т')), false)
    const current = await f.run(mx.data.HISTORY('Олег Т'))
    assert.equal(current.atEnd, true)
    assert.equal(f.asked.filter(a => a.opcode === 49).length, 2)
})

test('MAX: the video ticket stays in MAX and a nested MP4 rendition can play', async () => {
    const link = { type: 'FORWARD', chatId: -660, messageId: 88, message: { attaches: [
        { _type: 'VIDEO', videoId: 31, token: 'test-ticket', duration: 66000 }
    ] } }
    const f = fakeMax({ history: [msg(BIG, { link })], video: p => p.token === 'test-ticket' && p.chatId === -660
        ? { urls: { mp4_480: 'https://test.invalid/stream' } } : { error: 'unavailable' } })
    const rows = await f.run(mx.data.HISTORY('Олег Т'))
    assert.doesNotMatch(JSON.stringify(rows), /test-ticket/)
    f.ctx.window.__ciPeerOverride = 'Олег Т'
    f.ctx.fetch = async url => ({ ok: url === 'https://test.invalid/stream', blob: async () => new Blob(['0000ftypisom'], { type: 'video/mp4' }) })
    f.ctx.FileReader = class { readAsDataURL(blob) { this.result = 'data:' + blob.type + ';base64,AAAA'; this.onload() } }
    assert.equal((await f.run(mx.MEDIA(BIG, '31')))?.mime, 'video/mp4')
})

test('MAX edits long text with a generated link preview, preserving files by rejecting unsupported edits', async () => {
    const url = 'https://test.invalid/'
    const text = ('Длинный текст с переносом\n').repeat(85) + url
    const f = fakeMax({ history: [msg(BIG, { sender: ME, text, attaches: [{ _type: 'SHARE', url }] }),
        msg(7, { sender: ME, text: 'Фото', attaches: [{ _type: 'PHOTO', baseUrl: url }] })] })
    await f.run(mx.data.HISTORY('Олег Т'))
    f.ctx.window.__ciPeerOverride = 'Олег Т'
    assert.equal(await f.run(mx.EDIT(BIG, 'Теперь ' + text)), true)
    assert.equal(await f.run(mx.EDIT('7', 'Без файла')), false)
    assert.deepEqual(f.asked.filter(a => a.opcode === 67).map(a => a.payload.text), ['Теперь ' + text])
})

test('MAX requests posts after a quoted message and keeps channel history unread', async () => {
    const f = fakeMax({ history: [msg(7), msg(8)] })
    const data = await f.run(mx.data.HISTORY('Олег Т', 0, 1700000000000))
    assert.ok(f.asked.find(a => a.opcode === 49).payload.forward > 0)
    assert.equal(data.atEnd, false)
    assert.equal(data.readTarget, null)
})
