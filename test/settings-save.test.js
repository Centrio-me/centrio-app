'use strict'

const test = require('node:test')
const assert = require('node:assert/strict')
const { bindSettingsUi } = require('../renderer/settings-bind')
const { createSettingsUiApi } = require('../renderer/settings-ui')

// No native IPC. Keep the Windows startup query unresolved until the test replies.
function fixture(t) {
    const calls = [],
        writes = [],
        reads = []
    let settings = { language: 'ru', showTabs: true, pdfViewer: false, remembered: 'keep' }
    let reply,
        reloads = 0
    function element(id) {
        const listeners = {}
        const classes = new Set()
        return {
            id,
            style: {},
            dataset: {},
            classList: {
                add: (name) => classes.add(name),
                remove: (name) => classes.delete(name),
                contains: (name) => classes.has(name),
                toggle: (name, state) => (state ? classes.add(name) : classes.delete(name))
            },
            addEventListener(name, fn) {
                ;(listeners[name] ||= []).push(fn)
            },
            send(name, target = this) {
                for (const fn of listeners[name] || []) fn({ target })
            }
        }
    }
    const ids = [
        'settingsModal',
        'closeSettingsBtn',
        'settingAutoLaunch',
        'settingAutoLaunchWarning',
        'settingShowTabs',
        'settingLanguage',
        'settingPdfViewer',
        'activityBar',
        'rightActivityBar'
    ]
    const nodes = Object.fromEntries(ids.map((id) => [id, element(id)]))
    const main = { appendChild: (node) => calls.push(['append', node.id]) }
    const originals = { document: global.document, window: global.window, MutationObserver: global.MutationObserver }
    global.document = {
        ...element('document'),
        body: element('body'),
        getElementById: (id) => nodes[id],
        querySelectorAll: () => [],
        querySelector: (name) =>
            ({ '.activity-bar': nodes.rightActivityBar, '.main-container': main, '.content-area': {} })[name]
    }
    global.window = {
        location: {
            reload() {
                reloads++
            }
        }
    }
    global.MutationObserver = class {
        observe() {}
    }
    t.after(() => {
        for (const [k, value] of Object.entries(originals)) {
            if (value === undefined) delete global[k]
            else global[k] = value
        }
    })
    const store = {
        get: (name, fallback) => (name === 'settings' ? settings : fallback),
        setAsync: async (name, value) => {
            assert.equal(name, 'settings')
            settings = value
            writes.push(value)
        }
    }
    const noop = () => {}
    const ui = createSettingsUiApi({
        store,
        resetPinSetup: noop,
        updateDownloadDirUI: noop,
        initProxySection: noop,
        initSoundPicker: noop,
        invokeIpc(channel) {
            assert.equal(channel, 'get-auto-launch')
            return new Promise((resolve) => reads.push(resolve))
        }
    })
    bindSettingsUi({
        ...ui,
        store,
        applySettings: noop,
        tGet: (key) => key,
        ipcRenderer: {
            send: (...args) => calls.push(args),
            once: (name, callback) => {
                assert.equal(name, 'auto-launch-result')
                reply = callback
            }
        }
    })
    return {
        ...ui,
        nodes,
        writes,
        reads,
        calls,
        settings,
        store,
        change(id, value) {
            const el = nodes[id]
            if (typeof value === 'boolean') el.checked = value
            else el.value = value
            el.send('change')
            nodes.settingsModal.send('change', el)
            global.document.send('change', el)
        },
        close() {
            nodes.closeSettingsBtn.send('click')
        },
        reply: (result) => reply(result),
        reloads: () => reloads
    }
}

test('settings accept immediate edits and quick close even with a slow OS read', async (t) => {
    const f = fixture(t)
    const opened = f.openSettings()
    assert.equal(f.nodes.settingPdfViewer.checked, false)
    f.settings.remembered = 'updated while open'
    f.change('settingShowTabs', false)
    f.change('settingPdfViewer', true)
    f.close()
    f.reads[0]({ openAtLogin: true })
    await opened
    assert.deepEqual(f.writes.at(-1), {
        language: 'ru',
        showTabs: false,
        pdfViewer: true,
        remembered: 'updated while open'
    })
    assert.equal(f.writes.length, 2)
    assert.deepEqual(f.calls, [])
})

test('reopening ignores an older OS read and only an explicit startup change writes to the OS', async (t) => {
    const f = fixture(t)
    const first = f.openSettings()
    f.close()
    const second = f.openSettings()
    f.reads[1]({ openAtLogin: true, disabledByOS: true })
    await second
    f.reads[0]({ openAtLogin: false })
    await first
    assert.equal(f.nodes.settingAutoLaunch.checked, true)
    assert.equal(f.nodes.settingAutoLaunchWarning.style.display, '')
    assert.deepEqual(f.calls, [])
    assert.deepEqual(f.writes, [])
    f.change('settingAutoLaunch', false)
    f.close()
    assert.deepEqual(f.calls, [['set-auto-launch', false]])
    f.reply({ success: false })
    assert.equal(f.nodes.settingAutoLaunch.checked, true)
    assert.deepEqual(f.writes, [])
})

test('language reload waits for persistence, even if the modal has already closed', async (t) => {
    const f = fixture(t)
    const opened = f.openSettings()
    let finish
    const write = f.store.setAsync
    f.store.setAsync = (...args) => {
        write(...args)
        return new Promise((resolve) => {
            finish = resolve
        })
    }
    f.change('settingLanguage', 'en')
    f.close()
    assert.equal(f.writes[0].language, 'en')
    assert.equal(f.reloads(), 0)
    finish()
    f.reads[0]({ openAtLogin: true })
    await opened
    assert.equal(f.reloads(), 1)
    assert.deepEqual(f.calls, [])
})

test('changing sidebar position moves the messenger rail even when the tool rail comes first', (t) => {
    const f = fixture(t)
    f.applySidebarPosition('right')
    assert.deepEqual(f.calls, [['append', 'activityBar']])
})
