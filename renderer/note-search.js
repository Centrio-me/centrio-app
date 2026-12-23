'use strict'

const { noteToText } = require('./notes-format')
const fold = value => String(value || '').normalize('NFC').toLowerCase().replace(/ё/g, 'е')

function noteFilter(query) {
    const words = fold(query).trim().split(/\s+/).filter(Boolean)
    return note => {
        if (!words.length) return true
        const text = fold(noteToText(note))
        return words.every(word => text.includes(word))
    }
}

module.exports = { noteFilter }
