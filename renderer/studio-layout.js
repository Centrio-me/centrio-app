'use strict'
const { toolId, toolKey } = require('./split-members')
const Tree = require('./split-tree')

const count = { duo: 2, stack: 3, trio: 3, quad: 4 }
const bySize = { 2: 'duo', 3: 'stack', 4: 'quad' }
const leaf = () => ({ leaf: true })
const cut = (dir, ratio, a = leaf(), b = leaf()) => ({ dir, ratio, a, b })
function defaultTree(mode) {
    if (mode === 'duo') return cut('v', 69)
    if (mode === 'stack') return cut('v', 64, leaf(), cut('h', 50))
    if (mode === 'trio') return cut('v', 40, leaf(), cut('v', 50))
    return null
}

function validOrder(order, length) {
    return (
        Array.isArray(order) &&
        order.length === length &&
        new Set(order).size === length &&
        order.every((i) => Number.isInteger(i) && i >= 0 && i < length)
    )
}
function project(rects, order) {
    return rects && validOrder(order, rects.length) ? order.map((i) => rects[i]) : rects
}
function primaryKey(state) {
    return state.splitInboxPrimary ? 'inbox' : state.splitPrimaryTool || null
}
function members(state) {
    if (!state.splitMode) return [state.activeTabId]
    const first = primaryKey(state)
    const logical = [
        first ? toolId(first) : state.activeTabId,
        ...(state.splitLayout === '2col' ? [state.splitTabId] : state.splitZoneIds.slice(1))
    ]
    if (!validOrder(state.splitOrder, logical.length)) return logical
    const visual = []
    state.splitOrder.forEach((v, i) => {
        visual[v] = logical[i]
    })
    return visual
}
// Slot 0 in the renderer owns the active webview, even when it is on the right.
// Keeping that invariant avoids reparenting or reloading a signed-in webview.
function plan({ mode, slots, tree }, anchor, canUse) {
    if (!Array.isArray(slots) || !anchor || !canUse(anchor)) return null
    const layout = mode === 'quad' ? '2x2' : 'custom'
    const geometry = Tree.normalizeTree(tree) || defaultTree(mode)
    const size = mode === 'custom' && geometry ? Tree.countLeaves(geometry) : count[mode]
    if (slots.length !== size || (!geometry && mode !== 'quad')) return null
    if (geometry && Tree.countLeaves(geometry) !== size) return null
    const ids = slots.filter(Boolean)
    if (!ids.length || ids.some((id) => !canUse(id)) || new Set(ids).size !== ids.length) return null
    let at = slots.findIndex((x) => x && !toolKey(x))
    if (at < 0) at = slots.indexOf(toolId('inbox'))
    if (at < 0) at = slots.findIndex(Boolean)
    const order = [at, ...slots.map((_, i) => i).filter((i) => i !== at)]
    const primary = toolKey(slots[at])
    return {
        layout,
        tree: geometry,
        mode,
        primary,
        anchor: primary ? anchor : slots[at],
        order,
        secondary: order.slice(1).map((i) => slots[i] || null)
    }
}
function assign(slots, index, id) {
    const next = slots.slice()
    const previous = id ? slots.indexOf(id) : -1
    if (previous !== -1) next[previous] = slots[index]
    next[index] = id
    return next
}
// A pane dropped on an occupied edge is inserted beside it. In the centre
// it replaces the old pane. Existing members are always moved, never cloned.
function dropTarget(slots, index, id, horizontal) {
    if (!id || index < 0 || index >= slots.length || slots[index] === id) return null
    const side = horizontal < 0.24 ? -1 : horizontal > 0.76 ? 1 : 0
    const known = slots.includes(id)
    if (slots.length === 1 || (side && !known && slots.length < 4 && slots.every(Boolean))) {
        const next = slots.slice()
        next.splice(index + (side < 0 ? 0 : 1), 0, id)
        return { slots: next, mode: bySize[next.length], action: 'insert', side: side || 1 }
    }
    return { slots: assign(slots, index, id), action: known ? 'swap' : slots[index] ? 'replace' : 'fill' }
}
module.exports = { count, bySize, defaultTree, primaryKey, validOrder, project, members, plan, assign, dropTarget }
