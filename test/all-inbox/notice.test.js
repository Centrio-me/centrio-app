'use strict'
const test = require('node:test')
const assert = require('node:assert/strict')
const { notifiedChat, notifiedRow } = require('../../renderer/all-inbox/notice')
const { pickNotificationTarget } = require('../../renderer/notif-target')

const work = { messengerId: 'work', key: '17', title: 'Анна' }
const own = { ...work, messengerId: 'own' }
const group = { messengerId: 'work', key: '-28', title: 'Команда' }
const notice = { messengerId: 'work', title: 'Анна' }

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
