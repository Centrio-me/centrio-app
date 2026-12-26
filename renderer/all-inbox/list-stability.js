'use strict'
// «Все мессенджеры» (3.15.3): the list stays put. On the owner's PC (2026-12-07) the count of chats went 52 → 735 → 914 →
// 1317 → 1389 → 1342 in one minute, rows changed places under the mouse and a click opened the chat next to the wanted
// one. Two causes: a messenger that answered one read with only part of its chats (Telegram gives the few rows on its
// screen while its store is busy), and a list redrawn in a new order while the person was aiming at a row.

// a messenger that suddenly lost more than half of at least this many chats is believed only when it says so again
const SHRINK_MIN = 40
const SHRINK_RATIO = 0.5
const SHRINK_STRIKES = 3

/**
 * The chats of one messenger to show after a read.
 * @param {object[]|null|undefined} prev what was shown last time
 * @param {object[]|null|undefined} next what this read gave
 * @param {number} strikes how many reads in a row came short so far
 * @returns {{ chats: object[]|null, strikes: number }}
 */
function acceptChats(prev, next, strikes = 0) {
    const before = Array.isArray(prev) ? prev.length : 0
    if (!Array.isArray(next)) return { chats: before ? prev : null, strikes }
    // an empty answer never wipes a list that had chats (a tab reloading, a page between two screens)
    if (!next.length && before) return { chats: prev, strikes }
    // Some tabs expose just the open thread for several consecutive polls.
    // Keep the list briefly only when the thread belongs to that same snapshot.
    if (before >= 3 && next.length === 1 && strikes < 12) {
        const key = next[0].key || next[0].id
        if (key && prev.some(chat => (chat.key || chat.id) === key)) {
            return { chats: prev.map(chat => (chat.key || chat.id) === key ? next[0] : chat), strikes: strikes + 1 }
        }
    }
    if (before >= SHRINK_MIN && next.length < before * SHRINK_RATIO && strikes + 1 < SHRINK_STRIKES) {
        return { chats: prev, strikes: strikes + 1 }
    }
    return { chats: next, strikes: 0 }
}

/**
 * While the person points at the list its rows keep their places: the chats drawn last time stay in their order with
 * their fresh contents; a chat gone meanwhile stays as it was; chats not drawn before wait until the hold ends, except
 * to fill the list up to `limit` (the list scrolled further down).
 * @param {object[]} list the fresh list, in its own order
 * @param {object[]|null} held the chats drawn when the hold began, in their order
 * @param {number} [limit]
 */
function holdOrder(list, held, limit = Infinity) {
    if (!Array.isArray(held) || !held.length) return list
    const byId = new Map(list.map((c) => [c.id, c]))
    const out = held.map((h) => byId.get(h.id) || h)
    if (out.length >= limit) return out
    const have = new Set(out.map((c) => c.id))
    for (const c of list) {
        if (out.length >= limit) break
        if (!have.has(c.id)) out.push(c)
    }
    return out
}

module.exports = { acceptChats, holdOrder, SHRINK_MIN, SHRINK_STRIKES }
