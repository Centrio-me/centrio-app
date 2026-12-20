'use strict'
const test = require('node:test')
const assert = require('node:assert/strict')
const { railLayout } = require('../renderer/studio-rail')
const actions = ['profile', 'settings', 'vpn', 'notes', 'todos', 'downloads', 'passwords', 'lock', 'screenshot']
const layout = (height, options = {}) => railLayout({ height, services: 9, spaces: 2, inbox: true, expanded: false, actions, ...options })

test('eight services, a folder and two workspaces fit at the reference heights', () => {
    for (const height of [459, 591, 776]) assert.ok(layout(height).rows >= 9)
    assert.deepEqual([...layout(459).visible], [])
    assert.deepEqual([...layout(776).visible], ['profile', 'settings', 'vpn'])
    assert.ok(layout(459).singleSpace)
    assert.equal(layout(776).singleSpace, false)
})

test('shrink the shortcuts first, keeping the add button and the tools menu', () => {
    for (const services of [0, 3, 9, 15, 50]) {
        for (const spaces of [0, 1, 2, 3, 6]) {
            let previous = 0
            for (let height = 300; height <= 1400; height++) {
                const {pitch, rows, visible, singleSpace} = layout(height, {services, spaces})
                const used = Math.min(rows, services) + 3 + visible.size + (singleSpace ? Math.min(1, spaces) : spaces)
                assert.ok(used * pitch <= height - 20)
                assert.ok(visible.size >= previous, 'increasing height should not hide shortcuts')
                if (rows < services) assert.equal(visible.size, 0)
                assert.deepEqual([...visible], actions.slice(0,visible.size))
                previous = visible.size
            }
        }
    }
})

test('expanded workspace selector counts once and respects disabled tools', () => {
    const r = layout(776, {expanded: true, actions: ['profile', 'settings']})
    assert.equal(r.singleSpace, true)
    assert.deepEqual([...r.visible], ['profile', 'settings'])
})
