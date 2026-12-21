'use strict'

// A badge, a site notification and its service worker can all signal the
// same message. Read once immediately, then once for the rest of the burst.
// A notification may precede the messenger's own store by a fraction of a second.
function createRefreshGate(refresh) {
    const active = new Map()
    function signal(id, early = false) {
        const previous = active.get(id)
        if (previous) { previous.again = true; return }
        const batch = { again: early }
        active.set(id, batch)
        batch.timer = setTimeout(() => {
            active.delete(id)
            if (batch.again) refresh(id)
        }, 300)
        refresh(id)
    }
    function clear(id) {
        if (id === undefined) {
            for (const batch of active.values()) clearTimeout(batch.timer)
            active.clear()
        } else {
            clearTimeout(active.get(id)?.timer)
            active.delete(id)
        }
    }
    return { signal, clear }
}

module.exports = { createRefreshGate }
