'use strict'
const test = require('node:test')
const assert = require('node:assert/strict')
const { clampWidth, inboxWidths, MIN_W, MAX_W, DEFAULT_W } = require('../../renderer/all-inbox/panel-resize')

test('the list keeps a width between its smallest and largest, and never more than half the window', () => {
    assert.equal(clampWidth(500, 1920), 500)
    assert.equal(clampWidth(100, 1920), MIN_W)
    assert.equal(clampWidth(5000, 1920), MAX_W)
    assert.equal(clampWidth(700, 1000), 500, 'half of a narrow window')
    assert.equal(clampWidth(700, 500), MIN_W, 'the smallest width wins over half of a tiny window')
})

test('a missing or broken saved width gives the usual one', () => {
    assert.equal(clampWidth(NaN, 1920), DEFAULT_W)
    assert.equal(clampWidth(undefined, 1920), DEFAULT_W)
    assert.equal(clampWidth('abc', 1920), DEFAULT_W)
    assert.equal(clampWidth('420', 1920), 420)
})

test('folder expansion makes space for chat titles even in a narrow split', () => {
    const narrow = { split: true, studio: true, width: 720, left: true }
    assert.equal(inboxWidths(narrow).list, 265)
    const widened = inboxWidths({ ...narrow, railWidth: 185 })
    assert.ok(widened.list - widened.rail >= 210)
    assert.ok(widened.rail > 150)
    assert.ok(720 - widened.list >= 340)
    assert.equal(inboxWidths({ ...narrow, railWidth: 185, left: false }).list, 265)
    assert.equal(inboxWidths({ ...narrow, studio: false }).list, 310)
})

test('saved widths adapt without overwriting preferences, including list-only split panes', () => {
    const saved = { studio: true, left: true, listWidth: 600, railWidth: 162, width: 1600 }
    assert.equal(inboxWidths(saved).list, 600)
    assert.equal(inboxWidths({ ...saved, width: 900 }).list, 450)
    assert.equal(inboxWidths({ ...saved, split: true, width: 720 }).list, 380)
    assert.equal(inboxWidths({ ...saved, split: true, width: 720, alone: true }).list, 720)
    assert.equal(inboxWidths({ ...saved, split: true, width: 286, alone: true }).rail, 76)
    assert.equal(inboxWidths(saved).rail, 162)
    assert.equal(inboxWidths({ ...saved, listWidth: 'bad', railWidth: undefined }).rail, 72)
    assert.equal(inboxWidths({ ...saved, listWidth: null, railWidth: null }).list, DEFAULT_W)
})
