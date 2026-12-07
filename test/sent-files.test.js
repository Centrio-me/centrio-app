const test = require('node:test')
const assert = require('node:assert/strict')
const { createSentFiles, mimeOf } = require('../main/services/sentFiles')

test('a sent file is found by its name, the last one sent under a name wins', () => {
    const s = createSentFiles()
    s.remember([{ name: 'Договор.pdf', path: 'C:\\a\\Договор.pdf' }, { name: 'x.png', path: 'C:\\x.png' }])
    s.remember([{ name: 'Договор.pdf', path: 'D:\\b\\Договор.pdf' }])
    assert.equal(s.find('Договор.pdf'), 'D:\\b\\Договор.pdf')
    assert.equal(s.find('x.png'), 'C:\\x.png')
    assert.equal(s.find('нет.pdf'), '')
    assert.equal(s.find(''), '')
})

test('only so many names are kept, the oldest go first; broken entries are skipped', () => {
    const s = createSentFiles(2)
    s.remember([{ name: 'a', path: '/a' }, { name: 'b', path: '/b' }, null, { name: '', path: '/x' }, { name: 'c' }])
    s.remember([{ name: 'c', path: '/c' }])
    assert.equal(s.find('a'), '')
    assert.equal(s.find('b'), '/b')
    assert.equal(s.find('c'), '/c')
    s.remember('nope')
})

test('the type of a file is told by its extension', () => {
    assert.equal(mimeOf('Отчёт.PDF'), 'application/pdf')
    assert.equal(mimeOf('photo.jpeg'), 'image/jpeg')
    assert.equal(mimeOf('archive.unknown'), 'application/octet-stream')
    assert.equal(mimeOf(''), 'application/octet-stream')
})
