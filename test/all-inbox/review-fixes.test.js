// Fixes from the 2026-12-12 review of «Все мессенджеры».
const test = require('node:test')
const assert = require('node:assert/strict')
const { parseUnread, mergeInbox } = require('../../renderer/all-inbox/merge')
const { createChannelMemory } = require('../../renderer/all-inbox/channel-memory')
const { chatAdapterFor } = require('../../renderer/all-inbox/chat-adapters')

test('MAX counters «1K» and «12+» are read as numbers, not cut at the letter', () => {
    assert.equal(parseUnread('1K'), 1000)
    assert.equal(parseUnread('2к'), 2000)
    assert.equal(parseUnread('12+'), 12)
    assert.equal(parseUnread('7'), 7)
    assert.equal(parseUnread(5), 5)
    assert.equal(parseUnread(''), 0)
    assert.equal(parseUnread(undefined), 0)
    assert.equal(parseUnread('abc'), 0)
    assert.equal(parseUnread(-3), 0)
})

test('the merged list carries the parsed counter', () => {
    const rows = mergeInbox([{ messenger: { id: 'm1', name: 'MAX' }, chats: [{ title: 'Чат', key: 'k', preview: 'x', unread: '1K' }] }], Date.now())
    assert.equal(rows[0].unread, 1000)
})

test('a chat named like an Object property has no remembered kind', () => {
    const data = {}
    const memory = createChannelMemory({ get: (k) => data[k] ?? null, set: (k, v) => { data[k] = v } })
    for (const name of ['constructor', 'toString', 'valueOf', '__proto__', 'hasOwnProperty']) {
        assert.equal(memory.kindOf('tab1', name), '', name)
    }
    assert.equal(memory.kindOf('constructor', 'x'), '')
    memory.remember('tab1', 'Новости', 'channel')
    assert.equal(memory.kindOf('tab1', 'Новости'), 'channel')
})

test('VK: a key that is not a conversation id never falls back to the tab\'s own conversation', () => {
    const vk = chatAdapterFor('vk').data
    for (const bad of ['', 'abc', '0', undefined, null, '12abc']) {
        assert.equal(vk.READ(bad), 'null', String(bad))
        assert.equal(vk.SEND(bad, 'hi'), 'null', String(bad))
        assert.equal(vk.OLDER(bad), 'null', String(bad))
    }
    assert.match(vk.READ('2000000001'), /__ciPeerOverride = 2000000001/)
    assert.match(vk.READ('-42'), /__ciPeerOverride = -42/)
})
