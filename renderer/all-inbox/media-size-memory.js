'use strict'
// «Все мессенджеры»: the size of a photo or video box in the conversation comes from the messenger's page on every read
// (2 s). The page measures it as it lays itself out: a preview first, the full picture later, a box that is 0 while the
// tab is not drawn. Each new size redrew the bubble wider or narrower and the feed jumped (Oleg, 3.15.1: «переписка
// дёргается при подгрузке: картинки в постах меняют ширину»). Now a message keeps the largest box it has had: it can
// grow once, when its real size becomes known, and never shrinks or swings back.

const sized = (m) => !!m && Number(m.mediaW) > 0 && Number(m.mediaH) > 0
const area = (m) => Number(m.mediaW) * Number(m.mediaH)

/**
 * @param {{ id: string, mediaW?: number, mediaH?: number }[]} prev the messages shown after the last read
 * @param {{ id: string, mediaW?: number, mediaH?: number }[]} next the messages the page gives now
 * @returns {object[]} next, with each message's box no smaller than it was (changed messages are new objects)
 */
function keepMediaSizes(prev, next) {
    if (!Array.isArray(next) || !Array.isArray(prev) || !prev.length) return next
    const before = new Map()
    for (const m of prev) if (sized(m) && typeof m.id === 'string' && m.id) before.set(m.id, m)
    if (!before.size) return next
    return next.map((m) => {
        const old = m && before.get(m.id)
        if (!old) return m
        if (sized(m) && area(m) >= area(old)) return m
        return { ...m, mediaW: old.mediaW, mediaH: old.mediaH }
    })
}

module.exports = { keepMediaSizes }
