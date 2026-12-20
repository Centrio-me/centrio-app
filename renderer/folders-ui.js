function createFoldersUiApi({
    state,
    store,
    folderPanel,
    messengerList,
    renderMessengerItem,
    addToSidebar,
    saveData,
    onFolderChanged = () => {},
    afterPanelRender = () => {},
    forceWidePanel = () => false
}) {
    function updateFolderBadge(folderId) {
        const folderEl = document.getElementById(`folder-${folderId}`)
        if (!folderEl) return

        const total = state.activeMessengers
            .filter(m => m.folderId === folderId)
            .reduce((sum, m) => sum + (state.unreadCounts[m.id] || 0), 0)

        const iconWrap = folderEl.querySelector('.folder-icon-wrap')
        if (!iconWrap) return

        let badge = iconWrap.querySelector('.folder-badge')
        if (total > 0) {
            if (!badge) {
                badge = document.createElement('span')
                badge.className = 'folder-badge'
                iconWrap.appendChild(badge)
            }
            badge.textContent = total > 99 ? '99+' : total
        } else {
            badge?.remove()
        }
        onFolderChanged(folderId)
    }

    function renderFolderPanel(folderId) {
        const content = document.getElementById('folderPanelContent')
        content.innerHTML = ''

        let panelDragSrcId = null

        state.activeMessengers
            .filter(m => m.folderId === folderId)
            .forEach(messenger => {
                const item = renderMessengerItem(messenger)
                item.removeAttribute('title')

                const count = state.unreadCounts[messenger.id] || 0
                if (count > 0) {
                    let badge = item.querySelector('.messenger-badge')
                    if (!badge) {
                        badge = document.createElement('span')
                        badge.className = 'messenger-badge'
                        item.appendChild(badge)
                    }
                    badge.textContent = count > 99 ? '99+' : count
                }

                item.setAttribute('draggable', 'true')
                item.style.cursor = 'grab'
                // Choosing a service in the folder card opens its tab: the card has done its job and goes away.
                item.addEventListener('click', () => closeFolderPanel())

                item.addEventListener('dragstart', (e) => {
                    panelDragSrcId = messenger.id
                    setTimeout(() => item.classList.add('dragging'), 0)
                    e.dataTransfer.effectAllowed = 'move'
                })
                item.addEventListener('dragend', () => {
                    item.classList.remove('dragging')
                    content.querySelectorAll('.drop-indicator-top, .drop-indicator-bottom')
                        .forEach(el => el.classList.remove('drop-indicator-top', 'drop-indicator-bottom'))
                    panelDragSrcId = null
                })
                item.addEventListener('dragover', (e) => {
                    e.preventDefault()
                    if (!panelDragSrcId || panelDragSrcId === messenger.id) return
                    const rect = item.getBoundingClientRect()
                    const insertBefore = e.clientY < rect.top + rect.height / 2
                    content.querySelectorAll('.drop-indicator-top, .drop-indicator-bottom')
                        .forEach(el => el.classList.remove('drop-indicator-top', 'drop-indicator-bottom'))
                    item.classList.add(insertBefore ? 'drop-indicator-top' : 'drop-indicator-bottom')
                    e.dataTransfer.dropEffect = 'move'
                })
                item.addEventListener('dragleave', (e) => {
                    if (!item.contains(e.relatedTarget))
                        item.classList.remove('drop-indicator-top', 'drop-indicator-bottom')
                })
                item.addEventListener('drop', (e) => {
                    e.preventDefault()
                    item.classList.remove('drop-indicator-top', 'drop-indicator-bottom')
                    if (!panelDragSrcId || panelDragSrcId === messenger.id) return
                    const srcEl = content.querySelector(`#sidebar-${panelDragSrcId}`)
                    if (!srcEl) return
                    const rect = item.getBoundingClientRect()
                    const insertBefore = e.clientY < rect.top + rect.height / 2
                    if (insertBefore) content.insertBefore(srcEl, item)
                    else content.insertBefore(srcEl, item.nextSibling)
                    const srcIdx = state.activeMessengers.findIndex(m => m.id === panelDragSrcId)
                    const tgtIdx = state.activeMessengers.findIndex(m => m.id === messenger.id)
                    if (srcIdx !== -1 && tgtIdx !== -1) {
                        const [moved] = state.activeMessengers.splice(srcIdx, 1)
                        const newTgt = state.activeMessengers.findIndex(m => m.id === messenger.id)
                        state.activeMessengers.splice(insertBefore ? newTgt : newTgt + 1, 0, moved)
                        saveData()
                    }
                })

                content.appendChild(item)
            })
        afterPanelRender(folderId)
    }

    function updateFolderPanelPosition(folderId) {
        const activityBar = document.getElementById('activityBar')
        const rect = activityBar.getBoundingClientRect()
        const rightSide = rect.left > window.innerWidth / 2
        folderPanel.classList.toggle('opens-left', rightSide)
        const place = (gap) => Math.max(6, rightSide ? rect.left - folderPanel.offsetWidth - gap : rect.right + gap)
        if (forceWidePanel() && folderId) {
            // New look: a floating card next to the folder, nothing is pushed aside.
            const header = document.querySelector(`#folder-${CSS.escape(folderId)} .folder-header`)
            const anchorTop = header ? header.getBoundingClientRect().top : 44
            const maxHeight = Math.max(240, window.innerHeight - 90)
            folderPanel.style.left = `${place(10)}px`
            folderPanel.style.bottom = 'auto'
            folderPanel.style.maxHeight = `${maxHeight}px`
            const height = Math.min(folderPanel.scrollHeight || 320, maxHeight)
            const top = Math.max(44, Math.min(anchorTop - 8, window.innerHeight - height - 34))
            folderPanel.style.top = `${top}px`
            // The tail points at the middle of the open folder.
            const headerHeight = header ? header.getBoundingClientRect().height : 44
            folderPanel.style.setProperty('--tail-y', `${Math.max(22, Math.min(height - 22, anchorTop + headerHeight / 2 - top))}px`)
            const savedColor = (store.get('folderColors', {}) || {})[folderId]
            const color = savedColor === 'none' ? null : (savedColor || '#6366f1')
            folderPanel.classList.toggle('tinted', !!color)
            if (color) folderPanel.style.setProperty('--folder-color', color)
            else folderPanel.style.removeProperty('--folder-color')
            return
        }
        folderPanel.style.left = `${place(0)}px`
        folderPanel.style.top = 'calc(36px + var(--update-strip-h, 0px))'
        folderPanel.style.bottom = '26px'
        folderPanel.style.maxHeight = ''
    }

    function openFolderPanel(folderId) {
        const folder = state.folders.find(f => f.id === folderId)
        if (!folder) return

        document.querySelectorAll('.folder-item').forEach(f => f.classList.remove('open'))
        state.activeFolderPanelId = folderId

        const folderEl = document.getElementById(`folder-${folderId}`)
        if (folderEl) folderEl.classList.add('open')
        document.querySelectorAll('.folder-item.panel-active').forEach((f) => f.classList.remove('panel-active'))
        folderEl?.classList.add('panel-active')

        document.getElementById('folderPanelName').textContent = folder.name
        renderFolderPanel(folderId)
        folderPanel.classList.add('open')
        // BUGFIX (2026-09-16, "Названия при открытии папки тоже нет" — live
        // user report): folderPanel is portalled straight into document.body
        // (see renderer.js where it's created), not nested under #activityBar
        // — a CSS descendant selector off #activityBar.sidebar-expanded can
        // never reach it, so its narrow 70px icon-only layout
        // (.folder-panel-content .messenger-name { display:none !important })
        // applied even when the main sidebar was fully expanded and showing
        // every other messenger's name right next to its icon. Mirrors the
        // isExpanded check renderer/workspaces-ui.js uses for the same
        // structural reason — computed fresh on each open, since the user
        // can toggle the sidebar while the panel is closed.
        const isExpanded = !!document.getElementById('activityBar')?.classList.contains('sidebar-expanded') || forceWidePanel()
        folderPanel.classList.toggle('folder-panel-wide', isExpanded)
        if (!forceWidePanel()) document.querySelector('.main-container').classList.add('folder-panel-open')
        updateFolderPanelPosition(folderId)
    }

    function closeFolderPanel() {
        state.activeFolderPanelId = null
        folderPanel.classList.remove('open')
        document.querySelector('.main-container').classList.remove('folder-panel-open')
        document.querySelectorAll('.folder-item').forEach(f => f.classList.remove('open', 'panel-active'))
    }

    function toggleFolderPanel(folderId) {
        if (state.activeFolderPanelId === folderId) closeFolderPanel()
        else openFolderPanel(folderId)
    }

    function addToFolder(messenger, folderId) {
        const container = document.getElementById(`folder-children-${folderId}`)
        if (!container) return
        container.appendChild(renderMessengerItem(messenger))
        document.getElementById(`folder-${folderId}`)?.classList.add('open')
        onFolderChanged(folderId)
    }

    function removeFolder(folderId) {
        if (state.activeFolderPanelId === folderId) closeFolderPanel()
        state.activeMessengers.filter(m => m.folderId === folderId).forEach(m => {
            m.folderId = null
            if (typeof addToSidebar === 'function') addToSidebar(m)
        })
        document.getElementById(`folder-${folderId}`)?.remove()
        state.folders = state.folders.filter(f => f.id !== folderId)
        saveData()
    }

    function applyFoldersEnabled(enabled) {
        if (enabled) {
            document.querySelectorAll('.folder-item').forEach(f => { f.style.display = 'flex' })
            state.activeMessengers.forEach(m => {
                if (m.folderId) {
                    const el = document.getElementById(`sidebar-${m.id}`)
                    if (el && el.closest('.folder-item') === null) el.remove()
                }
            })
        } else {
            document.querySelectorAll('.folder-item').forEach(f => { f.style.display = 'none' })
            closeFolderPanel()
            // BUGFIX ("не сохраняет порядок сайдбара" / divider jumps to top):
            // this used to unconditionally remove+re-append EVERY messenger's
            // sidebar element, in raw state.activeMessengers array order (the
            // original messengers[] insertion order from config.json, NOT the
            // user's saved sidebarOrder). Since this runs via a 100ms
            // setTimeout scheduled in renderer.js loadData() *before*
            // loadOrder() but resolving *after* it, it silently clobbered the
            // correct DOM order loadOrder() had just built, on every single
            // startup where foldersEnabled === false. Divider elements were
            // never touched by this loop, so after every messenger got
            // stripped and pushed to the end, the divider (left in its
            // original loadOrder()-assigned position) ended up as the very
            // first child of messengerList — exactly the "огромный отступ,
            // там разделитель" symptom.
            // Fix: only extract messengers that are ACTUALLY still nested
            // inside a .folder-item container (i.e. genuinely need pulling
            // out to root level). Messengers already at root level got their
            // position from loadOrder() (or drag-and-drop) and must be left
            // untouched.
            let extractedCount = 0
            state.activeMessengers.forEach(m => {
                const el = document.getElementById(`sidebar-${m.id}`)
                if (el && el.closest('.folder-item')) {
                    el.remove()
                    messengerList.appendChild(renderMessengerItem(m))
                    extractedCount++
                }
            })
        }
        store.set('foldersEnabled', enabled)
    }

    return {
        updateFolderBadge,
        renderFolderPanel,
        updateFolderPanelPosition,
        openFolderPanel,
        closeFolderPanel,
        toggleFolderPanel,
        addToFolder,
        removeFolder,
        applyFoldersEnabled
    }
}

module.exports = {
    createFoldersUiApi
}
