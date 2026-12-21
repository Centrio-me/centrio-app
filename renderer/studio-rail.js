'use strict'

// Local, bounded history of tool names only. A single exploratory click
// shouldn't move a shortcut, and old habits should fade out.
const HISTORY_KEY = 'centrio-studio-tool-usage'
const RECENT = 24
function frequentTools(keys, history) {
    if (!Array.isArray(history)) return []
    const counts = new Map()
    for (const key of history.slice(-RECENT)) counts.set(key, (counts.get(key) || 0) + 1)
    return keys.filter(key => counts.get(key) >= 3).sort((a, b) => counts.get(b) - counts.get(a))
}

function bindToolUsage({ bar, rail, enabled, proxies, schedule }) {
    const keys = proxies.map(p => p.key)
    let history = []
    try {
        const saved = JSON.parse(localStorage.getItem(HISTORY_KEY))
        if (Array.isArray(saved)) history = saved.filter(k => keys.includes(k)).slice(-RECENT)
    } catch { /* Optional local preference. */ }
    let ranked = frequentTools(keys, history)
    let pending = false
    let dragging = false
    function settle() {
        if (!pending || dragging || bar.matches(':hover') || rail.matches(':hover') ||
            bar.querySelector(':focus-visible') || document.documentElement.classList.contains('st-extra')) return
        pending = false
        ranked = frequentTools(keys, history)
        schedule()
    }
    for (const { key, original, proxy } of proxies) {
        proxy.dataset.stTool = key
        const record = (e) => {
            // A shortcut can forward its click to the real control.
            if (!enabled() || !e.isTrusted || original.classList.contains('active') || original.disabled) return
            history = [...history, key].slice(-RECENT)
            try { localStorage.setItem(HISTORY_KEY, JSON.stringify(history)) } catch { /* Session only. */ }
            pending = true
            requestAnimationFrame(settle)
        }
        original.addEventListener('click', record, true)
        proxy.addEventListener('click', record, true)
    }
    bar.addEventListener('dragstart', () => { dragging = true })
    bar.addEventListener('dragend', () => { dragging = false; settle() })
    for (const area of [bar, rail]) {
        area.addEventListener('pointerleave', settle)
        area.addEventListener('focusout', () => requestAnimationFrame(settle))
    }
    return () => enabled() ? ranked : []
}

// Spend height on services first. Optional shortcuts are an enhancement to
// the tools menu. A workspace menu still gives access to every space.
function railLayout({ height, services, spaces, inbox, expanded, actions, density }) {
    const usable = Math.max(0, height - 20)
    // Keep distinct hit areas even at minimum window height. Between the two
    // limits we scale a whole number of rows, so growing never costs a shortcut.
    const [min, max, target] = density === 'compact' ? [30, 38, 16]
        : density === 'comfortable' ? [36, 52, 13] : [33, 44, 14]
    const pitch = Math.min(max, Math.max(min, Math.floor(usable / target)))
    const capacity = Math.floor(usable / pitch)
    // The plus and the tools menu are always reachable, even with no services.
    const fixed = 2 + Number(inbox) + Math.max(0, services)
    const singleSpace = expanded || spaces > 3 || fixed + spaces + 2 > capacity
    const workspaceRows = singleSpace ? Math.min(spaces, 1) : spaces
    // The expanded account card has a plan label, so it needs at least 46px including margins.
    const pinCapacity = expanded ? Math.floor((usable - Math.max(0, 46 - pitch)) / pitch) : capacity
    const room = pinCapacity - fixed - workspaceRows
    // Reserve room to expand a group of spaces without losing a shortcut
    // as the window grows by the last row needed for the group.
    const beforeExpansion = singleSpace && !expanded && spaces > 1 && spaces <= 3
    const pins = Math.max(0, Math.min(room, beforeExpansion ? 2 : actions.length, Math.max(1, capacity - 10), actions.length))
    const rows = Math.max(1, (pins ? pinCapacity : capacity) - (fixed - services) - workspaceRows - pins)
    return { pitch, rows, singleSpace, visible: new Set(actions.slice(0, pins).flat()) }
}

