// REDESIGN (2026-09-17, "Верхняя шапка нуждается в переделке. Меню теперь
// будет как 3 палочки слева от кнопок закрытия. Там-же будут кнопки
// Перезагрузить, Выключить звук, Назад, сплит - переезжает туда" — live user
// request, refined twice in the same thread:
//   1. "Я бы сделал не три точки, а три палочки" — hamburger (3 horizontal
//      lines), not a "⋮" dots icon.
//   2. "Нееее. Иконки, что я написал, должны быть снаружи. Под рукой" —
//      Reload/Mute/Back/Split are standalone always-visible icon buttons in
//      .titlebar-quickmenu-icons, NOT inside the hamburger dropdown.
//   3. "А в бургере только то меню, что сейчас у нас выдвигается от
//      логотипа" — the hamburger dropdown (#tqmDropdown) holds the ORIGINAL
//      text menu's full content verbatim (same ids: menuSettings/menuQuit/
//      menuUndo/etc, physically moved in index.html) — this file does NOT
//      bind those, menu-bind.js's existing handlers already own them
//      unchanged regardless of where in the DOM they now sit.
//
// #splitBtn itself is NOT wired here either — it kept its id when physically
// moved into .titlebar-quickmenu-icons (see index.html), so split.js's own
// existing click listener/positioning/Pro-gate logic already works unchanged
// in its new location. This file only owns Reload/Mute/Back and the
// hamburger open/close toggle.
const { isTabGone } = require("./tab-recovery")
const { getFocusedMessengerId } = require('./focused-messenger')

function bindTitlebarQuickMenuUi ({
    state,
    isMessengerMuted,
    updateMuteIcon,
    saveData
}) {
    const toggleBtn = document.getElementById('tqmToggleBtn')
    const dropdown   = document.getElementById('tqmDropdown')

    function activeWebview () {
        const id = document.documentElement.dataset.studio ? getFocusedMessengerId(state) : state.activeTabId
        return id ? document.getElementById(`webview-${id}`) : null
    }

    if (toggleBtn && dropdown) {
        function closeMenu () {
            dropdown.classList.remove('show')
            toggleBtn.classList.remove('open')
        }

        // BUGFIX (2026-09-17, "Рамка сплита выше выпадающего меню" — live
        // user report, screenshot showed the split-mode focus-highlight
        // border — .content-area.split-active .tabs-content::before/::after,
        // z-index:300, see styles.css — rendering ON TOP of this dropdown):
        // #tqmDropdown was a plain CSS position:absolute child of
        // .titlebar-quickmenu, which lives inside #titlebar — its own
        // z-index:999999 only wins stacking comparisons AMONG #titlebar's
        // own descendants, not against unrelated stacking contexts created
        // elsewhere in the page (like .content-area's), so a much lower
        // z-index elsewhere could still paint above it depending on ancestor
        // stacking. Portaling the dropdown to document.body on first open —
        // same escape-the-nested-stacking-context trick already used by
        // splitLayoutPicker (renderer/split.js) and the workspace switcher's
        // collapsed-mode menu (renderer/workspaces-ui.js) — puts it in the
        // top-level stacking context instead, where its own z-index
        // unambiguously wins against everything.
        function positionDropdown () {
            const rect = toggleBtn.getBoundingClientRect()
            dropdown.style.position = 'fixed'
            dropdown.style.top   = `${Math.round(rect.bottom + 4)}px`
            dropdown.style.right = `${Math.round(window.innerWidth - rect.right)}px`
            dropdown.style.left  = 'auto'
        }

        toggleBtn.addEventListener('click', (e) => {
            e.stopPropagation()
            const opening = !dropdown.classList.contains('show')
            document.dispatchEvent(new CustomEvent('close-all-popups'))
            if (opening) {
                if (dropdown.parentElement !== document.body) document.body.appendChild(dropdown)
                positionDropdown()
                dropdown.classList.add('show')
                toggleBtn.classList.add('open')
                document.dispatchEvent(new CustomEvent('popup-opened'))
            }
        })
        document.addEventListener('close-all-popups', closeMenu)

        // Release the webview shield before an item opens another panel.
        // Navigation and DND measure their button first and dismiss separately.
        dropdown.addEventListener('click', (e) => {
            if (dropdown.classList.contains('show') && !e.target.closest('.titlebar-quickmenu-icons')) {
                document.dispatchEvent(new CustomEvent('close-all-popups'))
            }
        }, true)
    }

    // Startup sync — switchTab() (renderer/messengers.js) keeps this synced
    // on every later switch, but the very first active tab may have been set
    // some other way before this binder ran.
    if (state.activeTabId) {
        document.getElementById('tqmMute')?.classList.toggle('muted', isMessengerMuted(state.activeTabId))
    }

    document.getElementById('tqmReload')?.addEventListener('click', () => {
        const active = activeWebview()
        active?.reload?.()
        // a tab whose page died (black, no right-click menu) comes back too, wherever it is — the other half of a split included
        document.querySelectorAll('webview').forEach((wv) => { if (wv !== active && isTabGone(wv)) { try { wv.reload() } catch {} } })
    })

    // #tqmMute (do not disturb) is bound in renderer/dnd.js.

    document.getElementById('tqmBack')?.addEventListener('click', () => {
        const wv = activeWebview()
        if (wv?.canGoBack?.()) wv.goBack()
    })

    // BUGFIX (2026-09-17, "Стрелочка назад одна - смотрится странно. Давай и
    // вперед стрелочка" — live user request): Electron's <webview> already
    // supports goForward()/canGoForward() natively, same as the goBack() pair
    // above.
    document.getElementById('tqmForward')?.addEventListener('click', () => {
        const wv = activeWebview()
        if (wv?.canGoForward?.()) wv.goForward()
    })
}

module.exports = {
    bindTitlebarQuickMenuUi
}
