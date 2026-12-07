'use strict'
// «Все мессенджеры»: whether the chat open in the tab is the one the person chose in the list. Names are compared
// letters and digits only (messengers add emoji, stars and badges to them). An unknown name never matches, so nothing
// is ever typed into a chat that could be someone else's.
// A name with no letter or digit at all («🔥🔥», «❤️», «...») has nothing left to compare that way, and such a chat stayed
// on «Чат пока не открылся» for good (Oleg, 2026-12-07: «не открываются некоторые»): it is compared by its symbols.

function normalize(name) {
    return String(name || '').toLowerCase().replace(/ё/g, 'е').replace(/[^\p{L}\p{N}]/gu, '')
}

// the symbols themselves, without spaces and the invisible marks that make a symbol look like an emoji
function symbols(name) {
    return String(name || '').replace(/[\s\uFE0E\uFE0F\u200B\u200C\u2060]/gu, '')
}

/** @param {string} chosen the name in our list @param {string} open the name the tab shows */
function sameChat(chosen, open) {
    const a = normalize(chosen)
    const b = normalize(open)
    if (a || b) return !!a && !!b && a === b
    const x = symbols(chosen)
    return !!x && x === symbols(open)
}

module.exports = { sameChat }
