// Development-only desktop integration fixture. No credentials, real accounts or public network.
'use strict'
const { app } = require('electron')
if (app.isPackaged || process.env.CENTRIO_DESKTOP_FIXTURE !== '1') throw Error('Run with the desktop test driver')
const path = require('node:path')
const fs = require('node:fs')
const os = require('node:os')
const root = fs.mkdtempSync(path.join(os.tmpdir(), 'centrio-desktop-qa-'))
app.setPath('userData', root)
app.setPath('sessionData', root)
app.setPath('temp', root)
app.setName('Centrio QA')
app.setLoginItemSettings = () => {}
app.commandLine.appendSwitch('user-data-dir', root)
app.commandLine.appendSwitch('host-resolver-rules', 'MAP * ~NOTFOUND, EXCLUDE 127.0.0.1')
app.commandLine.appendSwitch('no-proxy-server')
app.commandLine.appendSwitch('disable-background-networking')
const pkg = require('../../package.json')
pkg.centrioPreview = true
pkg.centrioUpdateMode = 'pinned'
const store = require('../../main/services/store')
if (process.env.CENTRIO_INBOX_READS === '1') {
    store.set('allInbox', { enabled: true, folders: [
        { id: 'fqa', name: 'Проверка', chats: ['test-1::First@c.us', 'test-0::Second'] }
    ] })
}
const url = new URL(process.env.CENTRIO_DESKTOP_URL)
if (url.hostname !== '127.0.0.1') throw Error('Expected local server')
const messengers = ['Telegram', 'WhatsApp', 'VK'].map((name, i) => ({
    id: 'test-' + i,
    name,
    url: url.origin + '/' + i,
    partition: 'persist:test-' + i,
    icon: 'assets/logomessenger/' + name.toLowerCase() + '.png'
}))
const single = process.env.CENTRIO_QA_SINGLE === '1'
if (single) messengers.splice(1)
if (process.env.CENTRIO_DOCUMENTS === '1') {
    messengers[1].name = 'Документы'
    messengers[1].icon = 'assets/logo.png'
    store.set('filesInWindows', { 'test-0': true })
}
if (process.env.CENTRIO_SAVED_LAYOUTS === '1') {
    const ids = messengers.map((m) => m.id)
    store.set('splitPresets', [
        { id: 'legacy2', name: 'Two', layout: '2col', memberIds: ids.slice(0, 2), leftPct: 72 },
        { id: 'legacy3', name: 'Three', layout: '3col', memberIds: ids, zoneIds: ids }
    ])
}
store.set({
    settings: { theme: 'embedded', onboardingSeen: true, language: 'ru', showTabs: single, autoLaunch: false },
    messengers,
    activeTabId: messengers[0].id,
    onboardingAuthSeen: true,
    extensionsState: { notes: true, split: !single },
    firstStepsActive: false
})
// In-memory fixture similar to the panel tests, never persisted or shared with a shipped app.
if (process.env.CENTRIO_INBOX_READS === '1') {
    store.set('settings.downloadDir', path.join(root, 'test-downloads'))
    store.set('settings.askDownload', false)
}
const read = store.get.bind(store)
store.get = (key, ...args) =>
    key === 'cloud.user' ? { name: 'Test', id: 'offline-test', plan: 'PRO' } : read(key, ...args)
for (const name of ['tracker', 'visitor-tracker']) require('../../main/services/' + name).start = () => {}
require('../../main.js')
