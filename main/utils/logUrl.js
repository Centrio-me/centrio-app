'use strict'

// Address for a log line: scheme, host and path only. Query strings and
// fragments carry OAuth codes, tokens and personal data, and main.log is
// shared by users with support (audit 2026-12-07).
function logUrl(value) {
    try {
        const u = new URL(String(value))
        return `${u.protocol}//${u.host}${u.pathname}`.slice(0, 160)
    } catch {
        return String(value || '').split(/[?#]/)[0].slice(0, 160)
    }
}

module.exports = { logUrl }
