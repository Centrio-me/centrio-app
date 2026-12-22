const { ipcMain, dialog, clipboard } = require('electron')
const { writeFile } = require('node:fs/promises')
const { captureScreenshot } = require('../services/screenshot-capture')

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
    ipcMain.handle('screenshot:capture', async event => {
        const win = getMainWindow()
        if (busy || !win || win.isDestroyed() || event.sender !== win.webContents)
            return { success: false, status: 'failed' }
        busy = true
        try {
            const result = await captureScreenshot({
                capture: () => win.webContents.capturePage(),
                copy: image => clipboard.writeImage(image),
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
