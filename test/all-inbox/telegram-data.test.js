// «Все мессенджеры» 4.0: a Telegram chat is read from Telegram's own data by its id (data/telegram-data.js). The page
// scripts run here against a small stand-in of Telegram's store.
const test = require('node:test')
const assert = require('node:assert/strict')
const vm = require('node:vm')
const { HISTORY, OLDER, SEND, SEND_FILES, READ, TOPICS } = require('../../renderer/all-inbox/data/telegram-data')

const ME = 100
const USER = 200
const GROUP = -300

test('Telegram forwarded channel headers, cross-channel quotes and linked text keep their distinct destinations', async () => {
    const { buildTimeline } = require('../../renderer/all-inbox/timeline')
    const source = { _: 'peerChannel', channel_id: 555 }
    const t = fakeTelegram({ peers: { [-555]: { title: 'Канал' } }, history: { [GROUP]: [
        msg(1, { message: 'Важное', fwd_from: { from_id: source, channel_post: 73 } }),
        msg(2, { message: 'Ответ', reply_to: { reply_to_peer_id: source, reply_to_msg_id: 78, quote_text: 'Цитата' } }),
        msg(3, { message: 'Читайте здесь', entities: [{ _: 'messageEntityTextUrl', offset: 8, length: 5, url: 'https://t.me/newsroom/15' }] }),
        msg(4, { message: 'Обычная пересылка', fwd_from: { from_name: 'Пользователь' } })
    ] } })
    const data = await t.run(HISTORY(GROUP))
    const rows = buildTimeline(data.messages, Date.now()).filter(m => m.type === 'msg')
    assert.equal(rows[0].forwardUrl, 'https://t.me/c/555/73')
    assert.equal(rows[1].reply, 'Цитата')
    assert.equal(rows[1].replyUrl, 'https://t.me/c/555/78')
    assert.deepEqual(rows[2].channelLinks, [{ offset: 8, length: 5, url: 'https://t.me/newsroom/15' }])
    assert.ok(!rows[3].forwardUrl)
})

test('anchored Telegram history requests the post itself and does not mark the latest messages read', async () => {
    const t = fakeTelegram({ peers: {}, history: { [GROUP]: [msg(51, { message: 'Текст' })] } })
    const page = await t.run(HISTORY(GROUP, 0, 51))
    assert.equal(t.calls.getHistory[0].offsetId, 51)
    assert.ok(t.calls.getHistory[0].backLimit > 0)
    assert.equal(page.atEnd, false)
    assert.equal(page.readTarget, null)
    await t.run(HISTORY(GROUP))
    assert.equal(t.calls.getHistory[1].offsetId, undefined)
})

