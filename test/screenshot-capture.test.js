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
