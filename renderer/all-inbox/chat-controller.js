'use strict'
// «Все мессенджеры» (3.8): keeps our conversation window in step with the chat open in the tab behind it, and sends
// what is typed through that tab with real input (the messenger itself sends it, nothing goes around it).
const { chatAdapterFor, fullPicture, withImageMemo, resolveImages, missingImages } = require('./chat-adapters')
const { canEditNow } = require('./edit-window')
const { toggleReaction, overlayReactions } = require('./quick-reactions')
const { setEmojiSet } = require('./emoji-images')
const { buildTimeline, signature } = require('./timeline')
const { mergeHistory } = require('./history-memory')
const { keepMediaSizes } = require('./media-size-memory')
const { createChatView } = require('./chat-view')
const { sameChat } = require('./same-chat')
const { createPending, withPending } = require('./pending')
const { isAway, isHidden, onAttentionChange } = require('../window-attention')
const { toMessenger, runsOf, entitiesOf } = require('./text-format')
const { openLink } = require('./open-link')
const { parseChannelLink, resolveChannelScript } = require('./telegram-channel')
const { typeLines } = require('./typing')
const { marksForService } = require('../notes-format')

const CHAT_POLL_MS = 1500
// a chat not shown by then is said to have not opened, with the way to the messenger itself
const STUCK_AFTER_MS = 10000
// a tab found on another chat is brought back to the right one this many times, this far apart
const REOPEN_TRIES = 3
const REOPEN_AFTER_MS = 2500
// after «Перезагрузить …» on the card: the time the page is given to come back before the chat is asked for again
const RELOAD_GRACE_MS = 10000
// the open chat is read this seldom while another window is in front; not at all while Centrio is hidden
const AWAY_POLL_MS = 6000
// pictures still coming in a chat read by its id: the next read comes this soon
const PICTURE_HURRY_MS = 1000
const READ_TIMEOUT_MS = 2500
// a chat read by its id may wait for the messenger's server the first time (a big group took 14 s on a live account,
// 2026-12-08; the next reads took 50 ms): it is waited for, and said to have not opened only after that
const DATA_READ_TIMEOUT_MS = 20000
const DATA_STUCK_AFTER_MS = 25000
const DATA_SEND_TIMEOUT_MS = 15000
// files in a chat read by its id: the tab is brought to the chat and given this long to show it
const TAB_BRING_MS = 1200
// a group with topics: how often the list of topics is asked again (new messages move the unread counts)
const TOPICS_EVERY_MS = 25 * 1000
// a new topic or a new name: Telegram answers within seconds
const TOPIC_EDIT_TIMEOUT_MS = 20 * 1000
const OLDER_THROTTLE_MS = 1500
// the «down» button: the page is sent to its newest message at most this many times, this far apart
const BOTTOM_TRIES = 5
const BOTTOM_AGAIN_MS = 900
const NEWEST_EVERY_MS = 3000
// after an edit MAX is looked at this often, this many times, to see that its field left the editing
const EDIT_LOOK_MS = 600
const EDIT_LOOKS = 5
const FOCUS_SETTLE_MS = 120
const TYPE_SETTLE_MS = 80
const AFTER_SEND_MS = 600
const PICTURE_TIMEOUT_MS = 6000
// a WhatsApp photo may first be asked from the phone
const STORE_PICTURE_TIMEOUT_MS = 25000
const HOVER_SETTLE_MS = 250
const POPUP_WAIT_MS = 5000
// the zones of a drag show up within a few frames
const ZONE_TRIES = 6
const ZONE_POLL_MS = 120
const POPUP_POLL_MS = 150
const AFTER_DROP_MS = 900
// a voice message is ready in a moment; a video of tens of megabytes may take a while to come from the messenger
const MEDIA_TIMEOUT_MS = 120000
// how often the messenger is told that the open chat is read, while it is in front of the person
const MARK_READ_EVERY_MS = 2000
const VOTE_TIMEOUT_MS = 8000
// WhatsApp uploads documents itself before it answers
const DOCUMENTS_TIMEOUT_MS = 120000
// the messengers whose message field takes bold, italic, underline and strikethrough from keys (checked live)
const KEYED_FORMATTING = new Set(['telegram', 'max'])
const FORMAT_KEYS = { bold: ['B', ['control']], italic: ['I', ['control']], underline: ['U', ['control']], strike: ['X', ['control', 'shift']] }
const FORMAT_SETTLE_MS = 60
const AFTER_VOTE_MS = 400
const MEDIA_DATA = /^data:(audio|video)\/[\w.+-]+(;[\w=.+-]+)*;base64,/
const FILE_DATA = /^data:[\w.+/-]+(;[\w=.+-]+)*;base64,/


// what a send answers when the files went but the words after them did not
const FILES_SENT = 'files-sent'
const UNSURE = 'unsure'
const wait = (ms) => new Promise((r) => setTimeout(r, ms))
const { runInTab } = require('./tab-read')

// «данные вместо экрана» (4.0): a messenger whose chat adapter has `data` is read and written by the chat's id; the tab
// stays on its own chat. Its per-message scripts (reactions, delete, files…) are run for that chat: the page is told
// the chat for the moment the script starts (each takes it at its first line, chat-adapters.js)
const isData = (cur) => !!(cur && cur.adapter && cur.adapter.data)
function forPeer(cur, code) {
    if (!isData(cur) || typeof code !== 'string' || code.indexOf('__ciPeerOverride') < 0) return code
    // Telegram's chats are numbers, WhatsApp's are their ids («…@c.us»)
    const key = String(cur.chat.key)
    const id = /^-?\d+$/.test(key) ? key : JSON.stringify(key)
    return `(function () { window.__ciPeerOverride = ${id}; try { return ${code}; } finally { window.__ciPeerOverride = 0; } })()`
}

/** A real click inside a tab; a tab with its own zoom takes the point in screen pixels. */
// a right click inside the tab: MAX opens its message menu (edit, reactions) this way
const MENU_SETTLE_MS = 600
function contextAt(view, point) {
    let zoom = 1
    try { zoom = Number(view.getZoomFactor()) || 1 } catch {}
    const x = Math.round(point.x * zoom)
    const y = Math.round(point.y * zoom)
    view.sendInputEvent({ type: 'mouseMove', x, y })
    for (const type of ['mouseDown', 'mouseUp']) view.sendInputEvent({ type, x, y, button: 'right', clickCount: 1 })
}

function clickAt(view, point) {
    let zoom = 1
    try { zoom = Number(view.getZoomFactor()) || 1 } catch {}
    const x = Math.round(point.x * zoom)
    const y = Math.round(point.y * zoom)
    for (const type of ['mouseDown', 'mouseUp']) view.sendInputEvent({ type, x, y, button: 'left', clickCount: 1 })
}

/**
 * @param {{ state: object, webviewOf: (id: string) => any, host: HTMLElement,
 *   ipcRenderer: { send: Function, invoke: Function } }} deps — the IPC shim of renderer.js (the page has no Node)
 */
