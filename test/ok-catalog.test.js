const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const { popularMessengers, getMessengerIcon } = require('../renderer/constants')

test('the first-service picker stays within the content pane instead of covering the account sidebar', () => {
    const markup = fs.readFileSync(path.join(__dirname, '../index.html'), 'utf8')
    assert.match(markup, /id="contentArea">\s*<div id="tabsContent"[^>]*><\/div>\s*<div id="welcomeScreen"/)
    assert.equal(markup.match(/id="welcomeScreen"/g).length, 1)
})

test('Odnoklassniki is a built-in service with a bundled vector icon', () => {
    const entries = popularMessengers.filter(m => new URL(m.url).hostname === 'ok.ru')
    assert.equal(entries.length, 1)
    const [ok] = entries
    assert.equal(ok.name, 'Одноклассники')
    assert.equal(ok.category, 'messengers')
    assert.equal(ok.popular, true)
    assert.match(fs.readFileSync(path.join(__dirname, '..', ok.icon), 'utf8'), /#FF7700/i)
    assert.equal(getMessengerIcon({url: 'https://ok.ru/messages'}), ok.icon)
    assert.equal(getMessengerIcon({url: 'https://www.ok.ru/', icon: 'mine.png'}), 'mine.png')
    assert.equal(getMessengerIcon({url: 'https://ok.ru.example.org/'}), undefined)
})
