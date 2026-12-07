'use strict'
const test = require('node:test')
const assert = require('node:assert/strict')
const path = require('path')
const { startFolder, folderToRemember } = require('../shared/save-folder')

const dirs = new Set(['C:\\Документы\\Счета', 'D:\\Загрузки'])
const isDir = (p) => dirs.has(p)
const base = { downloads: 'C:\\Users\\me\\Downloads', isDir }

// Oleg, 3.15.1: «просмотрщик не запоминает папку сохранения, нужна опция "открывать прошлый путь"»
test('the dialog opens where the person saved last time', () => {
    assert.equal(startFolder({ ...base, lastDir: 'C:\\Документы\\Счета', settingsDir: 'D:\\Загрузки' }), 'C:\\Документы\\Счета')
    assert.equal(startFolder({ ...base, remember: true, lastDir: 'C:\\Документы\\Счета' }), 'C:\\Документы\\Счета')
})

test('with the option off it opens in the folder of the settings, else in Downloads', () => {
    assert.equal(startFolder({ ...base, remember: false, lastDir: 'C:\\Документы\\Счета', settingsDir: 'D:\\Загрузки' }), 'D:\\Загрузки')
    assert.equal(startFolder({ ...base, remember: false, lastDir: 'C:\\Документы\\Счета' }), base.downloads)
})

test('a folder that is gone (a removed USB stick) is skipped', () => {
    assert.equal(startFolder({ ...base, lastDir: 'E:\\Флешка', settingsDir: 'D:\\Загрузки' }), 'D:\\Загрузки')
    assert.equal(startFolder({ ...base, lastDir: 'E:\\Флешка', settingsDir: 'F:\\нет' }), base.downloads)
    assert.equal(startFolder({ ...base, lastDir: 'C:\\x', isDir: () => { throw new Error('EACCES') } }), base.downloads)
})

test('nothing remembered yet: the settings folder, else Downloads', () => {
    assert.equal(startFolder({ ...base, lastDir: '' }), base.downloads)
    assert.equal(startFolder({ ...base, lastDir: undefined, settingsDir: 'D:\\Загрузки' }), 'D:\\Загрузки')
    assert.equal(startFolder({ ...base, lastDir: 42 }), base.downloads)
})

test('the folder of the chosen file is what is remembered', () => {
    assert.equal(folderToRemember('C:\\Документы\\Счета\\Счёт.pdf', path.win32), 'C:\\Документы\\Счета')
    assert.equal(folderToRemember('/home/me/docs/a.pdf', path.posix), '/home/me/docs')
    assert.equal(folderToRemember('', path.win32), '')
    assert.equal(folderToRemember(null, path.win32), '')
    assert.equal(folderToRemember('a.pdf', path.win32), '')
})
