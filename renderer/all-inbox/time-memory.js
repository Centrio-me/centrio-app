'use strict'
// «Все мессенджеры» (3.15.3): MAX writes only «Вчера», «Пн» or «5 дек.» once a day has passed — no clock — so its chats of
// yesterday were all taken as 00:00 and sank under every Telegram and WhatsApp chat of that day. A chat seen earlier with
// its clock («23:15») keeps that time while the messenger gives only its day.

const DAY_MS = 24 * 60 * 60 * 1000

function createTimeMemory() {
    const seen = new Map()
    return {
        /**
         * @param {string} id the chat
         * @param {number} at ms as read (0 = unknown)
         * @param {boolean} exact whether the time came with its clock
         * @returns {number} ms
         */
        refine(id, at, exact) {
            if (!(at > 0)) return at
            if (exact) { seen.set(id, at); return at }
            const was = seen.get(id)
            // the time known before lies within the day now given (not a newer message on that day: it would come with a clock)
            return was !== undefined && was >= at && was < at + DAY_MS ? was : at
        },
        size: () => seen.size
    }
}

module.exports = { createTimeMemory }
