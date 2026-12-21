'use strict'

// Chromium has already switched the session's route. Some web clients also
// need a page reload to recover. A VPN switch can broadcast reset + connect,
// so only restart the same foreground guest once the changes settle.
function createProxyRefresh(state, webviewOf) {
    let timer
    return payload => {
        if (!Array.isArray(state?.activeMessengers)) return
        const id = state.activeTabId
        const ids = payload?.messengerIds
        if (Array.isArray(ids) && !ids.includes(id)) return
        clearTimeout(timer)
        const view = webviewOf(id)
        if (!view || typeof view.reload !== 'function') return
        timer = setTimeout(() => {
            if (state.activeTabId !== id || !view.isConnected || webviewOf(id) !== view ||
                !state.activeMessengers.some(m => m.id === id)) return
            try {
                if (view.getURL()) view.reload()
            } catch { /* a guest still attaching will already use the new session route */ }
        }, 300)
    }
}

module.exports = { createProxyRefresh }
