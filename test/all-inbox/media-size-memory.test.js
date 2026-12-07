'use strict'
// node --test test/all-inbox
const test = require('node:test')
const assert = require('node:assert/strict')
const { keepMediaSizes } = require('../../renderer/all-inbox/media-size-memory')

const photo = (id, w, h) => ({ id, kind: 'photo', mediaW: w, mediaH: h })

// Oleg, 3.15.1: «переписка дёргается при подгрузке: картинки в постах меняют ширину»
test('a photo measured smaller on a later read keeps its box', () => {
    const [m] = keepMediaSizes([photo('1', 420, 300)], [photo('1', 260, 186)])
    assert.deepEqual([m.mediaW, m.mediaH], [420, 300])
})

test('a box not measured this time (0 while the tab was not drawn) keeps the old one', () => {
    const [m] = keepMediaSizes([photo('1', 420, 300)], [photo('1', 0, 0)])
    assert.deepEqual([m.mediaW, m.mediaH], [420, 300])
})

test('a box can grow once, when the real size becomes known', () => {
    const [m] = keepMediaSizes([photo('1', 40, 30)], [photo('1', 420, 315)])
    assert.deepEqual([m.mediaW, m.mediaH], [420, 315])
})

test('swinging sizes settle on the largest one', () => {
    let shown = [photo('1', 300, 200)]
    const widths = []
    for (const w of [420, 300, 0, 380, 420]) {
        shown = keepMediaSizes(shown, [photo('1', w, Math.round(w * 2 / 3))])
        widths.push(shown[0].mediaW)
    }
    assert.deepEqual(widths, [420, 420, 420, 420, 420])
})

test('new messages and messages without a box pass as they came, untouched', () => {
    const next = [photo('2', 320, 240), { id: '3', kind: 'text', text: 'привет' }]
    const out = keepMediaSizes([photo('1', 420, 300)], next)
    assert.equal(out[0], next[0])
    assert.equal(out[1], next[1])
})

test('nothing before: the read is given back as it is', () => {
    const next = [photo('1', 420, 300)]
    assert.equal(keepMediaSizes([], next), next)
    assert.equal(keepMediaSizes(null, next), next)
    assert.equal(keepMediaSizes([photo('1', 1, 1)], null), null)
})
