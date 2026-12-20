'use strict'
// Header next to the logo (#titlebarActiveTab). One tab: its icon and name. A split (3.7.2, user request): every pane
// is on screen at once, so every pane is shown, the focused one highlighted.
const { getFocusedMessengerId } = require('./focused-messenger')
const { getMessengerIcon } = require('./constants')
const { toolKey, toolId } = require('./split-members')

function describeTitlebar(state, labelFor = () => '') {
    const focusedId = getFocusedMessengerId(state)
    const two = state.splitLayout === '2col'
    const focus = two ? Number(state.splitFocus === 'right') : state.splitZoneFocus || 0
    const primary = state.splitMode && (state.splitInboxPrimary ? 'inbox' : state.splitPrimaryTool)
    const ids = [primary ? toolId(primary) : state.activeTabId]
    if (state.splitMode) ids.push(...(two ? [state.splitTabId] : (state.splitZoneIds || []).slice(1)))
    return ids.map((id, i) => {
        const key = toolKey(id)
        if (key) return { id, name: labelFor(key), icon: '', focused: i === focus }
        const m = id && (state.activeMessengers || []).find(m => m.id === id)
        return m && { id, name: m.name || '', icon: getMessengerIcon(m) || '', focused: id === focusedId }
    }).filter(Boolean)
}

let lastKey = null

/** Redraws the header only when the set of panes or the focus changed. */
function paintTitlebar(state, doc = document) {
    const holder = doc.getElementById('titlebarActiveTab')
    if (!holder) return
    const items = describeTitlebar(state, key => doc.querySelector(`.split-tool[data-tool="${key}"]`)?.getAttribute('aria-label') || '')
    const key = items.map(i => `${i.id}:${i.focused ? 1 : 0}:${i.name}:${i.icon}`).join('|')
    if (key === lastKey) return
    lastKey = key
    holder.style.display = items.length ? 'flex' : 'none'
    holder.classList.toggle('is-split', items.length > 1)
    holder.textContent = ''
    const divider = doc.createElement('span')
    divider.className = 'titlebar-active-tab-divider'
    holder.appendChild(divider)
    items.forEach((item, index) => {
        const chip = doc.createElement('span')
        chip.className = 'titlebar-tab-chip' + (item.focused && items.length > 1 ? ' is-focused' : '')
        chip.title = item.name
        if (item.icon) {
            const img = doc.createElement('img')
            img.className = 'titlebar-active-tab-icon'
            img.alt = ''
            img.onerror = () => { img.style.display = 'none' }
            img.src = item.icon
            chip.appendChild(img)
        }
        const name = doc.createElement('span')
        name.className = 'titlebar-active-tab-name'
        name.textContent = item.name
        chip.appendChild(name)
        if (index === 0) {
            // keep the ids older code and tests look for on the first chip
            name.id = 'titlebarActiveTabName'
            chip.querySelector('img')?.setAttribute('id', 'titlebarActiveTabIcon')
        }
        holder.appendChild(chip)
    })
}

module.exports = { describeTitlebar, paintTitlebar }
