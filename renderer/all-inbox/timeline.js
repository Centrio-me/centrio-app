'use strict'
// «Все мессенджеры» (3.8): the messages read from a page, cleaned and with day separators where the page gives exact
// times (Telegram); MAX brings its own day «capsules» as service rows.

const DAY_NAMES_RU = ['Сегодня', 'Вчера']
const MONTHS_RU = ['января', 'февраля', 'марта', 'апреля', 'мая', 'июня', 'июля', 'августа', 'сентября', 'октября', 'ноября', 'декабря']
const KINDS = new Set(['text', 'photo', 'video', 'voice', 'sticker', 'file', 'contact', 'poll', 'service'])

const { decodeWave } = require('./media-player')
const { channelFields } = require('./telegram-channel')
const { fromWhatsApp, runsOf, markedFor } = require('./text-format')

const RGB = /^rgb\(\d{1,3}, \d{1,3}, \d{1,3}\)$/
const PICTURE = /^(data:image\/|https:)/
const MAX_ALBUM = 10
const MAX_REACTIONS = 8

const colour = (v) => (typeof v === 'string' && RGB.test(v) ? v : '')
const picture = (v) => (typeof v === 'string' && PICTURE.test(v) ? v : '')
const MAX_WAVE = 128
// a voice message's loudness, 0..31 per point: values (VK) or Telegram's packed bytes
function cleanWave(m, kind) {
    if (kind !== 'voice') return []
    const values = Array.isArray(m.wave) ? m.wave : decodeWave(Array.isArray(m.waveBytes) ? m.waveBytes.slice(0, 200) : null)
    return values.filter((v) => typeof v === 'number' && Number.isFinite(v)).slice(0, MAX_WAVE).map((v) => Math.max(0, Math.min(31, Math.round(v))))
}
const MAX_POLL_OPTIONS = 12
const POLL_TYPES = new Set(['anon', 'public', 'quiz'])
// a poll: the question, its options with votes and shares; the results are shown once you voted or it is closed
function cleanPoll(p) {
    if (!p || typeof p !== 'object') return null
    const cut = (v, n) => String(v || '').replace(/\s+/g, ' ').trim().slice(0, n)
    // each option keeps its place in the messenger's poll: a vote names it by that place
    const options = (Array.isArray(p.options) ? p.options : []).map((o, index) => ({ ...o, index })).filter((o) => o && cut(o.text, 300)).slice(0, MAX_POLL_OPTIONS)
    const question = cut(p.question, 300)
    if (!question && !options.length) return null
    const total = Math.max(0, Math.round(Number(p.total) || 0))
    return {
        question,
        type: POLL_TYPES.has(p.type) ? p.type : 'public',
        multiple: p.multiple === true,
        closed: p.closed === true,
        voted: p.voted === true,
        showResults: p.voted === true || p.closed === true,
        total,
        options: options.map((o) => {
            const votes = Math.max(0, Math.round(Number(o.votes) || 0))
            return { index: o.index, text: cut(o.text, 300), votes, pct: total ? Math.round((votes / total) * 100) : 0, chosen: o.chosen === true, correct: o.correct === true }
        })
    }
}
const share = (v) => Math.min(1, Math.max(0, Number(v) || 0))

function cleanAlbum(album) {
    if (!Array.isArray(album) || album.length < 2) return null
    return album.slice(0, MAX_ALBUM).map((a) => ({
        src: picture(a && a.src), x: share(a && a.x), y: share(a && a.y), w: share(a && a.w), h: share(a && a.h),
        // the page's own key of the picture: a click asks for it in full size
        picture: a && typeof a.picture === 'string' ? a.picture.slice(0, 240) : '',
        ratio: Number(a && a.ratio) > 0 ? Number(a.ratio) : 1,
        // a video among the pictures (3.9.1): its length, and the number of its own message to take it by
        video: !!(a && a.video === true),
        duration: a && a.video === true ? String(a.duration || '').slice(0, 12) : '',
        mid: a && /^-?[0-9]{1,20}$/.test(String(a.mid)) ? String(a.mid)
            : a && a.video === true && !a.videoId ? String(a.mid || '').replace(/[^0-9]/g, '').slice(0, 20) : '',
        // MAX can place several independent videos under a single message id.
        ...(a && a.video === true && /^-?[0-9]{1,20}$/.test(String(a.videoId)) ? { videoId: String(a.videoId) } : {})
    }))
}

