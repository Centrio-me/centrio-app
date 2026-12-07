const test = require('node:test')
const assert = require('node:assert/strict')
const { sniffImageExt } = require('../src/lib/image-sniff')

const pad = (b) => Buffer.concat([Buffer.from(b), Buffer.alloc(16)])

test('real images are recognised by their bytes', () => {
    assert.equal(sniffImageExt(pad([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])), 'png')
    assert.equal(sniffImageExt(pad([0xff, 0xd8, 0xff, 0xe0])), 'jpg')
    assert.equal(sniffImageExt(pad(Buffer.from('GIF89a'))), 'gif')
    assert.equal(sniffImageExt(Buffer.concat([Buffer.from('RIFF'), Buffer.alloc(4), Buffer.from('WEBPVP8 ')])), 'webp')
})

test('HTML, SVG and scripts named as images are refused', () => {
    assert.equal(sniffImageExt(Buffer.from('<html><script>alert(1)</script></html>')), null)
    assert.equal(sniffImageExt(Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" onload="x()"></svg>')), null)
    assert.equal(sniffImageExt(Buffer.from('alert(document.cookie)//////')), null)
    assert.equal(sniffImageExt(Buffer.alloc(3)), null)
})
