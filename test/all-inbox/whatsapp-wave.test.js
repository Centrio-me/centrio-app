'use strict'
// node --test test/all-inbox
const test = require('node:test')
const assert = require('node:assert/strict')
const { __waWave, whatsappChat } = require('../../renderer/all-inbox/whatsapp')

// Oleg, 3.15.1: «у голосовых в вацапе ровная полоса вместо волны»
test('WhatsApp\'s wave levels become our 0..31 levels, the loudest step at the top', () => {
    assert.deepEqual(__waWave(new Uint8Array([0, 25, 50, 100])), [0, 8, 16, 31])
    assert.deepEqual(__waWave([3, 6]), [16, 31])
})

test('no wave, a silent one or nonsense gives nothing (a flat line, as before)', () => {
    assert.deepEqual(__waWave(undefined), [])
    assert.deepEqual(__waWave(new Uint8Array(64)), [])
    assert.deepEqual(__waWave('abc'), [])
    assert.deepEqual(__waWave([NaN, -5, Infinity]), [])
})

test('a long wave is cut to 200 steps', () => {
    assert.equal(__waWave(new Uint8Array(500).fill(7)).length, 200)
})

test('the conversation script still parses with the wave and preview changes in it', () => {
    const { CHAT } = whatsappChat({ AVATAR_HELPER: '', IMAGE_HELPER: '' })
    assert.doesNotThrow(() => new Function(CHAT))
    assert.match(CHAT, /function __waWave/)
})
