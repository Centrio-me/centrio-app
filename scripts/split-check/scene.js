/* global document, window, MouseEvent, getComputedStyle, DataTransfer, DragEvent */
const { createSplitApi } = require('../../renderer/split')
const { createAllInbox } = require('../../renderer/all-inbox/all-inbox')
const { createNotesWindow } = require('../../renderer/notes-window')
const { bindNotesUi } = require('../../renderer/notes-bind')
const { bindTodosUi } = require('../../renderer/todos-bind')
const { bindPasswordsUi } = require('../../renderer/passwords-ui')
const { tGet, applyI18n, setCurrentLanguage } = require('../../renderer/i18n')
const { toolId } = require('../../renderer/split-members')
const byId = (id) => document.getElementById(id)
setCurrentLanguage('ru')
applyI18n()
byId('startupSplash')?.remove()
document.documentElement.dataset.theme = 'embedded'
document.querySelector('.app-logo').src = 'assets/logo.png'
document.querySelector('.ai-badge').hidden = true
const data = new Map()
const store = {
    get: (k, d) => data.get(k) ?? d,
    set: (k, v) => data.set(k, structuredClone(v)),
    delete: (k) => data.delete(k)
}
const state = require('../../renderer/state')
state.activeTabId = 'tg'
state.activeMessengers = [
    { id: 'tg', name: 'Telegram', url: 'https://web.telegram.org', icon: './assets/logomessenger/telegram.png' }
]
const ipcRenderer = {
    on() {},
    send() {},
    async invoke() {
        return null
    }
}
const notes = [
    {
        id: 'one',
        type: 'NOTE',
        title: 'Встреча с командой',
        body: 'В пятницу, в 11:00.\n\nПодготовить макеты главного экрана и собрать обратную связь.',
        createdAt: Date.now(),
        updatedAt: Date.now()
    }
]
let vaultLocked = true
async function invoke(channel) {
    if (channel === 'pm:status') return { success: true, state: vaultLocked ? 'locked' : 'unlocked' }
    if (channel === 'pm:lock') {
        vaultLocked = true
        return { success: true }
    }
    if (channel === 'pm:list')
        return {
            success: true,
            entries: [{ id: 'demo', title: 'Demo', url: 'https://web.telegram.org', host: 'web.telegram.org' }]
        }
    if (channel === 'pm:reveal') return { success: true, password: 'fixture-only' }
    if (channel === 'api-notes-list') return { success: true, data: { notes } }
    if (channel === 'api-notes-folders') return { success: true, data: { folders: [] } }
    if (channel === 'api-notes-create') return { success: true, data: { note: notes[0] } }
    return { success: false }
}
const contentArea = byId('contentArea'),
    tabsContent = byId('tabsContent')
const view = document.createElement('webview')
view.id = 'webview-tg'
view.className = 'active'
tabsContent.append(view)
view.getURL = () => 'https://web.telegram.org/k/'
let photoAvailable = false
view.executeJavaScript = async () =>
    [
        ['Дизайн продукта', 'Готова новая версия макетов', 2],
        ['Анна', 'Давай в пятницу в 11:00', 1],
        ['Команда', 'Проверим на большом экране?'],
        ['Студия', 'Фотографии уже на диске'],
        ['Роман', 'Принял, спасибо!'],
        ['Мария', 'Позвоню после обеда'],
        ['Общий чат', 'Во сколько созвон сегодня?']
    ].map(([title, preview, unread], i) => ({
        title, preview, unread, time: '1' + (7 - i) + ':15', key: 'key' + i,
        avatar: i === 0 && photoAvailable ? 'data:image/svg+xml,' + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="64" height="64"><rect width="64" height="64" fill="#5843b8"/><path d="M32 9 54 32 32 55 10 32Z" fill="#bcb6ff"/><circle cx="32" cy="32" r="13" fill="#fcfaff"/></svg>') : ''
    }))
