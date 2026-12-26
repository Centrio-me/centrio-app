const test = require('node:test')
const assert = require('node:assert/strict')
const { captureScreenshot } = require('../main/services/screenshot-capture')

function fixture() {
    const data = Buffer.from('fake PNG')
    return {
        capture: async () => ({ isEmpty: () => false, toPNG: () => data }),
        copy: () => {},
        choose: async () => ({ filePath: 'demo.png' }),
        write: async (name, bytes) => { assert.equal(name, 'demo.png'); assert.equal(bytes, data) }
    }
}

test('a clipboard failure still lets the user save the screenshot', async () => {
    const result = await captureScreenshot({ ...fixture(), copy: async () => { throw Error('busy') } })
    assert.deepEqual(result, { copied: false, saved: true, status: 'savedOnly' })
})

test('cancelling the dialog keeps the copied image, a disk error explains the partial outcome', async () => {
    const canceled = await captureScreenshot({ ...fixture(), choose: async () => ({ canceled: true }) })
    assert.equal(canceled.status, 'copied')
    const failed = await captureScreenshot({ ...fixture(), write: async () => { throw Error('full') } })
    assert.equal(failed.status, 'saveFailed')
    assert.equal(failed.copied, true)
    assert.equal((await captureScreenshot(fixture())).status, 'saved')
})

test('empty captures never replace the clipboard or open a dialog', async () => {
    let touched = false
    const result = await captureScreenshot({
        ...fixture(), capture: async () => ({ isEmpty: () => true }),
        copy: () => { touched = true }, choose: () => { touched = true }
    })
    assert.equal(touched, false)
    assert.equal(result.status, 'failed')
})

test('copy is one click with no save prompt, and a busy clipboard can still fall back to PNG', async () => {
    let prompts = 0
    const base = { ...fixture(), mode: 'copy', choose: () => { prompts++; return { filePath: 'demo.png' } } }
    assert.deepEqual(await captureScreenshot(base), { copied: true, saved: false, status: 'copied' })
    assert.equal(prompts, 0)
    const blocked = await captureScreenshot({ ...base, copy: () => { throw Error('busy') } })
    assert.equal(blocked.status, 'savedOnly')
    assert.equal(prompts, 1)
})
test('right click saves a file without disturbing the clipboard, including cancellation', async () => {
    let attempts = 0
    const base = { ...fixture(), mode: 'save', copy: () => { attempts++ } }
    assert.deepEqual(await captureScreenshot(base), { copied: false, saved: true, status: 'fileSaved' })
    assert.equal((await captureScreenshot({ ...base, choose: () => ({ canceled: true }) })).status, 'cancelled')
    assert.equal(attempts, 0)
})

test('messenger capture isolates the guest and rejects a different host without falling back', async () => {
    const { captureTarget } = require('../main/services/screenshot-capture')
    const win = { webContents: { capturePage: () => 'window' } }
    const guest = { isDestroyed: () => false, getType: () => 'webview', hostWebContents: win.webContents, capturePage: () => 'pane' }
    const take = () => captureTarget(win, { kind: 'guest', id: 8 }, { fromId: () => guest })
    assert.equal(take(), 'pane')
    guest.hostWebContents = {}
    assert.throws(take)
    assert.throws(() => captureTarget(win, {}))
    assert.equal(captureTarget(win, { kind: 'window' }), 'window')
})

test('inbox capture rounds inward at non-default zoom and rejects outside bounds', () => {
    const { captureTarget } = require('../main/services/screenshot-capture')
    const win = { getContentSize: () => [800, 600], webContents: { capturePage: r => r, getZoomFactor: () => 1.25 } }
    const chat = { kind: 'chat', left: 21, right: 301, top: 10, bottom: 400 }
    assert.deepEqual(captureTarget(win, chat), { x: 27, y: 13, width: 349, height: 487 })
    assert.throws(() => captureTarget(win, { ...chat, bottom: 590 }))
})

test('silent clipboard refusal retries until the pixels match', async () => {
    const { copyVerified } = require('../main/services/screenshot-capture')
    let tries = 0
    const image = x => ({ isEmpty: () => false, toBitmap: () => Buffer.from([x]) })
    await copyVerified({ writeImage: () => tries++, readImage: () => image(tries) }, image(2))
    assert.equal(tries, 2)
})
