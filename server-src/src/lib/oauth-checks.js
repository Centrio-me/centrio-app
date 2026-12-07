'use strict'

// Identity checks for sign-in with Google and Yandex (audit 2026-12-07).
// An existing account is found by email, so the email must be one the provider
// has confirmed, and a Yandex token must have been issued to Centrio's own app:
// otherwise a token from any other Yandex app could sign its holder into the
// Centrio account with the same email.

function googleEmailVerified(payload) {
  return !!payload && payload.email_verified === true && typeof payload.email === 'string' && payload.email.length > 3
}

function allowedYandexClientIds(env = process.env) {
  const list = String(env.YANDEX_ALLOWED_CLIENT_IDS || '').split(',').map((s) => s.trim()).filter(Boolean)
  if (env.YANDEX_CLIENT_ID) list.push(String(env.YANDEX_CLIENT_ID).trim())
  return new Set(list)
}

function yandexTokenIsOurs(info, env = process.env) {
  const ids = allowedYandexClientIds(env)
  return !!info && typeof info.client_id === 'string' && ids.has(info.client_id)
}

module.exports = { googleEmailVerified, allowedYandexClientIds, yandexTokenIsOurs }
