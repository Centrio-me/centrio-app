'use strict'
// node --test test/all-inbox
const test = require('node:test')
const assert = require('node:assert/strict')
const { SIGNED_OUT, telegramSignedOut, whatsappSignedOut, nextSignedOut } = require('../../renderer/all-inbox/signed-out')

// a page as the scripts see it: the selectors it has and its text
function page(selectors, text = '') {
    return { querySelector: (sel) => (sel.split(',').some((s) => selectors.includes(s.trim())) ? {} : null), body: { innerText: text } }
}

test('WhatsApp asking for the QR code is signed out', () => {
    assert.equal(whatsappSignedOut(page([], 'Скачайте WhatsApp для Windows\nОтсканируйте, чтобы войти\n1 Отсканируйте QR-код')), true)
    assert.equal(whatsappSignedOut(page([], 'Scan to log in')), true)
})

test('WhatsApp with its chat list, or still loading, is not', () => {
    assert.equal(whatsappSignedOut(page(['#pane-side'], 'Отсканируйте, чтобы войти')), false)
    assert.equal(whatsappSignedOut(page([], 'Загрузка чатов… 45%')), false)
    assert.equal(whatsappSignedOut(page([], '')), false)
})

test('Telegram on its sign-in pages is signed out; with its chat list it is not', () => {
    assert.equal(telegramSignedOut(page(['.page-signQR'])), true)
    assert.equal(telegramSignedOut(page([], 'Log in to Telegram by QR Code')), true)
    assert.equal(telegramSignedOut(page(['.chatlist'], 'Log in to Telegram')), false)
    assert.equal(telegramSignedOut(page([], 'Loading…')), false)
})

test('the page scripts run on their own and never throw', () => {
    for (const code of Object.values(SIGNED_OUT)) {
        const run = new Function('document', `return ${code}`)
        assert.equal(run(page([], 'Отсканируйте, чтобы войти Log in to Telegram')), true)
        assert.equal(run({ querySelector: () => { throw new Error('gone') } }), false)
    }
})

test('signed out only after two reads in a row; one good read clears it; no answer changes nothing', () => {
    let s = nextSignedOut(0, true)
    assert.deepEqual(s, { streak: 1, signedOut: false })
    s = nextSignedOut(s.streak, true)
    assert.equal(s.signedOut, true)
    assert.equal(nextSignedOut(s.streak, null).signedOut, true)
    assert.deepEqual(nextSignedOut(s.streak, false), { streak: 0, signedOut: false })
})

test('Telegram hidden login markup does not sign out an active account in either detector', () => {
    const source = require('node:fs').readFileSync(require.resolve('../../main/bootstrap/registerAppEvents'), 'utf8')
    const body = source.slice(source.indexOf('function detectLoginStateInPage()'), source.indexOf('const LOGIN_STATE_DETECT_SCRIPT'))
    const detect = Function('window', 'document', 'location', body + ';return detectLoginStateInPage()')
    const style = { getComputedStyle: () => ({}) }
    for (const visible of [false, true]) {
        const form = { getClientRects: () => visible ? [{}] : [] }
        const doc = page(['.chatlist', '#auth-pages', '.page-signQR'])
        doc.querySelectorAll = s => s.includes('.page-signQR') ? [form] : []
        assert.equal(detect(style, doc, { hostname: 'web.telegram.org' }), visible ? 'out' : 'in')
        assert.equal(telegramSignedOut(doc), visible)
    }
})
