'use strict'
const test = require('node:test')
const assert = require('node:assert/strict')
const { notifiedChat, notifiedRow } = require('../../renderer/all-inbox/notice')
const { pickNotificationTarget } = require('../../renderer/notif-target')
const { noticePeer, whatsappPeer, waNoticeSource } = require('../../shared/notice-peer')
const vm = require('node:vm')

const work = { messengerId: 'work', key: '17', title: 'Анна' }
const own = { ...work, messengerId: 'own' }
const group = { messengerId: 'work', key: '-28', title: 'Команда' }
const notice = { messengerId: 'work', title: 'Анна' }

test('WhatsApp notification metadata is scoped to the site, bounded and forwarded without the raw data', () => {
    const get = (data, hostname = 'web.whatsapp.com') => JSON.parse(JSON.stringify(vm.runInNewContext(
        waNoticeSource('data'), { self: { location: { hostname } }, data }
    )))
    const key = { remote: { _serialized: '444@lid' }, _serialized: 'false_444@lid_X' }
    assert.deepEqual(get({ messageKey: key, other: 'ignored' }), { peer: '444@lid', messageId: key._serialized })
    assert.deepEqual(get({ chatId: '123-45@g.us' }), { peer: '123-45@g.us', messageId: '' })
    assert.deepEqual(get({ msgId: { remote: '123@lid', id: 'ABC' } }), { peer: '123@lid', messageId: 'ABC' })
    assert.deepEqual(get({ messageKey: { id: 'X', remote: '123@lid' } }), { peer: '123@lid', messageId: 'X' })
    assert.deepEqual(get({ messageKey: key }, 'notwhatsapp.com'), {})
    assert.deepEqual(get({ chatId: '<a>', messageId: 'x'.repeat(180) }), { peer: '', messageId: '' })
    assert.equal(noticePeer('444@lid'), '444@lid')
    assert.equal(noticePeer('-12345'), '-12345')
    assert.equal(noticePeer('444@evil.com'), '')
    assert.equal(whatsappPeer('false_123-45@g.us_123_555@c.us'), '123-45@g.us')
    assert.equal(whatsappPeer('prefix_123@lid'), '')
})

test('a muted site wakes the inbox without forwarding notification content or generating a fallback loop', async t => {
    const { createWebviewNotifyApi } = require('../../renderer/webview-notify')
    global.document = new EventTarget()
    t.after(() => { delete global.document })
    const updates = []
    global.document.addEventListener('inbox-message', e => updates.push(e.detail))
    const api = createWebviewNotifyApi({
        state: { lastSiteNotifyAt: {} }, store: { get: () => ({}) }, isMessengerMuted: () => true
    })
    await api.sendPushNotificationFromSite({ id: 'm1' }, { title: 'Test', body: 'Private' })
    await api.sendPushNotificationFromSite({ id: 'm1' }, { tag: 'unread-fallback' })
    assert.deepEqual(updates, [{ messengerId: 'm1' }])
})

test('a WhatsApp tag reaches both the bell and the popup, without being treated as an id on other sites', async t => {
    const { createWebviewNotifyApi } = require('../../renderer/webview-notify')
    const old = global.window
    global.window = {}
    t.after(() => { if (old === undefined) delete global.window; else global.window = old })
    const popup = [], bell = []
    const api = createWebviewNotifyApi({
        state: { lastSiteNotifyAt: {} }, store: { get: () => ({ notifSound: false }) },
        isMessengerMuted: () => false, invokeIpc: async () => null,
        ipcRenderer: { send: (event, item) => { if (event === 'show-notification') popup.push(item) } },
        addMessengerNotification: (...args) => bell.push(args.slice(7))
    })
    const tag = 'false_112233@c.us_XY'
    for (const host of ['web.whatsapp.com', 'web.max.ru']) {
        await api.sendPushNotificationFromSite({ id: host, url: 'https://' + host + '/' }, { title: 'Тест', body: 'Текст', tag })
    }
    assert.deepEqual(bell, [['112233@c.us', tag], ['', '']])
    assert.deepEqual(popup.map(p => [p.peer, p.messageId]), bell)
})

test('WhatsApp routes the serialized message to the exact chat in this account, even with ambiguous titles', () => {
    const first = { ...work, key: '10010010000@c.us' }
    const second = { ...work, key: '20020020000@lid' }
    const team = { ...group, key: '122-456@g.us' }
    const pick = extra => notifiedChat([first, second, team, { ...first, messengerId: 'own' }], 'whatsapp', { ...notice, ...extra })
    assert.equal(pick({ messageId: 'false_10010010000@s.whatsapp.net_ABC' }), first)
    assert.equal(pick({ peer: second.key }), second)
    assert.equal(pick({ peer: second.key, messageId: 'false_10010010000@c.us_X' }), null)
    assert.equal(pick({ messageId: 'false_122-456@g.us_ABC_10010010000@c.us' }), team)
    assert.equal(pick({ peer: '111@lid', title: team.title }), null)
    assert.equal(pick({ title: 'Анна' }), null)
    assert.equal(pick({ title: '\u2067Команда\u2069' }), team)
    assert.equal(pick({ title: '+1 (001) 001-00-00' }), first)
})

