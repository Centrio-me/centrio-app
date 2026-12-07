'use strict'
// node --test test/all-inbox
const test = require('node:test')
const assert = require('node:assert/strict')
const { chatAdapterFor } = require('../../renderer/all-inbox/chat-adapters')

// the «down» button's page script, run against a stand-in of Telegram's page
function runBottom({ loadedBottom, goDownShown = true }) {
    const clicks = []
    const box = { scrollTop: 0, scrollHeight: 5000 }
    const down = { offsetParent: goDownShown ? {} : null, click: () => clicks.push('down') }
    const chat = { querySelector: (s) => (s.includes('bubbles-scrollable') ? box : s.includes('bubbles-go-down') ? down : null) }
    const document = { querySelector: () => chat }
    const appImManager = { chat: { bubbles: { scrollable: { loadedAll: loadedBottom === undefined ? undefined : { bottom: loadedBottom, top: true } } } } }
    const window = { appImManager }
    const said = new Function('document', 'window', 'appImManager', `return ${chatAdapterFor('telegram').BOTTOM}`)(document, window, appImManager)
    return { said, clicks, box }
}

// Oleg, 3.15.1: «кнопка вниз не доводит до последнего сообщения, останавливается на каком-то дне»
test('while the newest message is not loaded the page asks to be sent down again', () => {
    const r = runBottom({ loadedBottom: false })
    assert.equal(r.said, 'more')
    assert.deepEqual(r.clicks, ['down'])
})

test('once the newest message is loaded it is done', () => {
    assert.equal(runBottom({ loadedBottom: true }).said, true)
})

test('a page that does not say (another version of Telegram) is done after one press', () => {
    assert.equal(runBottom({ loadedBottom: undefined }).said, true)
})

test('without Telegram\'s own button the list is scrolled to its end', () => {
    const r = runBottom({ loadedBottom: false, goDownShown: false })
    assert.deepEqual(r.clicks, [])
    assert.equal(r.box.scrollTop, 5000)
})
