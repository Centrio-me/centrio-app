// Only these stable identifiers enter split.saved and cloud presets. The
// contents of a tool always live in its original controller.
const keys = ['inbox', 'notes', 'todos', 'passwords']
const toolId = key => 'centrio:split:' + key
const toolKey = id => keys.find(key => toolId(key) === id) || null

function allowedMembers(ids, messengers, enabled) {
    if (!Array.isArray(ids)) return []
    const valid = new Set(messengers.map(m => m.id))
    const unique = [...new Set(ids)].filter(id => toolKey(id) ? enabled(toolKey(id)) : valid.has(id))
    const primary = unique.find(id => !toolKey(id))
    return primary ? [primary, ...unique.filter(id => id !== primary)] : []
}

function placeTools(state) {
    const slots = new Map()
    if (!state.splitMode) return slots
    if (state.splitInboxPrimary) slots.set('inbox', 0)
    else if (keys.includes(state.splitPrimaryTool)) slots.set(state.splitPrimaryTool, 0)
    const ids = state.splitLayout === '2col' ? [null, state.splitTabId] : state.splitZoneIds
    ids.forEach((id, i) => {
        const key = toolKey(id)
        if (i && key && !slots.has(key)) slots.set(key, i)
    })
    return slots
}

module.exports = { keys, toolId, toolKey, allowedMembers, placeTools }