function createChatController({ state, webviewOf, host, ipcRenderer, onSubtitle = () => {}, onClosed = () => {}, onHidden = () => {},
    onReopen = () => Promise.resolve(false), onOpenTab = () => {}, onRead = () => {}, onNavigate = () => {} }) {
    let current = null // { chat, adapter }
    const trail = []
    let following = null
    let timer = null
    let lastOlder = 0
    let reading = null
    let openingTimer = null
    // what was just sent shows at once with a clock (pending.js); the rows of the last read are kept to redraw with it
    const pending = createPending()
    let lastRows = []
    // reactions shown the moment they are pressed, until the messenger's data says the same (quick-reactions.js)
    const pressed = new Map()
    // Double clicks share only the in-flight transfer, never the media bytes
    // from another chat, topic, login or guest instance.
    const transfers = new Map()
    function fetchMedia(w, key, script, timeout) {
        const cur = current
        const previous = transfers.get(key)
        if (previous?.cur === cur && previous.w === w) return previous.promise
        const job = { cur, w }
        job.promise = runInTab(w, forPeer(cur, script), timeout)
            .then(result => owns(w, cur) ? result : null)
            .finally(() => { if (transfers.get(key) === job) transfers.delete(key) })
        transfers.set(key, job)
        return job.promise
    }
    function redraw(unreadAtOpen) {
        const rows = overlayReactions(withPending(lastRows, pending, Date.now()), pressed)
        view.update(rows, signature(rows), unreadAtOpen)
    }

    const view = createChatView({
        host,
        onSend: send,
        // closed by the person: a chat still on its way to open must not come back (all-inbox.js openChat)
        onOpenInTab: () => { const chat = current && current.chat; close('tab'); onClosed(); if (chat) onOpenTab(chat) },
        onClose: () => { close(); onClosed() },
        onBack: goBack,
        // «Перезагрузить WhatsApp» on «Чат пока не открылся»: the tab starts again, and the chat is opened in it once it is back
        onReloadTab: () => {
            const w = tab()
            const cur = current
            if (!w || !cur) return
            try { w.reload() } catch {}
            // the page needs a while to come back: the chat is asked for again only after it, and «не открылся» waits too
            const openedAt = Date.now() + RELOAD_GRACE_MS
            current = { ...cur, openedAt, reopenedAt: openedAt, reopens: 0, confirmed: false, match: false,
                readTarget: null, markTarget: null, images: new Map(), topicsAsked: false, hurrying: false }
            view.setMismatch(true, '')
            view.setOpening()
        },
        onDismissPending: (id) => { pending.drop(id); redraw() },
        onOlder: older,
        onNewest: jumpToNewest,
        onReachEnd: () => {
            if (current?.readTarget) markRead(tab())
        },
        canReply: () => !!current && (typeof current.adapter.REPLY === 'function' ||
            (current.adapter.data?.repliesById === true && current.canWrite === true)),
        // edit an own message and react (3.8.3)
        onEdit: (m, text) => edit(m, text),
        canEdit: (m, dayLabel) => !!(current && (typeof current.adapter.EDIT === 'function' || current.adapter.contextEdit)
            && canEditNow(m, dayLabel, current.adapter.EDIT_WINDOW_MS || 0)),
        onReact: (m, emoji) => react(m, emoji),
        reactionsFor: () => (current ? reactions : []),
        // delete an own message (3.8.3); it leaves our window when the messenger has removed it
        onDelete: (m, forAll) => removeMessage(m, forAll),
        canDelete: (m) => !!(m && m.out && current && (typeof current.adapter.DELETE === 'function' || current.adapter.DELETE_CONFIRM)),
        onLink: followLink,
        onPickFiles: () => ipcRenderer.invoke('all-inbox:pick-files').catch(() => []),
        onDescribeFiles: (paths) => ipcRenderer.invoke('all-inbox:describe-files', paths).catch(() => []),
        onPasteImage: () => ipcRenderer.invoke('all-inbox:paste-image').catch(() => null),
        canPlay: () => !!(current && typeof current.adapter.MEDIA === 'function'),
        canVote: () => !!(current && typeof current.adapter.VOTE === 'function'),
        // a vote in a poll goes through the messenger's own vote; the poll is read again right after
        onVote: async (m, indexes) => {
            const w = tab()
            if (!w || !current || typeof current.adapter.VOTE !== 'function') return false
            const ok = (await run(w, current.adapter.VOTE(String(m.id).split('+')[0], indexes), VOTE_TIMEOUT_MS)) === true
            setTimeout(poll, AFTER_VOTE_MS)
            setTimeout(poll, AFTER_VOTE_MS * 4)
            return ok
        },
        // the sound or video of a message, taken from the tab by the messenger's own downloader
        onMedia: async (id, videoId) => {
            const w = tab()
            if (!w || !current || typeof current.adapter.MEDIA !== 'function') return null
            const got = await fetchMedia(w, JSON.stringify(['media', id, videoId]),
                current.adapter.MEDIA(String(id).split('+')[0], videoId), MEDIA_TIMEOUT_MS)
            // a file the messenger no longer has: told as it is (the window says so), not as a failure to open in the tab
            if (got && got.gone) return { gone: String(got.gone) }
            // only a sound or a video, in the type the data itself declares
            return got && typeof got.data === 'string' && MEDIA_DATA.test(got.data) ? { data: got.data, mime: got.data.slice(5, got.data.indexOf(';')) } : null
        },
        // Scope delayed transcripts to the same conversation, topic and login as the audio.
        canTranscribe: () => !!(current && typeof current.adapter.TRANSCRIBE === 'function'),
        onTranscribe: async (id) => {
            const w = tab()
            if (!w || !current || typeof current.adapter.TRANSCRIBE !== 'function') return null
            const mid = String(id).split('+')[0]
            const text = await fetchMedia(w, JSON.stringify(['transcript', mid]), current.adapter.TRANSCRIBE(mid), 45000)
            return typeof text === 'string' && text.trim() ? text.trim() : null
        },
        // a group with topics (Telegram): a topic is opened in the tab by its id, and the chips follow what the tab shows
        onTopic: async (id) => {
            const w = tab()
            if (w && isData(current) && typeof current.adapter.data.TOPICS === 'function') { showThread(current, id); return }
            if (!w || !current || typeof current.adapter.OPEN_TOPIC !== 'function') return
            const ok = await run(w, current.adapter.OPEN_TOPIC(id))
            if (ok === true) { current.topicAt = 0; poll() }
        },
        // a new topic or a new name for one (Telegram): asked of Telegram's own API in the tab; a new topic is opened
        // at once. Resolves { ok, error } for the view to say what happened
        canTopicEdit: () => !!(current && typeof current.adapter.TOPIC_EDIT === 'function' && current.topicRights !== false),
        onTopicEdit: async (op, id, title) => {
            const w = tab()
            const cur = current
            if (!w || !cur || typeof cur.adapter.TOPIC_EDIT !== 'function') return { ok: false, error: 'nochat' }
            const got = await run(w, cur.adapter.TOPIC_EDIT(op, id, title), TOPIC_EDIT_TIMEOUT_MS)
            const res = got && typeof got === 'object' ? got : { ok: false, error: 'failed' }
            if (res.ok && current === cur) {
                cur.topicAt = 0
                if (op === 'create' && res.id) {
                    if (isData(cur) && typeof cur.adapter.data.TOPICS === 'function') { showThread(cur, res.id); return res }
                    await run(w, cur.adapter.OPEN_TOPIC(String(res.id)))
                }
                // Telegram draws the new topic in its list a moment later: the list is asked again then
                setTimeout(() => { if (current === cur) { cur.topicAt = 0; poll() } }, 1500)
                poll()
            }
            return res
        },
        // the card of the open channel or group (Telegram): what it is, its people, its description, its link
        canInfo: () => !!(current && typeof current.adapter.INFO === 'string'),
        onInfo: async () => {
            const w = tab()
            if (!w || !current || typeof current.adapter.INFO !== 'string') return null
            return runInTab(w, forPeer(current, current.adapter.INFO), READ_TIMEOUT_MS * 2)
        },
        // a document of a message, taken from the tab by the messenger's own downloader (Telegram); other messengers
        // have no way yet and the card opens the tab as before
        canFile: () => !!(current && typeof current.adapter.FILE === 'function'),
        onFile: async (id, m) => {
            const w = tab()
            if (!w || !current || typeof current.adapter.FILE !== 'function') return null
            const got = await runInTab(w, forPeer(current, current.adapter.FILE(String(id).split('+')[0])), MEDIA_TIMEOUT_MS)
            if (got && typeof got.data === 'string' && FILE_DATA.test(got.data)) return { data: got.data, name: String(got.name || '') }
            // one's own file sent from here: MAX gives nothing back for it until its page is loaded again (3.15.1, Oleg:
            // «свой отправленный PDF: "скачиваю" и ничего») — it is opened from this computer, where it was sent from
            if (m && m.out && m.name) {
                const own = await ipcRenderer.invoke('all-inbox:sent-file', String(m.name)).catch(() => null)
                if (own && typeof own.data === 'string' && FILE_DATA.test(own.data)) return { data: own.data, name: String(own.name || m.name) }
            }
            return null
        },
        onPicture: async (key) => {
            const w = tab()
            if (!w) return ''
            // WhatsApp: the photo from its own store (asked from the phone if the server no longer has it)
            const fromStore = typeof current.adapter.FULL_PICTURE === 'function' && String(key).startsWith('wa:')
            const fromData = isData(current) && typeof current.adapter.data.FULL_PICTURE === 'function' && String(key).startsWith('tgd:')
            const code = fromData ? current.adapter.data.FULL_PICTURE(key) : fromStore ? current.adapter.FULL_PICTURE(String(key).slice(3)) : fullPicture(key)
            const data = await fetchMedia(w, 'picture:' + key, code, fromStore ? STORE_PICTURE_TIMEOUT_MS : PICTURE_TIMEOUT_MS)
            return typeof data === 'string' && data.startsWith('data:image/') ? data : ''
        }
    })

    // back to the window: the chat is read at once
    onAttentionChange(() => { if (current && !isAway()) poll(true) })

    const newSession = () => `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`

    // a messenger chosen by the person (sidebar, split pane) while our window is open: the window steps aside; our own
    // switch to the chat's messenger is not that (renderer.js switchTab sends centrio-switch-request first)
    document.addEventListener('centrio-switch-request', (e) => {
        // Studio temporarily clears splitMode to switch the layout's primary webview.
        // The inbox stays mounted across that switch. Its own unmount handles removal.
        if (host.classList?.contains('split-has-inbox')) return
        const id = e && e.detail && e.detail.id
        if (current && id && (current.independent || id !== current.chat.messengerId)) close()
    })

    function tab() {
        return current ? webviewOf(current.chat.messengerId) : null
    }

    // Keep the source visible while Telegram resolves the address. A late
    // response must never replace a newly selected conversation or account.
    async function followLink(url, forwardedId = '') {
        const cur = current
        if (!cur) return
        const messenger = state.activeMessengers.find(m => m.id === cur.chat.messengerId)
        const external = () => openLink({ url, messenger, ipcRenderer })
        const target = cur.service === 'telegram' && isData(cur) && parseChannelLink(url)
        const w = tab()
        following = null
        view.locating(false)
        const fromMax = !url && forwardedId && cur.service === 'max' && isData(cur)
        if (!target && !fromMax) return url ? external() : undefined
        if (!w || !messenger) return view.flash('Откройте мессенджер и повторите переход')
        const operation = following = {}
        const valid = () => following === operation && owns(w, cur) &&
            state.activeMessengers.some(m => m.id === messenger.id) && state.loginStates?.[messenger.id] !== 'out'
        view.locating(true)
        try {
            const resolve = fromMax ? cur.adapter.data.SOURCE(cur.chat.key, forwardedId) : resolveChannelScript(target)
            const info = await runInTab(w, resolve, DATA_READ_TIMEOUT_MS)
            if (!valid()) return
            if (info === false && !fromMax) return external()
            const correct = fromMax
                ? /^-?[0-9]{1,15}$/.test(info?.peer) && /^-?[0-9]{1,20}$/.test(info?.mid)
                : Number.isSafeInteger(info?.peer) && info.peer < 0 && Number.isSafeInteger(info.mid) && info.mid >= 0 && (!target.post || !!info.mid)
            if (!correct || typeof info.title !== 'string') return view.flash('Канал недоступен для этого аккаунта')
            const anchor = fromMax ? (Number.isSafeInteger(info.time) && info.time > 0 ? info.time : 0) : info.mid
            const key = String(info.peer)
            const chat = { key, id: messenger.id + '::' + key, title: info.title, kind: 'channel',
                messengerId: messenger.id, messengerName: cur.chat.messengerName, messengerIcon: cur.chat.messengerIcon }
            const script = withImageMemo(cur.adapter.data.HISTORY(key, 0, anchor), newSession())
            const data = await runInTab(w, script, DATA_READ_TIMEOUT_MS)
            if (!valid()) return
            if (!Array.isArray(data?.messages) || !data.messages.length ||
                data.messages.some(m => !m || m.id == null || m.id === '')) return view.flash('Не удалось загрузить канал')
            if (info.mid && !data.messages.some(m => m.id === String(info.mid) || m.album?.some(item => item.mid === String(info.mid)))) {
                return view.flash('Публикация удалена или недоступна')
            }
            trail.push({ chat: cur.chat, thread: cur.thread, anchor: cur.anchor, position: view.capturePosition(),
                history: cur.history, canWrite: cur.canWrite, topics: cur.topics, subtitle: cur.subtitle })
            if (trail.length > 8) trail.shift()
            switchChannel({ chat, anchor, post: info.mid, script }, data)
        } finally {
            if (following === operation) { following = null; view.locating(false) }
        }
    }

    function goBack() {
        if (following) {
            following = null
            view.locating(false)
            return true
        }
        if (!current || !trail.length) return false
        switchChannel(trail.pop())
        return true
    }

    function switchChannel(entry, snapshot) {
        const { chat, thread = 0, anchor = 0, position } = entry
        const { adapter, service } = current
        following = null
        reading = null
        clearTimeout(openingTimer)
        lastOlder = 0
        pending.clear()
        pressed.clear()
        transfers.clear()
        const cur = current = {
            chat, thread, anchor, adapter, service, independent: true, confirmed: true, openedAt: Date.now(),
            returnMid: service === 'telegram' ? Number(position?.mark?.id?.replace(/^s/, '')) || 0 : 0,
            images: new Map(), topics: entry.topics, history: entry.history, canWrite: entry.canWrite,
            script: entry.script || withImageMemo(adapter.data.HISTORY(chat.key, thread, anchor), newSession())
        }
        onNavigate(chat)
        view.show({ ...chat, unread: 0, notice: null }, service, thread, trail.at(-1)?.chat.title, position)
        view.setMismatch(false, '')
        if (snapshot) {
            presentData(tab(), cur, snapshot)
            if (entry.post) view.revealPost(String(entry.post))
        } else {
            // Draw the saved rows immediately. The next live read can then
            // insert new messages without losing the previous visual anchor.
            if (cur.topics) view.setTopics(cur.topics, topicTitle(cur))
            view.setCanWrite(!!cur.canWrite)
            view.setSubtitle(entry.subtitle)
            lastRows = buildTimeline(cur.history || [], Date.now())
            redraw()
            view.restorePosition(position)
            poll(true)
        }
    }

    let lastPollAt = 0
    // Async work belongs to one open conversation, topic and webview instance.
    const owns = (w, cur) => !!cur && current === cur && !!w && tab() === w
    async function poll(hurry) {
        if (!current || isHidden()) return
        if (current.confirmed && hurry !== true && isAway() && Date.now() - lastPollAt < AWAY_POLL_MS) return
        lastPollAt = Date.now()
        // the person switched to a messenger themselves: our window steps aside. In a split the messenger is kept under
        // our window without being the active tab (all-inbox.js hostTab) — there a click on a messenger says it instead
        if (!current.independent && !state.splitMode && state.activeTabId !== current.chat.messengerId) { close(); return }
        const w = tab()
        if (!w) return
        const cur = current
        if (reading?.cur === cur && reading.w === w) {
            if (hurry === true) reading.again = true
            return
        }
        const job = { cur, w, again: false }
        reading = job
        try {
            if (isData(cur)) { await pollData(w, cur, job); return }
            const data = await runInTab(w, cur.script, READ_TIMEOUT_MS)
            // the person opened another chat while this was read: its answer belongs to the old one
            if (reading !== job || !owns(w, cur)) return
            if (!cur.confirmed && Date.now() - cur.openedAt > STUCK_AFTER_MS) view.setStuck()
            if (!data || !Array.isArray(data.messages)) return
            // only the chat the person chose is shown and written to
            current.match = sameChat(current.chat.title, data.title)
            cur.misses = current.match ? 0 : (cur.misses || 0) + 1
            // a chat already shown is not wiped by one read with an empty or flickering title (the conversation turned into
            // the opening mark and the place in the history was lost, 3.8.3 check): two misses in a row say it really moved
            if (!current.match && cur.confirmed && cur.misses < 2) return
            // the tab is on another chat: the right one is opened again (up to three times), instead of telling the person
            // «another chat is open» (owner 2026-11-13: «ты всегда должен открывать правильный чат в скрытом окне»)
            if (!current.match && (cur.confirmed || Date.now() - cur.openedAt > REOPEN_AFTER_MS) && (cur.reopens || 0) < REOPEN_TRIES) {
                if (Date.now() - (cur.reopenedAt || 0) > REOPEN_AFTER_MS) {
                    cur.reopens = (cur.reopens || 0) + 1
                    cur.reopenedAt = Date.now()
                    cur.misses = 0
                    await Promise.resolve(onReopen(cur.chat, cur.reopens)).catch(() => {})
                }
                // meanwhile the conversation already shown stays (sending is checked against the tab anyway)
                return
            }
            // until the chat is first seen, the tab is still on its way to it: the opening mark, not «another chat is open»
            view.setMismatch(!current.match, cur.confirmed ? data.title : '')
            if (!current.match) return
            if (!current.confirmed) { current.confirmed = true; if (typeof current.onConfirmed === 'function') current.onConfirmed() }
            cur.reopens = 0
            // a picture whose answer was lost: a new session, so the next read brings every picture again
            if (missingImages(data.messages, cur.images)) cur.script = withImageMemo(cur.adapter.CHAT, newSession())
            // the page keeps only a window of the history: what was read before and lies outside it stays (history-memory.js)
            // a photo keeps the largest box it has had: the feed does not jump when the page measures it again (media-size-memory.js)
            cur.history = mergeHistory(cur.history || [], keepMediaSizes(cur.history || [], data.messages), { atEnd: data.atEnd === true })
            lastRows = buildTimeline(resolveImages(cur.history, current.images), Date.now())
            redraw()
            // a group with topics: the list of topics is asked now and then, and the chips show which one is open
            if (data.forum && typeof cur.adapter.TOPICS === 'string') {
                if (Date.now() - (cur.topicAt || 0) > TOPICS_EVERY_MS && !cur.topicsAsked) {
                    cur.topicsAsked = true
                    cur.topicAt = Date.now()
                    run(w, cur.adapter.TOPICS, READ_TIMEOUT_MS * 3).then((list) => { cur.topicsAsked = false; if (current === cur && Array.isArray(list)) { cur.topics = list; view.setTopics(list, cur.topicNow || '') } })
                }
                // may the person make and rename topics here: asked once for the chat (null: cannot be told, the buttons stay)
                if (cur.topicRights === undefined && typeof cur.adapter.TOPIC_RIGHTS === 'string') {
                    cur.topicRights = null
                    run(w, cur.adapter.TOPIC_RIGHTS, READ_TIMEOUT_MS).then((yes) => { if (current === cur) { cur.topicRights = yes === false ? false : yes === true ? true : null; if (cur.topics) view.setTopics(cur.topics, cur.topicNow || '', true) } })
                }
                cur.topicNow = data.topic || ''
                if (cur.topics) view.setTopics(cur.topics, cur.topicNow)
            }
            view.setCanWrite(data.canWrite !== false)
            markRead(w)
            toNewest(w)
            // inside a topic the header says which one («В <группа>» is the group's name, already in the title)
            const sub = [data.topic ? `Тема: ${data.topic}` : data.subtitle, current.chat.messengerName].filter(Boolean).join(' · ')
            view.setSubtitle(sub)
            onSubtitle(current.chat, data.subtitle)
        } finally {
            if (reading === job) {
                reading = null
                if (job.again && owns(w, cur)) poll(true)
            }
        }
    }

    // The chat read by its id (4.0): what the messenger's data holds is the whole truth — no title to check, no tab to bring
    // back, no window of the page to remember around
    async function pollData(w, cur, job) {
        const data = await runInTab(w, cur.script, DATA_READ_TIMEOUT_MS)
        if (reading !== job || !owns(w, cur)) return
        // a chat the messenger's data does not know (MAX knows its chats by id, Centrio's list by name): read from the tab
        // as before — the tab is brought to it and read there
        if (data && data.fallback === true && cur.adapter.legacy && !cur.confirmed) {
            cur.adapter = cur.adapter.legacy
            cur.script = withImageMemo(cur.adapter.CHAT, newSession())
            cur.openedAt = Date.now()
            // Hold the read lock while locating a virtual row. Another search would scroll it away.
            await Promise.resolve(onReopen(cur.chat, 1)).catch(() => {})
            cur.reopenedAt = Date.now()
            return
        }
        if (!data || data.none || !Array.isArray(data.messages) || data.messages.some(m => !m || m.id == null || m.id === '')) {
            if (!cur.confirmed && Date.now() - cur.openedAt > DATA_STUCK_AFTER_MS) view.setStuck()
            return
        }
        // A store being repopulated may briefly say “empty”. Wait for a second
        // complete snapshot before clearing a conversation that had messages.
        if (!data.messages.length && cur.history?.length) {
            cur.readTarget = null
            if (Date.now() < cur.recoverUntil || data.picturesLoading || data.atEnd === false || data.atStart === false) return
            if (!cur.emptySeen) { cur.emptySeen = true; return }
        }
        // A busy source may have moved past an entire page while a post was
        // open. Ask once for the saved range before replacing the cached rows.
        if (cur.returnMid) {
            const mid = cur.returnMid
            cur.returnMid = 0
            if (!cur.anchor && !data.atStart && data.messages.length &&
                data.messages.every(m => Number(String(m.id).replace(/^s/, '')) > mid)) {
                cur.anchor = mid
                cur.script = withImageMemo(cur.adapter.data.HISTORY(cur.chat.key, cur.thread, mid), newSession())
                job.again = true
                return
            }
        }
        cur.emptySeen = false
        cur.recoverUntil = 0
        if (!cur.confirmed) { cur.confirmed = true; view.setMismatch(false, ''); if (typeof cur.onConfirmed === 'function') cur.onConfirmed() }
        presentData(w, cur, data)
    }

    function presentData(w, cur, data) {
        // a picture whose answer was lost: a new session, so the next read brings every picture again
        if (missingImages(data.messages, cur.images)) cur.script = withImageMemo(cur.adapter.data.HISTORY(cur.chat.key, cur.thread, cur.anchor), newSession())
        cur.history = keepMediaSizes(cur.history || [], resolveImages(data.messages, cur.images))
        cur.atStart = data.atStart === true
        view.setAnchored?.(!!cur.anchor)
        cur.canWrite = data.canWrite !== false
        lastRows = buildTimeline(cur.history, Date.now())
        // A quick reopen may still have the list's previous badge. Consult the current
        // history before the first layout so it never scrolls to the old boundary.
        if (data.messages.length && data.atEnd === true &&
            (data.readConfirmed === true || (cur.service === 'whatsapp' && data.readTarget === null))) view.confirmRead()
        // Measure the unread position with the composer already taking its space.
        view.setCanWrite(cur.canWrite)
        redraw(cur.service === 'whatsapp' && data.atEnd === true ? data.unreadCount : undefined)
        // A scroll may reach the end before the next poll. Keep the identity of
        // what was actually rendered, never a placeholder while history loads.
        cur.readTarget = data.messages.length && data.atEnd !== false ? data.readTarget : null
        markRead(w)
        // pictures on their way: read again shortly, also while our window is not in front (it waited 6 s then, and the
        // photos looked stuck at «Фото загружается…»)
        if (data.picturesLoading === true && !cur.hurrying) {
            cur.hurrying = true
            setTimeout(() => { cur.hurrying = false; if (current === cur) poll(true) }, PICTURE_HURRY_MS)
        }
        // a group with topics (Telegram): its topics are read from Telegram's own list by the group's id, and a chip shows
        // one topic here without touching the tab (before, the tab was moved to the topic and nothing here changed)
        if (data.forum && typeof cur.adapter.data.TOPICS === 'function') dataTopics(w, cur)
        const topic = data.forum ? topicTitle(cur) : ''
        const sub = [topic ? `Тема: ${topic}` : data.subtitle, cur.chat.messengerName].filter(Boolean).join(' · ')
        cur.subtitle = sub
        view.setSubtitle(sub)
        onSubtitle(cur.chat, data.subtitle)
    }

    // the name of the topic shown (data mode), '' for the whole group
    function topicTitle(cur) {
        if (!cur.thread) return ''
        const t = (cur.topics || []).find((x) => String(x.id) === String(cur.thread))
        return t ? t.title : ''
    }

    function dataTopics(w, cur) {
        if (Date.now() - (cur.topicAt || 0) > TOPICS_EVERY_MS && !cur.topicsAsked) {
            cur.topicsAsked = true
            cur.topicAt = Date.now()
            runInTab(w, cur.adapter.data.TOPICS(cur.chat.key), READ_TIMEOUT_MS * 3).then((list) => {
                cur.topicsAsked = false
                if (current === cur && Array.isArray(list)) { cur.topics = list; view.setTopics(list, topicTitle(cur)) }
            })
        }
        // may the person make and rename topics here: asked once for the chat (null: cannot be told, the buttons stay)
        if (cur.topicRights === undefined && typeof cur.adapter.TOPIC_RIGHTS === 'string') {
            cur.topicRights = null
            run(w, cur.adapter.TOPIC_RIGHTS, READ_TIMEOUT_MS).then((yes) => { if (current === cur) { cur.topicRights = yes === false ? false : yes === true ? true : null; if (cur.topics) view.setTopics(cur.topics, topicTitle(cur), true) } })
        }
        if (cur.topics) view.setTopics(cur.topics, topicTitle(cur))
    }

    // one topic (or, with no id, the whole group) is shown here, read by its id — the tab stays where it is
    function showThread(cur, id) {
        const thread = Number(id) || 0
        if (current !== cur || thread === cur.thread) return
        // A topic has its own read in flight. Its predecessor can finish after the new topic.
        current = {
            chat: cur.chat, adapter: cur.adapter, service: cur.service, independent: cur.independent, thread, openedAt: Date.now(),
            topics: cur.topics, topicRights: cur.topicRights, images: new Map(),
            script: withImageMemo(cur.adapter.data.HISTORY(cur.chat.key, thread), newSession())
        }
        pending.clear()
        pressed.clear()
        lastRows = []
        view.show({ ...cur.chat, notice: null, unread: 0 }, cur.service, thread)
        view.setMismatch(true, '')
        if (current.topics) view.setTopics(current.topics, topicTitle(current))
        poll()
    }

    // The messenger behind our window does not see the person (the keyboard is in Centrio, the page counts as «away»),
    // so it would leave what was read unread: while the newest messages are really in front of the person, the
    // messenger is told itself (Telegram's and VK's own «read» — the same the page sends when it is looked at)
    // earlier messages loaded above make the page drop its newest: while the person is at the newest ones in our window,
    // the tab is brought back to its own, or what arrives after would never be read
    // the «down» button: the page behind goes to its newest messages and the next reads bring them
    // a page that says it has not reached the newest message yet ('more') is sent down again, a few times
    function jumpToNewest(tries = 0) {
        const w = tab()
        if (w && current?.anchor) {
            const cur = current
            current = { ...cur, anchor: 0, returnMid: 0, readTarget: null, script: withImageMemo(cur.adapter.data.HISTORY(cur.chat.key, cur.thread), newSession()) }
            poll(true)
            return
        }
        if (!w || !current || isData(current) || typeof current.adapter.BOTTOM !== 'string') return
        const mine = current
        current.wentUp = false
        lastNewest = Date.now()
        w.executeJavaScript(current.adapter.BOTTOM).then((said) => {
            if (said === 'more' && tries + 1 < BOTTOM_TRIES && current === mine) setTimeout(() => { if (current === mine) jumpToNewest(tries + 1) }, BOTTOM_AGAIN_MS)
        }).catch(() => {})
        setTimeout(poll, 350)
        setTimeout(poll, 1200)
    }

    let lastNewest = 0
    function toNewest(w) {
        // never at the opening of a chat: MAX takes a tab scrolled to its end as read, and the unread messages of a channel
        // were all read away before the person saw them (Oleg, 3.9.1-beta.1)
        if (!current || !current.wentUp || typeof current.adapter.BOTTOM !== 'string' || !view.isAtBottom()) return
        if (Date.now() - lastNewest < NEWEST_EVERY_MS) return
        lastNewest = Date.now()
        current.wentUp = false
        w.executeJavaScript(current.adapter.BOTTOM).catch(() => {})
    }

    function markRead(w) {
        // Electron can keep keyboard focus in the guest behind the conversation.
        // Native window attention still tells us when Centrio is in front.
        if (!w || !current || isAway() || !view.isReading()) return
        const tracked = isData(current) && ['whatsapp', 'max', 'telegram'].includes(current.service)
        if (tracked ? !current.readTarget : !document.hasFocus()) return
        if (current.marking?.view === w && current.marking.target === current.readTarget) return
        if (current.markTarget === current.readTarget && Date.now() - (current.lastMarked || 0) < MARK_READ_EVERY_MS) return
        const code = isData(current) ? current.adapter.data.READ(current.chat.key, current.thread, current.readTarget) : current.adapter.READ
        if (typeof code !== 'string') return
        current.lastMarked = Date.now()
        current.markTarget = current.readTarget
        const cur = current, target = cur.readTarget, id = cur.chat.messengerId
        const receipt = cur.marking = { view: w, target }
        runInTab(w, code, DATA_READ_TIMEOUT_MS).then(ok => {
            if (!tracked || ok !== true || webviewOf(id) !== w) return
            if (current === cur && cur.readTarget === target) view.confirmRead()
            onRead(id)
        }).catch(() => {}).finally(() => { if (cur.marking === receipt) cur.marking = null })
    }

    const run = (w, code, ms = READ_TIMEOUT_MS) => runInTab(w, forPeer(current, code), ms)

    function pressEnter(w) {
        w.sendInputEvent({ type: 'keyDown', keyCode: 'Return' })
        w.sendInputEvent({ type: 'char', keyCode: '\r' })
        w.sendInputEvent({ type: 'keyUp', keyCode: 'Return' })
    }

    // what is typed in our window is exactly what goes: a draft left in the tab's field (Telegram also moves it into
    // the caption of files) is replaced, not glued to the front
    function selectAll(w) {
        w.sendInputEvent({ type: 'keyDown', keyCode: 'A', modifiers: ['control'] })
        w.sendInputEvent({ type: 'keyUp', keyCode: 'A', modifiers: ['control'] })
    }

    // words into the field: Telegram takes a whole text at once; the others get their lines one by one (typing.js)
    async function typeBlock(w, text) {
        const cur = current
        if (!owns(w, cur)) return
        if (cur.service === 'telegram') w.insertText(text)
        else await typeLines(w, text, wait, () => owns(w, cur))
    }

    async function typeAt(w, point, text) {
        const cur = current
        if (!owns(w, cur)) return false
        clickAt(w, point)
        await wait(FOCUS_SETTLE_MS)
        if (!owns(w, cur)) return false
        selectAll(w)
        await wait(TYPE_SETTLE_MS)
        if (!owns(w, cur)) return false
        const runs = KEYED_FORMATTING.has(cur.service) && text ? runsOf(text) : null
        if (runs && runs.some((r) => r.marks.length)) return typeRuns(w, runs)
        try {
            if (text) await typeBlock(w, text)
            else { w.sendInputEvent({ type: 'keyDown', keyCode: 'Backspace' }); w.sendInputEvent({ type: 'keyUp', keyCode: 'Backspace' }) }
        } catch { return false }
        await wait(TYPE_SETTLE_MS)
        return owns(w, cur)
    }

    // the field's text selected and the words pasted in its place; true when the field took them
    async function pasteAt(w, point, script) {
        const cur = current
        if (!owns(w, cur)) return false
        clickAt(w, point)
        await wait(FOCUS_SETTLE_MS)
        if (!owns(w, cur)) return false
        selectAll(w)
        await wait(TYPE_SETTLE_MS)
        if (!owns(w, cur)) return false
        const took = (await run(w, script)) === true
        if (took) await wait(TYPE_SETTLE_MS)
        return took && owns(w, cur)
    }

    // Telegram and MAX: bold, italic, underline and strikethrough typed with the messenger's own keys, run by run — the
    // mark is turned on before its words and off after them (both fields keep it for what is typed next)
    async function typeRuns(w, runs) {
        const cur = current
        try {
            w.sendInputEvent({ type: 'keyDown', keyCode: 'Backspace' }); w.sendInputEvent({ type: 'keyUp', keyCode: 'Backspace' })
            await wait(TYPE_SETTLE_MS)
            const on = new Set()
            const press = (name) => { const [code, mods] = FORMAT_KEYS[name]; w.sendInputEvent({ type: 'keyDown', keyCode: code, modifiers: mods }); w.sendInputEvent({ type: 'keyUp', keyCode: code, modifiers: mods }) }
            // Telegram's field has no key for strikethrough: it turns «~~words~~» typed by hand into it (checked live)
            const strikeByHand = cur.service === 'telegram'
            const typeChars = async (chars) => { for (const ch of chars) { if (!owns(w, cur)) return; w.sendInputEvent({ type: 'char', keyCode: ch }); await wait(25) } }
            for (const run of runs) {
                if (!owns(w, cur)) return false
                for (const name of Object.keys(FORMAT_KEYS)) {
                    if (strikeByHand && name === 'strike') continue
                    if (on.has(name) !== run.marks.includes(name)) { press(name); if (on.has(name)) on.delete(name); else on.add(name) }
                }
                await wait(FORMAT_SETTLE_MS)
                const struck = strikeByHand && run.marks.includes('strike')
                if (struck) await typeChars('~~')
                if (!owns(w, cur)) return false
                await typeBlock(w, run.text)
                if (struck) await typeChars('~~')
                await wait(FORMAT_SETTLE_MS)
            }
            if (!owns(w, cur)) return false
            for (const name of [...on]) press(name)
        } catch { return false }
        await wait(TYPE_SETTLE_MS)
        return owns(w, cur)
    }

    async function sendText(w, text, cur = current, reply = null) {
        // checked right before typing: files may have taken seconds, and the person may have opened another chat since
        if (!(await stillHere(w, cur)) || !owns(w, cur)) return false
        // 4.0: the messenger's own sending, to the chat by its id — nothing is typed into the tab
        if (isData(cur)) {
            // Telegram takes our marks as its entities; WhatsApp's text already carries its own marks (send())
            // VK has no marks: its text goes without them
            const { text: plain, entities } = cur.service === 'telegram' || cur.service === 'max' ? entitiesOf(text) : cur.service === 'vk' ? { text: entitiesOf(text).text, entities: [] } : { text, entities: [] }
            const code = cur.adapter.data.SEND(cur.chat.key, plain, { replyTo: reply ? String(reply.id).split('+')[0] : '', entities, threadId: cur.thread || 0 })
            const sent = await runInTab(w, code, DATA_SEND_TIMEOUT_MS)
            if (sent === true) return true
            if (sent == null || sent === UNSURE) return UNSURE
            // only when the messenger's own sending is not there at all (an update renamed it) is the text typed into the
            // tab's field as before; a send that failed or took too long is not repeated (it may have gone)
            if (sent !== 'missing') return false
            // A plain tab send would silently drop a data-only quote. Keep the draft for retry.
            if (reply && typeof cur.adapter.REPLY !== 'function') return false
            if (current !== cur || typeof cur.adapter.COMPOSER !== 'string' || !(await bringTabTo(w, cur))) return false
            if (reply && typeof cur.adapter.REPLY === 'function') { if (!(await run(w, cur.adapter.REPLY(String(reply.id).split('+')[0])))) return false; await wait(FOCUS_SETTLE_MS) }
        }
        if (!owns(w, cur)) return false
        const point = await run(w, cur.adapter.COMPOSER)
        if (!owns(w, cur) || !point || typeof point.x !== 'number') return false
        // words of several lines go in as one paste where the messenger takes it (MAX): its field sends on a typed line
        // break, so only the first line of a message went and the rest was lost (checked live 2026-12-08, as with edits in 3.15.1)
        const runs = /\n/.test(text) && typeof cur.adapter.PASTE_TEXT === 'function' ? runsOf(text) : null
        const pasted = !!runs && !runs.some((r) => r.marks.length) && await pasteAt(w, point, cur.adapter.PASTE_TEXT(runs.map((r) => r.text).join('')))
        if (!pasted && (!owns(w, cur) || !(await typeAt(w, point, text)))) return false
        if (!owns(w, cur)) return false
        pressEnter(w)
        return true
    }

    // the window has stopped moving: the same place twice in a row
    async function waitSettled(w, code, ms, cur) {
        const until = Date.now() + ms
        let last = ''
        while (owns(w, cur) && Date.now() < until) {
            const found = await run(w, code)
            const here = found ? JSON.stringify(found) : ''
            if (found && here === last) return found
            last = here
            await wait(POPUP_POLL_MS)
        }
        return null
    }

    // Files go to the page as a real drag-and-drop; the messenger uploads and sends them itself
    // «Фото» or «Файл» (3.8.3): the messenger draws its zones while files are dragged over it; the drag starts over the
    // chat, the wanted zone is looked up, and the files are let go over it. A messenger without zones takes a plain drop.
    async function dropInto(w, point, paths, asFile, cur = current) {
        let guestId
        try { guestId = w.getWebContentsId() } catch { return false }
        if (typeof cur.adapter.ZONE !== 'function') {
            return ipcRenderer.invoke('all-inbox:drop-files', { guestId, point, paths }).catch(() => false)
        }
        if (!(await ipcRenderer.invoke('all-inbox:drag-start', { guestId, point, paths }).catch(() => false))) return false
        let zone = null
        for (let i = 0; i < ZONE_TRIES && !zone; i++) {
            if (!owns(w, cur)) return false
            zone = await run(w, cur.adapter.ZONE(asFile))
            if (!zone) await wait(ZONE_POLL_MS)
        }
        if (!owns(w, cur)) return false
        const at = zone && typeof zone.x === 'number' ? zone : point
        return ipcRenderer.invoke('all-inbox:drag-finish', { guestId, point: at }).catch(() => false)
    }

    // the files have gone already when the words follow: if the words do not go, the answer says so, and only the words come back to the
    // field (all of it coming back sent the files twice, and the person saw the text «vanish», Oleg 2026-11-22)
    async function textAfterFiles(w, text, cur) {
        return (await sendText(w, text, cur)) === true ? true : FILES_SENT
    }

    async function sendFiles(w, files, text, asFile = false, cur = current) {
        // WhatsApp «Файл»: sent as documents by WhatsApp itself (it has no drop zone for them); the upload takes a
        // while, and a short wait gave up while WhatsApp went on sending — pressed again, the file went twice
        if (!owns(w, cur)) return false
        if (asFile && typeof cur.adapter.SEND_DOCUMENTS === 'function') {
            const data = await ipcRenderer.invoke('all-inbox:read-files', files.map((f) => f.path)).catch(() => [])
            if (!data?.length || data.length !== files.length || !(await stillHere(w, cur)) || !owns(w, cur)) return false
            return await run(w, cur.adapter.SEND_DOCUMENTS(data, text), DOCUMENTS_TIMEOUT_MS) === true
        }
        const point = await run(w, cur.adapter.DROP)
        if (!owns(w, cur) || !point || typeof point.x !== 'number') return false
        const paths = files.map((f) => f.path)
        const dropped = await dropInto(w, point, paths, asFile, cur)
        if (!dropped) return false
        if (cur.adapter.sendsOnDrop) {
            // MAX has sent the files already; the text follows as its own message
            await wait(AFTER_DROP_MS)
            return text ? textAfterFiles(w, text, cur) : true
        }
        // Telegram: its «send» window, the text as the caption, its own send button; MAX: its message field holding the file
        if (!owns(w, cur)) return false
        const popup = await waitSettled(w, cur.adapter.MEDIA_POPUP, POPUP_WAIT_MS, cur)
        if (!popup && cur.adapter.dropMaySendAtOnce) return text ? textAfterFiles(w, text, cur) : true
        if (!popup || !popup.send || !owns(w, cur)) return false
        // Enter in the caption sends; a click while the window still slides in would land on its backdrop and close it
        if (popup.caption) {
            if (!(await typeAt(w, popup.caption, text)) || !owns(w, cur)) return false
            pressEnter(w)
        } else {
            clickAt(w, popup.send)
        }
        return true
    }

    // 4.0, files in a chat read by its id: the tab is brought to that chat by its id (Telegram's own opening, nothing is
    // clicked) and the files go through its field as before; the tab gets its own chat back when our window closes
    async function bringTabTo(w, cur) {
        const want = String(cur.chat.key)
        const TAB_PEER = cur.adapter.data.TAB_CHAT
        if (!owns(w, cur) || typeof TAB_PEER !== 'string') return false
        const active = await run(w, TAB_PEER)
        if (!owns(w, cur)) return false
        if (String(active) === want) return true
        await Promise.resolve(onReopen(cur.chat, 1)).catch(() => {})
        for (let i = 0; i < 8; i++) {
            await wait(TAB_BRING_MS / 4)
            if (!owns(w, cur)) return false
            if (String(await run(w, TAB_PEER)) === want) { await wait(TAB_BRING_MS / 4); return owns(w, cur) }
        }
        return false
    }
    async function sendFilesThroughTab(w, text, files, reply, asFile, cur) {
        if (reply && typeof cur.adapter.REPLY === 'function') {
            if (!(await run(w, cur.adapter.REPLY(String(reply.id).split('+')[0])))) return false
            await wait(FOCUS_SETTLE_MS)
        }
        return sendFiles(w, files, text, asFile, cur)
    }

    // ── edit and react (3.8.3) ────────────────────────────────────────────────
    let reactions = []
    function loadReactions(adapter) {
        reactions = Array.isArray(adapter.REACTIONS) ? adapter.REACTIONS : []
        if (!adapter.REACTIONS_LIST) return
        const w = tab()
        if (w) run(w, adapter.REACTIONS_LIST).then((list) => { if (current && current.adapter === adapter && Array.isArray(list)) reactions = list.filter((e) => typeof e === 'string').slice(0, 8) })
    }

    // the chat in the tab is still the one in our window
    async function stillHere(w, cur = current) {
        // another chat opened in our window meanwhile: nothing of the old action may land in it
        if (!owns(w, cur)) return false
        if (isData(cur)) return true
        const data = await run(w, cur.adapter.CHAT)
        if (!owns(w, cur)) return false
        if (!data || !sameChat(cur.chat.title, data.title)) { view.setMismatch(true, data && data.title); return false }
        return true
    }

    // MAX: the message menu on a right click over the message
    async function openMessageMenu(w, id, cur = current) {
        const point = await run(w, cur.adapter.REPLY_POINT(id))
        if (!point || typeof point.x !== 'number') return false
        if (!owns(w, cur)) return false
        contextAt(w, point)
        await wait(MENU_SETTLE_MS)
        return owns(w, cur)
    }
    function pressEscape(w) {
        w.sendInputEvent({ type: 'keyDown', keyCode: 'Escape' })
        w.sendInputEvent({ type: 'keyUp', keyCode: 'Escape' })
    }

    // a tab left in the messenger's editing (a failed edit, or one begun in the tab itself) would take the next message in
    // place of the old one: the bar is closed first. true when it was open
    async function leaveEditing(w, cur) {
        if (!owns(w, cur) || typeof cur.adapter.CANCEL_EDIT !== 'string') return false
        return (await run(w, cur.adapter.CANCEL_EDIT)) === true
    }

    async function edit(m, text) {
        const w = tab()
        const cur = current
        if (!w || !cur || !m || !text) return false
        // Telegram edits through its own call: plain words and their marks as its entities; MAX types them with its keys
        let entities = []
        if (cur.service === 'telegram' || (cur.service === 'max' && isData(cur))) ({ text, entities } = entitiesOf(text))
        else if (!KEYED_FORMATTING.has(cur.service)) text = toMessenger(text, cur.service)
        if (!(await stillHere(w, cur)) || !owns(w, cur)) return false
        const id = String(m.id).split('+')[0]
        let ok = false
        if (typeof cur.adapter.EDIT === 'function') {
            // MAX may wait up to ten seconds for its edit acknowledgement.
            ok = await run(w, cur.adapter.EDIT(id, text, entities), isData(cur) ? DATA_READ_TIMEOUT_MS : READ_TIMEOUT_MS) === true
        } else if (cur.adapter.contextEdit) {
            if (await openMessageMenu(w, id, cur) && owns(w, cur) && await run(w, cur.adapter.MENU_ITEM('Редактировать'))) {
                await wait(FOCUS_SETTLE_MS * 3)
                if (!owns(w, cur)) return false
                const point = await run(w, cur.adapter.COMPOSER)
                // words of several lines go in as one paste where the messenger takes it: a typed line break saved MAX's
                // edit after the first paragraph (Oleg, 3.15.1)
                if (!owns(w, cur)) return false
                const runs = runsOf(text)
                const pasted = !!point && typeof point.x === 'number' && /\n/.test(text) && typeof cur.adapter.PASTE_TEXT === 'function'
                    && !runs.some((r) => r.marks.length) && await pasteAt(w, point, cur.adapter.PASTE_TEXT(runs.map((r) => r.text).join('')))
                if (!owns(w, cur)) return false
                ok = pasted || (!!point && typeof point.x === 'number' && await typeAt(w, point, text))
                if (ok && owns(w, cur)) pressEnter(w)
            } else if (owns(w, cur)) pressEscape(w)
            // the field still in editing after a few looks means the messenger did not take the words (too long, an error):
            // the edit is cancelled, and it is said to have failed
            if (ok && typeof cur.adapter.EDITING === 'string') {
                let still = true
                for (let look = 0; look < EDIT_LOOKS && still; look += 1) {
                    await wait(EDIT_LOOK_MS)
                    if (!owns(w, cur)) return false
                    still = (await run(w, cur.adapter.EDITING)) === true
                }
                if (still) { await leaveEditing(w, cur); ok = false }
            } else if (!ok) await leaveEditing(w, cur)
        }
        if (owns(w, cur)) {
            await wait(AFTER_SEND_MS)
            if (owns(w, cur)) poll(true)
        }
        return ok
    }

    async function removeMessage(m, forAll) {
        const w = tab()
        const cur = current
        if (!w || !cur || !m) return false
        if (!(await stillHere(w, cur)) || !owns(w, cur)) return false
        const id = String(m.id).split('+')[0]
        let ok = false
        if (typeof cur.adapter.DELETE === 'function') {
            ok = await run(w, cur.adapter.DELETE(id, forAll)) === true
        } else if (cur.adapter.DELETE_CONFIRM) {
            if (await openMessageMenu(w, id, cur) && owns(w, cur) && await run(w, cur.adapter.MENU_ITEM('Удалить'))) {
                await wait(MENU_SETTLE_MS)
                if (!owns(w, cur)) return false
                ok = await run(w, cur.adapter.DELETE_CONFIRM(forAll)) === true
                if (!ok && owns(w, cur)) pressEscape(w)
            } else if (owns(w, cur)) pressEscape(w)
        }
        if (owns(w, cur)) {
            await wait(AFTER_SEND_MS)
            if (owns(w, cur)) poll(true)
        }
        return ok
    }

    async function react(m, emoji) {
        const w = tab()
        const cur = current
        if (!w || !cur || !m || !emoji) return false
        // shown at once; the messenger is told right after
        const shownNow = (pressed.get(m.id) || {}).list || m.reactions || []
        const list = toggleReaction(shownNow, emoji)
        pressed.set(m.id, { list, mine: (list.find((r) => r.mine) || {}).e || '', at: Date.now() })
        // on screen at once (the whole conversation takes a moment to draw); the full drawing follows without hurry
        if (!view.showReactions(m.id, list)) redraw()
        else setTimeout(() => { if (owns(w, cur)) redraw() }, 0)
        const ready = await stillHere(w, cur)
        if (!owns(w, cur)) return false
        if (!ready) { pressed.delete(m.id); redraw(); return false }
        const id = String(m.id).split('+')[0]
        let ok = false
        if (typeof cur.adapter.REACT === 'function') {
            ok = await run(w, cur.adapter.REACT(id, emoji)) === true
        } else if (cur.adapter.REACT_PICK) {
            const index = reactions.indexOf(emoji)
            if (index >= 0 && await openMessageMenu(w, id, cur) && owns(w, cur)) {
                ok = await run(w, cur.adapter.REACT_PICK(index)) === true
                if (!ok && owns(w, cur)) pressEscape(w)
            }
        }
        if (!ok && owns(w, cur)) { pressed.delete(m.id); redraw() }
        if (owns(w, cur)) {
            await wait(AFTER_SEND_MS)
            if (owns(w, cur)) poll(true)
        }
        return ok
    }

    async function send(text, files = [], reply = null, asFile = false) {
        const w = tab()
        const cur = current
        if (!w || !cur) return false
        // check again right before typing: the tab may have moved to another chat since the last read, and our window
        // to another chat while this was checked (the text then went to the new one, 3.8.3 check)
        if (!(await stillHere(w, cur)) || !owns(w, cur)) return false
        await leaveEditing(w, cur)
        if (!owns(w, cur)) return false
        // the field's marks become the messenger's own (bold, italic…, text-format.js); the message waiting with its
        // clock shows as the messenger will show it
        const out = KEYED_FORMATTING.has(cur.service) ? text : toMessenger(text, cur.service)
        const knownIds = lastRows.filter((r) => r.type === 'msg' && r.out).map((r) => r.id)
        // matched by its plain words: the conversation shows WhatsApp's marks as formatting too (they doubled — the
        // message waited for a text with asterisks that never came, Oleg 2026-11-13)
        const pid = pending.add({ text: toMessenger(text, ''), files, knownIds })
        redraw()
        const result = await deliver(w, out, files, reply, asFile, cur).catch(() => UNSURE)
        const ok = result === true
        if (!ok) {
            pending.drop(pid)
            if (owns(w, cur)) redraw()
        }
        if (owns(w, cur)) {
            await wait(AFTER_SEND_MS)
            if (owns(w, cur)) poll(true)
        }
        return result === FILES_SENT || result === UNSURE ? result : ok
    }

    async function deliver(w, text, files, reply, asFile = false, cur = current) {
        if (isData(cur) && !files.length) return sendText(w, text, cur, reply)
        // files still go through the tab's own field (4.0, first step): the tab is brought to the chat by its id first
        if (isData(cur) && files.length) {
            // WhatsApp prepares and sends the files itself, to the chat by its id
            // (and Telegram, MAX and VK by their own uploads): the tab's field is the way only when nothing went. A send whose
            // answer was lost or that went in part is not repeated through the tab — the files would come twice
            if (typeof cur.adapter.data.SEND_FILES === 'function') {
                const data = await ipcRenderer.invoke('all-inbox:read-files', files.map((f) => f.path)).catch(() => null)
                if (!owns(w, cur) || !Array.isArray(data)) return false
                if (data.length) {
                    if (data.length !== files.length) return false
                    const replyId = reply ? String(reply.id).split('+')[0] : ''
                    const said = await run(w, cur.adapter.data.SEND_FILES(cur.chat.key, data, text, asFile, replyId, cur.thread || 0), DOCUMENTS_TIMEOUT_MS)
                    if (said === true) return true
                    if (said !== 'failed' && said !== 'missing' && said !== false) return UNSURE
                }
            }
            if (reply && typeof cur.adapter.REPLY !== 'function') return false
            if (!(await bringTabTo(w, cur))) return false
            return sendFilesThroughTab(w, text, files, reply, asFile, cur)
        }
        // an answer to a message: the messenger itself is told which one, before anything is typed
        if (!owns(w, cur)) return false
        if (reply && typeof cur.adapter.REPLY === 'function') {
            const id = String(reply.id).split('+')[0]
            // MAX (3.8.3): «Ответить» from its own menu on a right click — the hover button was missed and the reply did
            // not go (owner, 2026-11-12); the hover button stays as the second try
            let set = false
            if (cur.adapter.contextEdit && typeof cur.adapter.MENU_ITEM === 'function') {
                set = await openMessageMenu(w, id, cur) && owns(w, cur) && await run(w, cur.adapter.MENU_ITEM('Ответить')) === true
                if (set) await wait(FOCUS_SETTLE_MS * 2)
                else if (owns(w, cur)) pressEscape(w)
            }
            if (!owns(w, cur)) return false
            if (set) return files.length ? sendFiles(w, files, text, asFile, cur) : sendText(w, text, cur)
            // MAX: its reply button comes only under the mouse — the mouse is moved over the message first
            if (typeof cur.adapter.REPLY_POINT === 'function') {
                const point = await run(w, cur.adapter.REPLY_POINT(id))
                if (!point || typeof point.x !== 'number') return false
                if (!owns(w, cur)) return false
                let zoom = 1
                try { zoom = Number(w.getZoomFactor()) || 1 } catch {}
                w.sendInputEvent({ type: 'mouseMove', x: Math.round(point.x * zoom), y: Math.round(point.y * zoom) })
                await wait(HOVER_SETTLE_MS)
            }
            if (!owns(w, cur) || !(await run(w, cur.adapter.REPLY(id)))) return false
            await wait(FOCUS_SETTLE_MS)
        }
        if (!owns(w, cur)) return false
        return files.length ? sendFiles(w, files, text, asFile, cur) : sendText(w, text, cur)
    }

    function older() {
        const w = tab()
        if (!w || !current || Date.now() - lastOlder < OLDER_THROTTLE_MS) return
        lastOlder = Date.now()
        if (isData(current)) {
            if (current.atStart) return false
            const cur = current
            return runInTab(w, cur.adapter.data.OLDER(cur.chat.key, cur.thread), DATA_READ_TIMEOUT_MS).then((more) => {
                if (!owns(w, cur)) return false
                if (more) poll(true)
                return more
            }).catch(() => false)
        }
        // the tab was scrolled up for the person: only then it is brought back to its newest (toNewest)
        current.wentUp = true
        w.executeJavaScript(current.adapter.OLDER).catch(() => {})
    }

    /** @returns {boolean} whether our window took over (the messenger has a chat adapter) */
    function open(chat, adapterId, onConfirmed) {
        trail.length = 0
        following = null
        const adapter = chatAdapterFor(adapterId)
        if (!adapter) { close(); return false }
        // pictures cross from the tab once per opened chat (chat-adapters.js withImageMemo)
        const session = newSession()
        current = { chat, adapter, service: adapterId, independent: !!adapter.data, match: false, onConfirmed, confirmed: false, openedAt: Date.now(), thread: 0, script: withImageMemo(adapter.data ? adapter.data.HISTORY(chat.key, 0) : adapter.CHAT, session), images: new Map() }
        loadReactions(adapter)
        pending.clear()
        pressed.clear()
        lastRows = []
        setEmojiSet(adapterId)
        view.show(chat, adapterId)
        // a note waiting to be sent on goes into the field of the chat that was chosen
        const waiting = window.__centrioPendingNote
        if (waiting) { window.__centrioPendingNote = null; view.prefill({ ...waiting, text: marksForService(waiting.text, 'inbox') }); document.dispatchEvent(new CustomEvent('all-inbox-note-delivered')) }
        view.setMismatch(true, '')
        const opened = current
        clearTimeout(openingTimer)
        clearInterval(timer)
        timer = setInterval(poll, CHAT_POLL_MS)
        openingTimer = setTimeout(() => { if (current === opened) poll() }, adapter.data ? 0 : 300)
        return true
    }

    /** @param {'tab'} [why] 'tab': the person goes on in the messenger's own tab, which keeps the chat (tab-home.js) */
    function close(why) {
        trail.length = 0
        following = null
        const chat = current && current.chat
        current = null
        transfers.clear()
        pending.clear()
        pressed.clear()
        lastRows = []
        reading = null
        clearTimeout(openingTimer)
        clearInterval(timer)
        timer = null
        view.hide()
        // the row of the chat stops looking open in the list; the tab gets its own chat back unless it keeps ours
        onHidden(chat, why === 'tab' ? 'tab' : '')
    }

    function recover(id) {
        if (!current || (id && current.chat.messengerId !== id)) return
        reading = null
        current.readTarget = null
        current.emptySeen = false
        current.recoverUntil = Date.now() + RELOAD_GRACE_MS
        if (!isAway()) return poll(true)
    }

    return { open, close, recover, isOpen: () => !!current, updatePhoto: chat => view.updatePhoto(chat),
        refresh: id => { if (current?.chat.messengerId === id && isData(current)) poll(true) },
        revealNotice: notice => view.revealNotice(notice) }
}

module.exports = { createChatController, clickAt }