// a link preview: the site, the title, a little text, a picture from a safe source, the address only if it is a web one
function cleanWebpage(w) {
    if (!w || typeof w !== 'object' || !(w.title || w.text || w.site)) return null
    const cut = (v, n) => String(v || '').replace(/\s+/g, ' ').trim().slice(0, n)
    const url = typeof w.url === 'string' && /^https?:\/\//i.test(w.url) ? w.url.slice(0, 500) : ''
    return { site: cut(w.site, 60), title: cut(w.title, 140), text: cut(w.text, 280), image: picture(w.image), url }
}

const MAX_REACTION_IMG = 20000
function cleanReactions(list) {
    if (!Array.isArray(list)) return []
    // an emoji (Telegram), or a small picture taken off MAX's canvas — only a PNG data address, never a web address
    const picture = (r) => typeof r.img === 'string' && r.img.length < MAX_REACTION_IMG && /^data:image\/png;base64,/.test(r.img)
    return list.filter((r) => r && ((typeof r.e === 'string' && r.e) || picture(r))).slice(0, MAX_REACTIONS)
        .map((r) => (picture(r) && !r.e
            ? { e: '', img: r.img, n: String(r.n || '').slice(0, 6), mine: r.mine === true }
            : { e: r.e.slice(0, 8), n: String(r.n || '').slice(0, 6), mine: r.mine === true }))
}

function dayLabel(at, now) {
    const d = new Date(at)
    const today = new Date(now)
    const start = (x) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime()
    const diff = Math.round((start(today) - start(d)) / 86400000)
    if (diff === 0) return DAY_NAMES_RU[0]
    if (diff === 1) return DAY_NAMES_RU[1]
    return `${d.getDate()} ${MONTHS_RU[d.getMonth()]}${d.getFullYear() !== today.getFullYear() ? ` ${d.getFullYear()}` : ''}`
}

/**
 * @param {object[]} raw messages from chat-adapters.js CHAT
 * @param {number} now ms
 * @returns {object[]} rows: { type: 'day', label } | { type: 'msg', ...message }
 */
