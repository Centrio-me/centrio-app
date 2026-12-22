'use strict'
const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const vm = require('node:vm')

function launch(version, pending) {
    const store = new Map([['pendingUpdate', pending]])
    const events = []
    const module = { exports: {} }
    vm.runInNewContext(fs.readFileSync(require.resolve('../main/services/updater'), 'utf8'), {
        module, console, Date: { now: () => 200000 },
        require(id) {
            if (id === 'electron') return { app: { getVersion: () => version } }
            if (id === './store') return store
            if (id === 'electron-updater') return { autoUpdater: {} }
            if (id === 'electron-log') return { transports: { file: {}, console: {} }, info() {}, error() {} }
            return {}
        }
    })
    const check = () => module.exports.checkPendingUpdateOutcome({ reportCrashToServer: type => events.push(type) })
    return { store, events, check }
}

test('a fast restart on the target version confirms the update immediately and only once', () => {
    const app = launch('4.0.0', { fromVersion: '4.0.0-beta.8', toVersion: '4.0.0', at: 10000, installTriggeredAt: 195000 })
    app.check()
    app.check()
    assert.deepEqual(app.events, ['update-applied'])
    assert.equal(app.store.has('pendingUpdate'), false)
    assert.equal(app.store.get('updatedNoticeShown'), '4.0.0')
})

test('the previous version gets a grace period while the installer starts', () => {
    const app = launch('3.18.1', { fromVersion: '3.18.1', toVersion: '4.0.0', at: 1000, installTriggeredAt: 199000 })
    app.check()
    assert.deepEqual(app.events, [])
    assert.equal(app.store.has('pendingUpdate'), true)
})

test('a downloaded update that has not been started is not an installation failure', () => {
    const app = launch('3.18.1', { fromVersion: '3.18.1', toVersion: '4.0.0', at: 1000 })
    app.check()
    assert.deepEqual(app.events, ['update-not-installed'])
})