function fakeTelegram({ peers, history, dialog = {}, canSend = true, topics = [], threads = {} }) {
    const calls = { sendText: [], readHistory: [], getHistory: [], sendFile: [] }
    const managers = {
        appUsersManager: { getUser: async (id) => peers[id] || null },
        appChatsManager: { getChat: async (id) => peers[-id] || null },
        dialogsStorage: {
            getDialogOnly: async () => dialog,
            getDialogs: async (o) => { calls.getDialogs = o; return { dialogs: topics, count: topics.length } },
            getForumTopic: (peerId, id) => topics.find((t) => t.id === id)
        },
        appMessagesManager: {
            getHistory: async (o) => { calls.getHistory.push(o); const all = (o.threadId ? threads[o.threadId] : history[o.peerId]) || []; const mids = all.map((m) => m.mid).sort((a, b) => b - a).slice(0, o.limit); return { history: mids, count: all.length, isEnd: { top: mids.length >= all.length } } },
            getMessageByPeer: async (peerId, mid) => [...Object.values(threads).flat(), ...(history[peerId] || [])].find((m) => m.mid === mid) || null,
            reloadMessages: async () => [],
            canSendToPeer: async () => canSend,
            sendText: async (o) => { calls.sendText.push(o) },
            sendFile: async (o) => {
                if (o.file.name === 'bad.bin') throw new Error('no')
                const mid = 0.001 * (calls.sendFile.length + 1)
                calls.sendFile.push({ ...o, file: o.file.name, type: o.file.type })
                // Telegram says later whether it went; a photo it does not take as a photo fails
                setTimeout(() => emit(o.file.name === 'odd.png' && o.isMedia ? 'message_error' : 'message_sent', { tempId: mid }), 5)
                return { message: { mid } }
            },
            readHistory: async (o) => { calls.readHistory.push(o) }
        }
    }
    const handlers = {}
    const emit = (name, e) => (handlers[name] || []).forEach((h) => h(e))
    const window = { rootScope: { managers, myId: ME, addEventListener: (n, h) => (handlers[n] = handlers[n] || []).push(h), removeEventListener: (n, h) => { handlers[n] = (handlers[n] || []).filter((x) => x !== h) } } }
    window.window = window
    const ctx = vm.createContext({ ...window, window, Promise, Date, Math, String, Number, Array, Object, JSON, setTimeout })
    // copied out of the page realm, as executeJavaScript does
    const run = async (code) => { const v = await vm.runInContext(code, ctx); return v === undefined ? v : JSON.parse(JSON.stringify(v)) }
    return { run, calls, ctx }
}

const msg = (mid, extra = {}) => ({ _: 'message', mid, date: 1765180800 + mid, message: '', pFlags: {}, ...extra })

test('Telegram transcribes the inbox voice in its own peer while the tab shows another chat', async () => {
    const adapter = require('../../renderer/all-inbox/chat-adapters').chatAdapterFor('telegram')
    const voice = peerId => msg(81, { id: 9, peerId, media: { document: { attributes: [
        { _: 'documentAttributeAudio', pFlags: { voice: true } }
    ] } } })
    const t = fakeTelegram({ peers: {}, history: { [USER]: [voice(USER)], [GROUP]: [voice(GROUP)] } })
    t.ctx.window.__ciPeerOverride = GROUP
    t.ctx.window.appImManager = { chat: { peerId: USER } }
    t.ctx.document = { querySelector: () => null }
    const requests = []
    const manager = t.ctx.rootScope.managers.appMessagesManager
    manager.transcribeAudio = async (m, wait) => {
        requests.push([m.peerId, m.id, wait])
        return { text: 'Текст группы', pFlags: {} }
    }
    assert.equal(await t.run(adapter.TRANSCRIBE('81')), 'Текст группы')
    assert.equal(await t.run(adapter.TRANSCRIBE('82')), null)
    assert.deepEqual(requests, [[GROUP, 9, true]])
    assert.equal(t.ctx.window.appImManager.chat.peerId, USER)
})

test('Telegram never uses the matching bubble of another peer, including after a failed transcription', async () => {
    const adapter = require('../../renderer/all-inbox/chat-adapters').chatAdapterFor('telegram')
    const t = fakeTelegram({ peers: {}, history: { [GROUP]: [msg(7, { peerId: GROUP, id: 7 })] } })
    t.ctx.window.__ciPeerOverride = GROUP
    t.ctx.window.appImManager = { chat: { peerId: USER } }
    const bubble = { getAttribute: () => '', innerText: 'Другой чат', querySelector: () => bubble }
    t.ctx.document = bubble
    const manager = t.ctx.rootScope.managers.appMessagesManager
    assert.equal(await t.run(adapter.TRANSCRIBE('7')), null)
    manager.transcribeAudio = async () => { throw Error('unavailable') }
    assert.equal(await t.run(adapter.TRANSCRIBE('7')), null)
    manager.transcribeAudio = async () => ({ text: 'Промежуточный текст', pFlags: { pending: true } })
    assert.equal(await t.run(adapter.TRANSCRIBE('7')), null)
})