function buildTimeline(raw, now) {
    const rows = []
    let lastDay = ''
    for (const m of raw || []) {
        if (!m || !m.id) continue
        const kind = KINDS.has(m.kind) ? m.kind : 'text'
        if (kind === 'service') {
            const text = String(m.text || '').trim()
            if (!text) continue
            // an event in the chat (someone joined, a gift, a pinned message) is a small note; a date divides the days
            // the lines of a note (a stranger's card) stay lines
            if (m.note === true) { rows.push({ type: 'note', text: text.slice(0, 400), id: String(m.id), topic: m.topic === true }); continue }
            rows.push({ type: 'day', label: text, id: m.id })
            lastDay = text
            continue
        }
        if (m.at) {
            const label = dayLabel(m.at, now)
            if (label !== lastDay) { rows.push({ type: 'day', label, id: `d${label}` }); lastDay = label }
        }
        // a poll's own words are in its card, not in the text (the page glues them together)
        let text = kind === 'poll' ? '' : String(m.text || '').trim()
        // bold, italic, underline, strikethrough (3.8.3): the messenger's own marks, shown as such
        let marked = ''
        if (m.fmt === 'wa' && text) {
            const ours = fromWhatsApp(text)
            if (ours !== text) { marked = ours; text = runsOf(ours).map((r) => r.text).join('') }
        } else marked = markedFor(m.marked, text)
        if (!text && kind === 'text' && !cleanWebpage(m.webpage)) continue
        const poll = kind === 'poll' ? cleanPoll(m.poll) : null
        if (kind === 'poll' && !poll) continue
        // the topic of a group with topics, where it changes (Telegram's separator): a pill after the day's mark
        if (typeof m.topic === 'string' && m.topic) rows.push({ type: 'note', text: m.topic.slice(0, 120), id: `th${m.id}`, topic: true })
        rows.push({
            type: 'msg',
            id: String(m.id),
            at: Number(m.at) || 0,
            out: m.out === true,
            read: m.read === true,
            kind,
            author: String(m.author || ''),
            // the author's emoji status (Telegram): a small picture, as a data address only
            authorBadge: typeof m.authorBadge === 'string' && m.authorBadge.length < 40000 && /^data:image\/(png|jpeg|webp);base64,/.test(m.authorBadge) ? m.authorBadge : '',
            forwarded: String(m.forwarded || ''),
            ...(m.maxForward === true && m.forwarded && /^-?[0-9]{1,20}$/.test(String(m.id)) ? { maxForward: true } : {}),
            ...channelFields(m, text),
            ...(kind === 'video' && /^-?[0-9]{1,20}$/.test(String(m.videoId)) ? { videoId: String(m.videoId) } : {}),
            reply: String(m.reply || ''),
            replyId: typeof m.replyId === 'string' && /^[a-zA-Z0-9_@.:-]{1,160}$/.test(m.replyId) ? m.replyId : '',
            text,
            marked,
            name: String(m.name || '').slice(0, 120),
            // a shared contact: its number, or the messenger's note under the name («Новый контакт»)
            phone: String(m.phone || '').slice(0, 40),
            // only the time: Telegram puts its «muted» icon (a glyph of its icon font) into the same label
            duration: String(m.duration || '').replace(/[^\d:]/g, '').slice(0, 12),
            wave: cleanWave(m, kind),
            poll,
            // Telegram's round video message
            round: kind === 'video' && m.round === true,
            media: picture(m.media),
            mediaW: Math.max(0, Math.round(Number(m.mediaW) || 0)),
            mediaH: Math.max(0, Math.round(Number(m.mediaH) || 0)),
            album: cleanAlbum(m.album),
            // how Telegram draws the person: the colour of their name and the avatar of their group of messages
            authorColor: colour(m.authorColor),
            avatar: picture(m.avatar),
            avatarText: String(m.avatarText || '').slice(0, 2),
            group: String(m.group || '').slice(0, 40),
            replyTitle: String(m.replyTitle || '').slice(0, 80),
            replyColor: colour(m.replyColor),
            reactions: cleanReactions(m.reactions),
            // Telegram writes «0 Б / 25 КБ» while a file is not downloaded: only the file's own size is shown
            size: String(m.size || '').split('/').pop().trim().slice(0, 20),
            webpage: cleanWebpage(m.webpage),
            // the page's own key for this picture: a click asks the page for it in full size
            picture: typeof m.picture === 'string' ? m.picture.slice(0, 240) : '',
            time: String(m.time || '')
        })
    }
    return markGroups(mergePhotoRuns(rows))
}

const ALBUM_GAP_MS = 3 * 60 * 1000

// photos sent one after another by one person, without captions, become one album — the way messengers show them
function canJoin(a, b) {
    const lone = (r) => r && r.type === 'msg' && r.kind === 'photo' && r.media && !r.album && !r.text && !r.reply && !r.forwarded
    if (!lone(a) || !lone(b) || a.out !== b.out || a.author !== b.author || a.group !== b.group) return false
    if (a.at && b.at) return Math.abs(b.at - a.at) <= ALBUM_GAP_MS
    // only «18:41» from the page (MAX): the minutes of the day, within the same gap
    const ma = clockMinutes(a.time)
    const mb = clockMinutes(b.time)
    if (ma >= 0 && mb >= 0) return Math.abs(mb - ma) * 60000 <= ALBUM_GAP_MS
    return a.time === b.time
}

function clockMinutes(time) {
    const m = /^(\d{1,2}):(\d{2})$/.exec(String(time || '').trim())
    return m ? Number(m[1]) * 60 + Number(m[2]) : -1
}

function mergePhotoRuns(rows) {
    const out = []
    for (let i = 0; i < rows.length; i++) {
        let j = i
        while (j + 1 < rows.length && j - i + 1 < MAX_ALBUM && canJoin(rows[j], rows[j + 1])) j++
        if (j === i) { out.push(rows[i]); continue }
        const run = rows.slice(i, j + 1)
        const last = run[run.length - 1]
        out.push({ ...last, id: `${run[0].id}+${run.length}`, media: '', picture: '', album: layoutAlbum(run) })
        i = j
    }
    return out
}

