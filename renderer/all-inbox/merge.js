'use strict'
// «Все мессенджеры» (3.8): the chat lists read from every tab (renderer/all-inbox/adapters.js) become one list.
const { parseListTime, formatListTime } = require('../../shared/inbox-time')

const MAX_TITLE = 120
const MAX_PREVIEW = 200
const KNOWN_ICONS = new Set(['saved'])
const KINDS = new Set(['user', 'bot', 'saved', 'group', 'channel'])
const OUT_STATES = new Set(['sent', 'read'])
const ACCOUNT_TONES = 4

// MAX draws big counters as «1K» and «12+»: parseInt read them as 1 and 12
function parseUnread(value) {
    const text = String(value == null ? '' : value).replace(/\s+/g, '')
    const m = /^(\d+)([KkКк]?)\+?$/.exec(text)
    if (!m) return Math.max(0, parseInt(text, 10) || 0)
    return Number(m[1]) * (m[2] ? 1000 : 1)
}
// a time label with its clock («23:15»), as opposed to a day («Вчера», «Пн», «5 дек.»)
const CLOCK = /^\d{1,2}:\d{2}$/
// list filters by the kind of chat
const KIND_FILTERS = {
    personal: new Set(['user', 'bot', 'saved']),
    groups: new Set(['group']),
    channels: new Set(['channel'])
}

/**
 * @param {{ messenger: { id: string, name: string, icon?: string }, chats: object[] }[]} sources
 * @param {number} now ms
 * @param {{ unreadOnly?: boolean, query?: string, messengerId?: string, kind?: 'personal'|'groups'|'channels', chatIds?: Set<string> }} [filter]
 * @param {{ refine: (id: string, at: number, exact: boolean) => number }} [times] the clock of chats seen before (time-memory.js)
 */
function mergeInbox(sources, now, filter = {}, times = null) {
    const seen = new Set()
    const list = []
    // two Telegram tabs (work and personal): their chats carry the tab's name so they can be told apart
    const perService = {}
    const accountIndex = {}
    for (const source of sources || []) {
        const m = source && source.messenger
        if (!m || !m.service) continue
        accountIndex[m.id] = perService[m.service] || 0
        perService[m.service] = (perService[m.service] || 0) + 1
    }
    for (const source of sources || []) {
        const m = source && source.messenger
        if (!m || !m.id) continue
        for (const chat of source.chats || []) {
            if (!chat || typeof chat.title !== 'string' || !chat.title.trim()) continue
            const key = String(chat.key || chat.title)
            const id = `${m.id}::${key}`
            if (seen.has(id)) continue
            seen.add(id)
            const unread = parseUnread(chat.unread)
            const exactAt = Number(chat.at) > 0
            let at = exactAt ? Number(chat.at) : parseListTime(chat.time, now)
            if (times) at = times.refine(id, at, exactAt || CLOCK.test(String(chat.time || '').trim()))
            list.push({
                id,
                key,
                messengerId: m.id,
                ...(m.service === 'whatsapp' && typeof chat.receivedId === 'string' && /^[a-zA-Z0-9.:-]{1,128}$/.test(chat.receivedId)
                    ? { receivedId: chat.receivedId } : {}),
                ...(m.service === 'whatsapp' && Array.isArray(chat.aliases) && chat.aliases.length
                    ? { aliases: chat.aliases.slice(0, 2).filter(a => typeof a === 'string' && a.length <= 41) } : {}),
                messengerName: m.name || '',
                messengerIcon: m.icon || '',
                title: chat.title.trim().slice(0, MAX_TITLE),
                preview: String(chat.preview || '').replace(/\s+/g, ' ').trim().slice(0, MAX_PREVIEW),
                // an exact time from the messenger (Telegram's own data) wins over the label read off the page
                timeLabel: exactAt ? formatListTime(Number(chat.at), now) : String(chat.time || '').trim(),
                at,
                unread,
                muted: chat.muted === true,
                avatar: typeof chat.avatar === 'string' ? chat.avatar : '',
                // a chat drawn with an icon of its own instead of an avatar («Избранное»)
                icon: KNOWN_ICONS.has(chat.icon) ? chat.icon : '',
                kind: KINDS.has(chat.kind) ? chat.kind : '',
                pinned: chat.pinned === true,
                online: chat.online === true,
                outState: OUT_STATES.has(chat.outState) ? chat.outState : '',
                members: Math.max(0, parseInt(chat.members, 10) || 0),
                // a message typed and not sent, kept by the messenger (shown as «Черновик:» like in Telegram)
                draft: typeof chat.draft === 'string' ? chat.draft.replace(/\s+/g, ' ').trim().slice(0, MAX_PREVIEW) : '',
                mentions: Math.max(0, parseInt(chat.mentions, 10) || 0),
                // «печатает», «записывает голосовое»… while it lasts
                typing: typeof chat.typing === 'string' ? chat.typing.trim().slice(0, 40) : '',
                accountLabel: m.service && perService[m.service] > 1 ? (m.name || '') : '',
                // the same colour marks the account on its chats and on its button above the list
                accountTone: m.service && perService[m.service] > 1 ? accountIndex[m.id] % ACCOUNT_TONES : -1
            })
        }
    }
    // freshest first. A pin belongs to one messenger: in the list of all of them the pinned chats of every messenger sat
    // above today's messages (owner's PC, 2026-12-07: a chat of last Friday on top). They go first only in the list of
    // one messenger (filterInbox, messengerId), as in that messenger itself.
    list.sort((a, b) => (b.at - a.at) || (Number(b.pinned) - Number(a.pinned)))
    return filterInbox(list, filter)
}

/**
 * The merged list narrowed by a filter, order kept. The panel merges once and filters that (3.8.3 speed check: it
 * merged ~2700 chats twice on every read).
 * @param {object[]} all a list from mergeInbox
 */
function filterInbox(all, filter = {}) {
    const query = String(filter.query || '').trim().toLowerCase()
    const kinds = KIND_FILTERS[filter.kind]
    const out = all
        .filter((c) => !filter.unreadOnly || c.unread > 0)
        .filter((c) => !filter.messengerId || c.messengerId === filter.messengerId)
        .filter((c) => !kinds || kinds.has(c.kind))
        // an own folder (3.8.3, folders.js): only its chats
        .filter((c) => !filter.chatIds || filter.chatIds.has(c.id))
        .filter((c) => !query || c.title.toLowerCase().includes(query) || c.preview.toLowerCase().includes(query))
        .map((c) => {
            const start = query ? c.title.toLowerCase().indexOf(query) : -1
            return start >= 0 ? { ...c, match: { start, length: query.length } } : c
        })
    // one messenger chosen: its pinned chats first, as it shows them itself (the sort keeps the order of the rest)
    if (filter.messengerId) out.sort((a, b) => Number(b.pinned) - Number(a.pinned))
    return out
}

module.exports = { mergeInbox, filterInbox, parseUnread, ACCOUNT_TONES }
