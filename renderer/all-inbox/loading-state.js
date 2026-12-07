'use strict'
// «Все мессенджеры»: a messenger that has given no chats yet. It used to be left out of the list without a word, so on the
// first launch of 3.16.0 WhatsApp simply was not there (Oleg, 2026-12-07: «вацап пропал вообще»). Now the list says it is
// loading, and when it has not come for a while, that it does not answer, with a button to reload it.

const LOADING_STUCK_MS = 25 * 1000

/**
 * @param {{ since: number, now: number, login?: string }} tab since: when it was first seen without chats; login: what the
 *   page itself shows (main-process sign-in check): 'in' its own list of chats, 'out' its sign-in page
 * @returns {'loading'|'stuck'|null} null: nothing to say — a sign-in page (not loading), or an account that simply has no chats
 */
function loadingState({ since, now, login }) {
    if (login === 'out') return null
    if (now - since < LOADING_STUCK_MS) return 'loading'
    return login === 'in' ? null : 'stuck'
}

module.exports = { loadingState, LOADING_STUCK_MS }
