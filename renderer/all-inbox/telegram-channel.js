'use strict'

// Preserve the ordinary action of invites, comments, bots and sharing links.
const RESERVED = new Set(['share', 'iv', 'addstickers', 'addemoji', 'addtheme', 'joinchat', 'proxy', 'socks', 'login', 'confirmphone', 'boost', 'giftcode', 'invoice', 'contact', 'language', 'addlist', 'setlanguage', 'bg', 's', 'c'])
const validId = n => Number.isSafeInteger(n) && n > 0

function parseChannelLink(value) {
    if (typeof value !== 'string' || value.length > 512) return null
    let url
    try { url = new URL(value) } catch { return null }
    if (!/^https?:$/.test(url.protocol) || url.username || url.password || url.port) return null
    let path = url.pathname
    if (url.hostname === 'web.telegram.org' && /^\/[ak]\/?$/.test(path) && /^#@/.test(url.hash)) {
        path = '/' + url.hash.slice(2)
    } else if (!['t.me', 'telegram.me', 'www.t.me', 'www.telegram.me'].includes(url.hostname) || url.hash) return null
    if ([...url.searchParams.keys()].some(k => k !== 'single' && k !== 't')) return null
    const privatePost = /^\/c\/([1-9]\d*)\/([1-9]\d*)\/?$/.exec(path)
    if (privatePost) {
        const channel = Number(privatePost[1]), post = Number(privatePost[2])
        return validId(channel) && validId(post) ? { channel, post } : null
    }
    const match = /^\/(?:s\/)?([a-z][a-z0-9_]{2,31})(?:\/([1-9]\d*))?\/?$/i.exec(path)
    if (!match || RESERVED.has(match[1].toLowerCase())) return null
    const post = Number(match[2] || 0)
    return Number.isSafeInteger(post) ? { username: match[1], post } : null
}

function channelFields(message, text) {
    const fields = {}
    if (parseChannelLink(message.forwardUrl)) fields.forwardUrl = message.forwardUrl
    if (parseChannelLink(message.replyUrl)) fields.replyUrl = message.replyUrl
    if (!Array.isArray(message.channelLinks)) return fields
    const links = []
    let end = 0
    for (const { offset, length, url } of message.channelLinks.slice(0, 64).filter(Boolean)) {
        if (!Number.isInteger(offset) || offset < end || !validId(length) || offset + length > text.length || !parseChannelLink(url)) continue
        links.push({ offset, length, url })
        end = offset + length
    }
    if (links.length) fields.channelLinks = links
    return fields
}

// Resolve with the originating account. Leave Telegram's own tab where it was.
async function resolveInTab(target) {
    const m = window.rootScope?.managers
    if (!m) return null
    try {
        const chat = target.channel
            ? await m.appChatsManager.getChat(target.channel)
            : await m.appUsersManager.resolveUsername(target.username)
        if (!chat || chat._ === 'channelForbidden' || chat.pFlags?.kicked) return null
        if (chat._ !== 'channel' || !chat.pFlags?.broadcast) return false
        const id = Number(chat.id)
        if (!Number.isSafeInteger(id) || id < 1 || (target.channel && target.channel !== id)) return null
        let mid = target.post
        if (mid && m.appMessagesIdsManager?.generateMessageId) mid = await m.appMessagesIdsManager.generateMessageId(mid, id)
        if (!Number.isSafeInteger(mid) || mid < 0 || (target.post && !mid)) return null
        return { peer: -id, title: String(chat.title || target.username || 'Канал').slice(0, 180), mid }
    } catch { return null }
}

function resolveChannelScript(target) {
    return '(' + resolveInTab.toString() + ')(' + JSON.stringify(target) + ')'
}

module.exports = { parseChannelLink, resolveChannelScript, channelFields }
