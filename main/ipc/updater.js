const { ipcMain } = require('electron')
const { automaticUpdatesEnabled, installUpdate, checkForUpdates, takeJustUpdated } = require('../services/updater')

function safeHandle(channel, handler) {
    try {
        ipcMain.removeHandler(channel)
    } catch {}
    ipcMain.handle(channel, handler)
}

function registerUpdaterIpc() {
    safeHandle('install-update', async () => {
        if (!automaticUpdatesEnabled) return { success: false, disabled: true }
        try {
            installUpdate()
            return { success: true }
        } catch (error) {
            console.error('install-update error:', error)
            return { success: false, error: error.message }
        }
    })

    safeHandle('update:just-updated', async () => takeJustUpdated())

    safeHandle('check-for-updates', async () => {
        if (!automaticUpdatesEnabled) return { success: true, disabled: true, updateInfo: null, available: false }
        try {
            const result = await checkForUpdates()
            return {
                success: true,
                updateInfo: result?.updateInfo || null,
                // the answer of the update server is always in updateInfo; whether it is newer is told only by this
                available: result?.isUpdateAvailable === true
            }
        } catch (error) {
            console.error('check-for-updates error:', error)
            return { success: false, error: error.message }
        }
    })

    safeHandle('app:checkForUpdates', async () => {
        if (!automaticUpdatesEnabled) return { success: true, disabled: true, updateInfo: null, available: false }
        try {
            const result = await checkForUpdates()
            return {
                success: true,
                updateInfo: result?.updateInfo || null,
                // the answer of the update server is always in updateInfo; whether it is newer is told only by this
                available: result?.isUpdateAvailable === true
            }
        } catch (error) {
            console.error('app:checkForUpdates error:', error)
            return { success: false, error: error.message }
        }
    })
}

module.exports = registerUpdaterIpc