test('Telegram never acknowledges a newer message that arrived after the visible snapshot', async () => {
    const dialog = { unread_count: 1, top_message: 48 }
    const tg = fakeTelegram({ peers: {}, history: { [USER]: [msg(48, { message: 'visible' })] }, dialog })
    const first = await tg.run(HISTORY(USER))
    assert.equal(first.readTarget, 48)
    dialog.top_message = 49
    assert.equal(await tg.run(READ(USER, 0, first.readTarget)), false)
    assert.equal(tg.calls.readHistory.length, 0)
    assert.equal(await tg.run(READ(USER, 0, 49)), true)
    assert.deepEqual({ ...tg.calls.readHistory[0] }, { peerId: USER, maxId: 49 })
})

test('Telegram tracks the end of each topic separately and ignores overlapping history ids', async () => {
    const tg = fakeTelegram({ peers: {}, history: {}, topics: [{ id: 5, unread_count: 2, top_message: 81 }],
        threads: { 5: [msg(80, { message: 'same' }), msg(80, { message: 'same' })] } })
    const page = await tg.run(HISTORY(GROUP, 5))
    assert.equal(page.messages.length, 1)
    assert.equal(page.readTarget, 80)
    assert.equal(await tg.run(READ(GROUP, 5, page.readTarget)), false)
    assert.equal(tg.calls.readHistory.length, 0)
})

test('Telegram does not report a file as delivered when the upload result never arrived', async () => {
    const tg = fakeTelegram({ peers: {}, history: {} })
    let ms = 10000
    Object.assign(tg.ctx, { File: class {}, atob: () => 'x', Date: { now() { ms += 200000; return ms } } })
    const result = await tg.run(SEND_FILES(USER, [{ name: 'slow.txt', data: 'eA==', mime: 'text/plain' }], '', true, ''))
    assert.equal(result, 'unsure')
    assert.equal(tg.calls.sendFile.length, 1)
})

test('a chat is read by its id: text, side, read ticks, formatting and the person', async () => {
    const tg = fakeTelegram({
        peers: { [USER]: { first_name: 'Аня', last_name: 'К', status: { _: 'userStatusOnline' } } },
        history: { [USER]: [
            msg(1, { fromId: USER, message: 'привет **не жирный**' }),
            msg(2, { fromId: ME, pFlags: { out: true }, message: 'жирный и курсив', entities: [{ _: 'messageEntityBold', offset: 0, length: 6 }, { _: 'messageEntityItalic', offset: 9, length: 6 }] }),
            msg(3, { fromId: ME, pFlags: { out: true }, message: 'ещё' })
        ] },
        dialog: { read_outbox_max_id: 2 }
    })
    const r = await tg.run(HISTORY(USER))
    assert.equal(r.title, 'Аня К')
    assert.equal(r.subtitle, 'в сети')
    assert.equal(r.canWrite, true)
    assert.equal(r.atEnd, true)
    assert.equal(r.atStart, true)
    assert.deepEqual(r.messages.map((m) => m.id), ['1', '2', '3'])
    assert.equal(r.messages[0].out, false)
    assert.equal(r.messages[0].text, 'привет **не жирный**')
    assert.equal(r.messages[0].marked, '')
    assert.equal(r.messages[1].marked, '**жирный** и __курсив__')
    assert.equal(r.messages[1].read, true)
    assert.equal(r.messages[2].read, false)
    // in a chat with one person nobody's name stands over the messages
    assert.equal(r.messages[0].author, '')
})

