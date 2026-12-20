const { app, globalShortcut } = require('electron')
const { focusWindow, withWindow } = require('../utils/window')
const registry = require('./shortcutRegistry')
const detachedWindows = require('./detachedWindows')
const quickTask = require('./quickTask')

// Actions that already have a renderer handler (renderer/window-bind.js) keep their channel.
const RENDERER_CHANNELS = {
    nextTab: 'switch-messenger-next',
    prevTab: 'switch-messenger-prev',
    reload: 'reload-active',
    settings: 'open-settings'
}

// Typed characters of Shift+1..9 on a US layout, used only when a key event carries no physical key code.
const SHIFTED_DIGITS = { '!': 1, '@': 2, '#': 3, '$': 4, '%': 5, '^': 6, '&': 7, '*': 8, '(': 9 }

let currentDeps = null

// While the settings wait for a new combination, every key must reach the page: an already taken combination
// would otherwise run its action and never show the "taken" message. The pause expires by itself in case the
// settings window is closed in the middle of recording.
const RECORDING_MAX_MS = 30 * 1000
let recordingUntil = 0
function setRecording(on) { recordingUntil = on ? Date.now() + RECORDING_MAX_MS : 0 }

function toggleWindowVisibility({ getMainWindow, showMainWindow }) {
    const focused = withWindow(getMainWindow, (win) => {
        if (win.isVisible() && win.isFocused()) {
            win.hide()
            return true
        }
        return false
    })

    if (!focused) {
        focusWindow(getMainWindow) || showMainWindow()
    }
}

function runAction(actionId) {
    if (!currentDeps) return
    const { getMainWindow } = currentDeps
    withWindow(getMainWindow, (win) => {
        if (actionId === 'fullscreen') {
            win.setFullScreen(!win.isFullScreen())
            return
        }
        const presetIndex = registry.splitPresetIndex(actionId)
        if (presetIndex >= 0) { win.webContents.send('shortcut-action', { action: 'splitPreset', index: presetIndex }); return }
        const channel = RENDERER_CHANNELS[actionId]
        if (channel) win.webContents.send(channel)
        else win.webContents.send('shortcut-action', { action: actionId })
    })
}

// 1..9 of a Ctrl+digit combination: by the physical key, so it works on any layout.
function digitOf(input) {
    const physical = /^Digit([1-9])$/.exec(input.code || '')
    if (physical) return Number(physical[1])
    if (input.code) return 0
    if (/^[1-9]$/.test(input.key || '')) return Number(input.key)
    return SHIFTED_DIGITS[input.key] || 0
}

// Keys are matched in the main process for the app window and for every messenger webview, so a shortcut works
// whichever of them has the focus.
function attachShortcutHandling(contents) {
    contents.on('before-input-event', (event, input) => {
        // A messenger in its own window answers only to that window's keys (find, reload, zoom), not to tab switching.
        if (contents.getType() === 'webview' && detachedWindows.isDetachedGuest(contents)) {
            if (detachedWindows.handleGuestKey(contents, input)) event.preventDefault()
            return
        }
        if (input.type !== 'keyDown' || input.isAutoRepeat) return
        if (Date.now() < recordingUntil) return
        // Ctrl+1..9 = Nth messenger, Ctrl+Shift+1..9 = Nth saved split screen (pressed again, it closes the split).
        const digit = digitOf(input)
        const ctrl = input.control || (process.platform === 'darwin' && input.meta)
        if (digit && ctrl && !input.alt && !input.shift) {
            event.preventDefault()
            withWindow(currentDeps.getMainWindow, (win) => win.webContents.send('switch-messenger-index', digit - 1))
            return
        }
        const plainF5 = input.key === 'F5' && !input.control && !input.meta && !input.alt && !input.shift
        const actionId = registry.actionForInput(input) || (plainF5 ? 'reload' : null)
        if (!actionId) return
        // A document can live in the second pane while the first tab is still
        // the workspace anchor. The guest receiving the key owns this reload.
        if (actionId === 'reload' && contents.getType() === 'webview') {
            const win = currentDeps?.getMainWindow()
            if (!win || win.isDestroyed() || contents.hostWebContents !== win.webContents) return
            event.preventDefault()
            contents.reload()
            return
        }
        event.preventDefault()
        runAction(actionId)
    })
}

// Actions that work even when Centrio is hidden or another program has the focus.
const GLOBAL_HANDLERS = {
    hideShow: () => toggleWindowVisibility(currentDeps),
    quickTask: () => quickTask.toggle()
}

function registerGlobalShortcuts() {
    globalShortcut.unregisterAll()
    for (const item of registry.list()) {
        const handler = item.global && item.accel ? GLOBAL_HANDLERS[item.id] : null
        if (!handler) continue
        try {
            // another program may already own the combination: register() then returns false, nothing breaks
            if (!globalShortcut.register(item.accel, handler)) console.warn('[shortcuts] taken by another program:', item.accel)
        } catch (err) {
            console.warn('[shortcuts] cannot register', item.accel, err.message)
        }
    }

    // F12 — toggle DevTools for the main window. This shortcut is the only way
    // to open the console now: the "Инструменты разработчика" context-menu
    // item was removed.
    globalShortcut.register('F12', () => {
        withWindow(currentDeps.getMainWindow, (win) => win.webContents.toggleDevTools())
    })
}

function registerShortcuts({ getMainWindow, showMainWindow }) {
    currentDeps = { getMainWindow, showMainWindow }
    quickTask.register({ getMainWindow, showMainWindow })
    registerGlobalShortcuts()

    withWindow(getMainWindow, (win) => attachShortcutHandling(win.webContents))
    app.on('web-contents-created', (_event, contents) => {
        if (contents.getType() === 'webview') attachShortcutHandling(contents)
    })
}

function unregisterShortcuts() {
    globalShortcut.unregisterAll()
}

module.exports = {
    setRecording,
    registerShortcuts,
    unregisterShortcuts,
    registerGlobalShortcuts
}
