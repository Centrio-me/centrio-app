'use strict'

// Keep the original controls and event handlers. Mark their exact positions so
// switching back to Classic also restores its DOM order (including hidden tabs).
function bindStudioTitlebar({ enabled, tr }) {
    const by = (id) => document.getElementById(id)
    const left = document.querySelector('.titlebar-left')
    const right = document.querySelector('.titlebar-right')
    const commands = document.querySelector('.titlebar-quickmenu-icons')
    const menu = by('tqmDropdown')
    const toggle = by('tqmToggleBtn')
    const slots = new Map()
    const move = (node, parent, before = null) => {
        const marker = document.createComment(node.id || 'titlebar commands')
        node.before(marker)
        slots.set(node, marker)
        parent.insertBefore(node, before)
    }

    by('studioNav').setAttribute('aria-label', tr('Режимы работы', 'Workspace views'))
    toggle.setAttribute('aria-controls', menu.id)
    const syncMenu = () => toggle.setAttribute('aria-expanded', String(menu.classList.contains('show')))
    new MutationObserver(syncMenu).observe(menu, { attributes: true, attributeFilter: ['class'] })
    syncMenu()

    // DND positions its own menu at the speaker and stops click propagation.
    // Close the parent after that handler has measured the live button.
    function dismiss() {
        if (enabled()) document.dispatchEvent(new CustomEvent('close-all-popups'))
    }
    by('tqmMute').addEventListener('click', dismiss)
    commands.addEventListener('click', (e) => {
        if (e.target.closest('button')) dismiss()
    })
    toggle.addEventListener('click', (e) => {
        if (enabled() && e.detail === 0 && menu.classList.contains('show')) by('tqmBack').focus()
    })
    menu.addEventListener('keydown', (e) => {
        if (enabled() && e.key === 'Escape') {
            dismiss()
            toggle.focus()
        }
    })

    return function setTitlebar(modern) {
        if (modern === (slots.size > 0)) return
        if (!modern) {
            for (const [node, marker] of slots) marker.replaceWith(node)
            slots.clear()
            return
        }
        move(by('titlebarActiveTab'), left)
        move(by('tabsBar'), left)
        move(by('studioWindow'), left)
        move(by('updateDownloadText'), right, right.firstChild)
        move(commands, menu, menu.firstChild)
    }
}

module.exports = { bindStudioTitlebar }
