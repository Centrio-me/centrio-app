'use strict'

// The clipboard and the file are independent destinations. A locked system
// clipboard must not prevent the user from saving a PNG.
async function captureScreenshot({ capture, copy, choose, write, mode = 'both' }) {
    let copied = false
    let saved = false
    let status = 'failed'
    try {
        const image = await capture()
        if (!image || image.isEmpty()) return { copied, saved, status }
        if (mode !== 'save') {
            try {
                await copy(image)
                copied = true
            } catch {
                // A failed copy can still be saved as PNG.
            }
            if (copied && mode === 'copy') return { copied, saved, status: 'copied' }
        }
        const { canceled, filePath } = await choose()
        if (canceled || !filePath) {
            status = mode === 'save' ? 'cancelled' : copied ? 'copied' : 'copyFailed'
        } else {
            const png = image.toPNG()
            if (!png.length) throw Error('Empty PNG')
            await write(filePath, png)
            saved = true
            status = mode === 'save' ? 'fileSaved' : copied ? 'saved' : 'savedOnly'
        }
    } catch {
        status = copied ? 'saveFailed' : 'failed'
    }
    return { copied, saved, status }
}

async function copyVerified(clipboard, image) {
    const expected = image.toBitmap()
    if (!expected.length) throw Error('Empty image')
    for (const delay of [0, 60, 160]) {
        if (delay) await new Promise(resolve => setTimeout(resolve, delay))
        try {
            clipboard.writeImage(image)
            const actual = clipboard.readImage()
            if (!actual.isEmpty() && actual.toBitmap().equals(expected)) return
        } catch { /* The system clipboard can be locked by another process. */ }
    }
    throw Error('Clipboard unavailable')
}

function captureTarget(win, target, guests) {
    if (target?.kind === 'window') return win.webContents.capturePage()
    if (target?.kind === 'guest' && Number.isSafeInteger(target.id)) {
        const guest = guests.fromId(target.id)
        if (guest && !guest.isDestroyed() && guest.getType() === 'webview' && guest.hostWebContents === win.webContents)
            return guest.capturePage()
    }
    if (target?.kind === 'chat') {
        const { left, top, right, bottom } = target
        const z = win.webContents.getZoomFactor()
        const [w, h] = win.getContentSize()
        const x = Math.ceil(left * z), y = Math.ceil(top * z)
        const width = Math.floor(right * z) - x, height = Math.floor(bottom * z) - y
        if ([left, top, right, bottom].every(Number.isFinite) && x >= 0 && y >= 0 &&
            width > 0 && height > 0 && x + width <= w && y + height <= h)
            return win.webContents.capturePage({ x, y, width, height })
    }
    throw Error('Invalid capture target')
}

module.exports = { captureScreenshot, captureTarget, copyVerified }
