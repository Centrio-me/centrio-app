// The messenger the user is working in right now: the active tab, or in a split the pane that has focus.
// Shared by search (Ctrl+F) and the usage tracker so both agree on "the focused messenger".
const { toolKey } = require('./split-members')

function getFocusedMessengerId (state) {
    if (!state.splitMode) return state.activeTabId
    const two = state.splitLayout === '2col'
    const zone = two ? Number(state.splitFocus === 'right') : state.splitZoneFocus || 0
    if (!zone) return state.splitInboxPrimary || state.splitPrimaryTool ? null : state.activeTabId
    const target = two ? state.splitTabId : state.splitZoneIds?.[zone]
    return target && !toolKey(target) ? target : null
}

// Messengers visible in the current layout (one when not split).
function getVisibleMessengerIds (state) {
    if (!state.splitMode) return state.activeTabId ? [state.activeTabId] : []
    const others = state.splitLayout === '2col' ? [state.splitTabId] : (state.splitZoneIds || []).slice(1)
    return [state.splitInboxPrimary || state.splitPrimaryTool ? null : state.activeTabId, ...others].filter(id => id && !toolKey(id))
}

module.exports = { getFocusedMessengerId, getVisibleMessengerIds }
