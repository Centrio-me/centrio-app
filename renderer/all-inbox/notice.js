'use strict'

const { whatsappPeer } = require('../../shared/notice-peer')

const clean = value => String(value || '').replace(/[\u200b\u200e\u200f\ufeff]/g, '').replace(/\s+/g, ' ').trim()
const one = matches => matches.length === 1 ? matches[0] : null

// The same name can occur in two accounts, or even twice in a single account.
// Prefer the actual peer; a conflicting or absent peer must never resolve by name.
function notifiedChat(chats, service, notice) {
    const account = chats.filter(chat => chat.messengerId === notice.messengerId)
    if (notice.kind === 'count') return null
    if (service === 'telegram' && notice.peer) return one(account.filter(c => c.key === String(notice.peer)))
    if (service === 'whatsapp') {
        const peer = whatsappPeer(notice.peer)
        const fromMessage = whatsappPeer(notice.messageId)
        const matches = (c, id) => {
            const key = whatsappPeer(c.key)
            if (id === key) return true
            const opposite = (key.endsWith('@lid') && id.endsWith('@c.us')) || (key.endsWith('@c.us') && id.endsWith('@lid'))
            return opposite && Array.isArray(c.aliases) && c.aliases.some(a => whatsappPeer(a) === id)
        }
        const ids = [peer, fromMessage].filter(Boolean)
        if (ids.length) return one(account.filter(c => ids.every(id => matches(c, id))))
        const name = value => clean(value).replace(/[\u202a-\u202e\u2066-\u2069]/g, '').trim()
        const title = name(notice.title)
        if (!title) return null
        const phone = /^\+?[0-9][0-9 ()-]*$/.test(title) ? title.replace(/\D/g, '') : ''
        return one(account.filter(c => name(c.title) === title ||
            (phone.length >= 5 && matches(c, phone + '@c.us'))))
    }
    let title = clean(notice.title)
    if (service === 'telegram') title = title.replace(/\s*➜.*$/, '').split(/\s@\s/).pop().trim()
    if (!title) return null
    const exact = account.filter(c => clean(c.title) === title)
    if (exact.length) return one(exact)
    const group = service === 'telegram' && title.match(/^.+\s\(([^()]+)\)$/)
    return group ? one(account.filter(c => clean(c.title) === group[1])) : null
}

// A page notification id (n123) is not a message id. If the site supplied no
// message id, only a unique incoming line may be highlighted.
function notifiedRow(rows, notice) {
    const incoming = rows.filter(r => r.id && !r.out && !r.pending && r.type === 'msg')
    if (notice.messageId) return one(incoming.filter(r => String(r.id) === String(notice.messageId)))
    const text = clean(notice.body)
    if (!text) return null
    return one(incoming.filter(r => clean(r.text) === text || (r.author && clean(r.text) && clean(r.author + ': ' + r.text) === text)))
}

// Stay in this conversation. Duplicate captions and labels like «Фото» are never safe navigation keys.
function quoteRow(rows, reply) {
    const id = reply.replyId
    const end = rows.findIndex(row => row.id === reply.id)
    if (!id || end < 1) return null
    const isTarget = key => key === id || (typeof key === 'string' && whatsappPeer(key) &&
        /^(true|false)_/.test(key) && key.split('_')[2] === id)
    return one(rows.slice(0, end).filter(row => row.type === 'msg' && !row.pending &&
        (isTarget(row.id) || row.album?.some(item => isTarget(item.mid)))))
}

module.exports = { notifiedChat, notifiedRow, quoteRow }
