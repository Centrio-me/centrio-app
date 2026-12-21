'use strict'
// «Все мессенджеры»: what was typed and not sent stays with its chat while another one is open, like in messengers.
// Kept in memory only (a session), the oldest ones go first when there are too many.

const MAX_DRAFTS = 50

function createDrafts(limit = MAX_DRAFTS) {
    const map = new Map()
    const sessions = new Map()
    return {
        // A tab and even a chat id may be reused after signing out.
        sessionOf(chatId) {
            const id = chatId.split('::', 1)[0]
            if (!sessions.has(id)) sessions.set(id, Symbol())
            return sessions.get(id)
        },
        keep(chatId, text) {
            map.delete(chatId)
            if (String(text || '').trim()) map.set(chatId, String(text))
            while (map.size > limit) map.delete(map.keys().next().value)
        },
        take(chatId) { return map.get(chatId) || '' },
        forget(chatId) { map.delete(chatId) },
        forgetAccount(id) {
            sessions.delete(id)
            for (const key of map.keys()) if (key.startsWith(id + '::')) map.delete(key)
        }
    }
}

// the conversation window writes here and the list shows «Черновик:» from here
const sharedDrafts = createDrafts()

module.exports = { createDrafts, sharedDrafts, MAX_DRAFTS }
