'use strict'
// The name of a topic of a Telegram group with topics, read from the row Telegram draws for it in its topics list.
// Oleg, 3.15.1: «в названиях тем нет смайликов, к имени темы приклеивается дата». The name was taken from
// '.peer-title, .dialog-title': the first of them in the page is .dialog-title, which holds the time of the last message
// beside the name; and an emoji Telegram draws as a picture of its own (a custom emoji, the topic's icon) has no text.
// These functions run in the Telegram tab (made into page script text with toString), so they are plain ES5 and take
// nothing from outside.

/** the text of an element with its emoji: a custom emoji gives its data-sticker-emoji, an emoji picture its alt */
function textWithEmoji(el) {
    var out = ''
    var nodes = (el && el.childNodes) || []
    for (var i = 0; i < nodes.length; i++) {
        var n = nodes[i]
        if (n.nodeType === 3) { out += n.nodeValue || ''; continue }
        if (n.nodeType !== 1) continue
        var emoji = n.getAttribute && n.getAttribute('data-sticker-emoji')
        if (emoji) { out += emoji; continue }
        if (String(n.tagName).toUpperCase() === 'IMG') { out += n.getAttribute('alt') || ''; continue }
        out += textWithEmoji(n)
    }
    return out
}

/** «🎉 Новости» from a row of the topics list; '' when the row has no name element */
function topicTitleOf(row) {
    if (!row || typeof row.querySelector !== 'function') return ''
    var nameEl = row.querySelector('.peer-title')
    if (!nameEl) return ''
    var name = textWithEmoji(nameEl).replace(/\s+/g, ' ').trim()
    if (!name) return ''
    // the topic's icon: its emoji, unless it is a letter in a circle (no emoji) or already part of the name
    var icons = row.querySelectorAll('[data-sticker-emoji]') || []
    var icon = ''
    for (var i = 0; i < icons.length; i++) {
        if (nameEl.contains && nameEl.contains(icons[i])) continue
        icon = String(icons[i].getAttribute('data-sticker-emoji') || '').trim()
        if (icon) break
    }
    return icon && name.indexOf(icon) !== 0 ? icon + ' ' + name : name
}

module.exports = { textWithEmoji, topicTitleOf }
