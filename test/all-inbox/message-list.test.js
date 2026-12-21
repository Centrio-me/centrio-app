'use strict'
const test = require('node:test')
const assert = require('node:assert/strict')
const { samePayload, syncMessageNodes, readingMark } = require('../../renderer/all-inbox/message-list')

test('a reading mark finds the partially visible message without measuring every older row', () => {
    let measurements = 0
    const rows = Array.from({ length: 1024 }, (_, i) => ({
        dataset: { id: String(i) },
        getBoundingClientRect() { measurements++; return { top: i * 30, bottom: i * 30 + 28 } }
    }))
    assert.deepEqual(readingMark(rows, 900 * 30 + 6), { id: '900', offset: -6 })
    assert.ok(measurements <= 12)
    assert.deepEqual(readingMark(rows, 900 * 30 + 29), { id: '901', offset: 1 })
    assert.equal(readingMark(rows, 31000), null)
    assert.equal(readingMark([], 0), null)
})

test('only identical sanitized messages can reuse an existing bubble', () => {
    const row = { id: 'm', out: true, album: [{ mid: '1', videoId: '51' }], reactions: [{ n: 1 }] }
    assert.ok(samePayload(row, structuredClone(row)))
    assert.ok(!samePayload(row, { ...row, out: false }))
    assert.ok(!samePayload(row, { ...row, album: [{ mid: '1', videoId: '52' }] }))
    assert.ok(!samePayload(row, { ...row, reactions: [] }))
    assert.ok(!samePayload(row, { ...row, reply: 'new' }))
})

test('prepending, appending, editing and deleting leave other message nodes mounted', () => {
    const nodes = [], moved = []
    const list = {
        children: nodes,
        insertBefore(item, ref) {
            if (nodes.includes(item)) item.remove()
            nodes.splice(ref ? nodes.indexOf(ref) : nodes.length, 0, item)
        }
    }
    const make = id => ({ id, remove() { moved.push(id); nodes.splice(nodes.indexOf(this), 1) } })
    const [a,b,c,d,e] = ['a','b','c','d','e'].map(make)
    nodes.push(b, c, d)
    syncMessageNodes(list, [a,b,c,d,e])
    assert.deepEqual(moved, [])
    const updated = make('c2')
    syncMessageNodes(list, [b,updated,d,e])
    assert.deepEqual(new Set(moved), new Set(['a','c']))
    assert.deepEqual(nodes, [b,updated,d,e])
    syncMessageNodes(list, [d,b,e,updated])
    assert.deepEqual(nodes, [d,b,e,updated])
})
