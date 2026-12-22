'use strict'

// The clipboard and the file are independent destinations. A locked system
// clipboard must not prevent the user from saving a PNG.
async function captureScreenshot({ capture, copy, choose, write }) {
    let copied = false
    let saved = false
    let status = 'failed'
    try {
        const image = await capture()
        if (!image || image.isEmpty()) return { copied, saved, status }
        try {
            await copy(image)
            copied = true
        } catch {
            // Still offer a file, and report the partial result below.
        }
        const { canceled, filePath } = await choose()
        if (canceled || !filePath) {
            status = copied ? 'copied' : 'copyFailed'
        } else {
            const png = image.toPNG()
            if (!png.length) throw Error('Empty PNG')
            await write(filePath, png)
            saved = true
            status = copied ? 'saved' : 'savedOnly'
        }
    } catch {
        status = copied ? 'saveFailed' : 'failed'
    }
    return { copied, saved, status }
}

module.exports = { captureScreenshot }