byId('splitBtn').style.display = 'flex'
let allowPresets = true
const s = createSplitApi({
    canApplyPreset: () => allowPresets,
    state,
    tabsContent,
    contentArea,
    store,
    switchTab: (id) => {
        state.activeTabId = id
        s.onPrimaryChanged(id)
    }
})
const common = {
    store,
    state,
    tGet,
    ipcRenderer,
    invokeIpc: invoke,
    authorizedInvoke: invoke,
    openRightPanel() {},
    closeRightPanel() {}
}
const inbox = (window.__centrioAllInbox = createAllInbox({
    ...common,
    openInSplit: s.openInboxPane,
    switchTab() {},
    canOpen: () => true
}))
const todos = bindTodosUi(common)
const passwords = bindPasswordsUi({ ...common, isPro: () => true, pmSync: {} })
const notesWindow = createNotesWindow({ ...common, getNotesApi: () => notesApi })
const notesApi = bindNotesUi({
    ...common,
    onNotesChange: (list) => notesWindow.notesChanged(list),
    getUserIsPro: () => true
})
const elements = (suffix) => Object.fromEntries(['notes', 'todos', 'passwords'].map((k) => [k, byId(k + suffix)]))
s.tools.bindPanels({
    ...common,
    rightPanelSections: elements('Panel'),
    rightPanelButtons: elements('Btn'),
    getActiveKey: () => null,
    allInboxAccess: { canOpen: () => true },
    notesWindow,
    hasEffectivePro: () => true,
    todosUiApiRef: todos,
    passwordsApi: passwords
})
const go = (key) => document.querySelector('#splitPickerList [data-tool="' + key + '"]').click()
const click = (q) => {
    const el = document.querySelector(q)
    if (!el) throw Error('missing ' + q)
    el.click()
}
const check = (x, msg) => {
    if (!x) throw Error(msg)
}
const visible = (el) => !!(el && el.offsetWidth && el.offsetHeight && getComputedStyle(el).visibility !== 'hidden')

