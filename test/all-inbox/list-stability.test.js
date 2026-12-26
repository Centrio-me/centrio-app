'use strict'
// node --test test/all-inbox
const test = require('node:test')
const assert = require('node:assert/strict')
const { acceptChats, holdOrder, SHRINK_MIN, SHRINK_STRIKES } = require('../../renderer/all-inbox/list-stability')

const many = (n, tag = 'c') => Array.from({ length: n }, (_, i) => ({ id: `${tag}${i}` }))

test('the first answer of a messenger is taken as it is', () => {
    const next = many(3)
    assert.deepEqual(acceptChats(undefined, next), { chats: next, strikes: 0 })
})

test('an empty or broken answer keeps the chats shown before', () => {
    const prev = many(5)
    assert.equal(acceptChats(prev, []).chats, prev)
    assert.equal(acceptChats(prev, null).chats, prev)
    assert.equal(acceptChats(undefined, null).chats, null)
})

test('a list that suddenly lost most of its chats is believed only when it repeats', () => {
    const prev = many(1300)
    const short = many(20)
    let r = { chats: prev, strikes: 0 }
    for (let i = 1; i < SHRINK_STRIKES; i++) {
        r = acceptChats(r.chats, short, r.strikes)
        assert.equal(r.chats, prev, `read ${i} keeps the full list`)
        assert.equal(r.strikes, i)
    }
    r = acceptChats(r.chats, short, r.strikes)
    assert.equal(r.chats, short, 'the same short answer again and again is the truth')
    assert.equal(r.strikes, 0)
})

test('a full answer after a short one resets the count', () => {
    const prev = many(100)
    const once = acceptChats(prev, many(10), 0)
    assert.equal(once.strikes, 1)
    const back = acceptChats(once.chats, many(98), once.strikes)
    assert.equal(back.strikes, 0)
    assert.equal(back.chats.length, 98)
})

test('small lists and ordinary changes are never held back', () => {
    const small = many(SHRINK_MIN - 1)
    assert.equal(acceptChats(small, many(2)).chats.length, 2)
    assert.equal(acceptChats(many(100), many(60)).chats.length, 60)
})

test('while held, the rows keep their places with fresh contents', () => {
    const held = [{ id: 'a', unread: 0 }, { id: 'b', unread: 0 }, { id: 'c', unread: 0 }]
    // b got a message and went to the top; a new chat n came
    const fresh = [{ id: 'n' }, { id: 'b', unread: 1 }, { id: 'a', unread: 0 }, { id: 'c', unread: 0 }]
    const out = holdOrder(fresh, held, 3)
    assert.deepEqual(out.map((c) => c.id), ['a', 'b', 'c'])
    assert.equal(out[1].unread, 1)
})

test('a chat gone meanwhile stays in its place until the hold ends', () => {
    const held = [{ id: 'a' }, { id: 'b', title: 'B' }]
    assert.deepEqual(holdOrder([{ id: 'a' }], held).map((c) => c.id), ['a', 'b'])
})

test('a list scrolled further fills up with the next chats', () => {
    const held = [{ id: 'a' }, { id: 'b' }]
    const fresh = [{ id: 'a' }, { id: 'x' }, { id: 'b' }, { id: 'y' }]
    assert.deepEqual(holdOrder(fresh, held, 4).map((c) => c.id), ['a', 'b', 'x', 'y'])
})

test('no hold gives the fresh list untouched', () => {
    const fresh = [{ id: 'a' }]
    assert.equal(holdOrder(fresh, null), fresh)
    assert.equal(holdOrder(fresh, []), fresh)
})

test('a partial single chat updates its row without losing the other dialogs', () => {
    const prev = many(8)
    const only = [{ id: 'c1', title: 'Updated' }]
    const result = acceptChats(prev, only, 5)
    assert.equal(result.chats.length, 8)
    assert.equal(result.chats[1], only[0])
    assert.equal(acceptChats(prev, only, 12).chats, only)
    assert.equal(acceptChats(prev, [{ id: 'unrelated' }]).chats.length, 1)
})