// the grid of an album: 2 side by side, 3 as one big and two under it, 4 as a square, more in rows of 2 and 3
function layoutAlbum(run) {
    const n = run.length
    const cell = (r, x, y, w, h) => ({ src: r.media, picture: r.picture || '', mid: r.id, x, y, w, h, ratio: 1 })
    let items
    let ratio
    if (n === 2) { items = run.map((r, k) => cell(r, k / 2, 0, 0.5, 1)); ratio = 1.6 }
    else if (n === 3) { items = [cell(run[0], 0, 0, 1, 0.62), cell(run[1], 0, 0.62, 0.5, 0.38), cell(run[2], 0.5, 0.62, 0.5, 0.38)]; ratio = 1.1 }
    else if (n === 4) { items = run.map((r, k) => cell(r, (k % 2) / 2, Math.floor(k / 2) / 2, 0.5, 0.5)); ratio = 1 }
    else {
        const sizes = []
        for (let left = n; left > 0;) { const take = left === 4 ? 2 : Math.min(3, left); sizes.push(take); left -= take }
        items = []
        let k = 0
        sizes.forEach((count, row) => {
            for (let c = 0; c < count; c++, k++) items.push(cell(run[k], c / count, row / sizes.length, 1 / count, 1 / sizes.length))
        })
        ratio = 3 / (sizes.length * 1.15)
    }
    return items.map((a) => ({ ...a, ratio }))
}

// Messages in a row from the same person (same side, same author, no day between) make one group, like in messengers:
// the name only on the first one, the bubbles closer together.
// Telegram itself leaves the name off the second and later messages of a group: an incoming message without a name
// continues the group above it.
function markGroups(rows) {
    const who = []
    rows.forEach((r, i) => {
        if (r.type !== 'msg') { who[i] = null; return }
        const prev = rows[i - 1]
        // the messenger's own grouping wins when it gives one
        if (r.group) { who[i] = `group:${r.group}`; return }
        who[i] = !r.out && !r.author && prev && prev.type === 'msg' && !prev.out ? who[i - 1] : `${r.out ? 'out' : 'in'}:${r.author}`
    })
    const same = (i, j) => who[i] != null && who[j] != null && who[i] === who[j]
    return rows.map((r, i) => (r.type !== 'msg' ? r : { ...r, groupStart: !same(i - 1, i), groupEnd: !same(i, i + 1) }))
}

// a short fingerprint of a picture's data: address: its length and evenly spread characters — a placeholder that
// became the photo changes it; hashing every byte of every picture each poll would not pay (texts are compared whole)
const PRINT_POINTS = 48
function print(value) {
    const s = String(value || '')
    if (s.length <= PRINT_POINTS * 2) return s
    let out = `${s.length}:`
    for (let i = 0; i < PRINT_POINTS; i++) out += s[Math.floor((i * (s.length - 1)) / (PRINT_POINTS - 1))]
    return out + s.slice(-16)
}

/** A string that changes whenever anything a bubble shows changes: the conversation is drawn again then. */
function signature(rows) {
    return rows.map((r) => {
        if (r.type === 'day') return `#${r.label}`
        const album = r.album ? r.album.map((a) => [print(a.src), a.mid, a.videoId, a.duration, a.picture].join(':')).join(',') : ''
        const reacts = (r.reactions || []).map((x) => (x.e || (x.img ? 'p' + x.img.length : '')) + x.n + (x.mine ? '*' : '')).join(',')
        return [r.id, r.read ? 1 : 0, r.kind, r.videoId || '', r.text || '', print(r.media), print(r.avatar), album, reacts, r.pending || '',
            r.forwardUrl || '', r.maxForward ? 1 : 0, r.replyUrl || '', r.channelLinks ? JSON.stringify(r.channelLinks) : '',
            r.out ? 1 : 0, r.groupStart ? 1 : 0, r.groupEnd ? 1 : 0, r.time || '', r.replyColor || '', r.authorColor || '',
            r.name || '', r.size || '', r.duration || '', r.author || '', print(r.authorBadge), r.reply || '', r.replyId || '', r.replyTitle || '', r.forwarded || '', r.phone || '', r.marked || '',
            r.webpage ? print(r.webpage.image) + (r.webpage.title || '') : '', (r.wave || []).length, r.poll ? JSON.stringify(r.poll) : ''].join('|')
    }).join(';')
}

module.exports = { buildTimeline, signature, dayLabel }