async function waitFor(selector) {
    const until = performance.now() + 3000
    while (!visible(document.querySelector(selector))) {
        if (performance.now() > until) throw Error('Timed out waiting for ' + selector)
        await new Promise((resolve) => setTimeout(resolve, 20))
    }
}
window.splitCheck = (async () => {
    await require('./reading').checkReading(check)
    click('#splitBtn')
    click('[data-layout="2col"]')
    check(state.splitMode, 'split did not start')
    check(document.querySelectorAll('#splitPickerList .split-tool-option').length === 4, 'tools')

    go('todos')
    check(s.tools.has('todos'), 'not mounted')
    byId('todoAddInput').value = 'Отправить макеты команде'
    byId('todoAddForm').requestSubmit()
    check(todos.getItems().length === 1, 'new task')

    const r = byId('contentArea').getBoundingClientRect()
    byId('splitHandle').dispatchEvent(new MouseEvent('mousedown', { bubbles: true, buttons: 1, clientX: r.left + r.width * 0.5 }))
    const startPct = state.splitLeftPct
    for (let i = 1; i <= 100; i++) {
        document.dispatchEvent(new MouseEvent('mousemove', { bubbles: true, buttons: 1, clientX: r.left + r.width * (0.5 + i / 1000) }))
    }
    check(state.splitLeftPct === startPct, 'synchronous layout during a burst of pointer events')
    document.dispatchEvent(new MouseEvent('mouseup', { bubbles: true }))
    check(Math.abs(document.querySelector('.split-tool').getBoundingClientRect().width - r.width * 0.4) < 6, 'drag')
    check(Math.abs(store.get('split.saved').splitLeftPct - 60) < 1, 'persist drag')
    byId('splitHandle').dispatchEvent(new MouseEvent('dblclick', { bubbles: true }))
    check(store.get('split.saved').splitLeftPct === 50, 'reset')

    click('.split-tool-change')
    click('#splitZonePickerList [data-tool=notes]')

    await waitFor('#notesList > :first-child')
    click('#notesList > :first-child')

    s.switchSplitLayout('2x2')
    s.switchGridZone(2, toolId('todos'))
    s.switchGridZone(3, toolId('passwords'))
    check(!document.querySelectorAll('.split-zone-placeholder').length, 'placeholder')
    check(visible(byId('passwordsList')), 'passwords')

    s.saveCurrentAsPreset('Рабочее место')
    const p = s.getPresets()[0]
    check(!JSON.stringify(p).includes('макеты'), 'private')
    s.exitSplitMode()
    check(!document.querySelector('.split-tool'), 'orphan')
    check(byId('rightPanel').contains(byId('passwordsPanel')), 'passwords not restored')
    inbox.setOpen(true)
    allowPresets = false
    check(!s.applyPreset(p.id) && !state.splitMode && inbox.isOpen(), 'preset opened without access')
    check(s.getPresets().some(saved => saved.id === p.id), 'blocked preset lost')
    allowPresets = true
    s.applyPreset(p.id)
    check(!inbox.isOpen(), 'old inbox overlaps a preset without the inbox')
    check(document.querySelectorAll('.split-tool').length === 3, 'restore preset')
    s.exitSplitMode()

    inbox.setOpen(true)
    s.enterSplitMode(toolId('notes'))
    check(state.splitInboxPrimary, 'primary')
    check(s.tools.has('inbox'), 'inbox')
    check(visible(byId('allInboxPanel')), 'no list')
    check(visible(byId('notesPanel')), 'no notes')

    todos.addTask({ text: 'Подготовить вопросы к встрече' })
    s.switchSplitLayout('3col')
    s.switchGridZone(2, toolId('todos'))
    check(state.splitInboxPrimary, 'changed layout')
    check(document.querySelectorAll('.split-tool').length === 3, '3 tools')

    await waitFor('#notesList > :first-child')
    click('#notesList > :first-child')
    check(visible(byId('notesEditView')), 'open editor')
    await waitFor('.ai-row[data-id]')

    s.switchSplitLayout('2col')
    check(state.splitInboxPrimary && s.tools.has('notes'), 'back to columns')
    document.documentElement.dataset.theme = 'light'
    check(visible(byId('notesEditView')), 'editor closed when changing layout')

    click('.ai-row[data-id]')

    await waitFor('.split-tool .aic')
    check(visible(byId('notesEditView')), 'editor closed when opening a chat')
    check(!visible(byId('allInboxPanel')), 'narrow pane should show the chat alone')
    check(visible(byId('splitHandle')), 'handle hidden')
    s.exitSplitMode()
    check(byId('contentArea').contains(document.querySelector('.aic')), 'missing restored chat')
    inbox.setOpen(false)
    s.enterSplitMode(toolId('inbox'))
    check(!state.splitInboxPrimary && s.tools.has('inbox'), 'secondary')
    s.exitSplitMode()
    check(!inbox.isOpen(), 'leaked')

    s.enterSplitMode(toolId('todos'))
    inbox.setOpen(true)
    check(state.splitInboxPrimary, 'sidebar inbox')
    check(s.tools.has('todos'), 'lost task')
    s.routeMessenger('tg')
    check(!state.splitInboxPrimary && s.tools.has('todos'), 'switch messenger')
    s.switchSplitLayout('2x2')
    s.switchGridZone(3, toolId('passwords'))
    check(!state.splitZoneIds[2], 'empty grid slot')
    const placeholder = document.querySelector('.split-zone-placeholder')
    placeholder.focus()
    const side = byId('splitGridSideHandle')
    side.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, buttons: 1 }))
    document.dispatchEvent(new MouseEvent('mousemove', { bubbles: true, buttons: 1, clientX: r.left + r.width * .55 }))
    window.dispatchEvent(new window.Event('blur'))
    check(Math.abs(state.gridSidePct - 55) < 1, 'last grid position lost on blur')
    check(placeholder.isConnected && document.activeElement === placeholder, 'grid resize replaced the focused placeholder')
    check(!side.classList.contains('dragging'), 'grid drag stuck on blur')
    side.dispatchEvent(new MouseEvent('dblclick', { bubbles: true }))
    s.saveCurrentAsPreset('Тест')
    const gap = s.getPresets().at(-1)
    s.exitSplitMode()
    s.applyPreset(gap.id)
    check(state.splitZoneIds[2] === null && state.splitZoneIds[3] === toolId('passwords'), 'lost position')
    s.exitSplitMode()
    check(byId('rightPanel').contains(byId('passwordsTitle')), 'missing password header')
    check(byId('passwordsPanel').querySelector('.app-notif-header-actions'), 'missing actions')
    check(!document.querySelector('.split-tool'), 'leftover tool')
    s.enterSplitMode(toolId('passwords'))
    byId('passwordsBtn').classList.add('rb-user-hidden')

    await Promise.resolve()
    check(!s.tools.has('passwords'), 'disabled password panel')
    s.exitSplitMode()
    byId('passwordsBtn').classList.remove('rb-user-hidden')
    inbox.setOpen(true)
    s.enterGridSplitMode('2x2', [toolId('notes'), toolId('todos'), toolId('passwords')])

    await waitFor('#notesList > :first-child')
    click('#notesList > :first-child')
    check(visible(byId('notesEditView')), 'editor')
    check(document.querySelectorAll('.split-tool').length === 4, 'four panes')

    const saved = structuredClone(store.get('split.saved'))
    s.exitSplitMode()
    store.set('split.saved', saved)
    check(s.restoreSaved(), 'restore saved layout')
    check(state.splitInboxPrimary && document.querySelectorAll('.split-tool').length === 4, 'four panes not restored')
    // A tools-only layout can be synced from a PC whose hidden backing tab no longer exists.
    const previousPresets = store.get('splitPresets', [])
    const savedTools = {
        id: 'old-tools', layout: '2x2', inboxPrimary: true,
        memberIds: ['old-tab', toolId('notes'), toolId('todos')],
        zoneIds: ['old-tab', toolId('notes'), null, toolId('todos')]
    }
    store.set('splitPresets', [savedTools, { ...savedTools, id: 'visible-tab', inboxPrimary: false }])
    s.exitSplitMode()
    check(!s.applyPreset('visible-tab'), 'missing visible service was silently substituted')
    check(s.applyPreset('old-tools'), 'tool layout depended on a removed tab')
    check(state.splitInboxPrimary && state.splitZoneIds[0] === 'tg', 'lost primary inbox')
    check(state.splitZoneIds[2] === null && state.splitZoneIds[3] === toolId('todos'), 'empty slot shifted')
    check(store.get('splitPresets')[0].memberIds[0] === 'old-tab', 'mutated shared preset')
    s.exitSplitMode()
    store.set('splitPresets', previousPresets)
    store.set('split.saved', saved)
    check(s.restoreSaved(), 'restore layout after switching presets')
    vaultLocked = false
    await passwords.refresh()
    check(!document.querySelector('.pm-fill-btn'), 'autofill offered for a hidden messenger')
    click('.pm-item-head')
    click('.pm-detail-row:has(.pm-secret) button')
    await waitFor('.pm-secret.shown')
    check(!JSON.stringify(store.get('split.saved')).includes('fixture-only'), 'secret in saved layout')
    byId('lockScreen').style.display = 'flex'
    await waitFor('.pm-gate input')
    check(vaultLocked && !byId('passwordsPanel').textContent.includes('fixture-only'), 'vault exposed on lock')
    byId('lockScreen').style.display = 'none'
    s.exitSplitMode()
    s.enterSplitMode(toolId('notes'))
    const columns = structuredClone(store.get('split.saved'))
    s.exitSplitMode()
    store.set('split.saved', columns)
    check(s.restoreSaved() && s.tools.has('notes'), 'restore columns')
    s.exitSplitMode()
    check(!document.querySelector('.split-tool'), 'tools left on screen')

    document.documentElement.dataset.theme = 'embedded'
    localStorage.removeItem('centrio.ui.generation')
    let activated = false
    require('../../renderer/studio').bindStudio({
        state,
        splitApi: s,
        store,
        contentArea,
        switchTab: (id) => {
            state.activeTabId = id
        },
        getCurrentLanguage: () => 'ru',
        hasEffectivePro: () => true,
        onExtensionToggle: () => {
            activated = true
        },
        requirePro: () => {
            throw Error('wrong gate')
        }
    })
    const work = '#studioNav button:nth-child(2)'
    click(work)
    click('#studioPopup > button')
    check(activated && state.studioMode === 'duo', 'duo')
    await waitFor('#notesList > :first-child')
    click('#notesList > :first-child')
    click('#studioSplit')
    click('[data-st-mode=stack]')
    check(state.studioMode === 'stack' && visible(byId('notesEditView')), 'stack editor lost')
    check(s.tools.has('todos'), 'missing tasks')
    click('.st-heading button')
    click('.split-tool[data-tool=notes] .st-expand')
    const expanded = document.querySelector('.split-tool.st-max')
    await Promise.all(expanded.getAnimations().map(anim => anim.finished.catch(() => {})))
    check(expanded.offsetWidth >= contentArea.offsetWidth - 1, 'maximize '+expanded.offsetWidth+'/'+contentArea.offsetWidth+' '+document.documentElement.className)
    click('.st-max .st-expand')
    await Promise.all(expanded.getAnimations().map(anim => anim.finished.catch(() => {})))
    check(!document.querySelector('.st-max'), 'restore')
    await Promise.resolve()
    click('.split-tool[data-tool=inbox] .split-tool-change')
    click('[data-member="centrio:split:todos"]')
    check(state.splitOrder[0] === 2, 'reorder')
    check(s.tools.has('inbox') && visible(byId('notesEditView')), 'swap lost content')
    click('#studioSplit')
    click('.st-actions button:nth-child(2)')
    byId('studioPopup').querySelector('input').value = 'My work'
    click('#studioPopup form button')
    const savedWork = s.getPresets().at(-1)
    check(savedWork.studio.order[0] === 2, 'preset lost order')
    click('.st-heading button')
    click('#studioNav button:nth-child(3)')
    check(state.studioMode === 'quad' && s.tools.has('passwords'), 'overview')
    click('#studioChoice button:nth-of-type(2)')
    check(!visible(byId('studioNav')) && s.tools.has('todos'), 'classic')
    click('#studioChoice button:nth-of-type(1)')
    check(visible(byId('studioNav')) && s.tools.has('notes'), 'modern')
    s.exitSplitMode()
    s.applyPreset(savedWork.id)
    check(state.splitOrder?.[0] === 2 && state.studioMode === 'stack', 'preset restore')
    click('#studioNav button:first-child')
    check(!state.splitMode && inbox.isOpen(), 'back to chats')
    click(work)
    check(state.studioMode === 'stack', 'workspace forgotten')
    click('#studioSplit')
    click('[data-st-mode=duo]')
    click('.st-heading button')
    click('.split-tool[data-tool=todos] .split-tool-change')
    click('[data-member="tg"]')
    check(visible(document.querySelector('.st-webbar')) && visible(view), 'webview missing')
    click('.st-webbar .st-expand')
    check(view.classList.contains('st-max'), 'webview zoom')
    click('.st-webbar .st-expand')
    click('#studioNav button:first-child')
    check(!view.classList.contains('st-web'), 'webview size leaked')
    click(work)
    click('.st-webbar button:first-child')
    click('[data-member="centrio:split:inbox"]')
    await waitFor('#notesList > :first-child')
    click('#notesList > :first-child')
    const dt = new DataTransfer()
    const bounds = contentArea.getBoundingClientRect()
    const drag = (el, type) =>
        el.dispatchEvent(
            new DragEvent(type, {
                bubbles: true,
                cancelable: true,
                dataTransfer: dt,
                clientX: bounds.left + bounds.width * 0.98,
                clientY: bounds.top + bounds.height * 0.5
            })
        )
    drag(document.querySelector('.st-shelf [data-st-member="centrio:split:todos"]'), 'dragstart')
    drag(document.querySelector('.st-drop'), 'dragover')
    drag(document.querySelector('.st-drop'), 'drop')
    check(state.studioMode === 'stack' && s.tools.has('todos'), 'drop edge')
    click('.st-undo')
    check(state.studioMode === 'duo' && !s.tools.has('todos'), 'undo')
    window.studioFixture = {
        s,
        state,
        click,
        async loadPhoto() {
            check(!document.querySelector('.aic-ava .contact-photo'), 'photo loaded before fixture')
            photoAvailable = true
            await inbox.refresh()
            await waitFor('.aic-ava .contact-photo')
        },
        openChat() {
            const read = view.executeJavaScript
            view.executeJavaScript = async (code) => {
                const list = await read(code)
                return Object.assign(list, {
                    title: 'Дизайн продукта',
                    subtitle: 'в сети',
                    canWrite: true,
                    messages: [
                        { id: '1', text: 'Привет! Макеты готовы. Когда сможем посмотреть?', time: '14:21' },
                        { id: '2', out: true, text: 'Давай в пятницу в 11:00. Позову команду.', time: '14:23' },
                        { id: '3', text: 'Отлично, тогда подготовлю ещё и мобильную версию.', time: '14:25' },
                        { id: '4', out: true, text: 'Спасибо! Встречу добавил.', time: '14:32' }
                    ]
                })
            }
            // Only key0 receives the delayed photo. The first row depends on local time.
            click('.ai-row[data-id="tg::key0"]')
        }
    }

    return true
})()
