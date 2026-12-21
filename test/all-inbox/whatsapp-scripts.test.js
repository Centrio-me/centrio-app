const test = require('node:test')
const assert = require('node:assert/strict')
const vm = require('node:vm')
const { chatAdapterFor } = require('../../renderer/all-inbox/chat-adapters')

const wa = chatAdapterFor('whatsapp')

test('the WhatsApp page scripts are valid JavaScript', () => {
    for (const code of [wa.CHAT, wa.MEDIA('ABC123'), wa.FILE('ABC123'), wa.FULL_PICTURE('ABC123')]) assert.doesNotThrow(() => new vm.Script(code))
})

test('a file is downloaded with its type given, or WhatsApp refuses voice messages and pictures as octet-stream', () => {
    // the type is in the options of every download (Oleg, 2026-11-17: voice messages and pictures did not work)
    for (const code of [wa.MEDIA('ABC123'), wa.FULL_PICTURE('ABC123'), wa.CHAT]) assert.ok(code.includes('mimetype: m.mimetype'), 'mimetype is passed')
})

test('pictures sent together (an album) are read picture by picture, with the album itself left out', () => {
    assert.ok(wa.CHAT.includes("am.type === 'album'"))
    assert.ok(wa.CHAT.includes('k.parentMsgKey.id === aid'))
    // the pictures of the album are not taken from the page's picture of the whole album
    assert.ok(wa.CHAT.includes('!entries[i].kid'))
})

test('a round video message (ptv) is a video, drawn round', () => {
    assert.ok(wa.CHAT.includes("ptv: 'video'"))
    assert.ok(wa.CHAT.includes("round: type === 'ptv'"))
})

// a video WhatsApp has deleted from its server is told at once, not after a wait and a jump to the tab (2026-11-23)
function mediaAnswer(stage) {
    const msg = { id: { _serialized: 'ABC', id: 'ABC' }, type: 'video', mimetype: 'video/mp4', mediaData: { mediaStage: stage } }
    const C = { Chat: { getActive: () => ({ msgs: { getModelsArray: () => [msg] } }) } }
    // a page WhatsApp has finished loading
    const sandbox = { window: { require: () => C, __ciWaReady: true }, Promise, Blob, Proxy, AbortController, URL, setTimeout, Date, fetch: async () => ({ ok: false }) }
    sandbox.window.window = sandbox.window
    return vm.runInNewContext(wa.MEDIA('ABC'), sandbox)
}

test('a video missing from WhatsApp answers "gone" at once', async () => {
    assert.equal(JSON.stringify(await mediaAnswer('ERROR_MISSING')), JSON.stringify({ gone: 'missing' }))
})

test('a video WhatsApp wants from the phone answers "gone: phone" when the wait ends with nothing', () => {
    assert.ok(wa.MEDIA('ABC').includes("mediaStage === 'NEED_POKE') return { gone: 'phone' }"))
})

// ── 3.16.1 (Oleg, 2026-12-07): chats missing from the list, and earlier messages that never came ──
const { adapterFor } = require('../../renderer/all-inbox/adapters')
const waList = adapterFor('https://web.whatsapp.com/')

function listTitles(chats, raw = false) {
    const C = { Chat: { getModelsArray: () => chats }, Contact: { get: () => null } }
    const sandbox = { window: { require: () => C }, document: { querySelectorAll: () => [], querySelector: (s) => (s === '#pane-side, #main' ? {} : null) }, Date, Promise, Object, setTimeout }
    sandbox.window.window = sandbox.window
    const list = [...vm.runInNewContext(waList.LIST, sandbox)]
    return raw ? list : list.map(c => c.title)
}

test('only private WhatsApp rows carry verified alternate contact identifiers into the merged list', () => {
    const { mergeInbox } = require('../../renderer/all-inbox/merge')
    const { notifiedChat } = require('../../renderer/all-inbox/notice')
    const contact = { name: 'Test', phoneNumber: { _serialized: '77777@c.us' } }
    const chats = listTitles(['lid', 'g.us'].map(server => ({ id: { _serialized: '123@' + server, server }, contact, t: 10 })), true)
    const result = mergeInbox([{ messenger: { id: 'm', service: 'whatsapp' }, chats }], Date.now())
    assert.equal(notifiedChat(result, 'whatsapp', { messengerId: 'm', peer: '77777@c.us' })?.key, '123@lid')
    assert.equal(chats[1].aliases?.length || 0, 0)
})

