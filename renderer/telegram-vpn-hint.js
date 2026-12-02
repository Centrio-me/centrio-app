'use strict'

const FAILURE_DELAY_MS = 500
// Chromium timeout, connection, address, DNS and empty-response errors.
const NETWORK_ERRORS = new Set([-7, -100, -101, -102, -103, -104, -105, -109, -118, -137, -324])

function isTelegramWeb(url) {
    try {
        const parsed = new URL(url)
        return parsed.origin === 'https://web.telegram.org'
            && !parsed.username && !parsed.password
            && /^\/(?:(?:a|k|z)\/?)?$/.test(parsed.pathname)
    } catch { return false }
}

async function readTelegramVpnHint(invokeIpc, messengerId) {
    const [status, settings] = await Promise.all([invokeIpc('vpn-status'), invokeIpc('vpn-get-app-modes')])
    if (typeof status?.active !== 'boolean' || !settings?.success || !settings.modes) return null
    if (settings.modes[messengerId] === false) return 'enable-for-tab'
    return status.active ? null : 'connect'
}

function createTelegramVpnHint({ getActiveView, readHint, isOnline, render }) {
    const failures = new WeakMap()
    let activeView
    let timer
    let generation = 0

    function refresh(delay = 0) {
        const view = getActiveView()
        const messengerId = view && failures.get(view)
        const current = ++generation
        clearTimeout(timer)
        if (view !== activeView || !messengerId || !isOnline()) render(null)
        activeView = view
        if (!messengerId || !isOnline()) return

        timer = setTimeout(async () => {
            const reason = await readHint(messengerId).catch(() => null)
            if (generation === current && getActiveView() === view && isOnline()) render(reason)
        }, delay)
    }

    function syncView() {
        if (getActiveView() !== activeView) refresh()
    }

    function watch(view, messenger) {
        if (!isTelegramWeb(messenger.url)) return

        function clearFailure() {
            if (failures.delete(view) && view === getActiveView()) refresh()
        }

        view.addEventListener('did-fail-load', (event) => {
            if (!event.isMainFrame || event.errorCode === -3) return
            if (!isOnline() || !NETWORK_ERRORS.has(event.errorCode) || !isTelegramWeb(event.validatedURL)) {
                clearFailure()
                return
            }
            failures.set(view, messenger.id)
            if (view === getActiveView()) refresh(FAILURE_DELAY_MS)
        })

        function clearWhenLeavingTelegram(event) {
            if (event.isMainFrame && !event.isInPlace && !isTelegramWeb(event.url)) clearFailure()
        }
        view.addEventListener('did-start-navigation', clearWhenLeavingTelegram)
        view.addEventListener('did-redirect-navigation', clearWhenLeavingTelegram)
        view.addEventListener('did-frame-navigate', (event) => {
            // Chromium can commit its own error page as well. A successful HTTP commit shows the actual site again.
            if (event.isMainFrame && event.httpResponseCode >= 200 && event.httpResponseCode < 400) clearFailure()
        })
        view.addEventListener('render-process-gone', clearFailure)
    }

    return { refresh, syncView, watch }
}

module.exports = { createTelegramVpnHint, readTelegramVpnHint }
