const test = require('node:test')
const assert = require('node:assert/strict')
const W = require('../src/lib/telegram-widget')

test('only the desktop app return addresses are accepted as callback', () => {
    assert.equal(W.isAllowedCallback('http://localhost:9844/oauth/telegram/callback'), true)
    assert.equal(W.isAllowedCallback('http://127.0.0.1:9844/oauth/telegram/callback'), true)
    assert.equal(W.isAllowedCallback('centrio://auth/telegram'), true)
    assert.equal(W.isAllowedCallback('https://evil.example/steal'), false)
    assert.equal(W.isAllowedCallback('http://localhost:9844/other'), false)
    assert.equal(W.isAllowedCallback('http://localhost:9999/oauth/telegram/callback'), false)
    assert.equal(W.isAllowedCallback('http://user@localhost:9844/oauth/telegram/callback'), false)
    assert.equal(W.isAllowedCallback('javascript:alert(1)'), false)
    assert.equal(W.isAllowedCallback('";alert(1);//'), false)
    assert.equal(W.isAllowedCallback(undefined), false)
    assert.equal(W.isAllowedCallback(['http://localhost:9844/oauth/telegram/callback']), false)
})

test('the callback is written into the page as an escaped JS string', () => {
    const html = W.renderLoginPage({ callback: 'centrio://auth/x?a="</script><b>', botUsername: 'centrio_bot' })
    assert.ok(!html.includes('</script><b>'))
    assert.ok(html.includes('\\u003c/script\\u003e'))
    assert.ok(html.includes('data-telegram-login="centrio_bot"'))
})

test('bot username must look like a Telegram username', () => {
    assert.equal(W.isValidBotUsername('centrio_bot'), true)
    assert.equal(W.isValidBotUsername('x" onload="y'), false)
    assert.equal(W.isValidBotUsername(''), false)
})

test('signed data is fresh for 10 minutes only', () => {
    const now = Date.UTC(2026, 11, 7, 12, 0, 0)
    const sec = now / 1000
    assert.equal(W.isFreshAuthDate(sec - 60, now), true)
    assert.equal(W.isFreshAuthDate(sec - 11 * 60, now), false)
    assert.equal(W.isFreshAuthDate(sec - 86000, now), false)
    assert.equal(W.isFreshAuthDate(sec + 3600, now), false)
    assert.equal(W.isFreshAuthDate('abc', now), false)
})

test('one signed payload signs in once', () => {
    const firstUse = W.createReplayGuard({ ttlMs: 1000 })
    assert.equal(firstUse('h1', 0), true)
    assert.equal(firstUse('h1', 10), false)
    assert.equal(firstUse('h2', 10), true)
    assert.equal(firstUse('h1', 2000), true)
})