test('a chat with someone not in the contacts is listed under the name they gave themselves, or the number', () => {
    const chat = (user, server, contact, extra = {}) => ({ id: { _serialized: `${user}@${server}`, user, server }, t: 100, contact, ...extra })
    assert.deepEqual(listTitles([
        chat('79990001122', 'c.us', { name: 'Дарья' }),
        chat('79990003344', 'c.us', { pushname: 'Олег' }),
        chat('79990005566', 'c.us', {}),
        chat('123456789012345', 'lid', { pushname: 'Мария' }),
        chat('98765', 'lid', {}),
    ]), ['Дарья', 'Олег', '+79990005566', 'Мария'])
})

function older({ held, limit, noEarlier = false }) {
    const loads = []
    const active = { id: { _serialized: 'chat@c.us' }, msgs: { msgLoadState: { noEarlierMsgs: noEarlier, isLoadingEarlierMsgs: false } } }
    const C = { Chat: { getActive: () => active } }
    // WhatsApp's loader takes { chat }: given the chat itself it throws (checked on WhatsApp Web, 2026-12-08)
    const loader = { loadEarlierMsgs: (arg) => { if (!arg || arg.chat !== active) throw new TypeError('pendingInitialLoading'); loads.push(arg); return Promise.resolve([]) } }
    const rows = Array.from({ length: held }, () => ({ scrollIntoView() {} }))
    const sandbox = {
        window: { require: (name) => (name === 'WAWebChatLoadMessages' ? loader : C), __ciWaLimit: limit == null ? undefined : { at: 'chat@c.us', n: limit } },
        document: { querySelector: () => rows[0] || null, querySelectorAll: () => rows },
        Promise,
        Date,
    }
    sandbox.window.window = sandbox.window
    const answer = vm.runInNewContext(wa.OLDER, sandbox)
    return { answer, loads: loads.length, limit: sandbox.window.__ciWaLimit.n }
}

test('a scroll to the top shows more of what the page holds before asking WhatsApp for earlier messages', () => {
    assert.deepEqual(older({ held: 300, limit: 120 }), { answer: true, loads: 0, limit: 200 })
})

test('once all the page holds is shown, WhatsApp loads earlier messages with its own command', () => {
    assert.deepEqual(older({ held: 140, limit: 120 }), { answer: true, loads: 1, limit: 200 })
})

test('a chat whose whole history is loaded is not asked again', () => {
    assert.deepEqual(older({ held: 40, limit: 120, noEarlier: true }), { answer: true, loads: 0, limit: 200 })
})

test('the read messages grow with each scroll to the top, up to a thousand', () => {
    assert.equal(older({ held: 2000, limit: 1000 }).limit, 1000)
    assert.ok(wa.CHAT.includes('rows.length - __waLimit(active).n'))
})

test('a chat opened with only its last messages asks WhatsApp for earlier ones at once', () => {
    assert.ok(wa.CHAT.includes('active.msgs.length < 40) __waEarlier(active)'))
    assert.ok(wa.CHAT.includes('L.loadEarlierMsgs({ chat: chat })'))
})

// 3.16.1 (Oleg, 2026-12-08): WhatsApp Web did not finish loading while «Все мессенджеры» was open — the list asked for
// WhatsApp's modules every 2 s while the page was still starting
test('nothing of WhatsApp is asked for before its page has drawn the chat list or a chat', () => {
    let asked = 0
    const sandbox = { window: { require: () => { asked++; return { Chat: { getModelsArray: () => [] } } } }, document: { querySelectorAll: () => [], querySelector: () => null }, Date, Promise, Object, setTimeout }
    sandbox.window.window = sandbox.window
    assert.deepEqual([...vm.runInNewContext(waList.LIST, sandbox)], [])
    assert.equal(asked, 0)
    assert.equal(vm.runInNewContext(require('../../renderer/all-inbox/tab-home').CURRENT.whatsapp, sandbox), '')
    assert.equal(asked, 0)
})
