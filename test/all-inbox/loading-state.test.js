'use strict'
// node --test test/all-inbox
const test = require('node:test')
const assert = require('node:assert/strict')
const { loadingState, LOADING_STUCK_MS } = require('../../renderer/all-inbox/loading-state')

test('a messenger with no chats yet is said to be loading', () => {
    assert.equal(loadingState({ since: 1000, now: 1000, login: undefined }), 'loading')
    assert.equal(loadingState({ since: 1000, now: 1000 + LOADING_STUCK_MS - 1, login: 'in' }), 'loading')
})

test('after 25 seconds without chats it does not answer (Oleg, 2026-12-07: WhatsApp vanished from the list)', () => {
    assert.equal(LOADING_STUCK_MS, 25000)
    assert.equal(loadingState({ since: 0, now: LOADING_STUCK_MS, login: undefined }), 'stuck')
})

test('a page that shows its own list of chats is simply empty: nothing is said about it', () => {
    assert.equal(loadingState({ since: 0, now: LOADING_STUCK_MS, login: 'in' }), null)
})

test('a sign-in page is not a page that is loading (Instagram, VK out of their accounts)', () => {
    assert.equal(loadingState({ since: 0, now: 0, login: 'out' }), null)
    assert.equal(loadingState({ since: 0, now: LOADING_STUCK_MS * 2, login: 'out' }), null)
})
