const test = require('node:test')
const assert = require('node:assert/strict')
const { fitSize, needsConversion, prepareBatch, BATCH_BYTES } = require('../renderer/ticket-image')

test('ticket attachments fit one multipart request, keep order and preserve small files and GIFs', async () => {
    const gif = { type: 'image/gif', size: 2_500_000 }
    const big = { type: 'image/png', size: 3_300_000 }
    const small = { type: 'image/png', size: 80_000 }
    const files = [big, small, gif, big]
    const packed = await prepareBatch(files, async (file, size) => ({ ...file, size }))
    assert.equal(packed[1], small)
    assert.equal(packed[2], gif)
    assert.equal(packed[0].size, packed[3].size)
    assert.ok(packed.reduce((total, f) => total + f.size, 0) <= BATCH_BYTES)
    assert.ok(BATCH_BYTES + 65536 <= 6 * 1024 * 1024)
    assert.equal(await prepareBatch([gif, gif, gif]), null)
    assert.deepEqual(await prepareBatch([big, small]), [big, small])
    assert.equal(await prepareBatch([big, big], async () => null), null)
})


test('a picture smaller than the limit keeps its size', () => {
    assert.deepEqual(fitSize(1920, 1080, 2560), { width: 1920, height: 1080 })
})

test('a 4K screenshot is made smaller by the longest side, the proportions stay', () => {
    const s = fitSize(3840, 2160, 2560)
    assert.equal(s.width, 2560)
    assert.equal(s.height, 1440)
})

test('a tall picture is limited by its height', () => {
    const s = fitSize(1080, 5000, 2500)
    assert.equal(s.height, 2500)
    assert.equal(s.width, 540)
})

test('nonsense sizes give at least one pixel', () => {
    const s = fitSize(0, 0, 100)
    assert.ok(s.width >= 1 && s.height >= 1)
})

test('a big file or a type the server does not take needs work, a good small one does not', () => {
    const MB = 1024 * 1024
    assert.equal(needsConversion({ type: 'image/png', size: 2 * MB }, 5 * MB), false)
    assert.equal(needsConversion({ type: 'image/png', size: 7 * MB }, 5 * MB), true)
    assert.equal(needsConversion({ type: 'image/bmp', size: 1 * MB }, 5 * MB), true)
})
