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
    assert.deepEqual(get({ messageKey: key }, 'notwhatsapp.com'), {})
    assert.deepEqual(get({ chatId: '<a>', messageId: 'x'.repeat(180) }), { peer: '', messageId: '' })
    assert.equal(noticePeer('444@lid'), '444@lid')
    assert.equal(noticePeer('-12345'), '-12345')
    assert.equal(noticePeer('444@evil.com'), '')
    assert.equal(whatsappPeer('false_123-45@g.us_123_555@c.us'), '123-45@g.us')
    assert.equal(whatsappPeer('prefix_123@lid'), '')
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
