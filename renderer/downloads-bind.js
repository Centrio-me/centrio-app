const { isLive, trimHistory } = require('../shared/download-progress')
const { positionDownloadPopover } = require('./download-notice')
const { captureInboxDrops } = require('./all-inbox/download-drop')

// Менеджер загрузок: список последних загрузок (из главного окна и из
// сессий мессенджеров), с контекстным меню «Показать в папке» / «Открыть файл».
function bindDownloadsUi({
    invokeIpc,
    ipcRenderer,
    tGet
}) {
    const btn          = document.getElementById('downloadsBtn')
    const panel        = document.getElementById('downloadsPanel')
    const badge        = document.getElementById('downloadsBadge')
    const list         = document.getElementById('downloadsList')
    const clearAllBtn  = document.getElementById('downloadsClearAll')
    const contextMenu  = document.getElementById('downloadContextMenu')

    if (!btn || !panel) return {}

    let downloads = []
    let loadingHistory = true
    const updatedWhileLoading = new Set()
    let panelOpen = false
    let contextTargetId = null

    // ── Helpers ────────────────────────────────────────────────────────────────
    // Превью картинки в списке загрузок — как в браузере: для завершённых
    // загрузок изображений показываем реальную миниатюру (file:// на уже
    // скачанный файл), для остального — универсальную иконку документа.
    const IMAGE_EXT_RE = /\.(jpe?g|png|gif|webp|bmp|svg|ico|avif)$/i

    function isImageFile(filename) {
        return IMAGE_EXT_RE.test(filename || '')
    }

    function toFileUrl(filePath) {
        let normalized = String(filePath || '').replace(/\\/g, '/')
        if (!normalized.startsWith('/')) normalized = '/' + normalized
        const segments = normalized.split('/').map((seg, i) => {
            // Буква диска ("C:") остаётся как есть — иначе encodeURIComponent
            // превратит двоеточие в %3A и получится невалидный file:// URL
            if (i === 1 && /^[a-zA-Z]:$/.test(seg)) return seg
            return encodeURIComponent(seg)
        })
        return 'file://' + segments.join('/')
    }

    const GENERIC_FILE_ICON = `
        <svg width="20" height="20" viewBox="0 0 24 24" fill="none">
            <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/>
            <polyline points="14 2 14 8 20 8" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/>
        </svg>
    `

    function escapeHtml(str) {
        return String(str || '')
            .replace(/&/g, '&amp;')
            .replace(/</g, '&lt;')
            .replace(/>/g, '&gt;')
            .replace(/"/g, '&quot;')
    }

    function formatBytes(n) {
        if (!n || n <= 0) return '0 B'
        const units = ['B', 'KB', 'MB', 'GB']
        let value = n
        let unitIndex = 0
        while (value >= 1024 && unitIndex < units.length - 1) {
            value /= 1024
            unitIndex++
        }
        return `${value.toFixed(unitIndex === 0 ? 0 : 1)} ${units[unitIndex]}`
    }

    function formatDate(ms) {
        try {
            const d = new Date(ms)
            const diffMins = Math.floor((Date.now() - ms) / 60000)
            if (diffMins < 1) return tGet('notifications.justNow') || 'just now'
            if (diffMins < 60) return (tGet('notifications.minAgo') || '{n} min ago').replace('{n}', diffMins)
            const diffH = Math.floor(diffMins / 60)
            if (diffH < 24) return (tGet('notifications.hAgo') || '{n} h ago').replace('{n}', diffH)
            return d.toLocaleDateString(undefined, { day: 'numeric', month: 'short' })
        } catch { return '' }
    }

    function stateLabel(d) {
        if (d.state === 'progressing') return tGet('downloads.inProgress') || 'Downloading…'
        if (d.state === 'cancelled') return tGet('downloads.cancelled') || 'Cancelled'
        if (d.state === 'interrupted') return tGet('downloads.failed') || 'Failed'
        return tGet('downloads.completed') || 'Completed'
    }

    // ── State ──────────────────────────────────────────────────────────────────
    function upsert(record) {
        if (!record || !record.id) return
        if (loadingHistory) updatedWhileLoading.add(record.id)
        trackSpeed(record)
        const idx = downloads.findIndex(d => d.id === record.id)
        if (idx === -1) downloads.unshift(record)
        else downloads[idx] = record
        if (!isLive(record)) downloads = trimHistory(downloads)
        updateBadge()
        if (panelOpen) renderPanel()
    }

    function updateBadge() {
        if (clearAllBtn) clearAllBtn.disabled = !downloads.some(d => !isLive(d))
        if (!badge) return
        const active = downloads.filter(isLive).length
        if (active > 0) {
            badge.textContent = active > 99 ? '99+' : String(active)
            badge.style.display = 'flex'
        } else {
            badge.style.display = 'none'
        }
    }

    // ── The look of a file: a coloured tile with its extension, so the kind is clear at a glance ──
    const KIND_BY_EXT = {
        pdf: 'pdf', doc: 'doc', docx: 'doc', rtf: 'doc', odt: 'doc', txt: 'text', md: 'text', log: 'text',
        xls: 'sheet', xlsx: 'sheet', csv: 'sheet', ods: 'sheet', ppt: 'slide', pptx: 'slide', odp: 'slide', key: 'slide',
        zip: 'archive', rar: 'archive', '7z': 'archive', tar: 'archive', gz: 'archive', bz2: 'archive', xz: 'archive', iso: 'archive',
        jpg: 'image', jpeg: 'image', png: 'image', gif: 'image', webp: 'image', bmp: 'image', svg: 'image', ico: 'image', avif: 'image', heic: 'image', tif: 'image', tiff: 'image',
        mp3: 'audio', wav: 'audio', ogg: 'audio', flac: 'audio', m4a: 'audio', aac: 'audio', opus: 'audio',
        mp4: 'video', mkv: 'video', mov: 'video', avi: 'video', webm: 'video', wmv: 'video', m4v: 'video',
        exe: 'app', msi: 'app', dmg: 'app', apk: 'app', deb: 'app', appimage: 'app', bat: 'app',
        psd: 'design', ai: 'design', cdr: 'design', eps: 'design', indd: 'design', fig: 'design', sketch: 'design',
        json: 'code', js: 'code', ts: 'code', html: 'code', css: 'code', xml: 'code', py: 'code', php: 'code', sql: 'code',
        epub: 'book', fb2: 'book', mobi: 'book', djvu: 'book'
    }
    const MAX_EXT_LABEL = 4

    function extensionOf(filename) {
        const m = /\.([a-z0-9]{1,8})$/i.exec(String(filename || ''))
        return m ? m[1].toLowerCase() : ''
    }

    function kindOf(filename) {
        return KIND_BY_EXT[extensionOf(filename)] || 'other'
    }

    function thumbnailHtml(d) {
        const ext = extensionOf(d.filename)
        const label = escapeHtml((ext || 'file').toUpperCase().slice(0, MAX_EXT_LABEL))
        if (d.state === 'completed' && d.savePath && isImageFile(d.filename)) {
            return `<div class="dl-tile dl-tile-photo" data-kind="image"><img class="downloads-thumb" data-image-thumb="1" src="${escapeHtml(toFileUrl(d.savePath))}" alt=""><span class="dl-ext">${label}</span></div>`
        }
        return `<div class="dl-tile" data-kind="${kindOf(d.filename)}"><span class="dl-ext">${label}</span></div>`
    }

    const ICON_OPEN = '<path d="M14 3h7v7M21 3l-9 9M19 14v5a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2h5"/>'
    const ICON_FOLDER = '<path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/>'
    const ICON_REMOVE = '<path d="M6 6l12 12M18 6L6 18"/>'
    const iconButton = (action, path, title) => `<button type="button" class="downloads-item-action dl-act" data-action="${action}" title="${escapeHtml(title)}" aria-label="${escapeHtml(title)}"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round">${path}</svg></button>`

    // the sizes in the language of the interface
    function sizeText(n) {
        if (!n || n <= 0) return `0 ${tGet('vdl.u0')}`
        const units = [tGet('vdl.u0'), tGet('vdl.u1'), tGet('vdl.u2'), tGet('vdl.u3')]
        let value = n
        let i = 0
        while (value >= 1024 && i < units.length - 1) { value /= 1024; i++ }
        return `${value.toFixed(i === 0 ? 0 : 1)} ${units[i]}`
    }

    // speed of a file that is coming down, smoothed a little so it does not jump
    const speeds = new Map() // id -> { at, bytes, bps }
    const SPEED_SMOOTHING = 0.6
    function trackSpeed(record) {
        if (record.state !== 'progressing') { speeds.delete(record.id); return }
        const now = Date.now()
        const before = speeds.get(record.id)
        if (!before) { speeds.set(record.id, { at: now, bytes: record.receivedBytes || 0, bps: 0 }); return }
        const dt = (now - before.at) / 1000
        if (dt < 0.4) return
        const instant = Math.max(0, ((record.receivedBytes || 0) - before.bytes) / dt)
        const bps = before.bps ? before.bps * (1 - SPEED_SMOOTHING) + instant * SPEED_SMOOTHING : instant
        speeds.set(record.id, { at: now, bytes: record.receivedBytes || 0, bps })
    }

    const DAY_MS = 24 * 60 * 60 * 1000
    function dayGroup(ms) {
        const startOfToday = new Date().setHours(0, 0, 0, 0)
        if (ms >= startOfToday) return 'today'
        if (ms >= startOfToday - DAY_MS) return 'yesterday'
        return 'earlier'
    }

    let filter = 'all'
    let query = ''

    function matches(d) {
        if (filter === 'active' && !isLive(d)) return false
        if (filter === 'done' && d.state !== 'completed') return false
        if (filter === 'failed' && (isLive(d) || !['interrupted', 'cancelled'].includes(d.state))) return false
        return !query || String(d.filename || '').toLowerCase().includes(query)
    }

    function ensureToolbar() {
        if (panel.querySelector('.dl-tools')) return
        const tools = document.createElement('div')
        tools.className = 'dl-tools'
        const search = document.createElement('input')
        search.className = 'dl-search'
        search.type = 'search'
        search.placeholder = tGet('vdl.search')
        search.setAttribute('aria-label', tGet('vdl.search'))
        search.addEventListener('input', () => { query = search.value.trim().toLowerCase(); renderPanel() })
        const chips = document.createElement('div')
        chips.className = 'dl-chips'
        for (const key of ['all', 'active', 'done', 'failed']) {
            const chip = document.createElement('button')
            chip.type = 'button'
            chip.className = 'dl-chip' + (key === filter ? ' on' : '')
            chip.dataset.filter = key
            chip.textContent = tGet(`vdl.f_${key}`)
            chip.addEventListener('click', () => {
                filter = key
                chips.querySelectorAll('.dl-chip').forEach((c) => c.classList.toggle('on', c === chip))
                renderPanel()
            })
            chips.append(chip)
        }
        tools.append(search, chips)
        list.parentElement.insertBefore(tools, list)
    }

    function itemHtml(d) {
        const progressing = d.state === 'progressing'
        const paused = !progressing && isLive(d)
        const pct = d.totalBytes > 0 ? Math.min(100, Math.round((d.receivedBytes / d.totalBytes) * 100)) : 0
        let meta
        if (progressing) {
            const speed = speeds.get(d.id)
            const parts = [d.totalBytes > 0 ? tGet('vdl.of').replace('{a}', sizeText(d.receivedBytes)).replace('{b}', sizeText(d.totalBytes)) : sizeText(d.receivedBytes)]
            if (d.totalBytes > 0) parts.push(`${pct}%`)
            if (speed && speed.bps > 0) parts.push(`${sizeText(speed.bps)}${tGet('vdl.perSecond')}`)
            meta = parts.join(' · ')
        } else if (paused) {
            meta = tGet('vdl.paused') + ' · ' + sizeText(d.receivedBytes)
        } else if (d.state === 'completed') {
            meta = [sizeText(d.totalBytes || d.receivedBytes), formatDate(d.startTime)].filter(Boolean).join(' · ')
        } else {
            meta = `${d.state === 'cancelled' ? tGet('vdl.cancelled') : tGet('vdl.failed')} · ${formatDate(d.startTime)}`
        }
        const unknown = d.totalBytes > 0 ? '' : ' is-indeterminate'
        const bar = progressing ? `<div class="downloads-progress-track${unknown}"><div class="downloads-progress-fill" style="width:${pct}%"></div></div>` : ''
        let actions = ''
        if (d.state === 'completed') {
            actions = iconButton('open', ICON_OPEN, tGet('downloads.openFile')) + iconButton('folder', ICON_FOLDER, tGet('downloads.showInFolder'))
        }
        if (!isLive(d)) actions += iconButton('remove', ICON_REMOVE, tGet('vdl.remove'))
        return `
            <div class="app-notif-item downloads-item dl-item" data-id="${escapeHtml(d.id)}" data-state="${paused ? 'paused' : escapeHtml(d.state)}" title="${escapeHtml(d.filename)}">
                ${thumbnailHtml(d)}
                <div class="dl-body">
                    <div class="dl-name">${escapeHtml(d.filename)}</div>
                    ${bar}
                    <div class="dl-meta">${escapeHtml(meta)}</div>
                </div>
                ${actions ? `<div class="dl-actions">${actions}</div>` : ''}
            </div>`
    }

    function renderPanel() {
        if (!list) return
        ensureToolbar()

        if (!downloads.length) {
            list.innerHTML = `<div class="app-notif-empty">${tGet('downloads.empty')}</div>`
            return
        }
        const shown = downloads.filter(matches)
        if (!shown.length) {
            list.innerHTML = `<div class="app-notif-empty">${tGet('vdl.nothing')}</div>`
            return
        }
        let html = ''
        let group = ''
        for (const d of shown) {
            const g = dayGroup(d.startTime)
            if (g !== group) { group = g; html += `<div class="dl-group">${escapeHtml(tGet(`vdl.${g}`))}</div>` }
            html += itemHtml(d)
        }
        list.innerHTML = html

        // A picture that was removed from the disk after the download: back to the tile of its kind
        list.querySelectorAll('img.downloads-thumb[data-image-thumb]').forEach(img => {
            img.addEventListener('error', () => { img.remove() }, { once: true })
        })

        // Dragging a file out of this panel into a messenger: a cursor ghost plus geometry to find the target webview,
        // see startDownloadDrag below. A plain click (no mouse movement) still opens the file.
        list.querySelectorAll('.downloads-item-action').forEach(button => {
            // The row itself starts a drag on mousedown and opens the file on click.
            button.addEventListener('mousedown', (e) => e.stopPropagation())
            button.addEventListener('click', (e) => {
                e.stopPropagation()
                const id = button.closest('.downloads-item')?.dataset.id
                if (!id) return
                if (button.dataset.action === 'folder') ipcRenderer.send('downloads:show-in-folder', id)
                else if (button.dataset.action === 'remove') {
                    ipcRenderer.send('downloads:remove', id)
                    downloads = downloads.filter(x => x.id !== id)
                    updateBadge()
                    renderPanel()
                } else invokeIpc('downloads:open-file', id)
            })
        })

        list.querySelectorAll('.downloads-item').forEach(el => {
            let suppressClick = false

            el.addEventListener('mousedown', (e) => {
                const d = downloads.find(x => x.id === el.dataset.id)
                if (!d || d.state !== 'completed' || e.button !== 0) return
                e.preventDefault() // Don't start a second, native drag from an image thumbnail.
                suppressClick = false
                startDownloadDrag(e, d, () => { suppressClick = true })
            })

            el.addEventListener('click', () => {
                if (suppressClick) { suppressClick = false; return }
                const d = downloads.find(x => x.id === el.dataset.id)
                if (d && d.state === 'completed') invokeIpc('downloads:open-file', d.id)
            })
            el.addEventListener('contextmenu', (e) => {
                e.preventDefault()
                e.stopPropagation()
                const record = downloads.find(d => d.id === el.dataset.id)
                if (record && !isLive(record)) showDownloadContextMenu(e, el.dataset.id)
            })
        })
    }

    // ── Drag-and-drop файла из панели прямо в мессенджер ────────────────────────
    const DRAG_START_THRESHOLD_PX = 6
    let dragCtx = null

    function clearDragTargetHighlight() {
        document.querySelectorAll('webview.downloads-drag-target')
            .forEach(wv => wv.classList.remove('downloads-drag-target'))
    }

    function createGhost(filename) {
        const el = document.createElement('div')
        el.className = 'downloads-drag-ghost'
        el.textContent = filename
        document.body.appendChild(el)
        return el
    }

    // Пока реальная мышь движется над каким-то webview во время перетаскивания
    // из панели загрузок, шлём туда лёгкие hover-события (без байтов файла —
    // как настоящий браузерный dragover) так часто, как реально движется
    // курсор, но не чаще этого порога — иначе на быстрых mousemove улетит
    // сотня IPC-сообщений в секунду без всякой пользы.
    const HOVER_THROTTLE_MS = 40

    function beginDrag(record) {
        // The popup backdrop would otherwise be the topmost element under the mouse.
        document.dispatchEvent(new CustomEvent('close-all-popups'))
        // Keep mouse events in the host over guest pages without changing their hit-testing.
        const surface = document.createElement('div')
        surface.className = 'downloads-drag-surface'
        document.body.appendChild(surface)
        dragCtx = {
            surface, ghostEl: createGhost(record.filename), record, lastHoverSentAt: 0,
            targets: captureInboxDrops(document), inbox: null, targetWv: null
        }
    }

    function sendLeave(wv) {
        if (!wv) return
        try { wv.send('centrio-drag-leave') } catch (err) {
        }
    }

    function updateDrag(x, y) {
        if (!dragCtx) return
        dragCtx.ghostEl.style.left = `${x}px`
        dragCtx.ghostEl.style.top = `${y}px`

        // Hit-test the actual top layer, never a hidden messenger kept warm behind a chat.
        const hit = document.elementsFromPoint(x, y).find(el => el !== dragCtx.surface)
        const target = dragCtx.targets.get(hit?.closest('.aic'))
        const inbox = target?.ready() ? target : null
        if (inbox !== dragCtx.inbox) {
            dragCtx.inbox?.highlight(false)
            inbox?.highlight(true)
            dragCtx.inbox = inbox
        }
        const wv = hit?.closest('webview') || null
        if (wv !== dragCtx.targetWv) {
            clearDragTargetHighlight()
            // BUGFIX ("файлы перетаскиваются, но мессенджер не показывает
            // область куда вставляешь — как это показывается из проводника"):
            // previously the guest's own drop-zone overlay only ever existed
            // for the ~250ms of the artificial post-drop event burst, since
            // it had no idea a drag was happening until the file had already
            // been dropped. Telling the target webview as soon as the real
            // cursor enters it (and again on every throttled move below) lets
            // the guest page mount/keep its native-looking drop overlay open
            // for the whole real hover duration, same as dragging in from
            // Windows Explorer. Leaving a target (moving to another webview,
            // or off all of them) tells the old one to tear its overlay down
            // cleanly instead of leaving it stuck open.
            if (dragCtx.targetWv) sendLeave(dragCtx.targetWv)
            if (wv) wv.classList.add('downloads-drag-target')
            dragCtx.targetWv = wv
            dragCtx.lastHoverSentAt = 0
        }
        dragCtx.ghostEl.classList.toggle('drag-invalid', !wv && !inbox)

        if (wv) {
            const now = performance.now()
            if (now - dragCtx.lastHoverSentAt >= HOVER_THROTTLE_MS) {
                dragCtx.lastHoverSentAt = now
                const rect = wv.getBoundingClientRect()
                try {
                    wv.send('centrio-drag-hover', {
                        filename: dragCtx.record.filename,
                        mimeType: dragCtx.record.mimeType,
                        x: Math.round(x - rect.left),
                        y: Math.round(y - rect.top)
                    })
                } catch (err) {
                }
            }
        }
    }

    function clearDrag() {
        dragCtx.inbox?.highlight(false)
        dragCtx.ghostEl.remove()
        clearDragTargetHighlight()
        dragCtx.surface.remove()
        dragCtx = null
    }

    async function finishDrag(x, y, record) {
        const { targetWv, inbox } = dragCtx
        clearDrag()
        if (inbox) return inbox.attach(record)

        if (!targetWv) return
        const rect = targetWv.getBoundingClientRect()

        const result = await invokeIpc('downloads:read-file-bytes', record.id).catch((err) => {
            console.warn('[downloads-drag] read-file-bytes failed:', err)
            return null
        })
        if (!result?.success || !result.data) {
            sendLeave(targetWv)
            console.warn('[downloads-drag] no usable file data, aborting drop:', result?.error)
            return
        }

        try {
            targetWv.send('centrio-drop-file', {
                data: result.data,
                filename: result.filename,
                mimeType: result.mimeType,
                x: Math.round(x - rect.left),
                y: Math.round(y - rect.top)
            })
        } catch (err) {
            console.warn('[downloads-drag] webview.send(centrio-drop-file) failed:', err)
        }
    }

    function startDownloadDrag(downEvent, record, onDragArmed) {
        const startX = downEvent.clientX
        const startY = downEvent.clientY
        let armed = false

        function onMove(moveEv) {
            if (!(moveEv.buttons & 1)) return cancel()
            if (!armed) {
                const dx = moveEv.clientX - startX
                const dy = moveEv.clientY - startY
                if (Math.hypot(dx, dy) < DRAG_START_THRESHOLD_PX) return
                armed = true
                onDragArmed()
                beginDrag(record)
            }
            updateDrag(moveEv.clientX, moveEv.clientY)
        }

        function detach() {
            document.removeEventListener('mousemove', onMove)
            document.removeEventListener('mouseup', onUp)
            window.removeEventListener('keydown', onKey, true)
            window.removeEventListener('blur', cancel)
        }
        function cancel() {
            detach()
            if (!armed) return
            sendLeave(dragCtx.targetWv)
            clearDrag()
        }
        function onKey(e) {
            if (e.key !== 'Escape' || !armed) return
            e.stopImmediatePropagation()
            e.preventDefault()
            cancel()
        }
        function onUp(upEv) {
            if (upEv.button !== 0) return
            detach()
            if (!armed) return
            const previous = dragCtx.inbox || dragCtx.targetWv
            updateDrag(upEv.clientX, upEv.clientY)
            // A pane may disappear under the pointer. Never redirect its file to the tab below it.
            if (previous && previous !== (dragCtx.inbox || dragCtx.targetWv)) return cancel()
            finishDrag(upEv.clientX, upEv.clientY, record)
        }

        document.addEventListener('mousemove', onMove)
        document.addEventListener('mouseup', onUp)
        window.addEventListener('keydown', onKey, true)
        window.addEventListener('blur', cancel)
    }

    // ── Контекстное меню ───────────────────────────────────────────────────────
    function showDownloadContextMenu(e, id) {
        if (!contextMenu) return
        // Не шлём сюда close-all-popups: это меню — дочернее к уже открытой
        // панели загрузок, закрывать саму панель при его открытии не нужно.
        contextTargetId = id
        contextMenu.style.left = `${e.clientX}px`
        contextMenu.style.top = `${e.clientY}px`
        contextMenu.classList.add('show')

        const rect = contextMenu.getBoundingClientRect()
        if (rect.right > window.innerWidth) contextMenu.style.left = `${e.clientX - rect.width}px`
        if (rect.bottom > window.innerHeight) contextMenu.style.top = `${e.clientY - rect.height}px`
        document.dispatchEvent(new CustomEvent('popup-opened'))
    }

    function hideDownloadContextMenu() {
        contextMenu?.classList.remove('show')
        contextTargetId = null
    }

    document.addEventListener('close-all-popups', hideDownloadContextMenu)

    document.getElementById('ctxDownloadShowInFolder')?.addEventListener('click', () => {
        if (contextTargetId) ipcRenderer.send('downloads:show-in-folder', contextTargetId)
        hideDownloadContextMenu()
    })

    document.getElementById('ctxDownloadOpenFile')?.addEventListener('click', () => {
        if (contextTargetId) invokeIpc('downloads:open-file', contextTargetId)
        hideDownloadContextMenu()
    })

    document.getElementById('ctxDownloadRemove')?.addEventListener('click', () => {
        if (contextTargetId) {
            ipcRenderer.send('downloads:remove', contextTargetId)
            downloads = downloads.filter(d => d.id !== contextTargetId)
            updateBadge()
            renderPanel()
        }
        hideDownloadContextMenu()
    })

    // ── Панель open/close ──────────────────────────────────────────────────────
    function openPanel() {
        document.dispatchEvent(new CustomEvent('close-all-popups'))

        panelOpen = true
        renderPanel()

        panel.style.display = 'flex'
        positionDownloadPopover(panel, btn)

        document.dispatchEvent(new CustomEvent('popup-opened'))
    }

    function closePanel() {
        panelOpen = false
        panel.style.display = 'none'
        hideDownloadContextMenu()
    }

    document.addEventListener('close-all-popups', closePanel)
    const reposition = () => { if (panelOpen) positionDownloadPopover(panel, btn) }
    new ResizeObserver(reposition).observe(panel)
    window.addEventListener('resize', reposition)

    btn.addEventListener('click', (e) => {
        e.stopPropagation()
        if (panel.style.display === 'none' || !panel.style.display) {
            openPanel()
        } else {
            closePanel()
        }
    })

    clearAllBtn?.addEventListener('click', (e) => {
        e.stopPropagation()
        ipcRenderer.send('downloads:clear')
        loadingHistory = false
        downloads = downloads.filter(isLive)
        updateBadge()
        renderPanel()
    })

    document.addEventListener('click', (e) => {
        if (panel.style.display !== 'none' && !panel.contains(e.target) && e.target !== btn) {
            closePanel()
        }
        if (contextMenu && !contextMenu.contains(e.target)) {
            hideDownloadContextMenu()
        }
    })

    ipcRenderer.on('downloads:item-update', (record) => upsert(record))

    ;(async () => {
        const history = await invokeIpc('downloads:get-history').catch(() => [])
        // A live update can beat the snapshot back across IPC. Retain the
        // latest state, especially a "done" that replaces "progressing".
        if (loadingHistory && Array.isArray(history)) {
            downloads = trimHistory(downloads.concat(history.filter(d => !updatedWhileLoading.has(d.id)))
                .sort((a, b) => b.startTime - a.startTime))
        }
        updatedWhileLoading.clear()
        loadingHistory = false
        updateBadge()
        if (panelOpen) renderPanel()
    })()

    return { upsert }
}

module.exports = { bindDownloadsUi }
