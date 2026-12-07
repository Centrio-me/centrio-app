'use strict'

// Sign-in through the Telegram Login Widget (old desktop clients).
//
// The page at GET /api/auth/telegram/electron sends the signed Telegram data to
// `callback`. That value comes from the query string, so it is checked against a
// short allowlist (the desktop app's own loopback listener or its deep link) and
// written into the page as a JSON string, never as raw text. Otherwise any link
// could send a user's signed login data to another site, or run script on
// api.centrio.me.

const MAX_AUTH_AGE_SEC = 10 * 60
const MAX_CLOCK_SKEW_SEC = 60

const LOOPBACK_HOSTS = new Set(['localhost', '127.0.0.1'])
const LOOPBACK_PORT = '9844'
const LOOPBACK_PATH = '/oauth/telegram/callback'

function isAllowedCallback(raw) {
  if (typeof raw !== 'string' || !raw || raw.length > 300) return false
  let u
  try { u = new URL(raw) } catch { return false }
  if (u.username || u.password) return false
  if (u.protocol === 'centrio:' || u.protocol === 'centrio-auth:') return true
  return u.protocol === 'http:' && LOOPBACK_HOSTS.has(u.hostname) && u.port === LOOPBACK_PORT && u.pathname === LOOPBACK_PATH
}

function isValidBotUsername(name) {
  return typeof name === 'string' && /^[A-Za-z0-9_]{5,32}$/.test(name)
}

// A JSON string literal that is safe inside <script>: no "</script>", no HTML comment or line separators.
function jsString(value) {
  return JSON.stringify(String(value))
    .replace(/</g, '\\u003c')
    .replace(/>/g, '\\u003e')
    .replace(/&/g, '\\u0026')
    .replace(/\u2028/g, '\\u2028')
    .replace(/\u2029/g, '\\u2029')
}

function renderLoginPage({ callback, botUsername }) {
  const sep = callback.includes('?') ? '&' : '?'
  return '<!DOCTYPE html>' +
    '<html><head><meta charset="utf-8"><title>Centrio — Войти через Telegram</title>' +
    '<style>body{background:#17212b;display:flex;flex-direction:column;align-items:center;justify-content:center;height:100vh;margin:0;font-family:sans-serif;color:#fff}h3{margin-bottom:24px;font-weight:400;font-size:20px}</style>' +
    '</head><body><h3>Войти через Telegram</h3>' +
    '<script>var CENTRIO_CB=' + jsString(callback + sep) + ';' +
    'function onTelegramAuth(u){var p=new URLSearchParams();Object.keys(u).forEach(function(k){p.set(k,u[k])});window.location.href=CENTRIO_CB+p.toString()}</script>' +
    '<script async src="https://telegram.org/js/telegram-widget.js?22"' +
    ' data-telegram-login="' + botUsername + '"' +
    ' data-size="large" data-radius="5"' +
    ' data-onauth="onTelegramAuth(user)"></script>' +
    '</body></html>'
}

// auth_date is seconds since the epoch, set by Telegram when the user confirmed.
function isFreshAuthDate(authDate, nowMs = Date.now()) {
  const t = Number(authDate)
  if (!Number.isFinite(t) || t <= 0) return false
  const age = nowMs / 1000 - t
  return age <= MAX_AUTH_AGE_SEC && age >= -MAX_CLOCK_SKEW_SEC
}

// One signed payload signs in once: a copied or leaked callback URL cannot be replayed.
function createReplayGuard({ ttlMs = (MAX_AUTH_AGE_SEC + MAX_CLOCK_SKEW_SEC) * 1000, max = 50000 } = {}) {
  const seen = new Map()
  return function firstUse(hash, nowMs = Date.now()) {
    for (const [k, exp] of seen) {
      if (exp > nowMs && seen.size <= max) break
      seen.delete(k)
    }
    const key = String(hash)
    if (seen.has(key) && seen.get(key) > nowMs) return false
    seen.set(key, nowMs + ttlMs)
    return true
  }
}

module.exports = { isAllowedCallback, isValidBotUsername, jsString, renderLoginPage, isFreshAuthDate, createReplayGuard, MAX_AUTH_AGE_SEC }
