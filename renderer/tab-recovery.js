'use strict'
// A messenger tab whose page process died — the computer slept, the graphics driver reset, Windows ran short of memory —
// used to stay black for good: no page means no right-click menu either, and the reload button only reloads the tab in
// focus (live report, 2026-11-11: left on overnight, «утром чёрный экран», the right half of a split could not be
// brought back). Such a tab is now reloaded by itself, a little later each time, and not in a loop.

const MAX_RECOVERIES = 3
const WINDOW_MS = 10 * 60 * 1000
const BASE_DELAY_MS = 1000

/**
 * @param {number[]} recent times of this tab's earlier recoveries
 * @param {string} reason Electron's render-process-gone reason
 * @param {number} now
 * @returns {number|null} in how many ms to reload, or null to leave it to the person
 */
function recoveryDelay(recent, reason, now) {
    if (reason === 'clean-exit') return null
    const inWindow = (recent || []).filter((t) => now - t < WINDOW_MS)
    if (inWindow.length >= MAX_RECOVERIES) return null
    return BASE_DELAY_MS * Math.pow(4, inWindow.length)
}

/**
 * Watches one <webview>: when its page process is gone, it is reloaded with the messenger's address.
 * @param {HTMLElement} webview
 * @param {() => void} reload
 * @param {(info: object) => void} [report]
 */
function watchTab(webview, reload, report = () => {}) {
    const recent = []
    function cancel() {
        clearTimeout(webview._recoverTimer)
        webview._recoverTimer = null
    }
    // A user reload, new navigation or successful recovery supersedes the
    // previous crash timer. Never reload an already restored conversation.
    webview.addEventListener('did-start-loading', cancel)
    webview.addEventListener('dom-ready', cancel)
    webview.addEventListener('render-process-gone', (e) => {
        cancel()
        const reason = (e && e.details && e.details.reason) || (e && e.reason) || 'crashed'
        const now = Date.now()
        while (recent.length && now - recent[0] >= WINDOW_MS) recent.shift()
        const delay = recoveryDelay(recent, reason, now)
        report({ reason, recovering: delay != null })
        if (delay == null) return
        recent.push(now)
        webview._recoverTimer = setTimeout(() => {
            webview._recoverTimer = null
            if (!webview.isConnected) return
            try { reload() } catch {}
        }, delay)
    })
}

// Keep initial network retries separate from renderer crash recovery.
function watchInitialLoad(webview, messenger) {
    let timer = null
    let attempts = 0
    function cancel() {
        clearTimeout(timer)
        timer = null
    }

    // Chromium emits dom-ready and did-finish-load even for its own error
    // page. Only a new main navigation, a commit or a crash replaces the retry.
    webview.addEventListener('did-start-navigation', e => {
        if (e.isMainFrame && !e.isInPlace) cancel()
    })
    webview.addEventListener('did-navigate', cancel)
    webview.addEventListener('render-process-gone', cancel)
    webview.addEventListener('did-fail-load', e => {
        if (e.errorCode === -3 || e.isMainFrame === false) return
        if (webview._hasLoadedOnce) {
            console.warn('[webview] main-frame load failure after initial load, leaving tab intact:', messenger.name, e.errorCode)
            return
        }
        cancel()
        const delay = Math.min(BASE_DELAY_MS * Math.pow(2, attempts++), 30000)
        timer = setTimeout(() => {
            timer = null
            if (!webview.isConnected) return
            // A failed navigation reports its own did-fail-load event.
            try { Promise.resolve(webview.loadURL(messenger.url)).catch(() => {}) } catch {}
        }, delay)
    })
    webview.addEventListener('did-finish-load', () => {
        attempts = 0
        webview._hasLoadedOnce = true
    })
}

/** Whether a tab's page process is gone (a crashed <webview> answers nothing). */
function isTabGone(webview) {
    try { return typeof webview.isCrashed === 'function' && webview.isCrashed() } catch { return false }
}

module.exports = { recoveryDelay, watchTab, watchInitialLoad, isTabGone, MAX_RECOVERIES }
