const test = require('node:test')
const assert = require('node:assert/strict')
const { EventEmitter } = require('node:events')
const fs = require('node:fs')
const vm = require('node:vm')
const constants = require('../main/config/constants')

function isolated(name, imports, globals) {
    const mod = { exports: {} }
    const filename = require.resolve('../main/' + name)
    vm.runInNewContext(fs.readFileSync(filename, 'utf8'), {
        module: mod,
        require: (id) => imports[id] || require(id),
        ...globals
    }, { filename })
    return mod.exports
}

test('Windows tray follows the panel theme, ignores stale replies and falls back on missing registry data', () => {
    const nativeTheme = new EventEmitter()
    const win = new EventEmitter()
    const iconPaths = []
    const tray = { isDestroyed: () => false, setImage: (img) => iconPaths.push(img.path) }
    const reads = []
    let tick
    const icons = isolated('services/trayIcon', {
        electron: { nativeTheme, nativeImage: { createFromPath: path => ({ path, isEmpty: () => !fs.existsSync(path) }) } },
        '../config/constants': constants,
        'node:child_process': { execFile: (_cmd, args, _opts, cb) => {
            assert.equal(args.at(-1), 'SystemUsesLightTheme')
            reads.push(cb)
        } }
    }, {
        process: { platform: 'win32', env: {} },
        setTimeout: fn => { tick = fn },
        clearTimeout: () => { tick = null }
    })
    win.hookWindowMessage = (code, cb) => win.on(code, cb)
    icons.watchTrayIcon(tray, win)
    tick()
    win.emit(0x001A)
    tick()
    reads[1](null, '    SystemUsesLightTheme    REG_DWORD    0x1\r\n')
    reads[0](null, '    SystemUsesLightTheme    REG_DWORD    0x0\r\n')
    assert.equal(iconPaths.length, 1)
    assert.match(iconPaths[0], /light-panel/)
    nativeTheme.emit('updated')
    tick()
    reads[2](null, 'SystemUsesLightTheme REG_DWORD 0x00000000')
    assert.match(iconPaths[1], /dark-panel/)
    win.emit(0x001A)
    tick()
    reads[3](new Error('missing'))
    assert.equal(iconPaths[2], constants.PATHS.TRAY_ICON)
    win.emit('closed')
    assert.equal(nativeTheme.listenerCount('updated'), 0)
})

test('tray waits for startup, follows PIN and DND, and rejects stale menu actions while locked', () => {
    let menu
    let locked = false
    let signalLock
    const sent = []
    const contents = new EventEmitter()
    contents.send = (...args) => sent.push(args)
    const win = { webContents: contents, isDestroyed: () => false }
    class Tray extends EventEmitter {
        isDestroyed() { return false }
        setContextMenu(items) { menu = items }
        setToolTip() {}
    }
    const api = isolated('tray', {
        electron: { Tray, Menu: { buildFromTemplate: x => x } },
        './config/constants': constants,
        './services/i18n': { t: key => key },
        './services/trayIcon': { initialTrayIcon() {}, watchTrayIcon() {} },
        './services/lockState': { isLocked: () => locked, onChange: fn => { signalLock = fn } },
        './utils/window': require('../main/utils/window')
    })
    const item = label => menu.find(i => i.label === label)
    api.initTray({ getMainWindow: () => win, showMainWindow() {} })
    api.createTray()
    assert.ok(!item('settings.title…'))
    api.trayReady({})
    item('lock.pinSet…').click()
    assert.deepEqual(sent.pop(), ['open-settings', 'security'])
    api.traySettingChanged('security', { enabled: true, hash: 'test' })
    item('lock.lockBtn').click()
    assert.equal(sent.pop()[0], 'show-lock-screen')
    const start = item('dnd.title').submenu.find(i => i.label === 'dnd.hour2')
    start.click()
    assert.equal(sent.pop()[1].hours, 2)
    api.traySettingChanged('globalMuteAll', true)
    assert.ok(item('dnd.tooltipForever'))
    api.traySettingChanged('dndUntil', Date.now() + 7200000)
    assert.ok(item('dnd.tooltipOn'))
    locked = true
    signalLock()
    assert.ok(item('lock.lockedNote') && item('tray.quit'))
    assert.ok(!item('dnd.tooltipOn') && !item('settings.title…'))
    start.click()
    assert.equal(sent.length, 0)
    locked = false
    signalLock()
    contents.emit('did-start-navigation', { isMainFrame: true, isSameDocument: false })
    assert.ok(!item('lock.lockBtn'))
})