test('in a group the author is named, service messages are events, an album is one message', async () => {
    const photo = (id) => ({ _: 'messageMediaPhoto', photo: { id, sizes: [{ _: 'photoSize', type: 'x', w: 800, h: 600 }] } })
    const tg = fakeTelegram({
        peers: { [GROUP]: { title: 'Команда', participants_count: 3, pFlags: {} }, [USER]: { first_name: 'Олег' } },
        history: { [GROUP]: [
            { _: 'messageService', mid: 1, date: 1, fromId: USER, action: { _: 'messageActionChatAddUser' }, pFlags: {} },
            msg(2, { fromId: USER, grouped_id: 'g1', media: photo(1) }),
            msg(3, { fromId: USER, grouped_id: 'g1', media: photo(2), message: 'фото с выезда' }),
            msg(4, { fromId: USER, reply_to: { reply_to_msg_id: 3 }, message: 'ответ' })
        ] }
    })
    const r = await tg.run(HISTORY(GROUP))
    assert.equal(r.title, 'Команда')
    assert.equal(r.subtitle, '3 участника')
    assert.equal(r.messages[0].kind, 'service')
    assert.match(r.messages[0].text, /^Олег добавил/)
    const album = r.messages[1]
    assert.equal(album.kind, 'photo')
    assert.equal(album.album.length, 2)
    assert.equal(album.text, 'фото с выезда')
    assert.equal(album.author, 'Олег')
    assert.equal(r.messages[2].reply, 'фото с выезда')
    assert.equal(r.messages[2].replyTitle, 'Олег')
    assert.equal(r.messages[2].replyId, '3')
    assert.equal(r.messages.length, 3)
})

test('voice, video, file, sticker and poll keep their kinds', async () => {
    const doc = (attributes, extra = {}) => ({ _: 'messageMediaDocument', document: { _: 'document', attributes, size: 2048, thumbs: [], ...extra } })
    const tg = fakeTelegram({
        peers: { [USER]: { first_name: 'Аня' } },
        history: { [USER]: [
            msg(1, { media: doc([{ _: 'documentAttributeAudio', duration: 65, pFlags: { voice: true }, waveform: [1, 2, 3] }]) }),
            msg(2, { media: doc([{ _: 'documentAttributeVideo', duration: 9, w: 320, h: 320, pFlags: { round_message: true } }]) }),
            msg(3, { media: doc([{ _: 'documentAttributeFilename', file_name: 'отчёт.pdf' }]) }),
            msg(4, { media: doc([{ _: 'documentAttributeSticker' }], { mime_type: 'application/x-tgsticker' }) }),
            msg(5, { media: { _: 'messageMediaPoll', poll: { question: 'Когда?', answers: [{ text: 'Сегодня', option: [0] }], pFlags: {} }, results: {} } })
        ] }
    })
    const r = await tg.run(HISTORY(USER))
    assert.deepEqual(r.messages.map((m) => m.kind), ['voice', 'video', 'file', 'sticker', 'poll'])
    assert.equal(r.messages[0].duration, '1:05')
    assert.deepEqual(r.messages[0].waveBytes, [1, 2, 3])
    assert.equal(r.messages[1].round, true)
    assert.equal(r.messages[2].name, 'отчёт.pdf')
    assert.equal(r.messages[2].size, '2 КБ')
    assert.equal(r.messages[4].poll.question, 'Когда?')
})

test('earlier messages: the window grows until Telegram says the chat begins', async () => {
    const many = Array.from({ length: 150 }, (_, i) => msg(i + 1, { message: `m${i + 1}` }))
    const tg = fakeTelegram({ peers: { [USER]: { first_name: 'Аня' } }, history: { [USER]: many } })
    let r = await tg.run(HISTORY(USER))
    assert.equal(r.messages.length, 60)
    assert.equal(r.messages[59].id, '150')
    assert.equal(r.atStart, false)
    assert.equal(await tg.run(OLDER(USER)), true)
    r = await tg.run(HISTORY(USER))
    assert.equal(r.messages.length, 120)
    await tg.run(OLDER(USER))
    r = await tg.run(HISTORY(USER))
    assert.equal(r.messages.length, 150)
    assert.equal(r.atStart, true)
    assert.equal(await tg.run(OLDER(USER)), false)
})

