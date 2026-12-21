'use strict'
const test = require('node:test')
const assert = require('node:assert/strict')
const { dayAt } = require('../../renderer/all-inbox/floating-day')

test('finds the day at the reading edge without measuring the entire history', () => {
    let reads = 0
    const days = Array.from({ length: 1024 }, (_, i) => ({
        textContent: String(i),
        nextElementSibling: { getBoundingClientRect() { reads++; return { top: i * 120 + 20 } } }
    }))
    assert.equal(dayAt(days, 900 * 120 + 20), '900')
    assert.ok(reads <= 11)
    assert.equal(dayAt(days, 19), '')
    assert.equal(dayAt(days, 20), '0')
    assert.equal(dayAt(days, 1000000), '1023')
    assert.equal(dayAt([], 50), '')
})

test('a trailing day divider without a following message falls back to its own position', () => {
    const day = { textContent: 'Today', getBoundingClientRect: () => ({ top: 20 }) }
    assert.equal(dayAt([day], 20), 'Today')
    assert.equal(dayAt([day], 19), '')
})
