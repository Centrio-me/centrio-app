'use strict'
const test = require('node:test')
const assert = require('node:assert/strict')
const { createRefreshGate } = require('../../renderer/all-inbox/refresh-events')

test('a burst of 100 notifications refreshes only the relevant account on the leading and trailing edges', t => {
    t.mock.timers.enable({ apis: ['setTimeout'] })
    const ids = []
    const gate = createRefreshGate(id => ids.push(id))
    for (let i = 0; i < 100; i++) gate.signal('work')
    gate.signal('personal')
    assert.deepEqual(ids, ['work', 'personal'])
    t.mock.timers.tick(500)
    assert.deepEqual(ids, ['work', 'personal', 'work'])
})

test('a notification may arrive ahead of the store, a stopped account or closed panel cannot restart a read', t => {
    t.mock.timers.enable({ apis: ['setTimeout'] })
    const ids = []
    const gate = createRefreshGate(id => ids.push(id))
    gate.signal('a', true)
    gate.signal('b', true)
    gate.clear('b')
    t.mock.timers.tick(500)
    assert.deepEqual(ids, ['a', 'b', 'a'])
    gate.signal('b', true)
    gate.clear()
    t.mock.timers.tick(500)
    assert.deepEqual(ids, ['a', 'b', 'a', 'b'])
})
