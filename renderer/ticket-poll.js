// renderer/ticket-poll.js
// Pacing for the support-ticket background polling (2026-12-12). It used to be a bare
// setInterval(20 s) that never paused, plus a 3 s thread poll that kept running after the cabinet
// was closed: about 3 000 requests per user per day on the server. The pacing is pure, so it is tested.
'use strict'

const LIST_OPEN_MS = 20 * 1000      // support panel is on screen and in front
const LIST_IDLE_MS = 60 * 1000      // badge check, window visible
const LIST_AWAY_MS = 90 * 1000      // another window in front
const LIST_HIDDEN_MS = 120 * 1000   // minimised / in the tray: replies still reach the user, slowly

function listDelay({ panelOpen = false, away = false, hidden = false } = {}) {
    if (hidden) return LIST_HIDDEN_MS
    if (away) return LIST_AWAY_MS
    return panelOpen ? LIST_OPEN_MS : LIST_IDLE_MS
}

// The open thread is only worth polling while somebody can see it.
function shouldPollThread({ panelOpen = false, away = false, hasThread = false } = {}) {
    return Boolean(hasThread && panelOpen && !away)
}

// Self-scheduling loop: the next run is planned only after the previous one finished, so slow
// responses cannot pile up into doubled or tripled requests. Errors never stop the loop.
function createPoller({ task, delay, setTimer = setTimeout, clearTimer = clearTimeout }) {
    let timer = null
    let running = false
    let stopped = true

    function plan() {
        if (stopped) return
        timer = setTimer(tick, delay())
    }
    async function tick() {
        timer = null
        if (stopped || running) return
        running = true
        try { await task() } catch {} finally { running = false }
        plan()
    }
    return {
        start() {
            if (!stopped) return
            stopped = false
            plan()
        },
        stop() {
            stopped = true
            if (timer !== null) { clearTimer(timer); timer = null }
        },
        isRunning: () => !stopped
    }
}

module.exports = { listDelay, shouldPollThread, createPoller, LIST_OPEN_MS, LIST_IDLE_MS, LIST_AWAY_MS, LIST_HIDDEN_MS }
