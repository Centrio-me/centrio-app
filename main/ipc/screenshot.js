const { ipcMain, dialog, clipboard, Menu, webContents, nativeImage } = require('electron')
const { writeFile } = require('node:fs/promises')
const { captureScreenshot, captureTarget, copyVerified } = require('../services/screenshot-capture')

function registerScreenshotIpc({ getMainWindow }) {
    // The eyedropper (renderer/color-picker.js) samples colours from a picture of the window, so the loupe can be drawn by Centrio itself
    ipcMain.handle('eyedropper:capture', async () => {
        try {
            const win = getMainWindow()
            if (!win || win.isDestroyed()) return null
            const image = await win.webContents.capturePage()
            const size = image.getSize()
            return { dataUrl: image.toDataURL(), width: size.width, height: size.height }
        } catch {
            return null
        }
    })

    let busy = false
    ipcMain.handle('screenshot:menu', (event, labels) => {
        const win = getMainWindow()
        if (busy || !win || win.isDestroyed() || event.sender !== win.webContents) return null
        return new Promise(resolve => {
            const items = []
            for (const kind of ['messenger', 'window']) {
                if (items.length) items.push({ type: 'separator' })
                items.push({ label: labels[kind], enabled: false })
                for (const mode of ['copy', 'save', 'both']) {
                    items.push({ label: labels[mode], click: () => resolve({ kind, mode }) })
                }
            }
            Menu.buildFromTemplate(items).popup({ window: win, callback: () => setImmediate(() => resolve(null)) })
        })
    })
    ipcMain.handle('screenshot:capture', async (event, mode, target) => {
        const win = getMainWindow()
        if (!['copy', 'save', 'both'].includes(mode) || busy || !win || win.isDestroyed() || event.sender !== win.webContents)
            return { success: false, status: 'failed' }
        busy = true
        try {
            const result = await captureScreenshot({
                mode,
                capture: () => captureTarget(win, target, webContents),
                copy: image => copyVerified(clipboard, nativeImage.createFromBuffer(image.toPNG())),
                choose: () => dialog.showSaveDialog(win, {
                    defaultPath: `Centrio_Screenshot_${Date.now()}.png`,
                    filters: [{ name: 'PNG', extensions: ['png'] }]
                }),
                write: writeFile
            })
            return { ...result, success: result.copied || result.saved }
        } finally {
            busy = false
        }
    })
}

module.exports = registerScreenshotIpc
