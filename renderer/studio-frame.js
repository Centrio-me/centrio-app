'use strict'

// Reuse the live buttons. Their permissions, tooltips, shortcuts and badges
// continue to be owned by the original panel controllers.
function bindStudioFrame({ root, button, enabled, tr, extras }) {
    const rail = document.getElementById('rightActivityBar')
    const original = document.getElementById('sidebarCollapseBtn')
    const toggle = button('sidebar', original.title, () => original.click(), true)
    toggle.id = 'studioSidebar'
    toggle.setAttribute('aria-controls', 'activityBar')
    document.querySelector('.titlebar-left').append(toggle)
    function syncToggle() {
        const label = original.getAttribute('aria-label') || original.title
        toggle.setAttribute('aria-label', label)
        toggle.title = label
        toggle.setAttribute('aria-expanded', String(original.classList.contains('sidebar-expanded-btn')))
    }
    new MutationObserver(syncToggle).observe(original, {
        attributes: true,
        attributeFilter: ['class', 'aria-label', 'title']
    })
    syncToggle()

    const description = document.createElement('small')
    description.className = 'theme-desc studio-dock-desc'
    description.textContent = tr('Оригинальная тёмная тема Centrio 4.0', 'Original Centrio 4.0 dark theme')
    document.querySelector('.theme-item[data-theme="dock"]')?.append(description)
    extras.id = 'studioTools'
    extras.setAttribute('aria-controls', rail.id)
    extras.setAttribute('aria-expanded', 'false')
    const showing = () => root.classList.contains('st-extra')
    function position() {
        if (!showing()) return
        const rect = extras.getBoundingClientRect()
        const side = document.querySelector('.main-container')
        const top = side.classList.contains('sidebar-top')
        const bottom = side.classList.contains('sidebar-bottom')
        const gap = 10
        const width = rail.offsetWidth
        const height = rail.offsetHeight
        const left =
            top || bottom
                ? rect.left + (rect.width - width) / 2
                : rect.left < innerWidth / 2
                  ? rect.right + gap
                  : rect.left - width - gap
        const y = top ? rect.bottom + gap : bottom ? rect.top - height - gap : rect.top + (rect.height - height) / 2
        const limit = (v, min, max) => Math.round(Math.max(min, Math.min(max, v))) + 'px'
        rail.style.setProperty('--tools-x', limit(left, gap, innerWidth - width - gap))
        rail.style.setProperty('--tools-y', limit(y, 60, innerHeight - height - 36))
    }
    const size = new ResizeObserver(position)
    // A keyboard shortcut can open a modal without any click or focus event.
    // Observe only while the toolbar occupies the browser's top layer.
    const overlays = new MutationObserver(() => {
        if (
            document.querySelector(
                '.modal.show, dialog[open], .tm-overlay, .ann-overlay, .quick-search.show, #quickSearch.show, #lockScreen[style*="display: flex"]'
            )
        )
            hideTools()
    })
    function hideTools() {
        if (!showing()) return
        overlays.disconnect()
        size.disconnect()
        window.removeEventListener('resize', position)
        if (rail.matches(':popover-open')) rail.hidePopover()
        rail.removeAttribute('popover')
        root.classList.remove('st-extra')
        extras.setAttribute('aria-expanded', 'false')
    }
    extras.onclick = (e) => {
        if (showing()) return hideTools()
        document.dispatchEvent(new CustomEvent('close-all-popups'))
        root.classList.add('st-extra')
        extras.setAttribute('aria-expanded', 'true')
        if (rail.showPopover) {
            rail.setAttribute('popover', 'manual')
            rail.showPopover()
        }
        position()
        size.observe(extras)
        size.observe(rail)
        overlays.observe(document.body, {
            subtree: true,
            childList: true,
            attributes: true,
            attributeFilter: ['class', 'open', 'style']
        })
        window.addEventListener('resize', position)
        if (e.detail === 0)
            Array.from(rail.querySelectorAll('button'))
                .filter((b) => b.offsetWidth && !b.disabled)
                .sort((a, b) => a.getBoundingClientRect().top - b.getBoundingClientRect().top ||
                    a.getBoundingClientRect().left - b.getBoundingClientRect().left)[0]
                ?.focus()
    }
    rail.addEventListener(
        'click',
        (e) => {
            if (e.target.closest('button')) hideTools()
        },
        true
    )
    document.addEventListener('close-all-popups', hideTools)
    document.addEventListener('centrio-switch-request', hideTools)
    window.addEventListener('blur', hideTools)
    document.addEventListener('focusin', (e) => {
        if (enabled() && showing() && !rail.contains(e.target) && !extras.contains(e.target)) hideTools()
    })
    return hideTools
}
module.exports = { bindStudioFrame }