test('sending goes to the chat by its id, with the reply and the marks as entities', async () => {
    const tg = fakeTelegram({ peers: {}, history: {} })
    assert.equal(await tg.run(SEND(USER, 'жирный текст', { replyTo: '42+x', entities: [{ _: 'messageEntityBold', offset: 0, length: 6 }] })), true)
    const o = tg.calls.sendText[0]
    assert.equal(o.peerId, USER)
    assert.equal(o.text, 'жирный текст')
    assert.equal(o.replyToMsgId, 42)
    assert.equal(o.noMarkdown, true)
    assert.equal(o.entities[0]._, 'messageEntityBold')
})

test('reading marks the chat read up to its newest message only when there is something unread', async () => {
    const tg = fakeTelegram({ peers: {}, history: {}, dialog: { unread_count: 2, top_message: 77 } })
    assert.equal(await tg.run(READ(USER)), true)
    assert.deepEqual({ ...tg.calls.readHistory[0] }, { peerId: USER, maxId: 77 })
    const none = fakeTelegram({ peers: {}, history: {}, dialog: { unread_count: 0, top_message: 77 } })
    assert.equal(await none.run(READ(USER)), false)
})

test('telegram data: photos and files go through Telegram\'s own sending of files, the words with the first', async () => {
    const tg = fakeTelegram({ peers: {}, history: {} })
    class File { constructor(parts, name, o) { this.name = name; this.type = o.type } }
    Object.assign(tg.ctx, { File, atob: (b) => Buffer.from(b, 'base64').toString('binary'), createImageBitmap: async () => ({ width: 800, height: 600 }), URL: { createObjectURL: () => 'blob:x' } })
    const files = [{ name: 'a.jpg', mime: 'image/jpeg', data: 'AAAA' }, { name: 'b.pdf', mime: 'application/pdf', data: 'AAAA' }]
    assert.equal(await tg.run(SEND_FILES(USER, files, '~~смотри~~', false, '77')), true)
    assert.deepEqual(JSON.parse(JSON.stringify(tg.calls.sendFile[0].entities)), [{ _: 'messageEntityStrike', offset: 0, length: 6 }])
    assert.equal(tg.calls.sendFile[1].entities, undefined)
    assert.deepEqual(tg.calls.sendFile.map((o) => [o.peerId, o.file, o.isMedia, o.caption || '', o.replyToMsgId || 0, o.width || 0]), [[USER, 'a.jpg', true, 'смотри', 77, 800], [USER, 'b.pdf', false, '', 0, 0]])
    // «как файл»: the photo goes as a file
    assert.equal(await tg.run(SEND_FILES(USER, [files[0]], '', true, '')), true)
    assert.equal(tg.calls.sendFile[2].isMedia, false)
    // nothing went: 'failed'; something went: 'unsure'
    assert.equal(await tg.run(SEND_FILES(USER, [{ name: 'bad.bin', mime: 'x/y', data: 'AA==' }], '', false, '')), 'failed')
    assert.equal(await tg.run(SEND_FILES(USER, [files[1], { name: 'bad.bin', mime: 'x/y', data: 'AA==' }], '', false, '')), 'unsure')
    // a photo Telegram refuses as a photo goes again as a file
    const before = tg.calls.sendFile.length
    assert.equal(await tg.run(SEND_FILES(USER, [{ name: 'odd.png', mime: 'image/png', data: 'AAAA' }], '', false, '')), true)
    assert.deepEqual(tg.calls.sendFile.slice(before).map((o) => o.isMedia), [true, false])
})