function bindStudioRail({ root, enabled, extras, proxies }) {
    const byId = (id) => document.getElementById(id)
    const bar = byId('activityBar')
    const container = bar.closest('.main-container')
    const list = byId('messengerList')
    const rail = byId('rightActivityBar')
    const group = document.createElement('div')
    group.className = 'st-overflow-actions'
    rail.prepend(group)

    // Keep the real controls, including current status, disabled state, badges
    // and event handlers. A marker restores each to its original position.
    const controls = ['cloudBtn', 'settingsBtn', 'vpnBtn', 'downloadsBtn', 'lockBtn', 'screenshotBtn'].map((id) => {
        const node = byId(id)
        const marker = document.createComment(id)
        node.before(marker)
        return { node, marker }
    })
    const shortcuts = new Map(proxies.map(p => [p.key, p.proxy]))
    const actions = ['cloudBtn', 'settingsBtn', 'vpnBtn', 'notes', 'todos', 'downloadsBtn', 'passwords',
        'lockBtn', 'screenshotBtn'].map(key => shortcuts.get(key) || byId(key))
    const ranking = bindToolUsage({ bar, rail, enabled, proxies, schedule })
    let scheduled = 0
    let lastActive = null
    let lastHeight = 0
    let lastPitch = 0
    let wasVisible = false
    const inView = (row, box) => row.top >= box.top - 0.5 && row.bottom <= box.bottom + 0.5
    list.addEventListener('scroll', () => {
        if (lastActive && list.clientHeight === lastHeight) {
            wasVisible = inView(lastActive.getBoundingClientRect(), list.getBoundingClientRect())
        }
    }, { passive: true })

    function measure() {
        scheduled = 0
        const vertical = enabled() && !container.matches('.sidebar-top,.sidebar-bottom')
        const expanded = bar.classList.contains('sidebar-expanded')
        const spaces = byId('workspaceSwitcher')
        const count = spaces?.offsetHeight ? Math.max(1, spaces.querySelectorAll('.workspace-rail-chip').length) : 0
        let services = 0
        let separators = 0
        for (const child of list.children) {
            if (!child.offsetHeight || child.classList.contains('sidebar-root-drop-zone')) continue
            if (child.classList.contains('sidebar-divider')) separators += child.offsetHeight + 8
            else services++
        }
        const promoted = ranking().map(key => shortcuts.get(key))
        const available = [...new Set([...promoted, ...actions])].filter(n =>
            !n.hidden && !(n.dataset.stTool && n.disabled) && n.style.display !== 'none' && !n.classList.contains('rb-user-hidden'))
        const ordered = available.filter(n => n.dataset.stTool)
        // In the expanded sidebar all three tools share the dots row. The profile
        // occupies its own row, and the remaining system controls fit side-by-side.
        const dock = expanded ? [
            available.filter(n => n.id === 'cloudBtn'),
            available.filter(n => n.id !== 'cloudBtn' && !n.dataset.stTool)
        ].filter(row => row.length) : available
        const { pitch, rows, singleSpace, visible } = railLayout({
            height: bar.clientHeight - separators, density: root.dataset.density, services, spaces: count, expanded,
            inbox: !!byId('allInboxBtn').offsetHeight, actions: dock
        })
        if (vertical) {
            bar.style.setProperty('--rail-pitch', pitch + 'px')
            bar.style.setProperty('--rail-max', (rows * pitch + 4 + separators) + 'px')
        } else {
            bar.style.removeProperty('--rail-pitch')
            bar.style.removeProperty('--rail-max')
        }
        bar.classList.toggle('st-one-space', vertical && singleSpace)
        // The expanded rail shares a single row with the tools menu. Move
        // existing nodes only if needed so keyboard order follows the icons.
        const shown = vertical && !expanded ? ordered.filter(n => visible.has(n)) : ordered.slice(0, 3)
        // Even when every slot is needed for messengers, the first few
        // frequent tools stay within easy reach at the top of the menu.
        const overflow = promoted.filter(n => available.includes(n) && !shown.includes(n)).slice(0, 3)
        for (const { proxy, original } of proxies) {
            proxy.classList.toggle('st-unpin', !shown.includes(proxy))
            const rank = overflow.indexOf(proxy)
            if (rank === -1) delete original.dataset.stRank
            else original.dataset.stRank = String(rank)
        }
        const shelf = extras.parentElement
        let next = shelf.firstElementChild
        for (const proxy of shown) {
            if (next !== proxy) shelf.insertBefore(proxy, next)
            next = proxy.nextElementSibling
        }
        for (const { node, marker } of controls) {
            const overflow = vertical && !visible.has(node) && available.includes(node)
            if (overflow === (node.parentNode === group)) continue
            if (node === document.activeElement) extras.focus({ preventScroll: true })
            if (overflow) {
                const next = controls.slice(controls.findIndex(c => c.node === node) + 1).find(c => c.node.parentNode === group)
                group.insertBefore(node, next?.node || null)
            }
            else marker.after(node)
        }
        // An open folder can be taller than the viewport. Track its selected
        // row, and switch back to the folder when that row is folded away.
        const owner = list.querySelector(':scope > .messenger-item.active, :scope > .folder-item.panel-active, :scope > .folder-item:has(.messenger-item.active)')
        const member = expanded && owner?.classList.contains('inline-open') && owner.querySelector('.messenger-item.active')
        const active = member?.offsetHeight ? member : owner
        const height = list.clientHeight
        if (vertical && active?.offsetHeight) {
            const a = active.getBoundingClientRect()
            const box = list.getBoundingClientRect()
            // Never steal scroll from someone looking for a different messenger.
            const follow = active !== lastActive || (wasVisible && (height !== lastHeight || pitch !== lastPitch))
            if (follow && !inView(a, box)) {
                list.scrollTop += a.top < box.top ? a.top - box.top - 3 : a.bottom - box.bottom + 3
            }
            wasVisible = inView(active.getBoundingClientRect(), box)
        }
        lastActive = vertical ? active : null
        lastHeight = height
        lastPitch = pitch
    }
    function schedule() {
        if (!scheduled) scheduled = requestAnimationFrame(measure)
    }
    const size = new ResizeObserver(schedule)
    size.observe(bar)
    const changes = new MutationObserver(schedule)
    changes.observe(list, { childList: true, subtree: true, attributes: true, attributeFilter: ['class','style'] })
    changes.observe(bar.querySelector('.activity-top'), { childList: true, subtree: true, attributes: true, attributeFilter: ['class','style','hidden'] })
    changes.observe(bar, { attributes: true, attributeFilter: ['class'] })
    changes.observe(container, { attributes: true, attributeFilter: ['class'] })
    changes.observe(root, { attributes: true, attributeFilter: ['data-studio', 'data-density'] })
    for (const node of new Set([...actions, ...shortcuts.values()])) {
        changes.observe(node, { attributes: true, attributeFilter: ['hidden','style','disabled'] })
    }
    window.addEventListener('resize', schedule)
    measure()
}
module.exports = { bindStudioRail, railLayout, frequentTools }
