'use strict'
// MAX plays every round video message in one video element of its own, which keeps the address of the one played before.
// Taken at once after the press, that was the earlier message's video: two round messages became one in «Все мессенджеры»
// (Oleg, 2026-12-08: «последние 2 кружочка (а между ними несколько дней) — идентичны»).
const test = require('node:test')
const assert = require('node:assert/strict')
const vm = require('node:vm')
const { chatAdapterFor } = require('../../renderer/all-inbox/chat-adapters')

const max = chatAdapterFor('max').legacy

function fakeEl(map = {}, props = {}) {
    return {
        ...props,
        querySelector: (sel) => (sel in map ? map[sel] : null),
        querySelectorAll: (sel) => (map['*' + sel] || []),
        getAttribute: (n) => (props.attrs || {})[n] || null,
        contains: () => false,
    }
}

/** A page with one round message at `time`; pressing it makes MAX's shared player switch to `next` after `lag` ms. */
function page({ time, shared, next, lag }) {
    class Media { play() { return Promise.resolve() } pause() { this.paused = true } }
    const player = Object.assign(new Media(), { src: shared, currentSrc: shared, muted: false, paused: true, videoWidth: 0, readyState: 0, addEventListener() {} })
    const fetched = []
    const button = {
        click() {
            // MAX plays its player first, with the address it still holds, and only then gives it the new one
            player.play()
            setTimeout(() => { player.src = player.currentSrc = next; player.play() }, lag)
        },
    }
    const round = fakeEl({ 'button.video': button, '*video, audio': [] }, { className: 'videoMessage' })
    const timeEl = { innerText: time, className: 'text' }
    const w = fakeEl({ 'div.videoMessage': round, '*.text, .time': [timeEl], '*[class*=attachAudio] .peak': [], '*[class*=tile]': [] }, { attrs: { 'data-bubbles-variant': 'incoming' } })
    const window = {}
    const sandbox = {
        window,
        location: { pathname: '/100' },
        HTMLMediaElement: Media,
        document: { querySelectorAll: (sel) => (sel === 'video' ? [player] : [w]), createElement: () => ({}) },
        fetch: (url) => { fetched.push(url); return Promise.resolve({ ok: true, blob: () => Promise.resolve({ size: 10, type: 'video/mp4' }) }) },
        Blob: class {},
        FileReader: class { readAsDataURL() { this.result = 'data:video/mp4;base64,AA'; this.onload() } },
        setTimeout, Date, Promise, String, JSON, Math, Object, RegExp, parseFloat,
    }
    Media.prototype.play = function () { return Promise.resolve() }
    return { sandbox, fetched, player }
}

const ID = '16:37|i|||0#1'

test('MAX: a round message is not given the video of the one played before it', async () => {
    const p = page({ time: '16:37', shared: 'https://v.oneme.ru/videoMsg?cid=OLD', next: 'https://v.oneme.ru/videoMsg?cid=NEW', lag: 400 })
    // the earlier message's video was taken from this player before
    p.sandbox.window.__ciMxRoundSrc = { 'https://v.oneme.ru/videoMsg?cid=OLD': '/100|10:00|i|||0#2' }
    const got = await vm.runInNewContext(max.MEDIA(ID), p.sandbox)
    assert.ok(got && got.data, 'the video came')
    assert.deepEqual(p.fetched, ['https://v.oneme.ru/videoMsg?cid=NEW'])
    assert.equal(p.sandbox.window.__ciMxRoundSrc['https://v.oneme.ru/videoMsg?cid=NEW'], '/100|' + ID)
})

test('MAX: an address left in the player by MAX itself is waited past too', async () => {
    const p = page({ time: '16:37', shared: 'https://v.oneme.ru/videoMsg?cid=PLAYED_IN_MAX', next: 'https://v.oneme.ru/videoMsg?cid=NEW', lag: 300 })
    const got = await vm.runInNewContext(max.MEDIA(ID), p.sandbox)
    assert.ok(got && got.data)
    assert.deepEqual(p.fetched, ['https://v.oneme.ru/videoMsg?cid=NEW'])
})

test('MAX: the same round message played again keeps the address MAX does not change', async () => {
    const same = 'https://v.oneme.ru/videoMsg?cid=SAME'
    const p = page({ time: '16:37', shared: same, next: same, lag: 100 })
    const got = await vm.runInNewContext(max.MEDIA(ID), p.sandbox)
    assert.ok(got && got.data)
    assert.deepEqual(p.fetched, [same])
})
