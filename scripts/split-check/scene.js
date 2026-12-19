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
view.executeJavaScript = async () =>
    [
        ['Дизайн продукта', 'Готова новая версия макетов', 2],
        ['Анна', 'Давай в пятницу в 11:00', 1],
        ['Команда', 'Проверим на большом экране?'],
        ['Студия', 'Фотографии уже на диске'],
        ['Роман', 'Принял, спасибо!'],
        ['Мария', 'Позвоню после обеда'],
        ['Общий чат', 'Во сколько созвон сегодня?']
    ].map(([title, preview, unread], i) => ({ title, preview, unread, time: '1' + (7 - i) + ':15', key: 'key' + i }))
byId('splitBtn').style.display = 'flex'
const s = createSplitApi({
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
    byId('splitHandle').dispatchEvent(new MouseEvent('mousedown', { bubbles: true, clientX: r.left + r.width * 0.5 }))
    document.dispatchEvent(new MouseEvent('mousemove', { bubbles: true, clientX: r.left + r.width * 0.6 }))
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

    return true
})()
