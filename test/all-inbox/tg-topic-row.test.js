'use strict'
// node --test test/all-inbox
const test = require('node:test')
const assert = require('node:assert/strict')
const { textWithEmoji, topicTitleOf } = require('../../renderer/all-inbox/tg-topic-row')

// a tiny stand-in for the page's elements: enough for childNodes, attributes, contains and class selectors
function text(value) { return { nodeType: 3, nodeValue: value } }
function node(tag, attrs = {}, children = []) {
    const n = {
        nodeType: 1, tagName: tag.toUpperCase(), attrs, childNodes: children,
        getAttribute: (k) => (k in attrs ? attrs[k] : null),
        contains: (other) => other === n || children.some((c) => c.nodeType === 1 && c.contains(other)),
        all() { return children.filter((c) => c.nodeType === 1).flatMap((c) => [c, ...c.all()]) },
        matches(sel) {
            if (sel === '[data-sticker-emoji]') return 'data-sticker-emoji' in attrs
            return String(attrs.class || '').split(' ').includes(sel.replace(/^\./, ''))
        },
        querySelector: (sel) => n.all().find((c) => c.matches(sel)) || null,
        querySelectorAll: (sel) => n.all().filter((c) => c.matches(sel))
    }
    return n
}

// a row of Telegram's topics list: the icon, then the title line holding the name and the time of the last message
function row({ icon, name, time = '14:05' }) {
    return node('a', { class: 'row' }, [
        node('div', { class: 'dialog-avatar topic-icon' }, icon ? [node('custom-emoji-element', { 'data-sticker-emoji': icon })] : [text('Н')]),
        node('div', { class: 'dialog-title' }, [
            node('span', { class: 'user-title' }, [node('span', { class: 'peer-title' }, name)]),
            node('span', { class: 'dialog-title-details' }, [node('span', { class: 'message-time' }, [text(time)])])
        ])
    ])
}

test('the name of a topic comes without the time of its last message', () => {
    assert.equal(topicTitleOf(row({ name: [text('Новости')], time: '12.11.2026' })), 'Новости')
})

test('the topic keeps its icon emoji in front of the name', () => {
    assert.equal(topicTitleOf(row({ icon: '🎉', name: [text('Праздники')] })), '🎉 Праздники')
})

test('emoji inside the name are kept: custom ones by their emoji, pictures by their alt', () => {
    const name = [text('Отчёты '), node('custom-emoji-element', { 'data-sticker-emoji': '📊' }), text(' и '), node('img', { class: 'emoji', alt: '✅' })]
    assert.equal(topicTitleOf(row({ name })), 'Отчёты 📊 и ✅')
})

test('an icon already at the start of the name is not doubled', () => {
    assert.equal(topicTitleOf(row({ icon: '🔥', name: [node('custom-emoji-element', { 'data-sticker-emoji': '🔥' }), text(' Горячее')] })), '🔥 Горячее')
})

test('a row without a name element gives nothing (the caller falls back to the row text)', () => {
    assert.equal(topicTitleOf(node('a', { class: 'row' }, [text('Новости')])), '')
    assert.equal(topicTitleOf(null), '')
})

test('the text of an element skips comments and walks nested spans', () => {
    const el = node('span', {}, [{ nodeType: 8, nodeValue: 'x' }, node('b', {}, [text('Важное')]), text('!')])
    assert.equal(textWithEmoji(el), 'Важное!')
})

test('the helpers run as page script text (no outside names)', () => {
    const fn = new Function('row', `${textWithEmoji.toString()}\n${topicTitleOf.toString()}\nreturn topicTitleOf(row)`)
    assert.equal(fn(row({ icon: '💬', name: [text('Общий')] })), '💬 Общий')
})
