'use strict'
// node --test test/all-inbox
const test = require('node:test')
const assert = require('node:assert/strict')
const { pictureFileMime } = require('../../renderer/all-inbox/picture-file')

// 3.15.1, Oleg: «свой jpg, отправленный файлом, открывается как PDF»
test('a picture sent as a file is a picture, by the type the messenger gave', () => {
    assert.equal(pictureFileMime('IMG_8838.PNG', 'data:image/png;base64,AAAA'), 'image/png')
    assert.equal(pictureFileMime('фото', 'data:image/jpeg;base64,AAAA'), 'image/jpeg')
})

test('with no type of its own the name decides', () => {
    assert.equal(pictureFileMime('Скан.JPG', 'data:application/octet-stream;base64,AAAA'), 'image/jpeg')
    assert.equal(pictureFileMime('a.webp', 'data:;base64,AAAA'), 'image/webp')
    assert.equal(pictureFileMime('a.pdf', 'data:application/octet-stream;base64,AAAA'), '')
})

test('documents, SVG and HEIC are not shown as pictures', () => {
    assert.equal(pictureFileMime('Счёт.pdf', 'data:application/pdf;base64,AAAA'), '')
    assert.equal(pictureFileMime('logo.svg', 'data:image/svg+xml;base64,AAAA'), '')
    assert.equal(pictureFileMime('IMG.HEIC', 'data:image/heic;base64,AAAA'), '')
    // a PDF named like a picture stays a PDF: the messenger's type wins over the name
    assert.equal(pictureFileMime('фото.jpg', 'data:application/pdf;base64,AAAA'), '')
})

test('no data, no picture', () => {
    assert.equal(pictureFileMime('a.png', ''), '')
    assert.equal(pictureFileMime('a.png', null), '')
    assert.equal(pictureFileMime('a.png', 'https://x/a.png'), '')
})