test('WhatsApp matches a confirmed second identifier without guessing by display name', () => {
    const me = { ...work, key: '123@lid', aliases: ['99999@c.us'] }
    const other = { ...work, key: '456@lid' }
    const pick = (extra, chats = [me, other]) => notifiedChat(chats, 'whatsapp', { ...notice, ...extra })
    assert.equal(pick({ peer: '99999@s.whatsapp.net' }), me)
    assert.equal(pick({ peer: me.key, messageId: 'false_99999@c.us_ABC' }), me)
    assert.equal(pick({ peer: other.key, messageId: 'false_99999@c.us_ABC' }), null)
    assert.equal(pick({ peer: '99999@c.us' }, [me, { ...other, aliases: me.aliases }]), null)
    assert.equal(pick({ title: '+99 999' }), me)
    assert.equal(pick({ peer: '99999@c.us' }, [{ ...me, key: '123@g.us' }]), null)
})

test('WhatsApp uses only the chat key of structured notices', () => {
    const data = { key: { remoteJid: { user: '123', server: 'lid' }, _serialized: 'false_123@lid_T' }, private: 'drop' }
    const result = vm.runInNewContext(waNoticeSource('data'), { self: { location: { hostname: 'web.whatsapp.com' } }, data })
    assert.deepEqual({ ...result }, { peer: '123@lid', messageId: 'false_123@lid_T' })
})

test('replies can target my photo, an album member or a WhatsApp stanza, never an ambiguous or later message', () => {
    const { quoteRow } = require('../../renderer/all-inbox/notice')
    const photo = { id: '1+2', type: 'msg', out: true, album: [{ mid: '1' }, { mid: '2' }] }
    const chat = { id: 'false_777@lid_ABC', type: 'msg' }
    const reply = { id: '3', type: 'msg' }
    const rows = [photo, chat, reply, { id: '4', type: 'msg' }]
    const find = replyId => quoteRow(rows, { ...reply, replyId })
    assert.equal(find('2'), photo)
    assert.equal(find('ABC'), chat)
    assert.equal(find('4'), null)
    assert.equal(find('BC'), null)
    assert.equal(find(''), null)
    rows.unshift({ id: 'true_777@lid_ABC', type: 'msg' })
    assert.equal(find('ABC'), null)
})

test('WhatsApp: a short notification id or alternate key finds the same stanza within this chat only', () => {
    const { quoteRow } = require('../../renderer/all-inbox/notice')
    const row = { type: 'msg', id: 'false_777@lid_ABC', text: 'Фото' }
    const reply = { type: 'msg', id: 'q', replyId: 'false_888@c.us_ABC' }
    assert.equal(notifiedRow([row], { messageId: 'ABC' }), row)
    assert.equal(quoteRow([row, reply], reply), row)
    assert.equal(quoteRow([row, reply], { ...reply, replyId: 'true_888@c.us_ABC' }), null)
    assert.equal(quoteRow([row, reply], { ...reply, replyId: 'false_123@g.us_ABC' }), null)
})

test('notification choice is per account and leaves already detached tabs alone', () => {
    const state = { splitMode: true, activeTabId: 'work', splitTabId: 'own', splitLayout: '2col' }
    const pick = choice => pickNotificationTarget({ state, id: 'work', choice }).kind
    assert.equal(pick(''), 'pane')
    assert.equal(pick('inbox'), 'inbox')
    state.detachedTabs = new Set(['work'])
    assert.equal(pick('inbox'), 'window')
})

test('same name in two accounts, duplicate contacts, and count-only notices', () => {
    assert.equal(notifiedChat([own, work], 'max', notice), work)
    assert.equal(notifiedChat([own], 'max', notice), null)
    assert.equal(notifiedChat([work, { ...work, key: '22' }], 'whatsapp', notice), null)
    assert.equal(notifiedChat([work], 'max', { ...notice, kind: 'count' }), null)
    assert.equal(notifiedChat([work], 'max', { ...notice, title: 'Ан' }), null)
})

test('Telegram group and topic notifications never open the sender instead of the group', () => {
    const pick = data => notifiedChat([work, own, group], 'telegram', { ...notice, ...data })
    assert.equal(pick({ peer: '-28' }), group)
    assert.equal(pick({ peer: '239' }), null)
    assert.equal(pick({ title: 'Анна @ Команда ➜ Работа' }), group)
    assert.equal(pick({ title: 'Обсуждения (Команда)' }), group)
    assert.equal(pick({ title: 'Анна @ Закрытая группа' }), null)
})

test('jump only to a matching incoming message, never a repeated phrase, a day or a draft', () => {
    const row = { type: 'msg', id: '4', text: 'Текст сообщения', author: 'Анна' }
    const rows = [row, { ...row, id: '5', out: true }, { ...row, id: '6', pending: 'failed' }, { ...row, id: '7', type: 'day' }]
    assert.equal(notifiedRow(rows, { body: 'Текст  сообщения' }), row)
    assert.equal(notifiedRow(rows, { body: 'Анна: Текст сообщения' }), row)
    assert.equal(notifiedRow(rows, { body: 'Текст' }), null)
    assert.equal(notifiedRow(rows, { body: row.text, messageId: '5' }), null)
    rows.push({ ...row, id: '9' })
    assert.equal(notifiedRow(rows, { body: row.text }), null)
    assert.equal(notifiedRow(rows, { messageId: '4' }), row)
})
