// Isolated Electron renderer. No user profile, public pages or desktop integration.
'use strict'
const { app, globalShortcut } = require('electron')
if (app.isPackaged || process.env.CENTRIO_SIDEBAR_QA !== '1') throw Error('Run sidebar.cjs')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const root = fs.mkdtempSync(path.join(os.tmpdir(), 'centrio-sidebar-qa-'))
for (const key of ['userData', 'sessionData', 'temp', 'logs', 'crashDumps']) app.setPath(key, root)
app.setName('Centrio Sidebar QA')
app.setLoginItemSettings = () => {}
app.setAsDefaultProtocolClient = () => true
globalShortcut.register = () => false
app.commandLine.appendSwitch('user-data-dir', root)
app.commandLine.appendSwitch('host-resolver-rules', 'MAP * ~NOTFOUND, EXCLUDE 127.0.0.1')
app.commandLine.appendSwitch('no-proxy-server')
app.commandLine.appendSwitch('disable-background-networking')
const pkg = require('../../package.json')
app.setVersion(pkg.version)
pkg.centrioPreview = true
pkg.centrioUpdateMode = 'pinned'
const store = require('../../main/services/store')
const url = new URL(process.env.CENTRIO_DESKTOP_URL)
if (url.hostname !== '127.0.0.1') throw Error('Expected local server')
const names = ['Telegram', 'MAX', 'WhatsApp', 'VK', 'Gmail', 'Discord', 'Slack', 'Teams', 'Telegram']
const messengers = names.map((name, i) => ({
    id: 'rail-' + i,
    name: i === 8 ? 'Личный Telegram' : name,
    url: url.origin + '/' + i,
    partition: 'persist:rail-' + i,
    icon: 'assets/logomessenger/' + name.toLowerCase() + '.png',
    folderId: i === 8 ? 'personal' : null,
    workspaceId: i < 4 ? 'work' : null
}))
store.set({
    settings: {
        theme: process.env.CENTRIO_SIDEBAR_THEME || 'embedded',
        onboardingSeen: true,
        language: 'ru',
        showTabs: false,
        autoLaunch: false,
        foldersEnabled: true
    },
    messengers,
    activeTabId: 'rail-1',
    folders: [{ id: 'personal', name: 'Личное', icon: 'folder', workspaceId: 'work' }],
    workspaces: [{ id: 'work', name: 'Работа', icon: 'folder', color: '#34b5fc' }],
    sidebarOrder: [
        { id: 'personal', type: 'folder' },
        ...messengers.slice(0, 8).map((m) => ({ id: m.id, type: 'messenger' }))
    ],
    onboardingAuthSeen: true,
    extensionsState: { workspaces: true, notes: true, todos: true, passwords: true, split: true },
    firstStepsActive: false,
    morningSummary: { enabled: false }
})
const read = store.get.bind(store)
store.get = (key, ...args) =>
    key === 'cloud.user' ? { name: 'Test', id: 'offline-rail', plan: 'PRO' } : read(key, ...args)
for (const name of ['tracker', 'visitor-tracker']) require('../../main/services/' + name).start = () => {}
require('../../main.js')
