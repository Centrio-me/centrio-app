'use strict'

const test = require('node:test')
const assert = require('node:assert/strict')
const { BG_KEY, BACKGROUNDS, readBackground, saveBackground } = require('../../renderer/all-inbox/chat-backgrounds')

function withStorage(t, storage) {
    const original = Object.getOwnPropertyDescriptor(globalThis, 'localStorage')
    Object.defineProperty(globalThis, 'localStorage', { value: storage, configurable: true })
    t.after(() => {
        if (original) Object.defineProperty(globalThis, 'localStorage', original)
        else delete globalThis.localStorage
    })
}

function setup(t) {
    const store = new Map()
    withStorage(t, {
        getItem: key => store.get(key) ?? null,
        setItem: (key, value) => store.set(key, value),
        removeItem: key => store.delete(key)
    })
    return store
}

test('existing shared wallpaper remains in use until a service is customised', t => {
    const store = setup(t)
    assert.equal(readBackground(), 'theme')
    store.set(BG_KEY, 'telegram-light')
    const services = ['telegram', 'whatsapp', 'vk', 'max', 'instagram']
    for (const service of services) {
        assert.equal(readBackground(service), 'telegram-light')
        assert.equal(saveBackground('centrio', service), true)
    }
    assert.equal(saveBackground('boreal'), true)
    for (const service of services) {
        assert.equal(readBackground(service), 'centrio')
        assert.equal(saveBackground(null, service), true)
        assert.equal(readBackground(service), 'boreal')
    }
    assert.deepEqual([...store], [[BG_KEY, 'boreal']])
})

test('personal choices survive changes to the common theme, including plain and automatic', t => {
    const store = setup(t)
    for (const bg of BACKGROUNDS) {
        assert.ok(saveBackground(bg.id, 'max'))
        assert.ok(saveBackground('ocean'))
        assert.equal(readBackground('max'), bg.id)
        assert.equal(readBackground('vk'), 'ocean')
    }
    assert.equal(saveBackground('theme', 'unknown'), false)
    assert.equal(saveBackground(null), false)
    assert.equal(saveBackground('not-available', 'max'), false)
    store.set(BG_KEY + ':max', 'not-available')
    assert.equal(readBackground('max'), 'ocean')
    store.set(BG_KEY, 'not-available')
    assert.equal(readBackground('max'), 'theme')
})

test('unavailable storage falls back to the theme and reports a failed save', t => {
    const fail = () => { throw new Error('restricted storage') }
    withStorage(t, { getItem: fail, setItem: fail, removeItem: fail })
    assert.equal(readBackground('telegram'), 'theme')
    assert.equal(saveBackground('max', 'telegram'), false)
    assert.equal(saveBackground(null, 'telegram'), false)
})

test('custom photos inherit by service and can be removed without touching the common photo', t => {
    setup(t)
    const { applyBackground } = require('../../renderer/all-inbox/chat-backgrounds')
    const photo = 'data:image/webp;base64,QUJD'
    const node = { dataset: {}, style: {} }
    assert.equal(saveBackground(photo), true)
    assert.equal(readBackground('max'), photo)
    assert.equal(saveBackground(photo + 'QUJD', 'max'), true)
    applyBackground(node, 'max')
    assert.equal(node.dataset.bg, 'custom')
    assert.equal(saveBackground(null, 'max'), true)
    assert.equal(readBackground('max'), photo)
    assert.equal(saveBackground('theme'), true)
    applyBackground(node, 'max')
    assert.equal(node.style.backgroundImage, '')
    assert.equal(saveBackground('data:image/svg+xml,test'), false)
    assert.equal(saveBackground(photo + 'A'.repeat(340000)), false)
})
test('unsupported and oversized photos are rejected before decoding', async () => {
    const { encodePhoto } = require('../../renderer/all-inbox/chat-backgrounds')
    await assert.rejects(encodePhoto({ type: 'image/svg+xml', size: 10 }), /15/)
    await assert.rejects(encodePhoto({ type: 'image/png', size: 16000000 }), /15/)
})
