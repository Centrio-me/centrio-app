'use strict'
const test = require('node:test')
const assert = require('node:assert/strict')
const { registerInboxDrop, captureInboxDrops, createInboxDrop } = require('../../renderer/all-inbox/download-drop')

const record = { state: 'completed', savePath: '/Загрузки/план 1.xlsx' }
const file = { path: record.savePath, name: 'план 1.xlsx', size: 15 }

function fixture() {
    let owner = 0
    const calls = [], staged = [], errors = []
    let resolve
    const response = new Promise(done => { resolve = done })
    const root = {}
    registerInboxDrop(root, () => createInboxDrop({
        current: () => owner,
        describe(paths) { calls.push(paths); return response },
        notify: text => errors.push(text),
        append: item => staged.push(item)
    }))
    const capture = () => captureInboxDrops({ querySelectorAll: () => [root] }).get(root)
    return { calls, staged, errors, capture, resolve, switchTo(next) { owner = next } }
}

test('only a completed download is described and staged from the saved path', async () => {
    const ctx = fixture()
    const target = ctx.capture()
    for (const state of ['progressing', 'interrupted', 'cancelled']) await target.attach({ ...record, state })
    assert.deepEqual(ctx.calls, [])
    ctx.resolve([file])
    await target.attach(record)
    assert.deepEqual(ctx.calls, [[file.path]])
    assert.deepEqual(ctx.staged, [file])
    assert.deepEqual(ctx.errors, [])
})

test('no target for a read-only chat, no attachment if the conversation changes during a drag', async () => {
    const ctx = fixture()
    const target = ctx.capture()
    ctx.switchTo(null)
    assert.equal(ctx.capture(), undefined)
    ctx.switchTo(2)
    assert.equal(target.ready(), false)
    await target.attach(record)
    assert.deepEqual(ctx.calls, [])
})

test('a late thumbnail never appears in another conversation or after logout', async () => {
    for (const owner of [1, null]) {
        const ctx = fixture()
        const pending = ctx.capture().attach(record)
        ctx.switchTo(owner)
        ctx.resolve([file])
        await pending
        assert.deepEqual(ctx.staged, [])
        assert.deepEqual(ctx.errors, [])
    }
})

test('a missing, over-limit or mismatched file cannot be silently attached', async () => {
    for (const result of [[], null, [{ ...file, path: '/other' }]]) {
        const ctx = fixture()
        ctx.resolve(result)
        await ctx.capture().attach(record)
        assert.deepEqual(ctx.staged, [])
        assert.equal(ctx.errors.length, 1)
    }
})
