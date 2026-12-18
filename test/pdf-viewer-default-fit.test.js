const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')

const src = fs.readFileSync(path.join(__dirname, '..', 'pdf-viewer', 'viewer.js'), 'utf8')

test('every new document fits the available width, including a replacement in an existing tab', () => {
    const loading = src.slice(src.indexOf('async function loadDocument'), src.indexOf('async function buildPages'))
    assert.match(loading, /fitTo\('width', true\)/)
    assert.doesNotMatch(loading, /fitTo\(s\.fit/)
})
