// Плагин "Заметки" — Pro/Team, включается в Настройки → Расширения (см.
// renderer/extensions-ui.js NATIVE_EXTENSIONS 'notes', main.js
// NATIVE_EXTENSION_IDS). В отличие от todos-bind.js (чисто локальное
// хранилище) это полноценный CRUD с сервером — landing/notes-route.js,
// смонтирован на /api/notes отдельно от общего блока синхронизации
// настроек (тот "перезаписывает всё целиком", для растущего списка
// отдельно редактируемых заметок не подходит).
//
// Два вида заметок в одной модели: обычная заметка (поле body) и
// чек-лист/список покупок (поле items — [{id, text, done}]). Открытие и
// закрытие панели — общий контроллер openRightPanel/closeRightPanel (как у
// Ассистента/Задач/Уведомлений), этот модуль отвечает за содержимое.

const { createSaveQueue } = require('./notes-save-queue')
const { noteFilter } = require('./note-search')
const { toEditorHtml, marksFromNode, stripMarks, noteToMarkedText } = require('./notes-format')
const { staleAction, sameNotes } = require('./notes-cache')

function bindNotesUi({ store, tGet, authorizedInvoke, invokeIpc, openRightPanel, closeRightPanel, getUserIsPro, requirePro, onNotesChange, onSendToChat = null, onAccountChange = null }) {
    const btn = document.getElementById('notesBtn')
    const panel = document.getElementById('notesPanel')
    const listView = document.getElementById('notesListView')
    const editView = document.getElementById('notesEditView')
    const listEl = document.getElementById('notesList')
    const addNoteBtn = document.getElementById('notesAddNoteBtn')
    const addChecklistBtn = document.getElementById('notesAddChecklistBtn')
    const backBtn = document.getElementById('notesBackBtn')
    const titleInput = document.getElementById('notesEditTitle')
    const pinBtn = document.getElementById('notesPinBtn')
    const deleteBtn = document.getElementById('notesDeleteBtn')
    const bodyTextarea = document.getElementById('notesEditBody')
    const checklistWrap = document.getElementById('notesEditChecklist')
    const checklistItemsEl = document.getElementById('notesChecklistItems')
    const addItemForm = document.getElementById('notesAddItemForm')
    const addItemInput = document.getElementById('notesAddItemInput')
    const saveIndicator = document.getElementById('notesSaveIndicator')
    const searchInput = document.getElementById('notesSearchInput')
    const duplicateBtn = document.getElementById('notesDuplicateBtn')
    const colorRow = document.getElementById('notesColorRow')
    const editDateEl = document.getElementById('notesEditDate')
    const charCountEl = document.getElementById('notesCharCount')
    const archiveToggleBtn = document.getElementById('notesArchiveToggleBtn')
    const archiveBtn = document.getElementById('notesArchiveBtn')
    const saveBtn = document.getElementById('notesSaveBtn')
    const ctxMenu = document.getElementById('notesContextMenu')
    const ctxOpen = document.getElementById('ctxNoteOpen')
    const ctxPin = document.getElementById('ctxNotePin')
    const ctxPinLabel = document.getElementById('ctxNotePinLabel')
    const ctxDuplicate = document.getElementById('ctxNoteDuplicate')
    const ctxArchive = document.getElementById('ctxNoteArchive')
    const ctxArchiveLabel = document.getElementById('ctxNoteArchiveLabel')
    const ctxDelete = document.getElementById('ctxNoteDelete')

    if (!btn || !panel || !listEl) return

    let notes = []
    let loading = null
    let activeNote = null // текущая открытая заметка (полный объект с сервера)
    let savedLabelTimer = null // гасит подпись «Сохранено»; свой таймер, не общий с сохранением
    const ownerId = () => store?.get?.('cloud.user', null)?.id ?? null
    let owner = ownerId()
    let taskChoices = []
    let accountVersion = 0
    const saveQueue = createSaveQueue({ delay: 500, send: sendNotePatch, onResult: applySaveResult })
    saveIndicator.setAttribute('role', 'status')
    let searchQuery = ''
    let viewingArchived = false
    let dragId = null // id перетаскиваемой карточки — drag&drop сортировка списка
    let contextNoteId = null // заметка, на которую было выполнено правое нажатие
    // 2026-11-11: folders — the open one ('all' = every note) and the person's list of them
    let folderFilter = 'all'
    let folders = []
    const changed = () => { try { onNotesChange?.(notes) } catch {} }

    // Failed writes and drafts belong to one signed-in profile and one renderer
    // lifetime. Never let a debounce timer submit them under a different user.
    function sameAccount(version = accountVersion) {
        const next = ownerId()
        if (next === owner) return version === accountVersion
        accountVersion++
        taskChoices = []
        owner = next
        loading = null
        saveQueue.clear()
        clearTimeout(savedLabelTimer)
        notes = []
        folders = []
        folderFilter = 'all'
        viewingArchived = false
        archiveToggleBtn?.classList.remove('active')
        if (addItemInput) addItemInput.value = ''
        contextNoteId = null
        imagesFor = null
        imagesEl.replaceChildren()
        viewer.hidden = true
        viewerImg.removeAttribute('src')
        titleInput.value = ''
        bodyTextarea.value = ''
        editor.textContent = ''
        checklistItemsEl.replaceChildren()
        showList()
        onAccountChange?.()
        return false
    }

    function escapeHtml(str) {
        const div = document.createElement('div')
        div.textContent = str ?? ''
        return div.innerHTML
    }

    // REDESIGN (2026-09-30, "Заметки - теперь по-умолчанию внутри программы.
    // Убираем её из расширений... Пусть всегда доступна будет для PRO" —
    // live request): no longer gated behind Settings → Расширения — used to
    // require `store.get('extensionsState', {}).notes === true` in addition
    // to being Pro, so a Pro user who'd never opened Extensions and flipped
    // the toggle simply never saw the notes button. Now visible purely off
    // Pro status, same as any other core Pro feature.
    //
    // Показываем кнопку только если план это позволяет — то же самое
    // приложение проверяет заново (не доверяя локальному store) на каждый
    // реальный запрос к серверу через 403 pro_required, см. handleAuthError
    // ниже.
    function hasAccess() {
        return typeof getUserIsPro === 'function' ? getUserIsPro() : true
    }

    // The button is always visible (no gap in the right icon column); without
    // Pro a click shows the standard Pro upsell instead of the panel.
    function updateButtonVisibility() {
        sameAccount()
        btn.style.visibility = ''
        btn.classList.toggle('pro-locked', !hasAccess())
        if (!hasAccess() && panel.classList.contains('active')) closeRightPanel?.()
    }

    function previewText(note) {
        if (note.type === 'CHECKLIST') {
            const items = Array.isArray(note.items) ? note.items : []
            const done = items.filter(i => i.done).length
            return items.length ? `${done}/${items.length} · ${tGet('notes.newChecklist') || 'Список покупок'}` : (tGet('notes.newChecklist') || 'Список покупок')
        }
        return stripMarks(String(note.body || '').slice(0, 300)).slice(0, 80) || ''
    }

    // Сегодня — только время; в этом году — день+месяц; иначе + год. Тот же
    // принцип относительного форматирования, что и у экрана блокировки
    // (renderer/lock.js formatRelativeTime), но с абсолютной датой — заметкам
    // важнее точный день, чем "N часов назад".
    function formatNoteDate(dateStr) {
        if (!dateStr) return ''
        const d = new Date(dateStr)
        if (Number.isNaN(d.getTime())) return ''
        const now = new Date()
        const sameDay = d.toDateString() === now.toDateString()
        if (sameDay) return d.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' })
        const opts = { day: 'numeric', month: 'short' }
        if (d.getFullYear() !== now.getFullYear()) opts.year = 'numeric'
        return d.toLocaleDateString(undefined, opts)
    }

    // Drag&drop сортировка доступна только в обычном (неархивном) списке без
    // активного поиска — только там порядок элементов `notes` 1:1 совпадает
    // с тем, что видит пользователь, и пересчёт position после переноса
    // однозначен. В архиве/при поиске карточки просто не draggable.
    function canReorder() {
        return !viewingArchived && !searchQuery
    }

    function renderList() {
        changed()
        const visible = searchQuery ? notes.filter(noteFilter(searchQuery)) :
            notes.filter(n => folderFilter === 'all' || n.folderId === folderFilter)
        if (!visible.length) {
            const msg = searchQuery
                ? (tGet('notes.searchEmpty') || 'Ничего не найдено')
                : viewingArchived
                    ? (tGet('notes.archiveEmpty') || 'В архиве пока пусто')
                    : escapeHtml(tGet('notes.emptyTitle') || 'Заметок пока нет')
            listEl.innerHTML = `<div class="app-notif-empty">
                <div>${escapeHtml(msg)}</div>
                ${(!searchQuery && !viewingArchived) ? `<div style="opacity:.6;font-size:12px;margin-top:6px;">${escapeHtml(tGet('notes.emptyHint') || '')}</div>` : ''}
            </div>`
            return
        }
        const draggable = canReorder()
        listEl.innerHTML = visible.map(n => `
            <div class="note-card ${n.pinned ? 'pinned' : ''}" data-id="${escapeHtml(n.id)}" data-color="${escapeHtml(n.color || '')}" ${draggable ? 'draggable="true"' : ''}>
                <div class="note-card-icon">
                    ${n.type === 'CHECKLIST'
                        ? '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M9 11l3 3L22 4"/><path d="M21 12v7a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11"/></svg>'
                        : '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><path d="M14 2v6h6"/></svg>'}
                </div>
                <div class="note-card-body">
                    <div class="note-card-title">${escapeHtml(n.title) || `<span style="opacity:.5">${escapeHtml(tGet('notes.titlePlaceholder') || 'Без названия')}</span>`}</div>
                    <div class="note-card-preview">${escapeHtml(previewText(n))}</div>
                    <div class="note-card-date">${cardStatus(n)}</div>
                </div>
                ${n.pinned ? '<svg class="note-card-pin" width="12" height="12" viewBox="0 0 24 24" fill="currentColor"><path d="M12 2l1.5 5.5L19 9l-5 3.5.5 5.5-2.5-3-2.5 3 .5-5.5L5 9l5.5-1.5z"/></svg>' : ''}
            </div>
        `).join('')
    }

    // The notes window shows the list beside the open note: what is typed shows in the card at once. Only the card's
    // words are changed in place, the list is not built again, so a click that is under way is not lost
    // (Oleg: «клик по другой заметке — ничего не происходит»).
    function refreshCard(note) {
        if (!note || !listEl) return
        const card = [...listEl.querySelectorAll('.note-card')].find((c) => c.dataset.id === note.id)
        if (!card) return
        const title = card.querySelector('.note-card-title')
        if (title) title.innerHTML = escapeHtml(note.title) || `<span style="opacity:.5">${escapeHtml(tGet('notes.titlePlaceholder') || 'Без названия')}</span>`
        const preview = card.querySelector('.note-card-preview')
        if (preview) preview.textContent = previewText(note)
        const status = card.querySelector('.note-card-date')
        if (status) status.innerHTML = cardStatus(note)
    }

    function cardStatus(note) {
        if (saveQueue.failed(note.id)) return `<span style="color:var(--danger)">${escapeHtml(tGet('notes.unsavedIndicator'))}</span>`
        if (saveQueue.has(note.id)) return escapeHtml(tGet('notes.savingIndicator'))
        return escapeHtml(formatNoteDate(note.updatedAt || note.createdAt))
    }

    function showList(keepSearch = false) {
        activeNote = null
        listView.style.display = ''
        editView.style.display = 'none'
        if (!keepSearch) {
            searchQuery = ''
            if (searchInput) searchInput.value = ''
        }
        renderList()
    }

    function renderChecklistItems() {
        const items = Array.isArray(activeNote?.items) ? activeNote.items : []
        if (!items.length) {
            checklistItemsEl.innerHTML = ''
            return
        }
        checklistItemsEl.innerHTML = items.map(it => `
            <div class="note-checklist-item ${it.done ? 'done' : ''}" data-id="${escapeHtml(it.id)}">
                <div class="note-checklist-check" data-action="toggle">
                    <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"><polyline points="20 6 9 17 4 12"/></svg>
                </div>
                <span class="note-checklist-text">${escapeHtml(it.text)}</span>
                <button class="note-checklist-delete" data-action="delete">
                    <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>
                </button>
            </div>
        `).join('')
    }

    function updateCharCount() {
        if (!charCountEl || !activeNote) return
        if (activeNote.type === 'CHECKLIST') {
            const items = Array.isArray(activeNote.items) ? activeNote.items : []
            const done = items.filter(i => i.done).length
            charCountEl.textContent = items.length ? `${done}/${items.length}` : ''
        } else {
            const len = (activeNote.body || '').length
            charCountEl.textContent = len ? `${len} ${tGet('notes.charsShort') || 'симв.'}` : ''
        }
    }

    function showEdit(note) {
        if (!sameAccount()) return
        activeNote = note
        listView.style.display = 'none'
        editView.style.display = ''
        titleInput.value = note.title || ''
        pinBtn.classList.toggle('active', !!note.pinned)
        archiveBtn?.classList.toggle('active', !!note.archived)

        if (colorRow) {
            colorRow.querySelectorAll('.notes-color-swatch').forEach(sw => {
                sw.classList.toggle('active', (sw.dataset.color || '') === (note.color || ''))
            })
        }
        if (editDateEl) {
            const label = tGet('notes.editedLabel') || 'Изменено'
            editDateEl.textContent = formatNoteDate(note.updatedAt || note.createdAt)
                ? `${label}: ${formatNoteDate(note.updatedAt || note.createdAt)}`
                : ''
        }

        if (note.type === 'CHECKLIST') {
            bodyTextarea.style.display = 'none'
            fmtBar.hidden = true
            editor.hidden = true
            checklistWrap.style.display = ''
            renderChecklistItems()
        } else {
            bodyTextarea.style.display = 'none'
            fmtBar.hidden = false
            checklistWrap.style.display = 'none'
            bodyTextarea.value = note.body || ''
            showEditor()
        }
        renderSaveStatus()
        updateCharCount()
        renderFolderSelect()
        loadImages(note.id)
    }

    // ── The note's folder, chosen in the editor (2026-11-11) ─────────────
    const metaEl = editView.querySelector('.notes-edit-meta')
    const folderSelect = document.createElement('select')
    folderSelect.className = 'notes-folder-select'
    folderSelect.title = tGet('notes.folder') || 'Папка'
    if (metaEl) metaEl.append(folderSelect)
    function renderFolderSelect() {
        if (!activeNote) return
        folderSelect.replaceChildren()
        const none = document.createElement('option')
        none.value = ''
        none.textContent = tGet('notes.noFolder') || 'Без папки'
        folderSelect.append(none)
        for (const fd of folders) {
            const o = document.createElement('option')
            o.value = fd.id
            o.textContent = fd.name
            folderSelect.append(o)
        }
        folderSelect.value = activeNote.folderId || ''
        folderSelect.hidden = !folders.length
    }
    folderSelect.addEventListener('change', () => {
        if (!activeNote) return
        patchNoteById(activeNote.id, { folderId: folderSelect.value || null })
    })

    // ── Pictures of a note: pasted (Ctrl+V) or dropped, kept on this computer only (2026-11-11) ──
    const imagesEl = document.createElement('div')
    imagesEl.className = 'notes-images'
    imagesEl.hidden = true
    const footerEl = editView.querySelector('.notes-edit-footer')
    if (footerEl) editView.insertBefore(imagesEl, footerEl); else editView.append(imagesEl)
    const viewer = document.createElement('div')
    viewer.className = 'notes-image-viewer'
    viewer.hidden = true
    const viewerImg = document.createElement('img')
    viewerImg.alt = ''
    viewer.append(viewerImg)
    document.body.append(viewer)
    viewer.addEventListener('click', () => { viewer.hidden = true; viewerImg.removeAttribute('src') })
    document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !viewer.hidden) { e.stopPropagation(); viewer.hidden = true } }, true)
    let imagesFor = ''
    const MAX_PICTURE_BYTES = 10 * 1024 * 1024
    // the clipboard takes PNG: the full picture is drawn once and handed over as such
    function toPngBlob(src) {
        return new Promise((resolve, reject) => {
            const im = new Image()
            im.onload = () => {
                const c = document.createElement('canvas')
                c.width = im.naturalWidth
                c.height = im.naturalHeight
                c.getContext('2d').drawImage(im, 0, 0)
                c.toBlob((b) => (b ? resolve(b) : reject(new Error('no picture'))), 'image/png')
            }
            im.onerror = () => reject(new Error('no picture'))
            im.src = src
        })
    }
    async function copyPicture(src) {
        try {
            await navigator.clipboard.write([new ClipboardItem({ 'image/png': await toPngBlob(src) })])
            saveIndicator.textContent = tGet('notes.imageCopied') || 'Картинка скопирована'
        } catch (err) {
            console.warn('[notes] copy picture failed:', err && err.message)
            saveIndicator.textContent = tGet('notes.imageCopyFailed') || 'Картинку не удалось скопировать'
        }
    }
    async function copyNotePicture(noteId, img) {
        const full = invokeIpc ? await invokeIpc('notes-images:full', noteId, img.id).catch(() => '') : ''
        await copyPicture(full || img.thumb)
    }
    viewer.addEventListener('contextmenu', (e) => { e.preventDefault(); if (viewerImg.src) copyPicture(viewerImg.src) })
    document.addEventListener('keydown', (e) => {
        if (viewer.hidden || !viewerImg.src || !(e.ctrlKey || e.metaKey) || e.code !== 'KeyC') return
        e.preventDefault()
        copyPicture(viewerImg.src)
    }, true)
    // a deleted note's pictures go from this computer too
    const dropPictures = (id) => { invokeIpc?.('notes-images:delete-note', id).catch(() => {}) }
    async function loadImages(noteId) {
        imagesFor = noteId
        imagesEl.replaceChildren()
        imagesEl.hidden = true
        if (!invokeIpc) return
        const list = await invokeIpc('notes-images:list', noteId).catch(() => [])
        if (imagesFor !== noteId) return
        ;(Array.isArray(list) ? list : []).forEach(addThumb)
    }
    function addThumb(img) {
        if (!img || typeof img.thumb !== 'string' || !img.thumb.startsWith('data:image/')) return
        const box = document.createElement('div')
        box.className = 'notes-image'
        const pic = document.createElement('img')
        pic.src = img.thumb
        pic.alt = ''
        // the full picture is read only now, from this computer
        pic.addEventListener('click', async () => {
            const noteId = imagesFor
            viewerImg.src = img.thumb
            viewer.hidden = false
            const full = await invokeIpc('notes-images:full', noteId, img.id).catch(() => '')
            if (full && !viewer.hidden && imagesFor === noteId) viewerImg.src = full
        })
        // «Копировать» (3.8.3, owner: a picture put into a note couldn't be taken out again to send it on)
        const copy = document.createElement('button')
        copy.type = 'button'
        copy.className = 'notes-image-copy'
        copy.title = tGet('notes.copyImage') || 'Копировать картинку'
        copy.innerHTML = '<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><rect x="9" y="9" width="12" height="12" rx="2"/><path d="M5 15H4a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1h10a1 1 0 0 1 1 1v1"/></svg>'
        const copyThis = (e) => { e.preventDefault(); e.stopPropagation(); copyNotePicture(imagesFor, img) }
        copy.addEventListener('click', copyThis)
        pic.addEventListener('contextmenu', copyThis)
        const del = document.createElement('button')
        del.type = 'button'
        del.className = 'notes-image-del'
        del.title = tGet('notes.deleteImage') || 'Удалить картинку'
        del.innerHTML = '<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"><path d="M18 6L6 18M6 6l12 12"/></svg>'
        del.addEventListener('click', async (e) => {
            e.stopPropagation()
            const noteId = imagesFor
            await invokeIpc('notes-images:delete', noteId, img.id).catch(() => {})
            box.remove()
            imagesEl.hidden = !imagesEl.children.length
        })
        box.append(pic, copy, del)
        imagesEl.append(box)
        imagesEl.hidden = false
    }
    async function addPictureFiles(files) {
        if (!activeNote || !invokeIpc) return
        const noteId = activeNote.id
        for (const file of files) {
            if (!/^image\/(png|jpeg|webp|gif)$/.test(file.type)) continue
            // a picture over the limit is said so, not read and silently dropped
            if (file.size > MAX_PICTURE_BYTES) { saveIndicator.textContent = tGet('notes.imageTooBig') || 'Картинка больше 10 МБ — не добавлена'; continue }
            const dataUrl = await new Promise((resolve) => {
                const fr = new FileReader()
                fr.onload = () => resolve(String(fr.result))
                fr.onerror = () => resolve('')
                fr.readAsDataURL(file)
            })
            if (!dataUrl) continue
            const saved = await invokeIpc('notes-images:save', noteId, dataUrl).catch(() => null)
            if (saved && saved.success && imagesFor === noteId) addThumb(saved)
            else if (saved && saved.error === 'too_many') saveIndicator.textContent = tGet('notes.imageTooMany') || 'В заметке уже 40 картинок'
            else if (!saved || !saved.success) saveIndicator.textContent = tGet('notes.imageFailed') || 'Картинку не удалось добавить'
        }
    }
    editView.addEventListener('paste', (e) => {
        const files = [...(e.clipboardData?.files || [])].filter(f => f.type.startsWith('image/'))
        if (!files.length) return
        e.preventDefault()
        addPictureFiles(files)
    })
    editView.addEventListener('dragover', (e) => {
        if (![...(e.dataTransfer?.types || [])].includes('Files')) return
        e.preventDefault()
        editView.classList.add('is-dropping')
    })
    editView.addEventListener('dragleave', (e) => { if (!editView.contains(e.relatedTarget)) editView.classList.remove('is-dropping') })
    editView.addEventListener('drop', (e) => {
        editView.classList.remove('is-dropping')
        const files = [...(e.dataTransfer?.files || [])].filter(f => f.type.startsWith('image/'))
        if (!files.length) return
        e.preventDefault()
        addPictureFiles(files)
    })

    function renderSaveStatus(acknowledged = false) {
        clearTimeout(savedLabelTimer)
        const failed = saveQueue.failed(activeNote?.id)
        const dirty = saveQueue.has(activeNote?.id)
        if (saveBtn) saveBtn.textContent = tGet(failed ? 'notes.retrySave' : 'notes.saveBtn')
        saveIndicator.style.color = failed ? 'var(--danger)' : ''
        if (dirty) saveIndicator.textContent = tGet(failed ? 'notes.unsavedIndicator' : 'notes.savingIndicator')
        else if (acknowledged) {
            saveIndicator.textContent = tGet('notes.savedIndicator')
            savedLabelTimer = setTimeout(() => { saveIndicator.textContent = '' }, 1500)
        } else saveIndicator.textContent = ''
    }

    async function handleAuthError(result) {
        if (result?.code === 'pro_required' || result?.status === 403) {
            updateButtonVisibility()
            closeRightPanel?.()
            requirePro?.('notes')
            return true
        }
        return false
    }

    function loadNotes({ quiet = false } = {}) {
        sameAccount()
        if (loading?.archived === viewingArchived) {
            if (!quiet) loading.quiet = false
            return loading.promise
        }
        // A successful save, creation or deletion can overtake this list response.
        const request = { archived: viewingArchived, updates: new Map(), quiet }
        loading = request
        request.promise = fetchNoteList(request)
        return request.promise
    }

    async function fetchNoteList(request) {
        // The previous list may belong to the other section. Show this
        // section's drafts immediately, even when the next request fails.
        const local = saveQueue.merge(notes, viewingArchived)
        if (!sameNotes(local, notes)) {
            notes = local
            renderList()
        }
        // BUGFIX (2026-09-14, "клик — не открывается — двойной клик — опять
        // не открывается — переключил на задачи и обратно — всё ок, и так
        // каждый раз" — live-reproduced): this used to unconditionally wipe
        // listEl to a "…" loading placeholder on EVERY openPanel(), even
        // when we already had a perfectly good list from the last time the
        // panel was open (loadNotes() is the only thing that resets `notes`
        // to [] — invalidate() aside — `notes` itself survives a close).
        // openRightPanel() makes the panel visible immediately, so a click
        // that lands inside the ~100-300ms round-trip before this fetch
        // resolves either hits the placeholder (no card there yet, click
        // does nothing) or — worse, if it lands right as the fetch resolves
        // and renderList() below replaces listEl's children mid-click —
        // the browser drops the click entirely (target removed between
        // mousedown/mouseup). Switching to Tasks and back gave the fetch
        // time to finish in the background, so by the next click it always
        // "worked" — exactly the reported pattern. Only show the loading
        // placeholder when we have nothing to show yet; otherwise keep the
        // existing (still fully clickable) list up while refreshing quietly
        // underneath it, same as any normal cache-then-revalidate list.
        if (!notes.length) listEl.innerHTML = `<div class="app-notif-empty">…</div>`
        let result
        try { result = await authorizedInvoke('api-notes-list', { archived: viewingArchived }) }
        catch { result = null }
        if (!sameAccount() || loading !== request) return
        const { quiet } = request
        loading = null
        if (!result?.success) {
            if (await handleAuthError(result)) return
            // a quiet refresh that failed leaves the list on screen as it is
            if (quiet) return false
            if (!notes.length) {
                listEl.innerHTML = `<div class="app-notif-empty">${escapeHtml(tGet('notes.syncError') || 'Не удалось синхронизировать заметки')}</div>`
            }
            return false
        }
        const byId = new Map((result.data?.notes || []).map(note => [note.id, note]))
        for (const [id, note] of request.updates) {
            if (note) byId.set(id, note)
            else byId.delete(id)
        }
        const fresh = saveQueue.merge([...byId.values()], viewingArchived)
        // a refresh that brings nothing new does not draw the list again (a click under way would be lost)
        if (quiet && sameNotes(fresh, notes)) return
        notes = fresh
        renderList()
    }

    // a short message above the list: a note that could not be made must not leave the person guessing
    // (Oleg, 2026-11-13: «создаю заметку — ничего не происходит»)
    let noticeTimer = null
    function showNotice(text) {
        let box = listEl.parentNode && listEl.parentNode.querySelector('.notes-notice')
        if (!box) {
            box = document.createElement('div')
            box.className = 'notes-notice'
            box.setAttribute('role', 'alert')
            listEl.parentNode.insertBefore(box, listEl)
        }
        box.textContent = text
        clearTimeout(noticeTimer)
        noticeTimer = setTimeout(() => box.remove(), 6000)
    }

    async function createNote(type, seed = {}) {
        sameAccount()
        const version = accountVersion
        // a note made while a folder is open goes into that folder
        const inFolder = folderFilter !== 'all' && !seed.folderId ? { folderId: folderFilter } : {}
        const result = await authorizedInvoke('api-notes-create', { type, title: '', position: notes.length, ...inFolder, ...seed })
        if (!sameAccount(version)) return
        if (!result?.success) {
            if (!(await handleAuthError(result))) showNotice('Не удалось создать заметку. Проверьте соединение и попробуйте ещё раз.')
            return
        }
        loading?.updates.set(result.data.note.id, result.data.note)
        notes = [result.data.note, ...notes]
        // the list stands beside the note in the notes window: the new note is in it at once, and the counts follow
        renderList()
        showEdit(result.data.note)
        requestAnimationFrame(() => titleInput.focus())
    }

    async function duplicateActiveNote() {
        if (!sameAccount() || !activeNote) return
        const suffix = tGet('notes.copySuffix') || 'копия'
        await createNote(activeNote.type, {
            title: activeNote.title ? `${activeNote.title} (${suffix})` : '',
            body: activeNote.body || '',
            items: Array.isArray(activeNote.items) ? activeNote.items.map(i => ({ ...i, id: `item-${Date.now()}-${Math.random().toString(36).slice(2, 7)}` })) : [],
            color: activeNote.color || ''
        })
    }

    function patchActiveNote(patch, { immediate = false } = {}) {
        if (!sameAccount() || !activeNote) return
        activeNote = { ...activeNote, ...patch }
        notes = notes.map(n => n.id === activeNote.id ? activeNote : n)

        // Захватываем id заметки СЕЙЧАС, а не читаем activeNote изнутри run() —
        // иначе к моменту срабатывания debounce/await пользователь мог уже
        // открыть другую заметку (или закрыть панель), и патч/переприсваивание
        // activeNote ниже тихо улетели бы не в ту заметку (нашли живьём: правка
        // заголовка заметки A применялась к заметке B, если успеть переключиться
        // за 500мс debounce).
        // Правки копятся в общий патч (notes-save-queue.js): раньше каждая
        // правка отменяла предыдущий отложенный запрос и отправляла только
        // свой кусок — заголовок, изменённый за полсекунды до текста,
        // терялся.
        saveQueue.add(activeNote.id, patch, activeNote)
        if (immediate) saveQueue.flush(activeNote.id)
        refreshCard(activeNote)
        renderSaveStatus()
    }

    async function sendNotePatch(noteId, patch) {
        if (!sameAccount()) return { success: false }
        const result = await authorizedInvoke('api-notes-update', noteId, patch)
        if (!result?.success) return result
        // Discarding the local patch requires an acknowledgement for this note.
        return result.data?.note?.id === noteId ? result : { success: false }
    }

    function applySaveResult(noteId, ok, result) {
        if (!sameAccount()) return
        if (ok) {
            const server = result.data.note
            loading?.updates.set(noteId, server)
            const latest = { ...server, ...saveQueue.pending(noteId) }
            notes = notes.map(n => n.id === noteId ? latest : n)
            if (activeNote?.id === noteId) {
                activeNote = latest
                if (editDateEl) {
                    const label = tGet('notes.editedLabel') || 'Изменено'
                    editDateEl.textContent = `${label}: ${formatNoteDate(latest.updatedAt)}`
                }
            }
        }
        refreshCard(notes.find(n => n.id === noteId))
        if (activeNote?.id === noteId) renderSaveStatus(ok)
        if (!ok) handleAuthError(result)
    }

    function forceSave() {
        if (!sameAccount() || !activeNote) return
        const hasDraft = saveQueue.flush(activeNote.id, true)
        refreshCard(activeNote)
        renderSaveStatus(!hasDraft)
    }

    // Контекстное меню может менять заметку, которой сейчас нет в редакторе.
    async function patchNoteById(id, patch) {
        if (!sameAccount()) return
        const note = notes.find(n => n.id === id)
        if (!note) return
        const edited = { ...note, ...patch }
        notes = notes.map(n => n.id === id ? edited : n)
        saveQueue.add(id, patch, edited)
        saveQueue.flush(id)
        if (activeNote?.id === id) {
            activeNote = edited
            renderSaveStatus()
        }
        renderList()
    }

    async function deleteNoteById(id) {
        if (!sameAccount()) return
        const version = accountVersion
        const ok = await window.showConfirmModal({
            title: tGet('notes.deleteConfirmTitle') || 'Удалить заметку?',
            message: tGet('notes.deleteConfirmText') || 'Действие нельзя отменить.',
            confirmText: tGet('notes.deleteBtn') || 'Удалить',
            cancelText: tGet('notes.cancelBtn') || 'Отмена',
            danger: true
        })
        if (!ok || !sameAccount(version)) return
        const result = await authorizedInvoke('api-notes-delete', id)
        if (!sameAccount(version)) return
        if (!result?.success) { await handleAuthError(result); return }
        loading?.updates.set(id, null)
        saveQueue.discard(id)
        notes = notes.filter(n => n.id !== id)
        dropPictures(id)
        if (activeNote?.id === id) showList()
        else renderList()
    }

    async function duplicateNoteById(id) {
        if (!sameAccount()) return
        const version = accountVersion
        const note = notes.find(n => n.id === id)
        if (!note) return
        const suffix = tGet('notes.copySuffix') || 'копия'
        const result = await authorizedInvoke('api-notes-create', {
            type: note.type,
            title: note.title ? `${note.title} (${suffix})` : '',
            body: note.body || '',
            items: Array.isArray(note.items) ? note.items.map(i => ({ ...i, id: `item-${Date.now()}-${Math.random().toString(36).slice(2, 7)}` })) : [],
            color: note.color || '',
            position: notes.length
        })
        if (!sameAccount(version)) return
        if (!result?.success) { await handleAuthError(result); return }
        loading?.updates.set(result.data.note.id, result.data.note)
        notes = [result.data.note, ...notes]
        renderList()
    }

    // ── события ──────────────────────────────────────────────────────────
    addNoteBtn?.addEventListener('click', (e) => { e.stopPropagation(); createNote('NOTE') })
    addChecklistBtn?.addEventListener('click', (e) => { e.stopPropagation(); createNote('CHECKLIST') })
    backBtn?.addEventListener('click', (e) => { e.stopPropagation(); showList(true) })

    listEl.addEventListener('click', (e) => {
        const card = e.target.closest('.note-card')
        // BUGFIX (2026-09-10, "меню ПКМ в заметках не исчезает если не
        // выбрать никакой пункт а например щёлкнуть ЛКМ в любом пустом
        // месте" — live user report): stopPropagation() used to run
        // unconditionally here, even for a click on empty space inside the
        // list (not on a card) — that swallowed the click before it could
        // bubble up to panel's own click listener below (added by an
        // earlier "context menu doesn't close" fix), which is what actually
        // closes ctxMenu. Only stop propagation once we know this click is
        // actually opening a note, so an empty-space click keeps bubbling
        // and reaches the handler that closes the menu.
        if (!card) return
        e.stopPropagation()
        const note = notes.find(n => String(n.id) === card.dataset.id)
        if (note) showEdit(note)
    })

    // ── правая кнопка мыши по карточке — открыть/закрепить/дублировать/
    // архивировать/удалить, не открывая редактор ────────────────────────
    function closeCtxMenu() {
        ctxMenu?.classList.remove('show')
        contextNoteId = null
    }
    document.addEventListener('close-all-popups', closeCtxMenu)

    listEl.addEventListener('contextmenu', (e) => {
        const card = e.target.closest('.note-card')
        if (!card || !ctxMenu) return
        e.preventDefault()
        e.stopPropagation()
        document.dispatchEvent(new CustomEvent('close-all-popups'))
        contextNoteId = card.dataset.id
        const note = notes.find(n => String(n.id) === contextNoteId)
        if (!note) return

        if (ctxPinLabel) ctxPinLabel.setAttribute('data-i18n', note.pinned ? 'notes.unpin' : 'notes.pin')
        if (ctxPinLabel) ctxPinLabel.textContent = tGet(note.pinned ? 'notes.unpin' : 'notes.pin') || (note.pinned ? 'Открепить' : 'Закрепить')
        if (ctxArchiveLabel) ctxArchiveLabel.setAttribute('data-i18n', note.archived ? 'notes.unarchive' : 'notes.archive')
        if (ctxArchiveLabel) ctxArchiveLabel.textContent = tGet(note.archived ? 'notes.unarchive' : 'notes.archive') || (note.archived ? 'Разархивировать' : 'Архивировать')

        ctxMenu.style.left = `${e.clientX}px`
        ctxMenu.style.top = `${e.clientY}px`
        ctxMenu.classList.add('show')
        const rect = ctxMenu.getBoundingClientRect()
        if (rect.right > window.innerWidth) ctxMenu.style.left = `${e.clientX - rect.width}px`
        if (rect.bottom > window.innerHeight) ctxMenu.style.top = `${e.clientY - rect.height}px`
        document.dispatchEvent(new CustomEvent('popup-opened'))
    })

    ctxOpen?.addEventListener('click', (e) => {
        e.stopPropagation()
        const note = notes.find(n => String(n.id) === contextNoteId)
        closeCtxMenu()
        if (note) showEdit(note)
    })
    ctxPin?.addEventListener('click', (e) => {
        e.stopPropagation()
        const id = contextNoteId
        const note = notes.find(n => String(n.id) === id)
        closeCtxMenu()
        if (note) patchNoteById(note.id, { pinned: !note.pinned })
    })
    ctxDuplicate?.addEventListener('click', (e) => {
        e.stopPropagation()
        const id = contextNoteId
        closeCtxMenu()
        if (id != null) duplicateNoteById(notes.find(n => String(n.id) === id)?.id)
    })
    ctxArchive?.addEventListener('click', async (e) => {
        e.stopPropagation()
        const id = contextNoteId
        const note = notes.find(n => String(n.id) === id)
        closeCtxMenu()
        if (!note) return
        const nextArchived = !note.archived
        await patchNoteById(note.id, { archived: nextArchived })
        // Список сейчас показывает либо архив, либо обычные заметки (фильтр
        // применяется на сервере через loadNotes) — если после переключения
        // заметка больше не относится к текущему виду, убираем её из DOM
        // без повторного похода на сервер.
        if (nextArchived !== viewingArchived) {
            notes = notes.filter(n => n.id !== note.id)
            if (activeNote?.id === note.id) showList()
            else renderList()
        }
    })
    ctxDelete?.addEventListener('click', (e) => {
        e.stopPropagation()
        const id = contextNoteId
        const note = notes.find(n => String(n.id) === id)
        closeCtxMenu()
        if (note) deleteNoteById(note.id)
    })

    saveBtn?.addEventListener('click', (e) => {
        e.stopPropagation()
        forceSave()
    })

    archiveToggleBtn?.addEventListener('click', (e) => {
        e.stopPropagation()
        viewingArchived = !viewingArchived
        archiveToggleBtn.classList.toggle('active', viewingArchived)
        // Создавать заметки, находясь в архиве, бессмысленно — новая заметка
        // не архивная и просто не появилась бы в текущем (архивном) списке.
        if (addNoteBtn) addNoteBtn.style.display = viewingArchived ? 'none' : ''
        if (addChecklistBtn) addChecklistBtn.style.display = viewingArchived ? 'none' : ''
        loadNotes()
    })

    // ── drag&drop сортировка списка (только неархивный вид без поиска,
    // см. canReorder()) ────────────────────────────────────────────────
    listEl.addEventListener('dragstart', (e) => {
        const card = e.target.closest('.note-card[draggable="true"]')
        if (!card) return
        dragId = card.dataset.id
        card.classList.add('dragging')
        e.dataTransfer.effectAllowed = 'move'
        // a folder on the left can take the note (notes-window.js)
        e.dataTransfer.setData('text/x-centrio-note', dragId)
    })

    listEl.addEventListener('dragover', (e) => {
        if (!dragId) return
        e.preventDefault()
        const overCard = e.target.closest('.note-card')
        if (!overCard || overCard.dataset.id === dragId) return
        const rect = overCard.getBoundingClientRect()
        const before = (e.clientY - rect.top) < rect.height / 2
        overCard.parentNode.insertBefore(
            listEl.querySelector(`.note-card[data-id="${dragId}"]`),
            before ? overCard : overCard.nextSibling
        )
    })

    listEl.addEventListener('dragend', async (e) => {
        const card = e.target.closest('.note-card')
        card?.classList.remove('dragging')
        if (!dragId) return
        dragId = null

        // Порядок в DOM после переноса — источник истины: пересчитываем
        // position по видимым карточкам (0, 1, 2…) и сохраняем и локально
        // (notes), и на сервере одним запросом (POST /reorder).
        const ids = [...listEl.querySelectorAll('.note-card')].map(el => el.dataset.id)
        const order = ids.map((id, i) => ({ id, position: i }))
        const byId = new Map(notes.map(n => [n.id, n]))
        notes = ids.map(id => byId.get(id)).filter(Boolean).concat(notes.filter(n => !ids.includes(n.id)))
        await authorizedInvoke('api-notes-reorder', order)
    })

    archiveBtn?.addEventListener('click', (e) => {
        e.stopPropagation()
        if (!sameAccount() || !activeNote) return
        const nextArchived = !activeNote.archived
        patchActiveNote({ archived: nextArchived }, { immediate: true })
        notes = notes.filter(n => n.id !== activeNote.id)
        showList()
    })

    titleInput?.addEventListener('input', () => patchActiveNote({ title: titleInput.value }))
    bodyTextarea?.addEventListener('input', () => {
        patchActiveNote({ body: bodyTextarea.value })
        updateCharCount()
    })

    // ── «Отправить в чат»: the note's words and every picture of it go into the field of the chat the person picks ──
    const dupBtn = document.getElementById('notesDuplicateBtn')
    if (onSendToChat && dupBtn && dupBtn.parentNode) {
        const sendBtn = document.createElement('button')
        sendBtn.type = 'button'
        sendBtn.id = 'notesSendToChatBtn'
        sendBtn.className = 'app-notif-mute-btn'
        sendBtn.title = 'Отправить в чат'
        sendBtn.setAttribute('aria-label', 'Отправить в чат')
        sendBtn.innerHTML = '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M22 2L11 13"/><path d="M22 2l-7 20-4-9-9-4z"/></svg>'
        dupBtn.parentNode.insertBefore(sendBtn, dupBtn)
        sendBtn.addEventListener('click', async () => {
            if (!sameAccount() || !activeNote || sendBtn.disabled) return
            const selected = activeNote, version = accountVersion
            const stillSelected = () => sameAccount(version) && activeNote?.id === selected.id && hasAccess()
            sendBtn.disabled = true
            try {
                const pictures = []
                const list = invokeIpc ? await invokeIpc('notes-images:list', selected.id).catch(() => []) : []
                for (const img of Array.isArray(list) ? list : []) {
                    if (!stillSelected()) return
                    const full = await invokeIpc('notes-images:full', selected.id, img.id).catch(() => '')
                    if (full) pictures.push(full)
                }
                if (stillSelected()) await onSendToChat({ text: noteToMarkedText(selected), pictures })
            } finally { sendBtn.disabled = false }
        })
    }

    // ── Formatting of the text of a note (Oleg, 2026-11-13): bold, italic, underline, strikethrough ──────────────
    // kept as plain marks in the text (renderer/notes-format.js); the text shows formatted when it is not being typed
    const fmtBar = document.createElement('div')
    fmtBar.className = 'notes-fmt-bar'
    const FORMATS = [
        ['bold', 'B', 'Жирный (Ctrl+B)', 'b'],
        ['italic', 'I', 'Курсив (Ctrl+I)', 'i'],
        ['underline', 'U', 'Подчёркнутый (Ctrl+U)', 'u'],
        ['strike', 'S', 'Зачёркнутый (Ctrl+Shift+X)', 's']
    ]
    for (const [kind, label, title, tag] of FORMATS) {
        const btn = document.createElement('button')
        btn.type = 'button'
        btn.className = 'notes-fmt-btn'
        btn.title = title
        btn.setAttribute('aria-label', title)
        const face = document.createElement(tag)
        face.textContent = label
        btn.append(face)
        // the mouse must not take the selection out of the field
        btn.addEventListener('mousedown', (e) => e.preventDefault())
        btn.addEventListener('click', () => formatSelection(kind))
        fmtBar.append(btn)
    }
    // The text is edited on the spot with its formatting (Oleg, 2026-11-22: «пока редактируешь показывает символы — неудобно»):
    // a field that shows bold, italic, underline and strikethrough as they are typed. The hidden textarea stays the model
    // (the note's text as plain marks), so saving, counting, search and sending work as before.
    const editor = document.createElement('div')
    editor.className = 'notes-edit-preview'
    editor.contentEditable = 'true'
    editor.spellcheck = true
    editor.setAttribute('role', 'textbox')
    editor.setAttribute('aria-multiline', 'true')
    editor.hidden = true
    if (bodyTextarea && bodyTextarea.parentNode) {
        bodyTextarea.parentNode.insertBefore(fmtBar, bodyTextarea)
        bodyTextarea.parentNode.insertBefore(editor, bodyTextarea.nextSibling)
    }
    function showEditor() {
        if (!bodyTextarea || !activeNote || activeNote.type === 'CHECKLIST') { editor.hidden = true; return }
        editor.dataset.placeholder = bodyTextarea.getAttribute('placeholder') || ''
        editor.innerHTML = toEditorHtml(bodyTextarea.value)
        editor.hidden = false
    }
    // what is typed goes to the model, which saves it
    function editorChanged() {
        if (!bodyTextarea) return
        // an emptied field keeps a stray <br> in some cases: it is empty, and the placeholder must show
        if (!editor.textContent && !editor.querySelector('img')) editor.innerHTML = ''
        bodyTextarea.value = marksFromNode(editor)
        bodyTextarea.dispatchEvent(new Event('input', { bubbles: true }))
    }
    editor.addEventListener('input', editorChanged)
    // only words are pasted or dropped: a page's colours and fonts do not come in
    editor.addEventListener('paste', (e) => {
        e.preventDefault()
        const plain = (e.clipboardData && e.clipboardData.getData('text/plain')) || ''
        if (plain) document.execCommand('insertText', false, plain)
    })
    editor.addEventListener('drop', (e) => {
        e.preventDefault()
        const plain = (e.dataTransfer && e.dataTransfer.getData('text/plain')) || ''
        if (plain) document.execCommand('insertText', false, plain)
    })
    const COMMAND = { bold: 'bold', italic: 'italic', underline: 'underline', strike: 'strikeThrough' }
    function formatSelection(kind) {
        if (!COMMAND[kind]) return
        editor.focus()
        document.execCommand(COMMAND[kind], false, null)
    }
    editor.addEventListener('keydown', (e) => {
        // a new line is a line break, not a block: the text is kept as lines of plain marks
        if (e.key === 'Enter' && !e.ctrlKey && !e.metaKey && !e.altKey && !e.isComposing) {
            e.preventDefault()
            document.execCommand('insertLineBreak')
            return
        }
        if (!(e.ctrlKey || e.metaKey) || e.altKey) return
        // by the physical key (e.code): on the Russian layout e.key is «и», «ш», «г», «ч»
        const code = e.code
        const kind = code === 'KeyB' ? 'bold' : code === 'KeyI' ? 'italic' : code === 'KeyU' ? 'underline' : (e.shiftKey && code === 'KeyX') ? 'strike' : ''
        if (!kind) return
        e.preventDefault()
        formatSelection(kind)
    })

    function focusSearch() {
        if (!sameAccount() || !searchInput) return
        if (activeNote && !searchInput.getClientRects().length) {
            saveQueue.flush(activeNote.id)
            showList(true)
        }
        searchInput.focus()
        searchInput.select()
    }
    document.getElementById('notesFindBtn')?.addEventListener('click', focusSearch)
    panel.addEventListener('keydown', e => {
        if ((e.ctrlKey || e.metaKey) && e.code === 'KeyF') {
            e.preventDefault()
            e.stopPropagation()
            focusSearch()
        } else if (e.target === searchInput && e.key === 'Escape' && searchInput.value) {
            e.preventDefault()
            e.stopPropagation()
            searchInput.value = searchQuery = ''
            renderList()
        }
    })
    searchInput?.addEventListener('input', () => {
        searchQuery = searchInput.value.trim()
        renderList()
    })

    pinBtn?.addEventListener('click', (e) => {
        e.stopPropagation()
        if (!sameAccount() || !activeNote) return
        patchActiveNote({ pinned: !activeNote.pinned }, { immediate: true })
        pinBtn.classList.toggle('active', !!activeNote.pinned)
    })

    duplicateBtn?.addEventListener('click', (e) => {
        e.stopPropagation()
        duplicateActiveNote()
    })

    colorRow?.addEventListener('click', (e) => {
        e.stopPropagation()
        const sw = e.target.closest('.notes-color-swatch')
        if (!sw || !activeNote) return
        const color = sw.dataset.color || ''
        patchActiveNote({ color }, { immediate: true })
        colorRow.querySelectorAll('.notes-color-swatch').forEach(el => el.classList.toggle('active', el === sw))
    })

    deleteBtn?.addEventListener('click', (e) => {
        e.stopPropagation()
        if (sameAccount() && activeNote) return deleteNoteById(activeNote.id)
    })

    checklistItemsEl?.addEventListener('click', (e) => {
        e.stopPropagation()
        const itemEl = e.target.closest('.note-checklist-item')
        if (!itemEl || !activeNote) return
        const id = itemEl.dataset.id
        const items = [...(activeNote.items || [])]
        const idx = items.findIndex(i => String(i.id) === id)
        if (idx === -1) return
        const action = e.target.closest('[data-action]')?.dataset.action || 'toggle'
        if (action === 'delete') items.splice(idx, 1)
        else items[idx] = { ...items[idx], done: !items[idx].done }
        patchActiveNote({ items }, { immediate: true })
        renderChecklistItems()
        updateCharCount()
    })

    addItemForm?.addEventListener('submit', (e) => {
        e.preventDefault()
        e.stopPropagation()
        const text = (addItemInput?.value || '').trim()
        if (!text || !activeNote) return
        const items = [...(activeNote.items || []), { id: `item-${Date.now()}`, text, done: false }]
        patchActiveNote({ items }, { immediate: true })
        renderChecklistItems()
        updateCharCount()
        if (addItemInput) addItemInput.value = ''
    })

    // BUGFIX ("контекстное меню не закрывается при клике в другое место"):
    // этот listener глушит клик до document — 'close-all-popups' (см.
    // popup-backdrop-bind.js) диспатчится только для клика ВНЕ панели,
    // поэтому клик по пустому месту ВНУТРИ самой панели (например, по фону
    // списка) ctxMenu не закрывал. ctxMenu — отдельный DOM-узел вне panel
    // (см. index.html), так что stopPropagation() здесь на него не влияет:
    // безопасно закрывать меню на любой клик по панели, если сам клик не по
    // ctxMenu (иначе клик по пункту меню закрывал бы его раньше, чем
    // успевал сработать collapse обработчик пункта).
    panel.addEventListener('click', (e) => {
        e.stopPropagation()
        if (!ctxMenu?.contains(e.target)) closeCtxMenu()
    })

    function openPanel() {
        sameAccount()
        viewingArchived = false
        archiveToggleBtn?.classList.remove('active')
        if (addNoteBtn) addNoteBtn.style.display = ''
        if (addChecklistBtn) addChecklistBtn.style.display = ''
        showList()
        // Всегда грузим заново, а не из кэша: если между открытиями
        // сменился аккаунт (logout/login другим пользователем в одной
        // и той же запущенной сессии), нельзя случайно показать чужие
        // заметки, оставшиеся в памяти с прошлого раза.
        loadNotes()
        openRightPanel?.()
    }

    btn.addEventListener('click', (e) => {
        e.stopPropagation()
        if (!hasAccess()) {
            requirePro?.('notes')
            return
        }
        // the button is a switch: beside a chat the column stands next to it and the button is still in reach (Oleg: «открыть можно, закрыть нельзя»)
        if (document.body.classList.contains('notes-window-open')) { closeRightPanel?.(); return }
        openPanel()
    })

    updateButtonVisibility()

    return {
        updateButtonVisibility,
        finishSplitEdit() {
            sameAccount()
            saveQueue.flush()
            showList()
        },
        // folders (2026-11-11): which one is open, the person's list, moving a note into one
        setFolderFilter(id) { folderFilter = id || 'all'; renderList() },
        setFolders(list) { folders = Array.isArray(list) ? list : []; if (folderFilter !== 'all' && !folders.some(fd => fd.id === folderFilter)) folderFilter = 'all'; renderFolderSelect(); renderList() },
        moveToFolder(id, folderId) { return patchNoteById(id, { folderId: folderId || null }) },
        getNotes() { sameAccount(); return notes },
        canLinkNotes: hasAccess,
        async taskNotes() {
            sameAccount()
            const version = accountVersion
            if (!hasAccess()) return []
            // Opening a task must not switch a split editor out of its archive.
            if (viewingArchived) {
                const result = await authorizedInvoke('api-notes-list', { archived: false })
                if (!sameAccount(version) || !hasAccess()) return []
                if (!result?.success) return null
                taskChoices = saveQueue.merge(result.data?.notes || [], false)
                return taskChoices
            }
            const success = await loadNotes({ quiet: true })
            if (!sameAccount(version) || !hasAccess() || viewingArchived) return []
            return success === false && !notes.length ? null : notes
        },
        openLinkedNote(id) {
            if (!sameAccount() || !hasAccess()) return false
            const list = viewingArchived ? saveQueue.merge(taskChoices, false) : notes
            const note = list.find(n => String(n.id) === String(id) && !n.archived)
            if (!note) return false
            saveQueue.flush()
            if (viewingArchived) {
                loading = null
                viewingArchived = false
                archiveToggleBtn?.classList.remove('active')
                if (addNoteBtn) addNoteBtn.style.display = ''
                if (addChecklistBtn) addChecklistBtn.style.display = ''
                notes = list
                taskChoices = []
            }
            showList()
            openRightPanel?.()
            showEdit(note)
            return true
        },
        // a note made of a message in «Все мессенджеры» (3.8.3)
        // pictures given as data URLs (a message's photos) are added to the note open now; returns how many were added
        async addPictures(dataUrls) {
            if (!activeNote || !invokeIpc) return 0
            const noteId = activeNote.id
            let added = 0
            for (const dataUrl of dataUrls || []) {
                if (typeof dataUrl !== 'string' || !dataUrl.startsWith('data:image/')) continue
                const saved = await invokeIpc('notes-images:save', noteId, dataUrl).catch(() => null)
                if (saved && saved.success) { added++; if (imagesFor === noteId) addThumb(saved) }
            }
            return added
        },
        createFromText: (title, body) => createNote('NOTE', { title: String(title || '').slice(0, 120), body: String(body || '') }),
        reload: () => loadNotes(),
        // Вызывается после логина/логаута/синка — сбрасываем кэш, чтобы
        // при следующем открытии панели заново подтянуть актуальный список
        // (например, после входа в другой аккаунт на этом же устройстве).
        invalidate() {
            sameAccount()
            // the list on screen is refreshed from the server underneath it, not wiped (notes-cache.js)
            const open = panel.classList.contains('active') || document.body.classList.contains('notes-window-open')
            if (staleAction(open) === 'refresh') loadNotes({ quiet: true })
            else {
                loading = null
                notes = saveQueue.merge([], viewingArchived)
                renderList()
            }
        }
    }
}

module.exports = { bindNotesUi }