test('a group with topics: one topic is read on its own, the topic\'s first message is not an answer, and what is sent goes there', async () => {
    const tg = fakeTelegram({
        peers: { [GROUP]: { title: 'Форум', participants_count: 5, pFlags: { forum: true } }, [USER]: { first_name: 'Олег' } },
        history: { [GROUP]: [msg(1, { fromId: USER, message: 'в общей' }), msg(6, { fromId: USER, message: 'в теме', reply_to: { _: 'messageReplyHeader', reply_to_msg_id: 5, pFlags: { forum_topic: true } } })] },
        threads: { 5: [
            msg(6, { fromId: USER, message: 'в теме', reply_to: { _: 'messageReplyHeader', reply_to_msg_id: 5, pFlags: { forum_topic: true } } }),
            msg(7, { fromId: USER, message: 'ответ в теме', reply_to: { _: 'messageReplyHeader', reply_to_msg_id: 6, reply_to_top_id: 5, pFlags: { forum_topic: true } } })
        ] },
        topics: [
            { _: 'forumTopic', id: 5, title: 'Продажи 💰', unread_count: 2, top_message: 7 },
            { _: 'forumTopic', id: 1, title: 'General', unread_count: 0, top_message: 1, pFlags: { hidden: true } },
            { _: 'forumTopic', id: 9, title: 'Склад', unread_count: 0, top_message: 9 }
        ]
    })
    const all = await tg.run(HISTORY(GROUP))
    assert.equal(all.forum, true)
    assert.equal(tg.calls.getHistory[0].threadId, undefined)
    // in the whole group a message of a topic is not shown as an answer to the topic's first message
    assert.equal(all.messages[1].reply, '')
    assert.deepEqual(await tg.run(TOPICS(GROUP)), [{ id: '5', title: 'Продажи 💰', unread: 2 }, { id: '9', title: 'Склад', unread: 0 }])
    assert.equal(tg.calls.getDialogs.filterId, GROUP)
    const one = await tg.run(HISTORY(GROUP, 5))
    assert.equal(tg.calls.getHistory[1].threadId, 5)
    assert.deepEqual(one.messages.map((m) => m.text), ['в теме', 'ответ в теме'])
    assert.equal(one.messages[0].reply, '')
    assert.equal(one.messages[1].reply, 'в теме')
    // the topic has its own window of history
    assert.equal(await tg.run(OLDER(GROUP, 5)), false)
    await tg.run(SEND(GROUP, 'привет', { threadId: 5 }))
    assert.equal(tg.calls.sendText[0].threadId, 5)
    class File { constructor(parts, name, o) { this.name = name; this.type = o.type } }
    Object.assign(tg.ctx, { File, atob: (b) => Buffer.from(b, 'base64').toString('binary') })
    await tg.run(SEND_FILES(GROUP, [{ name: 'a.txt', mime: 'text/plain', data: Buffer.from('x').toString('base64') }], '', false, '', 5))
    assert.equal(tg.calls.sendFile[0].threadId, 5)
    assert.equal(await tg.run(READ(GROUP, 5)), true)
    assert.deepEqual({ ...tg.calls.readHistory[0] }, { peerId: GROUP, maxId: 7, threadId: 5 })
})

test('an album of photos sent as files is not drawn as videos; a real video in it still is', async () => {
    const doc = (attributes, mime) => ({ _: 'messageMediaDocument', document: { _: 'document', attributes, mime_type: mime, size: 4096, thumbs: [] } })
    const tg = fakeTelegram({
        peers: { [USER]: { first_name: 'Олег' } },
        history: { [USER]: [
            msg(1, { grouped_id: 'f1', media: doc([{ _: 'documentAttributeFilename', file_name: 'IMG_1.jpg' }], 'image/jpeg') }),
            msg(2, { grouped_id: 'f1', media: doc([{ _: 'documentAttributeFilename', file_name: 'IMG_2.png' }], 'image/png') }),
            msg(3, { grouped_id: 'f1', media: doc([{ _: 'documentAttributeVideo', duration: 5, w: 10, h: 10, pFlags: {} }], 'video/mp4') })
        ] }
    })
    const r = await tg.run(HISTORY(USER))
    const album = r.messages[0].album
    assert.equal(album.length, 3)
    assert.deepEqual(album.map((a) => a.video), [false, false, true])
    assert.ok(album[0].picture && album[1].picture, 'a photo-file keeps its key for the full-size click')
    assert.equal(album[2].picture, '')
})
