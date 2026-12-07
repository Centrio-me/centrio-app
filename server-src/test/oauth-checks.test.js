const test = require('node:test')
const assert = require('node:assert/strict')
const C = require('../src/lib/oauth-checks')

test('Google sign-in needs an email Google has confirmed', () => {
    assert.equal(C.googleEmailVerified({ email: 'a@b.ru', email_verified: true }), true)
    assert.equal(C.googleEmailVerified({ email: 'a@b.ru', email_verified: false }), false)
    assert.equal(C.googleEmailVerified({ email: 'a@b.ru' }), false)
    assert.equal(C.googleEmailVerified(null), false)
})

test('only Yandex tokens issued to Centrio apps are accepted', () => {
    const env = { YANDEX_CLIENT_ID: 'desk', YANDEX_ALLOWED_CLIENT_IDS: 'mob1, mob2' }
    assert.equal(C.yandexTokenIsOurs({ client_id: 'desk' }, env), true)
    assert.equal(C.yandexTokenIsOurs({ client_id: 'mob2' }, env), true)
    assert.equal(C.yandexTokenIsOurs({ client_id: 'someone-else' }, env), false)
    assert.equal(C.yandexTokenIsOurs({}, env), false)
    assert.equal(C.yandexTokenIsOurs({ client_id: 'desk' }, {}), false)
})
