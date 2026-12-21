'use strict'
const test = require('node:test')
const assert = require('node:assert/strict')
const { resizeFrame } = require('../../renderer/resize-frame')

function fixture() {
    let id = 0
    const jobs = new Map(), applied = []
    const frame = resizeFrame(x => applied.push(x), fn => { jobs.set(id, fn); return id++ }, n => jobs.delete(n))
    function tick() {
        const batch = [...jobs.values()]
        jobs.clear()
        for (const apply of batch) apply()
    }
    return { frame, jobs, applied, tick }
}

test('a burst of divider movements applies only the final position per frame', () => {
    const { frame, jobs, applied, tick } = fixture()
    for (let x = 1; x <= 180; x++) frame.queue(x)
    assert.equal(jobs.size, 1)
    assert.deepEqual(applied, [])
    tick()
    frame.queue(0)
    tick()
    assert.deepEqual(applied, [180, 0])
})

test('release before paint flushes the last position once and leaves no stale work', () => {
    const { frame, applied, jobs, tick } = fixture()
    frame.queue(135)
    frame.queue(214)
    frame.flush()
    frame.flush()
    assert.deepEqual(applied, [214])
    assert.equal(jobs.size, 0)
    frame.queue(360)
    frame.cancel()
    tick()
    assert.deepEqual(applied, [214])
})
