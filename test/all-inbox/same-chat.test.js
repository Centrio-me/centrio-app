'use strict'
// node --test test/all-inbox
const test = require('node:test')
const assert = require('node:assert/strict')
const { sameChat } = require('../../renderer/all-inbox/same-chat')

test('names are compared by letters and digits, whatever the messenger adds to them', () => {
    assert.equal(sameChat('Дарья ⭐', 'дарья'), true)
    assert.equal(sameChat('Алёна', 'Алена'), true)
    assert.equal(sameChat('Дарья', 'Мария'), false)
})

test('an unknown name never matches', () => {
    assert.equal(sameChat('', ''), false)
    assert.equal(sameChat('Дарья', ''), false)
    assert.equal(sameChat('', 'Дарья'), false)
})

test('a name made only of emoji is compared by its emoji', () => {
    assert.equal(sameChat('🔥🔥', '🔥🔥'), true)
    assert.equal(sameChat('❤️', '❤'), true, 'the emoji mark of a symbol does not count')
    assert.equal(sameChat('🔥 🔥', '🔥🔥'), true)
    assert.equal(sameChat('🔥🔥', '🔥'), false)
    assert.equal(sameChat('🔥', '❤️'), false)
})

test('a name of emoji never matches a name with letters', () => {
    assert.equal(sameChat('🔥', '🔥 Дарья'), false)
    assert.equal(sameChat('🔥 Дарья', '🔥'), false)
})
