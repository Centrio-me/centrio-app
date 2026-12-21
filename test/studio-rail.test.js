'use strict'
const test = require('node:test')
const assert = require('node:assert/strict')
const { railLayout, frequentTools } = require('../renderer/studio-rail')
const actions = ['profile', 'settings', 'vpn', 'notes', 'todos', 'downloads', 'passwords', 'lock', 'screenshot']

test('only repeated use promotes a tool, and hidden tools never take a slot', () => {
    const tools = ['notes', 'todos', 'passwords', 'quickReplies', 'assistant']
    assert.deepEqual(frequentTools(tools, ['todos', 'todos']), [])
    const uses = ['notes', 'todos', 'todos', 'notes', 'todos', 'notes', 'todos']
    assert.deepEqual(frequentTools(tools, uses), ['todos', 'notes'])
    assert.deepEqual(frequentTools(['notes'], uses), ['notes'])
    assert.deepEqual(frequentTools(tools, null), [])
    assert.deepEqual(frequentTools(tools, uses.concat(Array(24).fill('quickReplies'))), ['quickReplies'])
    assert.deepEqual(frequentTools(tools, Array(5).fill('unrecognized')), [])
})

const layout = (height, options = {}) => railLayout({ height, services: 9, spaces: 2, inbox: true, expanded: false, actions, ...options })

test('eight services, a folder and two workspaces fit at the reference heights', () => {
    for (const height of [459, 591, 776]) assert.ok(layout(height).rows >= 9)
    assert.deepEqual([...layout(459).visible], [])
    assert.deepEqual([...layout(776).visible], ['profile', 'settings', 'vpn'])
    assert.ok(layout(459).singleSpace)
    assert.equal(layout(776).singleSpace, false)
})

for (const density of ['compact', 'normal', 'comfortable']) test('shrink the shortcuts first at ' + density + ' density', () => {
    for (const services of [0, 3, 9, 15, 50]) {
        for (const spaces of [0, 1, 2, 3, 6]) {
            let previous = 0
            for (let height = 300; height <= 1400; height++) {
                const {pitch, rows, visible, singleSpace} = layout(height, {services, spaces, density})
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

test('density changes the row pitch and capacity even in short windows', () => {
    for (const height of [350, 459, 591, 776, 1200]) {
        const compact = layout(height, { density: 'compact' })
        const normal = layout(height, { density: 'normal' })
        const comfortable = layout(height, { density: 'comfortable' })
        assert.ok(compact.pitch < normal.pitch && normal.pitch < comfortable.pitch)
        assert.ok(compact.visible.size >= normal.visible.size && comfortable.visible.size <= normal.visible.size)
        assert.deepEqual(normal, layout(height))
        assert.deepEqual(normal, layout(height, { density: 'unknown' }))
    }
})

test('expanded profile and utility rows fit without cropping or splitting a group', () => {
    const options = { density: 'compact', expanded: true, actions: [['profile'], ['vpn', 'settings', 'downloads']] }
    assert.deepEqual([...layout(455, options).visible], [])
    assert.deepEqual([...layout(456, options).visible], ['profile'])
    assert.deepEqual([...layout(776, options).visible], options.actions.flat())
})
