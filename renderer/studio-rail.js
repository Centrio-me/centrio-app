'use strict'

// Spend height on services first. Optional shortcuts are an enhancement to
// the tools menu. A workspace menu still gives access to every space.
function railLayout({ height, services, spaces, inbox, expanded, actions }) {
    const usable = Math.max(0, height - 20)
    const pitch = Math.min(44, Math.max(33, Math.floor(usable / 14)))
    const capacity = Math.floor(usable / pitch)
    // The plus and the tools menu are always reachable, even with no services.
    const fixed = 2 + Number(inbox) + Math.max(0, services)
    const singleSpace = expanded || spaces > 3 || fixed + spaces + 2 > capacity
    const room = capacity - fixed - (singleSpace ? Math.min(spaces, 1) : spaces)
    // Reserve room to expand a group of spaces without losing a shortcut
    // as the window grows by the last row needed for the group.
    const beforeExpansion = singleSpace && !expanded && spaces > 1 && spaces <= 3
    const pins = Math.max(0, Math.min(room, beforeExpansion ? 2 : actions.length, Math.max(1, capacity - 10), actions.length))
    const rows = Math.max(1, capacity - (fixed - services) - (singleSpace ? Math.min(spaces, 1) : spaces) - pins)
    return { pitch, rows, singleSpace, visible: new Set(actions.slice(0, pins)) }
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
    const actions = ['cloudBtn', 'settingsBtn', 'vpnBtn', proxies[0].proxy, proxies[1].proxy,
        'downloadsBtn', proxies[2].proxy, 'lockBtn', 'screenshotBtn'].map(a => typeof a === 'string' ? byId(a) : a)
    let scheduled = 0
    let lastActive = null
    let lastHeight = 0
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
        const services = Array.from(list.children).filter(el => el.offsetHeight && !el.classList.contains('sidebar-root-drop-zone')).length
        const available = actions.filter(n => !n.hidden && n.style.display !== 'none' && !n.classList.contains('rb-user-hidden'))
        const { pitch, rows, singleSpace, visible } = railLayout({
            height: bar.clientHeight, services, spaces: count, expanded,
            inbox: !!byId('allInboxBtn').offsetHeight, actions: available
        })
        if (vertical) {
            bar.style.setProperty('--rail-pitch', pitch + 'px')
            bar.style.setProperty('--rail-max', (rows * pitch + 4) + 'px')
        } else {
            bar.style.removeProperty('--rail-pitch')
            bar.style.removeProperty('--rail-max')
        }
        bar.classList.toggle('st-one-space', vertical && singleSpace)
        for (const { proxy } of proxies) proxy.classList.toggle('st-unpin', vertical && !visible.has(proxy))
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
        // Never steal scroll from someone looking for a different messenger.
        const active = list.querySelector(':scope > .messenger-item.active, :scope > .folder-item.panel-active')
        const height = list.clientHeight
        if (vertical && active?.offsetHeight) {
            const a = active.getBoundingClientRect()
            const box = list.getBoundingClientRect()
            const follow = active !== lastActive || (wasVisible && height !== lastHeight)
            if (follow && !inView(a, box)) {
                list.scrollTop += a.top < box.top ? a.top - box.top - 3 : a.bottom - box.bottom + 3
            }
            wasVisible = inView(active.getBoundingClientRect(), box)
        }
        lastActive = vertical ? active : null
        lastHeight = height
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
    changes.observe(root, { attributes: true, attributeFilter: ['data-studio'] })
    for (const node of actions) changes.observe(node, { attributes: true, attributeFilter: ['hidden','style'] })
    window.addEventListener('resize', schedule)
    measure()
}
module.exports = { bindStudioRail, railLayout }
