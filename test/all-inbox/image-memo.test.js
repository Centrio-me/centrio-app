'use strict'
// node --test test/all-inbox
const test = require('node:test')
const assert = require('node:assert/strict')
const { resolveImages, missingImages, withImageMemo } = require('../../renderer/all-inbox/chat-adapters')

const PIC = 'data:image/jpeg;base64,AAAA'

test('images evicted from the displayed history do not accumulate as the conversation advances', () => {
    const cache = new Map()
    for (let i = 0; i < 1200; i++) {
        const [row] = resolveImages([{ id: String(i), media: PIC, avatarKey: 'person', avatar: i ? '@person' : PIC }], cache)
        assert.equal(row.avatar, PIC)
    }
    assert.equal(cache.size, 2)
    assert.equal(cache.get('m1199'), PIC)
    assert.equal(cache.get('person'), PIC)
})

test('compact transfers preserve cached messages and refresh same-size replacement images', () => {
    const raw = { messages: [{ id: 'm', media: PIC, album: [{ key: 'a', src: PIC }], webpage: { image: PIC } }] }
    const win = { raw }
    const read = new Function('window', 'return ' + withImageMemo('window.raw', 'account1'))
    assert.equal(read(win).messages[0].media, PIC)
    assert.equal(read(win).messages[0].media, '@mm')
    assert.equal(raw.messages[0].media, PIC)
    assert.equal(raw.messages[0].album[0].src, PIC)
    assert.equal(raw.messages[0].webpage.image, PIC)
    const fresh = PIC.replace('AAAA', 'BBBB')
    raw.messages[0].media = fresh
    assert.equal(read(win).messages[0].media, fresh)
    const again = new Function('window', 'return ' + withImageMemo('window.raw', 'account2'))
    assert.equal(again(win).messages[0].album[0].src, PIC)
})

test('a picture key we have is filled in', () => {
    const cache = new Map()
    resolveImages([{ id: '1', media: PIC }], cache)
    assert.equal(resolveImages([{ id: '1', media: '@m1' }], cache)[0].media, PIC)
})

test('a picture key we never got is reported, so the chat asks for its pictures again', () => {
    const cache = new Map([['m1', PIC]])
    assert.equal(missingImages([{ id: '1', media: '@m1' }], cache), false)
    assert.equal(missingImages([{ id: '2', media: '@m2' }], cache), true)
    assert.equal(missingImages([{ id: '3', album: [{ key: 'a', src: '@a' }] }], cache), true)
    assert.equal(missingImages([{ id: '4', avatar: '@x', avatarKey: 'x' }], cache), true)
    assert.equal(missingImages([{ id: '5', media: PIC }], cache), false)
})
