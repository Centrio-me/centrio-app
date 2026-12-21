'use strict'

// Only timeline rows are compared here. They are small, acyclic records with
// primitive fields and bounded lists of reactions, media and poll options.
function samePayload(a, b) {
    if (a === b) return true
    if (!a || !b || typeof a !== 'object' || typeof b !== 'object' || Array.isArray(a) !== Array.isArray(b)) return false
    const keys = Object.keys(a)
    return keys.length === Object.keys(b).length && keys.every(k => Object.hasOwn(b, k) && samePayload(a[k], b[k]))
}

// Reappending everything to a fragment, even the very same elements, loses focus,
// restarts animations and interrupts native selection. Leave surviving rows mounted.
function syncMessageNodes(list, next) {
    const keep = new Set(next)
    for (const child of Array.from(list.children)) if (!keep.has(child)) child.remove()
    for (let i = 0; i < next.length; i++) {
        const here = list.children[i]
        if (here !== next[i]) list.insertBefore(next[i], here || null)
    }
}

// Both lists are in reading order. Probe only a handful of boxes even far down
// a long conversation, then measure just the visible rows.
function firstVisible(rows, top) {
    let lo = 0, hi = rows.length
    while (lo < hi) {
        const mid = Math.floor((lo + hi) / 2)
        if (rows[mid].getBoundingClientRect().bottom <= top + 1) lo = mid + 1
        else hi = mid
    }
    return lo
}

function readingMark(rows, top) {
    const row = rows[firstVisible(rows, top)]
    return row ? { id: row.dataset.id, offset: row.getBoundingClientRect().top - top } : null
}

function visibleChats(list) {
    const rows = list.querySelectorAll('.ai-row[data-id]')
    const visible = new Map()
    if (!rows.length) return visible
    const view = list.getBoundingClientRect()
    for (let i = firstVisible(rows, view.top); i < rows.length; i++) {
        const row = rows[i]
        const { top, height } = row.getBoundingClientRect()
        if (top >= view.bottom) break
        visible.set(row.dataset.id, { row, top: top - view.top, height })
    }
    return visible
}

module.exports = { samePayload, syncMessageNodes, readingMark, visibleChats }
