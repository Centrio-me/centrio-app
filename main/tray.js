const { Tray, Menu, app } = require('electron')
const { APP_NAME } = require('./config/constants')
const { t } = require('./services/i18n')
const { initialTrayIcon, watchTrayIcon } = require('./services/trayIcon')
const lockState = require('./services/lockState')
const { withWindow } = require('./utils/window')

let tray = null
let getMainWindow
let showMainWindow
let isQuittingRef
let ready = false
let hasPin = false
let muted = false
let until = 0
let unreadCount = 0

function initTray(deps) {
    getMainWindow = deps.getMainWindow
    showMainWindow = deps.showMainWindow
    isQuittingRef = deps.isQuittingRef
}

function createTray() {
    tray = new Tray(initialTrayIcon())
    const win = getMainWindow()
    watchTrayIcon(tray, win)
    lockState.onChange(() => updateTrayMenu())
    win.webContents.on('did-start-navigation', ({ isSameDocument, isMainFrame }) => {
        if (isMainFrame && !isSameDocument) {
            ready = false
            updateTrayMenu()
        }
    })
    tray.on('click', () => showMainWindow())
    tray.on('double-click', () => showMainWindow())
    updateTrayMenu()
}

function trayReady(settings) {
    hasPin = settings.security?.enabled === true && !!settings.security.hash
    muted = settings.globalMuteAll === true
    until = Number(settings.dndUntil) || 0
    ready = true
    updateTrayMenu()
}

// Reuse the successful settings write. Reading electron-store separately for
// each menu item on every unread count would parse the entire profile.
function traySettingChanged(key, value) {
    if (!ready) return
    if (key === 'globalMuteAll') {
        if (muted === (value === true)) return
        muted = value === true
    } else if (key === 'dndUntil') {
        until = Number(value) || 0
    } else if (key === 'security') {
        hasPin = value?.enabled === true && !!value.hash
    } else if (key !== 'settings' && key !== 'settings.language') {
        return
    }
    updateTrayMenu()
}

function sendAction(channel, data, show = false) {
    if (!ready || lockState.isLocked()) return
    if (show) showMainWindow()
    withWindow(getMainWindow, win => win.webContents.send(channel, data))
}

function dndMenu() {
    let label = t('dnd.title')
    const submenu = []
    if (muted) {
        label = t('dnd.tooltipForever')
        if (until > 0) {
            const time = new Date(until).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
            label = t('dnd.tooltipOn', { time })
        }
        submenu.push({ label: t('dnd.off'), click: () => sendAction('shortcut-action', { action: 'dndOff' }) })
        submenu.push({ type: 'separator' })
    }
    for (const hours of [1, 2, 3, 4, 0]) {
        submenu.push({
            label: hours ? t('dnd.hour' + hours) : t('dnd.untilOff'),
            click: () => sendAction('shortcut-action', { action: 'dndFor', hours })
        })
    }
    return { label, submenu }
}

function updateTrayMenu(count) {
    if (!tray || tray.isDestroyed()) return
    if (count !== undefined) {
        if (unreadCount === count) return
        unreadCount = count
    }
    const locked = lockState.isLocked()
    const title = unreadCount > 0 ? APP_NAME + ' (' + unreadCount + ')' : APP_NAME
    const items = [
        { label: title, enabled: false },
        { type: 'separator' },
        { label: t('tray.open'), click: () => showMainWindow() },
        { label: t('tray.hide'), click: () => withWindow(getMainWindow, win => win.hide()) }
    ]
    if (ready && !locked) {
        items.push(
            { type: 'separator' },
            hasPin
                ? { label: t('lock.lockBtn'), click: () => sendAction('show-lock-screen') }
                : { label: t('lock.pinSet') + '…', click: () => sendAction('open-settings', 'security', true) },
            dndMenu(),
            { label: t('settings.title') + '…', click: () => sendAction('open-settings', undefined, true) }
        )
    } else if (locked) {
        items.push({ label: t('lock.lockedNote'), enabled: false })
    }
    items.push(
        { type: 'separator' },
        {
            label: t('tray.quit'),
            click: () => {
                isQuittingRef.value = true
                app.quit()
            }
        }
    )
    tray.setContextMenu(Menu.buildFromTemplate(items))
    tray.setToolTip(title)
}

module.exports = { initTray, createTray, trayReady, traySettingChanged, updateTrayMenu }
