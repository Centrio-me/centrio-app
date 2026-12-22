'use strict'

// These identifiers travel through both the notification centre and the native popup.
const jid = /^[0-9]{1,20}(?:-[0-9]{1,20})?@(?:c\.us|s\.whatsapp\.net|lid|g\.us|newsletter)$/
function noticePeer(value) {
    return typeof value === 'string' && (/^-?[0-9]{1,20}$/.test(value) || jid.test(value)) ? value : ''
}

function whatsappPeer(value) {
    if (typeof value !== 'string' || value.length > 128) return ''
    // In a group the trailing JID is the sender, not the recipient chat.
    const msg = /^(?:true|false)_([^_]+)_[a-zA-Z0-9.:-]+(?:_[a-zA-Z0-9@.:-]+)?$/.exec(value)
    const chat = msg ? msg[1] : value
    return jid.test(chat) ? chat.replace(/@s\.whatsapp\.net$/, '@c.us') : ''
}

// Runs in WhatsApp's page or service worker. Never forward the whole options.data object.
function whatsappNoticeData(data) {
    if (!data || typeof data !== 'object') return {}
    const key = data.messageKey || data.key || data.messageId || data.msgId
    const remote = data.chatId || data.remoteJid || key?.remote || key?.remoteJid
    const id = typeof remote === 'string' ? remote : remote?._serialized ||
        (typeof remote?.user === 'string' && typeof remote.server === 'string' ? remote.user + '@' + remote.server : '')
    const mid = key?._serialized || (typeof data.messageId === 'string' && data.messageId) || key?.id || (typeof key === 'string' ? key : '')
    return {
        peer: typeof id === 'string' && /^[0-9-]{1,41}@[a-z.]{1,16}$/.test(id) ? id : '',
        messageId: typeof mid === 'string' && /^[a-zA-Z0-9_@.:-]{1,128}$/.test(mid) ? mid : ''
    }
}

const waNoticeSource = (raw) => `(/(^|[.])whatsapp[.]com$/i.test(self.location.hostname) ? (${whatsappNoticeData.toString()})(${raw}) : {})`

module.exports = { noticePeer, whatsappPeer, waNoticeSource }
