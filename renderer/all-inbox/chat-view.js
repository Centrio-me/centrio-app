'use strict'
const { cleanTopicTitle } = require('../../shared/topic-title')
const { TOPIC_ERRORS } = require('./tg-topic-edit')
// «Все мессенджеры» (3.8): our own conversation window over the messenger's tab. It only draws what timeline.js gives
// and hands typed text back; the tab behind it does the real work.

const { renderMessage, paintVoice, patchReactions } = require('./message-view')
const { samePayload, syncMessageNodes, readingMark } = require('./message-list')
const { createMediaPlayer } = require('./media-player')
const { createRoundPlayer } = require('./round-player')
const { sharedDrafts } = require('./drafts')
const { firstUnreadId, remainingBelow } = require('./first-unread')
const { notifiedRow, quoteRow } = require('./notice')
const { createComposer } = require('./composer')
const { contactPhoto } = require('./contact-photo')
const { applyBackground, createBackgroundMenu, CHANGED, BG_KEY } = require('./chat-backgrounds')
const { tGet } = require('../i18n')
const { createLightbox, galleryOf } = require('./lightbox')
const { pictureFileMime } = require('./picture-file')
const { createFloatingDay } = require('./floating-day')
const { createChatSearch } = require('./chat-search')
const { describeInfo } = require('./info-card')

const NEAR_BOTTOM_PX = 120
// earlier messages are asked for before the top is reached, so the history is there when the person gets to it
const TOP_LOAD_PX = 700
const USER_SCROLL_MS = 1200

function el(tag, cls, text) {
    const node = document.createElement(tag)
    if (cls) node.className = cls
    if (text != null) node.textContent = text
    return node
}

function initials(title) {
    const words = String(title || '').replace(/[^\p{L}\p{N}\s]/gu, ' ').trim().split(/\s+/).filter(Boolean)
    return ((words[0] || '?')[0] + (words[1] ? words[1][0] : '')).toUpperCase()
}

/**
 * @param {{ host: HTMLElement, onSend: (text: string, files: object[]) => Promise<boolean>, onOpenInTab: () => void,
 *   onClose: () => void, onOlder: () => void, onLink: (url: string) => void, onPicture: (key: string) => Promise<string>,
 *   onPickFiles: () => Promise<object[]>, onDescribeFiles: (paths: string[]) => Promise<object[]>,
 *   onPasteImage: () => Promise<object|null> }} deps
 */
// what the page gave (a data: address) becomes a blob: one, which the window may play
function dataToBlobUrl(data, mime) {
    const comma = data.indexOf(',')
    const bin = atob(data.slice(comma + 1))
    const bytes = new Uint8Array(bin.length)
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i)
    return URL.createObjectURL(new Blob([bytes], { type: mime || data.slice(5, data.indexOf(';')) }))
}

// a group chat: the messenger draws avatars of the people, or at least two different people write in it
function isGroupChat(rows) {
    const incoming = rows.filter((r) => r.type === 'msg' && !r.out)
    if (incoming.some((r) => r.avatar)) return true
    return new Set(incoming.map((r) => r.author).filter(Boolean)).size >= 2
}

// While the chat opens in the tab and is read, and when it did not open: a card of its own in the middle of the window, solid
// enough to be read on every background (3.16.1: the grey words of «Чат пока не открылся» could not be read on the light
// wallpapers, Oleg 2026-12-07). The messenger's mark turns in a ring of its colour; a word on what is slow comes after a moment.
function cardLogo(chat, stuck) {
    const logo = el('div', stuck ? 'aic-oc-logo is-stuck' : 'aic-oc-logo')
    logo.append(Object.assign(el('img'), { src: (chat && chat.messengerIcon) || 'assets/logo.png', alt: '' }))
    return logo
}

function openingMark(chat, service) {
    const box = el('div', 'aic-opening')
    box.setAttribute('role', 'status')
    if (service) box.dataset.service = service
    const card = el('div', 'aic-oc')
    const title = el('div', 'aic-oc-title', 'Открываем чат')
    title.append(el('span', 'aic-oc-dots'))
    card.append(cardLogo(chat, false), title)
    const name = chat && chat.messengerName
    if (name) card.append(el('div', 'aic-oc-text is-later', `${name} ещё загружается, обычно это пара секунд`))
    box.append(card)
    return box
}

function stuckCard(chat, service, { onReload, onOpenInTab }) {
    const box = el('div', 'aic-opening is-stuck')
    box.setAttribute('role', 'status')
    if (service) box.dataset.service = service
    const name = (chat && chat.messengerName) || 'Мессенджер'
    const card = el('div', 'aic-oc')
    const acts = el('div', 'aic-oc-acts')
    if (onReload) {
        const again = el('button', 'aic-oc-btn is-primary', `Перезагрузить ${name}`)
        again.type = 'button'
        again.addEventListener('click', () => onReload())
        acts.append(again)
    }
    const go = el('button', `aic-oc-btn${onReload ? '' : ' is-primary'}`, 'Открыть вкладку')
    go.type = 'button'
    go.addEventListener('click', () => onOpenInTab())
    acts.append(go)
    card.append(cardLogo(chat, true), el('div', 'aic-oc-title', 'Чат пока не открылся'),
        el('div', 'aic-oc-text', `${name} ещё загружается или в нём не выполнен вход`), acts)
    box.append(card)
    return box
}

function createChatView({ onBack = () => false, onReloadTab = null, onNewest = () => {}, onReachEnd = () => {}, onDismissPending = () => {}, host, onSend, onOpenInTab, onClose, onOlder, onLink, onPicture, onPickFiles, onDescribeFiles, onPasteImage, canReply = () => false, onEdit = null, canEdit = () => false, onReact = null, reactionsFor = () => [], onDelete = null, canDelete = () => false, onMedia = () => Promise.resolve(null), canPlay = () => false, onFile = null, canFile = () => false, onInfo = null, canInfo = () => false, onVote = null, canVote = () => false, onTopic = null, onTopicEdit = null, canTopicEdit = () => false, onTranscribe = null, canTranscribe = () => false }) {
    const root = el('section', 'aic')
    root.hidden = true
    applyBackground(root)
    root.innerHTML = `
        <header class="aic-head">
            <button type="button" class="aic-btn aic-icon aic-back" hidden aria-label="Назад" title="Назад (Esc)">
                <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M20 12H4m7-7-7 7 7 7"/></svg>
            </button>
            <div class="aic-ava"></div>
            <div class="aic-who"><div class="aic-title"></div><div class="aic-sub"></div></div>
            <button type="button" class="aic-btn aic-icon aic-search-btn" title="Поиск в переписке (Ctrl+F)" aria-label="Поиск в переписке">
                <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="11" cy="11" r="7"/><path d="M20 20l-3.5-3.5"/></svg>
            </button>
            <button type="button" class="aic-btn aic-icon aic-bg" title="Фон чата" aria-label="Фон чата">
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="3" width="18" height="18" rx="4"/><circle cx="9" cy="9" r="1.6"/><path d="M21 15l-5-5L5 21"/></svg>
            </button>
            <button type="button" class="aic-btn aic-icon aic-open" title="Открыть в мессенджере" aria-label="Открыть в мессенджере">
                <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M14 4h6v6"/><path d="M20 4l-9 9"/><path d="M18 14v4a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h4"/></svg>
            </button>
            <button type="button" class="aic-btn aic-icon aic-x" aria-label="Закрыть" title="Закрыть">
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M18 6L6 18M6 6l12 12"/></svg>
            </button>
        </header>
        <div class="aic-topics" role="tablist" aria-label="Темы" hidden></div>
        <div class="aic-warn" hidden></div>
        <div class="aic-scroll"><div class="aic-list"></div></div>
        <button type="button" class="aic-down" hidden aria-label="К новым сообщениям" title="К новым сообщениям">
            <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M6 9l6 6 6-6"/></svg>
            <span class="aic-down-n" hidden></span>
        </button>`
    host.appendChild(root)

    const q = (s) => root.querySelector(s)
    const scroll = q('.aic-scroll')
    const list = q('.aic-list')
    // the words of voice messages already asked for. Message ids repeat between chats, so the chat is part of the key
    const transcriptsByKey = new Map()
    const transcripts = {
        get: (id) => transcriptsByKey.get(`${chatId}|${id}`),
        set: (id, text) => {
            transcriptsByKey.set(`${chatId}|${id}`, text)
            if (transcriptsByKey.size > 300) transcriptsByKey.delete(transcriptsByKey.keys().next().value)
        }
    }
    let lastSig = null // null: nothing drawn yet — an empty chat ('' signature) is still drawn once

    const drafts = sharedDrafts
    let chatId = ''
    // the chat being opened and its messenger, for the opening and «не открылся» cards
    let openingFor = { chat: null, service: '' }
    let shownOnce = false // the field has shown for this chat (it takes the cursor then)
    let chatIsSaved = false // «Избранное»: nobody else to delete a message for
    // a failure says what happened and what to do; a red edge for a moment said nothing (3.8.3 check)
    async function said(p, text) {
        const owner = openingFor
        const ok = await Promise.resolve(p).catch(() => false)
        if (openingFor === owner && !root.hidden) {
            if (ok === false) flash(text)
            else if (ok === 'unsure') flash('Мессенджер не подтвердил отправку. Проверьте чат перед повторной отправкой.')
            else if (ok === 'files-sent') flash('Файлы отправлены. Проверьте, дошёл ли текст. Копия осталась в поле ввода.')
        }
        return ok
    }
    const sendSaying = (...a) => said(onSend(...a), 'Не отправилось. Текст остался в поле — попробуйте ещё раз или откройте чат в мессенджере')
    const editSaying = onEdit ? (...a) => said(onEdit(...a), 'Не удалось изменить сообщение') : onEdit
    const composer = createComposer({ root, onSend: sendSaying, onEdit: editSaying, onPickFiles, onDescribeFiles, onPasteImage,
        onDraft: text => drafts.keep(chatId, text), chatKey: () => chatId, draftFor: id => drafts.take(id),
        sessionOf: drafts.sessionOf, notify: flash,
        onDraftFor: (id, text) => drafts.keep(id, text) })
    composer.setVisible(false)
    // the «down» button and the toast stand above the field, however tall it grows (styles-all-inbox.css)
    new ResizeObserver(() => root.style.setProperty('--aic-compose-h', `${composer.el.offsetHeight}px`)).observe(composer.el)
    root.append(composer.el)
    const lightbox = createLightbox({ root, onPicture,
        onVideoError: () => flash('Не удалось воспроизвести видео. Попробуйте «Открыть в мессенджере» в меню сообщения.')
    })
    // voice messages play here; every drawn bubble of a message shows the player's state again
    let playingId = ''
    const player = createMediaPlayer({
        load: onMedia,
        toUrl: dataToBlobUrl,
        revoke: (url) => URL.revokeObjectURL(url),
        onChange: state => {
            for (const id of new Set([playingId, state.id])) {
                if (!id) continue
                const box = list.querySelector(`.aic-voice[data-play="${CSS.escape(id)}"]`)
                if (box) paintVoice(box, state)
            }
            playingId = state.id
        }
    })
    // a round video message plays in its circle in the chat; a voice message and it do not sound at once
    // the sharp first frame of a round video once played stands for it from then on (MAX's preview is blurred)
    const roundFrames = new Map()
    const round = createRoundPlayer({ revoke: (url) => URL.revokeObjectURL(url), onStart: () => player.reset(),
        onFrame: (id, pic) => { roundFrames.set(`${chatId}|${id}`, pic); if (roundFrames.size > 40) roundFrames.delete(roundFrames.keys().next().value) } })
    const withFrame = (r) => (r.round && r.kind === 'video' && roundFrames.has(`${chatId}|${r.id}`) ? { ...r, media: roundFrames.get(`${chatId}|${r.id}`) } : r)
    function onVoice(m) {
        round.stop()
        const s = player.state()
        // the messenger could not give this one: it is listened to in the messenger itself
        if (s.id === m.id && s.failed) { onOpenInTab(); return }
        player.toggle(m.id)
    }
    // a vote: one at a time per poll; if the messenger did not take it, the poll can be voted in again
    const voting = new Set()
    async function vote(m, indexes) {
        if (voting.has(m.id)) return
        voting.add(m.id)
        const ok = await Promise.resolve(onVote(m, indexes)).catch(() => false)
        voting.delete(m.id)
        if (!ok) for (const box of list.querySelectorAll(`.aic-row[data-id="${CSS.escape(m.id)}"] .aic-poll`)) box.classList.remove('is-sending')
    }
    // a video: taken from the page and played on the whole window; one too big or not given opens in the messenger
    let videoToken = 0
    const roundData = new Map() // the last few round videos taken, by chat and message
    async function onVideo(m, holder) {
        const inCircle = !!m.round && holder.classList.contains('aic-photo')
        // a click on the circle that plays pauses it or lets it go on
        if (inCircle && round.id() === m.id) { round.toggle(); return }
        const mine = ++videoToken
        const key = `${chatId}|${m.id}`
        holder.classList.add('is-loading')
        // a round video played once is played again from what was taken, not asked of the messenger anew
        const got = (inCircle && roundData.get(key)) || await Promise.resolve(onMedia(m.id, m.videoId)).catch(() => null)
        holder.classList.remove('is-loading')
        if (mine !== videoToken || root.hidden) return
        if (inCircle && got && got.data) { roundData.delete(key); roundData.set(key, got); for (const k of roundData.keys()) { if (roundData.size <= 4) break; roundData.delete(k) } }
        // the chat may have been drawn anew while the video came: the circle of the message now
        const fresh = inCircle ? round.holderIn(list, m.id) : null
        if (fresh) fresh.classList.remove('is-loading')
        if (got && got.gone) { flash(got.gone === 'phone' ? 'WhatsApp просит файл с телефона: откройте WhatsApp на телефоне и нажмите на видео там' : 'WhatsApp уже не хранит это видео, его не открыть и в самом WhatsApp'); return }
        // a round video stays in the chat: the person is not sent to the web page for it (Oleg, 3.15.1)
        if (!got && inCircle) { flash('Видеосообщение не загрузилось, нажмите на него ещё раз'); return }
        if (!got && openingFor.service === 'max') { flash('Видео не загрузилось. Нажмите ещё раз или выберите «Открыть в мессенджере» в меню сообщения.'); return }
        if (!got) { onOpenInTab(); return }
        if (inCircle) { round.start(m.id, fresh || holder, dataToBlobUrl(got.data, got.mime)); return }
        round.stop()
        player.reset()
        lightbox.openVideo(dataToBlobUrl(got.data, got.mime), [m.out ? 'Вы' : (m.author || q('.aic-title').textContent), m.time].filter(Boolean).join(' · '), !!m.round)
    }
    const floatingDay = createFloatingDay({ root, scroll, list })
    const search = createChatSearch({ root, list, anchor: q('.aic-head'), onOlder })
    q('.aic-search-btn').addEventListener('click', () => (search.isOpen() ? search.hide() : search.open()))
    root.addEventListener('keydown', (e) => {
        if ((e.ctrlKey || e.metaKey) && e.code === 'KeyF') { e.preventDefault(); e.stopPropagation(); search.open() }
    })
    let lastRows = []
    let bubbles = new Map()
    let bubbleMode = ''

    const bgButton = q('.aic-bg')
    const bgText = key => tGet('v380.allInbox.' + key)
    const bgMenu = createBackgroundMenu(bgText, () => toggleBackgrounds(false))
    function syncBackground() {
        const service = openingFor.service
        applyBackground(root, service)
        bgMenu.render(service)
        bgButton.title = bgText('bgTitle')
        bgButton.setAttribute('aria-label', bgButton.title)
    }
    function toggleBackgrounds(force) {
        const open = bgMenu.toggle(force)
        bgButton.classList.toggle('is-on', open)
        bgButton.setAttribute('aria-expanded', String(open))
        if (open) {
            const available = root.getBoundingClientRect().bottom - bgMenu.el.getBoundingClientRect().top - 8
            bgMenu.el.style.maxHeight = Math.max(0, Math.min(available, 418)) + 'px'
        }
    }
    document.addEventListener(CHANGED, syncBackground)
    window.addEventListener('storage', e => {
        if (!e.key || e.key === BG_KEY || e.key === BG_KEY + ':' + openingFor.service) syncBackground()
    })
    q('.aic-head').append(bgMenu.el)
    bgButton.addEventListener('click', () => toggleBackgrounds())
    document.addEventListener('mousedown', (e) => {
        if (bgMenu.isOpen() && !bgMenu.el.contains(e.target) && !bgButton.contains(e.target)) toggleBackgrounds(false)
    })
    document.addEventListener('keydown', (e) => {
        if (e.key !== 'Escape' || !bgMenu.isOpen()) return
        e.preventDefault()
        toggleBackgrounds(false)
        bgButton.focus()
    })

    q('.aic-open').addEventListener('click', onOpenInTab)
    q('.aic-back').addEventListener('click', onBack)
    q('.aic-x').addEventListener('click', onClose)
    // Esc closes the conversation, as in Telegram — after the emoji panel, the answer strip, the menu and the photo
    root.addEventListener('keydown', (e) => {
        if (e.key !== 'Escape' || e.defaultPrevented || lightbox.isOpen() || !menu.hidden || bgMenu.isOpen() || !askBox.hidden) return
        e.preventDefault()
        // the field's menu or the emoji panel goes first
        if (composer.hasPopup()) { composer.closePopups(); return }
        if (!onBack()) onClose()
    })
    // a click on the history (or a photo or the search just closed) leaves the focus on the page, outside the window:
    // Esc and Ctrl+F still belong to the open conversation, unless the person is typing somewhere else
    document.addEventListener('keydown', (e) => {
        if (root.hidden || e.defaultPrevented || root.contains(e.target)) return
        const t = e.target
        const pane = root.closest?.('.split-tool')
        if (pane && !pane.contains(t) && t !== document.body) return
        if (t && (/^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName) || t.isContentEditable)) return
        // a window of Centrio over everything (settings, a modal) keeps its own keys
        if (document.querySelector('.modal.active, .modal-overlay.active') || [...document.querySelectorAll('[role="dialog"]')].some((d) => !root.contains(d) && d.offsetParent)) return
        if ((e.ctrlKey || e.metaKey) && e.code === 'KeyF') { e.preventDefault(); search.open(); return }
        if (e.key === 'Escape' && !lightbox.isOpen() && menu.hidden && !bgMenu.isOpen() && askBox.hidden) { e.preventDefault(); if (!onBack()) onClose() }
    })
    // the conversation sticks to its newest message until the person scrolls up; pictures that load late keep it there
    let stick = true
    const atBottom = () => scroll.scrollHeight - scroll.scrollTop - scroll.clientHeight < NEAR_BOTTOM_PX
    // only the person's own scrolling unsticks it: pictures growing above move the view too, and must not
    let touchedAt = 0
    let pendingNotice = null
    let pendingQuote = null
    function cancelQuote() {
        if (pendingQuote) clearTimeout(pendingQuote.timer)
        pendingQuote = null
    }
    let inputTop = null
    let restoredTop = null
    let returning = false
    let layoutWidth = 0
    const touched = () => {
        returning = false
        restoredTop = null
        touchedAt = Date.now()
        inputTop = scroll.scrollTop
        pendingNotice = null
        cancelQuote()
    }
    for (const type of ['wheel', 'pointerdown', 'keydown', 'touchstart']) scroll.addEventListener(type, touched, { passive: true })
    const messageRows = list.getElementsByClassName('aic-row')
    const topMessageMark = () => readingMark(messageRows, scroll.getBoundingClientRect().top)
    let reading = null
    const rememberPosition = () => { reading = stick ? null : topMessageMark() }
    // The browser can apply a wheel/scrollbar movement before delivering its
    // scroll event. A resize or incoming message in that gap must not undo it.
    function acceptPendingScroll() {
        if (inputTop === null || inputTop === scroll.scrollTop || Date.now() - touchedAt >= USER_SCROLL_MS) return false
        inputTop = null
        stick = atBottom()
        rememberPosition()
        return true
    }
    function restoreMessageMark(mark) {
        const row = bubbles.get(mark.id)?.node
        if (!row) return false
        const box = row.getBoundingClientRect()
        const offset = mark.offset + box.height > 1 ? mark.offset : 0
        const shift = box.top - scroll.getBoundingClientRect().top - offset
        if (Math.abs(shift) >= 1) {
            scroll.scrollTop += shift
            restoredTop = scroll.scrollTop
        }
        return true
    }
    // the round «down» button of Telegram: shows while reading above, counts what arrived meanwhile
    const down = q('.aic-down')
    const downN = q('.aic-down-n')
    let anchored = false
    let incoming = []
    let unseen = 0
    function refreshDown(bottom = atBottom()) {
        const away = anchored || (!stick && !bottom)
        if (down.hidden !== !away) down.hidden = !away
        if (!away) unseen = 0
        else if (unseen && scroll.clientHeight && !search.isOpen() && document.visibilityState === 'visible') {
            unseen = remainingBelow(incoming, unseen, scroll.getBoundingClientRect().bottom)
        }
        if (downN.hidden !== !unseen) downN.hidden = !unseen
        const label = unseen > 99 ? '99+' : String(unseen)
        if (downN.textContent !== label) downN.textContent = label
    }
    // A site may post its notification before the message appears in history.
    // Keep the ordinary reading position when there is no unique match.
    function revealNotice(notice) {
        if (notice) { cancelQuote(); pendingNotice = { notice, until: Date.now() + 5000 } }
        if (!pendingNotice || Date.now() > pendingNotice.until) { pendingNotice = null; return false }
        return revealRow(notifiedRow(lastRows, pendingNotice.notice))
    }
    function onQuote(message) {
        cancelQuote()
        pendingNotice = null
        if (revealRow(quoteRow(lastRows, message))) return
        // Ask for one earlier page only. A late reply must not take over a different conversation or manual scrolling.
        pendingQuote = { message, timer: setTimeout(() => {
            pendingQuote = null
            flash('Сообщение не найдено в загруженной истории')
        }, 5000) }
        onOlder()
    }
    function revealRow(row) {
        if (!row) return false
        const node = [...list.querySelectorAll('.aic-row[data-id]')].find(el => el.dataset.id === row.id)
        if (!node) return false
        cancelQuote()
        pendingNotice = null
        const box = node.getBoundingClientRect()
        stick = false
        scroll.scrollTop += box.top - scroll.getBoundingClientRect().top - Math.max(12, (scroll.clientHeight - box.height) / 2)
        stick = atBottom()
        rememberPosition()
        refreshDown()
        const bubble = node.querySelector('.aic-bubble') || node
        bubble.animate?.([{ boxShadow: '0 0 0 3px var(--accent, #8276ed)' }, { boxShadow: '0 0 0 3px transparent' }],
            { duration: 2000, easing: 'ease-in' })
        return true
    }
    // «down» goes to the newest message: the page behind is told to bring its own newest first (it had dropped them while earlier
    // ones were loaded above, and the conversation stopped at some past day — Oleg, 2026-11-22)
    down.addEventListener('click', () => {
        returning = false
        stick = true
        reading = null
        inputTop = null
        touchedAt = unseen = 0
        try { onNewest() } catch { /* the page may be gone */ }
        scroll.scrollTo({ top: scroll.scrollHeight, behavior: 'smooth' })
        refreshDown()
    })
    scroll.addEventListener('scroll', () => {
        if (root.hidden) return
        // A programmatic correction queues its own scroll event. On a fast
        // resize, layout may already have wrapped a second time when it runs.
        // Preserve the original mark until the new size is measured.
        if (inputTop === null && reading && !search.isOpen() &&
            (restoredTop === scroll.scrollTop || (layoutWidth && layoutWidth !== scroll.clientWidth))) return
        restoredTop = null
        inputTop = null
        const bottom = atBottom()
        if (Date.now() - touchedAt < USER_SCROLL_MS || search.isOpen()) stick = bottom
        rememberPosition()
        refreshDown(bottom)
        if (scroll.scrollTop < TOP_LOAD_PX) onOlder()
        if (bottom) onReachEnd()
    }, { passive: true })
    let seenIds = new Set()
    let byId = new Map()
    // a chat with unread messages opens where they begin, under a «Непрочитанные сообщения» bar (3.8.3, like Telegram);
    // a confirmed read of the visible messages retires the divider
    // the day mark above each message («Сегодня», «3 сентября»): MAX gives no date of its own (edit-window.js)
    let dayOf = new Map()
    let unreadAtOpen = 0
    let startId = ''

    // the menu of a message on a right click: answer, copy the text, open it in the messenger
    const menu = el('div', 'aic-menu')
    menu.hidden = true
    menu.setAttribute('role', 'menu')
    root.append(menu)
    function closeMenu() { menu.hidden = true }
    function item(label, icon, run, danger = false) {
        const b = el('button', `aic-menu-item${danger ? ' is-danger' : ''}`)
        b.type = 'button'
        b.setAttribute('role', 'menuitem')
        b.innerHTML = icon
        b.append(el('span', '', label))
        b.addEventListener('click', () => { closeMenu(); run() })
        menu.append(b)
    }
    const ICON_REPLY = '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M9 14L4 9l5-5"/><path d="M4 9h10.5a5.5 5.5 0 0 1 0 11H11"/></svg>'
    const ICON_COPY = '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><rect x="9" y="9" width="12" height="12" rx="2"/><path d="M5 15H4a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1h10a1 1 0 0 1 1 1v1"/></svg>'
    const ICON_EDIT = '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M12 20h9"/><path d="M16.5 3.5a2.12 2.12 0 0 1 3 3L7 19l-4 1 1-4z"/></svg>'
    const ICON_IMAGE = '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="3" width="18" height="18" rx="2"/><circle cx="9" cy="9" r="2"/><path d="m21 15-3.1-3.1a2 2 0 0 0-2.8 0L6 21"/></svg>'
    const ICON_SAVE = '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3v12"/><path d="m7 10 5 5 5-5"/><path d="M5 21h14"/></svg>'
    const ICON_TASK = '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="3" width="18" height="18" rx="4"/><path d="m8 12 3 3 5-6"/></svg>'
    const ICON_NOTE = '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M14 3H6a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V9z"/><path d="M14 3v6h6"/><path d="M8 13h8M8 17h5"/></svg>'
    const ICON_DELETE = '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M3 6h18"/><path d="M8 6V4h8v2"/><path d="M6 6l1 14a2 2 0 0 0 2 2h6a2 2 0 0 0 2-2l1-14"/></svg>'
    const ICON_OPEN = '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M14 4h6v6"/><path d="M20 4l-9 9"/><path d="M18 14v4a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h4"/></svg>'
    // a message that did not go: a click on its red mark takes it away
    list.addEventListener('click', (e) => {
        const mark = e.target.closest('[data-dismiss]')
        if (mark) { e.stopPropagation(); onDismissPending(mark.dataset.dismiss); return }
        // a click on a reaction under a message puts the same reaction (or takes it off), like in the messenger itself
        const pill = e.target.closest('.aic-reaction[data-e]')
        const rowEl = pill && pill.closest('.aic-row')
        const m = rowEl && byId.get(rowEl.dataset.id)
        if (!pill || !m || !onReact || m.kind === 'note' || !pill.dataset.e) return
        e.stopPropagation()
        said(onReact(m, pill.dataset.e), 'Реакция не поставилась')
    })
    list.addEventListener('contextmenu', (e) => {
        const rowEl = e.target.closest('.aic-row')
        const m = rowEl && byId.get(rowEl.dataset.id)
        if (!m) return
        e.preventDefault()
        menu.replaceChildren()
        // reactions of the messenger in a row on top, like Telegram and MAX (3.8.3); a second press takes one off
        const emojis = onReact && m.kind !== 'note' ? reactionsFor() : []
        if (emojis.length) {
            const row = el('div', 'aic-menu-reacts')
            for (const emoji of emojis) {
                const b = el('button', 'aic-menu-react', emoji)
                b.type = 'button'
                b.title = emoji
                b.addEventListener('click', () => { closeMenu(); said(onReact(m, emoji), 'Реакция не поставилась') })
                row.append(b)
            }
            menu.append(row)
        }
        if (!m.pending && canReply()) item('Ответить', ICON_REPLY, () => composer.replyTo(m))
        if (onEdit && m.out && m.text && canEdit(m, dayOf.get(m.id))) item('Изменить', ICON_EDIT, () => composer.edit(m))
        const selected = String(window.getSelection() || '').trim()
        if (selected || m.text) item(selected ? 'Копировать выделенное' : 'Копировать текст', ICON_COPY, () => navigator.clipboard.writeText(selected || m.text).catch(() => {}))
        // a picture (3.8.3): copied or saved in full size
        if (m.media && (m.kind === 'photo' || m.kind === 'sticker' || m.picture)) {
            item('Копировать картинку', ICON_IMAGE, () => fullPictureOf(m).then(copyPicture).catch(() => {}))
            item('Сохранить картинку', ICON_SAVE, () => fullPictureOf(m).then((src) => savePicture(src, m)).catch(() => {}))
        }
        // a task or a note made of the message (3.8.3): the main window makes them (renderer.js, «all-inbox-make»)
        const what = selected || m.text || m.name || ''
        const hasPictures = !selected && (m.album ? m.album.some(a => !a.video) : !!((m.kind === 'photo' && (m.media || m.picture)) || (m.kind === 'sticker' && m.media)))
        if (what) item('Создать задачу', ICON_TASK, () => document.dispatchEvent(new CustomEvent('all-inbox-make', { detail: { kind: 'task', text: what, from: q('.aic-title').textContent, done: flash } })))
        // a note keeps the message's pictures too, at full size (owner 2026-11-13: only the text went)
        if (what || hasPictures) {
            item('Создать заметку', ICON_NOTE, () => document.dispatchEvent(new CustomEvent('all-inbox-make', { detail: { kind: 'note', text: what, from: q('.aic-title').textContent, done: flash,
                pictures: hasPictures ? picturesOf(m) : Promise.resolve([]) } })))
        }
        item('Открыть в мессенджере', ICON_OPEN, onOpenInTab)
        if (onDelete && canDelete(m)) item('Удалить', ICON_DELETE, () => askDelete(m), true)
        menu.hidden = false
        const box = root.getBoundingClientRect()
        const x = Math.min(e.clientX - box.left, box.width - menu.offsetWidth - 8)
        const y = Math.min(e.clientY - box.top, box.height - menu.offsetHeight - 8)
        menu.style.left = `${Math.max(8, x)}px`
        menu.style.top = `${Math.max(8, y)}px`
    })
    // ── pictures: the full size from the tab, copied as PNG or saved through the main process (3.8.3) ──────────
    // every picture of a message at full size: each photo of an album, or the one photo
    async function picturesOf(m) {
        const list = m.album ? m.album.filter(a => !a.video).map((a) => ({ picture: a.picture, media: a.src })) : [m]
        const out = []
        for (const p of list) {
            const src = await fullPictureOf(p).catch(() => '')
            if (typeof src === 'string' && src.startsWith('data:image/')) out.push(src)
        }
        return out
    }
    async function fullPictureOf(m) {
        const full = m.picture ? await onPicture(m.picture).catch(() => '') : ''
        return full || m.media
    }
    function toPngBlob(src) {
        return new Promise((resolve, reject) => {
            const img = new Image()
            img.onload = () => {
                const c = document.createElement('canvas')
                c.width = img.naturalWidth
                c.height = img.naturalHeight
                c.getContext('2d').drawImage(img, 0, 0)
                c.toBlob((b) => (b ? resolve(b) : reject(new Error('no picture'))), 'image/png')
            }
            img.onerror = () => reject(new Error('no picture'))
            img.src = src
        })
    }
    async function copyPicture(src) {
        const blob = await toPngBlob(src)
        await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })])
        flash('Картинка скопирована')
    }
    // a short word at the bottom of the window: what just happened (3.8.3)
    const toast = el('div', 'aic-toast')
    toast.hidden = true
    toast.setAttribute('role', 'status')
    root.append(toast)
    let toastTimer = null
    function flash(text) {
        if (!text) return
        toast.textContent = text
        toast.hidden = false
        clearTimeout(toastTimer)
        toastTimer = setTimeout(() => { toast.hidden = true }, Math.max(2200, text.length * 55)) // a longer word stays longer
    }
    // A failed download should never navigate away or interrupt another conversation.
    const downloading = new Set()
    async function saveFile(m) {
        const owner = openingFor
        const key = JSON.stringify([chatId, m.id])
        if (downloading.has(key)) return
        downloading.add(key)
        flash('Скачиваю…')
        const got = await Promise.resolve(onFile(m.id, m)).catch(() => null).finally(() => downloading.delete(key))
        if (owner !== openingFor || root.hidden) return
        if (!got) { flash('Не удалось скачать файл. Повторите попытку или откройте сообщение в мессенджере.'); return }
        const name = got.name || m.name || 'Файл'
        // a picture sent as a file is looked at here, like a photo, and saved from the viewer as the file it is; it opened
        // in the PDF reader as a PDF made from it (3.15.1, Oleg: «свой jpg, отправленный файлом, открывается как PDF»)
        const mime = pictureFileMime(name, got.data)
        if (mime && !root.hidden) {
            let url
            try { url = dataToBlobUrl(got.data, mime) } catch { url = '' }
            if (url) {
                const label = [m.out ? 'Вы' : (m.author || q('.aic-title').textContent), name].filter(Boolean).join(' · ')
                lightbox.openPicture(url, label, () => document.dispatchEvent(new CustomEvent('all-inbox-save-file', { detail: { data: got.data, name, save: true, done: flash } })))
                return
            }
        }
        document.dispatchEvent(new CustomEvent('all-inbox-save-file', { detail: { data: got.data, name, done: flash } }))
    }
    function savePicture(src, m) {
        const name = String(m.name || '').trim() || `Изображение_${new Date().toISOString().slice(0, 19).replace(/[-:T]/g, '')}`
        document.dispatchEvent(new CustomEvent('all-inbox-save-picture', { detail: { src, name, done: flash } }))
    }

    // ── the card of a channel or group, opened from the header ──────────────────────────────────────────────────
    const infoBox = el('div', 'aic-info')
    infoBox.hidden = true
    root.append(infoBox)
    const closeInfo = () => { infoBox.hidden = true }
    // a group with topics: the topics are chips under the header; «Все» is the old feed with all of them together
    const topicsBar = q('.aic-topics')
    let topicsKey = ''
    // the row of topics: wheel and drag move it sideways, the edges fade where there is more (no scroll bar)
    const edgeFade = () => {
        const max = topicsBar.scrollWidth - topicsBar.clientWidth
        topicsBar.classList.toggle('can-left', topicsBar.scrollLeft > 4)
        topicsBar.classList.toggle('can-right', topicsBar.scrollLeft < max - 4)
    }
    topicsBar.addEventListener('scroll', edgeFade, { passive: true })
    topicsBar.addEventListener('wheel', (e) => {
        if (topicsBar.scrollWidth <= topicsBar.clientWidth) return
        e.preventDefault()
        topicsBar.scrollLeft += Math.abs(e.deltaX) > Math.abs(e.deltaY) ? e.deltaX : e.deltaY
    }, { passive: false })
    let drag = null
    topicsBar.addEventListener('pointerdown', (e) => { if (e.button === 0 && !e.target.closest('input')) drag ={ x: e.clientX, left: topicsBar.scrollLeft, moved: false } })
    window.addEventListener('pointermove', (e) => {
        if (!drag) return
        const dx = e.clientX - drag.x
        if (!drag.moved && Math.abs(dx) < 5) return
        drag.moved = true
        topicsBar.classList.add('is-dragging')
        topicsBar.scrollLeft = drag.left - dx
    })
    window.addEventListener('pointerup', () => {
        if (!drag) return
        const moved = drag.moved
        drag = null
        topicsBar.classList.remove('is-dragging')
        // a drag is not a click on the chip under the pointer
        if (moved) topicsBar.addEventListener('click', (e) => e.stopPropagation(), { capture: true, once: true })
    })
    // a name typed right in the row of topics: a new topic («+») or a new name for one (right click on it), 3.15.1
    let topicTyping = null // the list to draw once the typing is over: the row is not redrawn under the person's hands
    function askTopicName(anchor, initial, done) {
        const input = el('input', 'aic-topic-input')
        input.type = 'text'
        input.maxLength = 128
        input.placeholder = 'Название темы'
        input.value = initial || ''
        topicTyping = topicTyping || { list: null, active: '' }
        anchor.replaceWith(input)
        input.focus()
        input.select()
        let finished = false
        const finish = async (ok) => {
            if (finished) return
            finished = true
            const name = input.value.trim()
            input.disabled = true
            if (ok && name && name !== (initial || '')) await done(name)
            const later = topicTyping
            topicTyping = null
            topicsKey = ''
            if (later && later.list) setTopics(later.list, later.active)
            else if (input.isConnected) setTopics(lastTopics.list, lastTopics.active, true)
        }
        input.addEventListener('keydown', (e) => {
            e.stopPropagation()
            if (e.key === 'Enter') { e.preventDefault(); finish(true) }
            if (e.key === 'Escape') { e.preventDefault(); finish(false) }
        })
        input.addEventListener('blur', () => finish(false))
    }
    async function editTopic(op, id, name) {
        const res = await Promise.resolve(onTopicEdit(op, id, name)).catch(() => null)
        if (res && res.ok) flash(op === 'create' ? `Тема «${name}» создана` : `Тема переименована: «${name}»`)
        else flash(TOPIC_ERRORS[(res && res.error) || 'failed'] || TOPIC_ERRORS.failed)
    }
    let lastTopics = { list: [], active: '' }
    function setTopics(list, activeTitle, force = false) {
        const items = Array.isArray(list) ? list : []
        lastTopics = { list: items, active: activeTitle || '' }
        if (topicTyping) { topicTyping.list = items; topicTyping.active = activeTitle || ''; return }
        const editable = !!onTopicEdit && canTopicEdit()
        const key = JSON.stringify([items.map((t) => [t.id, t.title, t.unread]), activeTitle || '', editable])
        if (key === topicsKey && !force) return
        topicsKey = key
        topicsBar.hidden = !items.length || !onTopic
        if (topicsBar.hidden) return
        const chip = (id, title, unread, on) => {
            const b = el('button', 'aic-topic' + (on ? ' is-on' : ''))
            b.type = 'button'
            b.setAttribute('role', 'tab')
            b.setAttribute('aria-selected', on ? 'true' : 'false')
            b.append(el('span', 'aic-topic-name', cleanTopicTitle(title)))
            if (unread > 0) b.append(el('span', 'aic-topic-n', unread > 99 ? '99+' : String(unread)))
            b.addEventListener('click', () => { if (!on) onTopic(id) })
            // a topic is renamed from a right click on it, as in Telegram's own menu
            if (id && editable) {
                b.title = 'Правая кнопка — переименовать'
                b.addEventListener('contextmenu', (e) => {
                    e.preventDefault()
                    askTopicName(b, cleanTopicTitle(title), (name) => editTopic('rename', id, name))
                })
            }
            return b
        }
        const active = String(activeTitle || '')
        const chips = [chip('', 'Все', 0, !active), ...items.map((t) => chip(t.id, t.title, t.unread, !!active && cleanTopicTitle(active) === cleanTopicTitle(t.title)))]
        if (editable) {
            const add = el('button', 'aic-topic aic-topic-add', '+')
            add.type = 'button'
            add.title = 'Новая тема'
            add.setAttribute('aria-label', 'Новая тема')
            add.addEventListener('click', () => askTopicName(add, '', (name) => editTopic('create', '', name)))
            chips.push(add)
        }
        topicsBar.replaceChildren(...chips)
        // the chosen topic is brought into view; the faded edges are set once the row has its width
        requestAnimationFrame(() => {
            const on = topicsBar.querySelector('.aic-topic.is-on')
            if (on) on.scrollIntoView({ inline: 'center', block: 'nearest' })
            edgeFade()
        })
    }
    // a channel, a group, a person or a bot has a card; the chat with oneself does not
    let hasCard = false
    async function toggleInfo() {
        if (!onInfo || !canInfo() || !hasCard) return
        if (!infoBox.hidden) { closeInfo(); return }
        const d = describeInfo(await Promise.resolve(onInfo()).catch(() => null))
        if (!d.title) { flash('Об этом чате нечего показать, откройте его в мессенджере'); return }
        const card = el('div', 'aic-info-card')
        card.append(el('div', 'aic-info-title', d.title), el('div', 'aic-info-sub', d.subtitle))
        if (d.about) card.append(el('div', 'aic-info-about', d.about))
        if (d.link) {
            const row = el('div', 'aic-info-link')
            row.append(el('span', '', d.link))
            const copy = el('button', 'aic-info-btn', 'Копировать')
            copy.type = 'button'
            copy.addEventListener('click', () => navigator.clipboard.writeText(d.link).then(() => flash('Ссылка скопирована')).catch(() => {}))
            row.append(copy)
            card.append(row)
        }
        const open = el('button', 'aic-info-open', 'Открыть в мессенджере')
        open.type = 'button'
        open.addEventListener('click', () => { closeInfo(); onOpenInTab() })
        card.append(open, el('div', 'aic-info-hint', 'Остальные действия (отписаться, заблокировать, настройки) — в самом мессенджере'))
        infoBox.replaceChildren(card)
        infoBox.hidden = false
        // the focus goes into the card: Esc closes it (and not the whole chat), and the keyboard starts from it
        card.tabIndex = -1
        card.focus()
    }
    infoBox.addEventListener('mousedown', (e) => { if (e.target === infoBox) closeInfo() })
    infoBox.addEventListener('keydown', (e) => { if (e.key === 'Escape') { e.stopPropagation(); closeInfo(); q('.aic-who')?.focus?.() } })
    root.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !infoBox.hidden) { e.stopPropagation(); closeInfo() } })
    q('.aic-who').addEventListener('click', toggleInfo)

    // ── deleting (3.8.3): asked first; the message leaves our window only when it is gone in the messenger ──────
    const askBox = el('div', 'aic-ask')
    askBox.hidden = true
    root.append(askBox)
    function askDelete(m) {
        askBox.replaceChildren()
        const card = el('div', 'aic-ask-card')
        card.setAttribute('role', 'dialog')
        card.append(el('div', 'aic-ask-title', 'Удалить сообщение?'))
        let forAll = null
        if (m.out && !chatIsSaved) {
            const lab = el('label', 'aic-ask-check')
            forAll = el('input')
            forAll.type = 'checkbox'
            forAll.checked = true
            lab.append(forAll, el('span', '', 'Удалить у всех'))
            card.append(lab)
        } else card.append(el('div', 'aic-ask-text', 'Сообщение удалится у вас.'))
        const row = el('div', 'aic-ask-actions')
        const cancel = el('button', 'aic-ask-btn', 'Отмена')
        const ok = el('button', 'aic-ask-btn is-danger', 'Удалить')
        cancel.type = 'button'
        ok.type = 'button'
        cancel.addEventListener('click', () => { askBox.hidden = true })
        ok.addEventListener('click', () => { askBox.hidden = true; said(onDelete(m, !!(forAll && forAll.checked)), 'Не удалось удалить сообщение') })
        row.append(cancel, ok)
        card.append(row)
        askBox.append(card)
        askBox.hidden = false
        // the safe answer under Enter; deleting is a deliberate click
        cancel.focus()
    }
    askBox.addEventListener('mousedown', (e) => { if (e.target === askBox) askBox.hidden = true })
    askBox.addEventListener('keydown', (e) => {
        if (e.key !== 'Escape') return
        // only the question goes; the conversation stays open (Esc reached the window and closed it too)
        e.preventDefault()
        e.stopPropagation()
        askBox.hidden = true
        composer.focus()
    })

    document.addEventListener('mousedown', (e) => { if (!menu.hidden && !menu.contains(e.target)) closeMenu() })
    document.addEventListener('keydown', (e) => { if (e.key === 'Escape') closeMenu() })
    scroll.addEventListener('scroll', closeMenu, { passive: true })
    // Text wrapping, the composer and late media can all change the layout
    // without an update from the messenger. Correct the position before paint.
    const keepPosition = new ResizeObserver(() => {
        if (root.hidden || !scroll.clientHeight) return
        layoutWidth = scroll.clientWidth
        if (acceptPendingScroll()) return
        if (stick) scroll.scrollTop = scroll.scrollHeight
        else if (reading) restoreMessageMark(reading)
    })
    keepPosition.observe(list)
    keepPosition.observe(scroll)

    // a photo opens on the whole window, with every photo of the chat to go through
    function zoom(m, src, picture = '') { lightbox.open(galleryOf(lastRows), src, q('.aic-title').textContent, picture) }
    function closeZoom() { lightbox.hide() }
    let openingMotion = null

    return {
        revealNotice,
        flash,
        locating(on) {
            q('.aic-head').classList.toggle('is-locating', on)
            root.setAttribute('aria-busy', String(on))
        },
        capturePosition() {
            return { mark: topMessageMark(), top: scroll.scrollTop, unseen, startId, composer: composer.navigationState() }
        },
        restorePosition(saved) {
            composer.restoreNavigation(saved.composer)
            unseen = saved.unseen
            if (!saved.mark || !restoreMessageMark(saved.mark)) scroll.scrollTop = saved.top
            stick = false
            returning = !!saved.mark
            restoredTop = scroll.scrollTop
            rememberPosition()
            refreshDown()
        },
        revealPost(id) {
            return revealRow(lastRows.find(row => row.id === id || row.album?.some(item => item.mid === id)))
        },
        updatePhoto(chat) {
            if (!root.hidden && chat.id === openingFor.chat?.id && !chat.icon) contactPhoto(q('.aic-ava'), chat.avatar, initials(chat.title))
        },
        show(chat, service = '', thread = 0, backTitle = '', saved = null) {
            const switching = !root.hidden && openingFor.chat?.id !== chat.id
            root.hidden = false
            openingFor = { chat, service }
            q('.aic-back').hidden = !backTitle
            q('.aic-back').title = backTitle ? 'Назад к «' + backTitle + '» (Esc)' : 'Назад (Esc)'
            q('.aic-head').classList.remove('is-locating')
            root.removeAttribute('aria-busy')
            closeMenu()
            toast.hidden = true
            toggleBackgrounds(false)
            syncBackground()
            // the split's own layer (zone placeholders, handles) lies over the page above everything; while our
            // window is open it steps aside, or in three columns the window can't be clicked (3.8.3)
            document.body.classList.add('all-inbox-chat-open')
            document.dispatchEvent(new CustomEvent('close-all-popups'))
            lastSig = null
            stick = true
            returning = false
            reading = null
            restoredTop = null
            layoutWidth = 0
            inputTop = null
            touchedAt = 0
            player.reset()
            round.stop()
            videoToken++
            floatingDay.reset()
            anchored = false
            search.reset()
            cancelQuote()
            lastRows = []
            bubbles.clear()
            seenIds = new Set()
            unseen = 0
            unreadAtOpen = Math.max(0, Number(chat.unread) || 0)
            pendingNotice = chat.notice ? { notice: chat.notice, until: Date.now() + 5000 } : null
            startId = saved?.startId || ''
            list.replaceChildren(openingMark(chat, service))
            // The first open already fades the whole panel in. For subsequent
            // switches fade just the content without forcing synchronous layout.
            openingMotion?.cancel()
            if (switching && !window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
                openingMotion = scroll.animate([{ opacity: .65 }, { opacity: 1 }], { duration: 160, easing: 'ease-out' })
            }
            q('.aic-title').textContent = chat.title
            q('.aic-sub').textContent = chat.messengerName
            const ava = q('.aic-ava')
            const photo = ava.querySelector('img.contact-photo')
            if (!switching && chatId === chat.id && !chat.icon && photo && photo.getAttribute('src') === chat.avatar) {
                ava.querySelector('.ai-service')?.remove()
            } else ava.replaceChildren()
            ava.className = `aic-ava${chat.icon ? ` is-icon is-${chat.icon}` : ''}`
            if (chat.icon === 'saved') ava.innerHTML = '<svg width="20" height="20" viewBox="0 0 24 24" fill="currentColor"><path d="M6 3h12a1 1 0 0 1 1 1v17l-7-4.2L5 21V4a1 1 0 0 1 1-1z"/></svg>'
            else contactPhoto(ava, chat.avatar, initials(chat.title))
            if (chat.messengerIcon) { const mark = el('img', 'ai-service'); mark.src = chat.messengerIcon; mark.alt = ''; ava.append(mark) }
            chatId = thread ? chat.id + '::topic:' + thread : chat.id
            chatIsSaved = chat.icon === 'saved'
            // the photos of the previous chat do not stay over this one
            closeZoom()
            // a question about a message of the previous chat must not stay to act on this one
            askBox.hidden = true
            composer.reset(drafts.take(chatId))
            composer.setVisible(false)
            // the card of the previous chat must not stay over this one
            closeInfo()
            topicsKey = ''
            topicTyping = null
            topicsBar.hidden = true
            hasCard = !!(onInfo && canInfo() && (chat.kind === 'group' || chat.kind === 'channel' || chat.kind === 'user' || chat.kind === 'bot'))
            q('.aic-who').classList.toggle('is-clickable', hasCard)
            shownOnce = false
        },
        // «печатает…» in the header in the accent colour, with its dots, like in Telegram
        setSubtitle(text) {
            if (!text) return
            const sub = q('.aic-sub')
            if (sub.textContent === text) return
            sub.textContent = text
            sub.classList.toggle('is-typing', /печата|набира|записыва|typing|recording/i.test(text))
            // «в сети» in the accent, like Telegram
            sub.classList.toggle('is-online', /^(в сети|online)(?:$|[\s,·])/i.test(text))
        },
        update(rows, sig, currentUnread) {
            // The cached list may end exactly at the saved message. Catch up
            // with posts that arrived while away before resuming auto-scroll.
            const preserveReturn = returning
            returning = false
            if (sig === lastSig) return
            acceptPendingScroll()
            const nearBottom = stick || (!preserveReturn && atBottom()) || !lastSig
            const fromBottom = scroll.scrollHeight - scroll.scrollTop
            // the message at the top of the view and how far under the top edge it stands: the place is kept by this message, not by
            // the distance to the bottom — pictures and previews that settle above change that distance (Oleg, 2026-11-22: jumps)
            const held = nearBottom ? null : reading || topMessageMark()
            const reset = lastSig === null
            lastSig = sig
            lastRows = rows
            const nodes = []
            if (!rows.length) nodes.push(el('div', 'aic-loading', 'Сообщений пока нет'))
            // a group chat (names of authors) gets avatars next to the groups, like Telegram; private chats do not
            const isGroup = isGroupChat(rows)
            const playable = canPlay()
            const ctx = { isGroup, onLink, onZoom: zoom, onOpenInTab, onQuote, onReply: canReply() ? (m) => composer.replyTo(m) : null,
                onVoice: playable ? onVoice : null, onSeek: (m, part) => player.seek(m.id, part), onVideo: playable ? onVideo : null, playerState: player.state,
                onFile: onFile && canFile() ? saveFile : null,
                onVote: onVote && canVote() ? vote : null, isVoting: (id) => voting.has(id),
                onTranscribe: onTranscribe && canTranscribe() ? onTranscribe : null, transcripts }
            const mode = [isGroup, playable, !!ctx.onReply, !!ctx.onFile, !!ctx.onVote, !!ctx.onTranscribe].join('|')
            const previous = !reset && mode === bubbleMode ? bubbles : null
            bubbleMode = mode
            bubbles = new Map()
            byId = new Map()
            dayOf = new Map()
            let dayLabel = ''
            incoming = []
            const firstDraw = !seenIds.size
            // A list snapshot can predate the newest WhatsApp history. Align both the
            // divider and the down button once, without scrolling again on later polls.
            if (firstDraw && Number.isSafeInteger(currentUnread) && currentUnread >= 0) unreadAtOpen = currentUnread
            const openAtUnread = firstDraw && rows.length > 0 && unreadAtOpen > 0
            if (openAtUnread) startId = firstUnreadId(rows, unreadAtOpen)
            let startBar = null
            let arrived = 0
            const ids = new Set()
            // new means below the newest message already seen: earlier ones loaded above are history, not news (they
            // counted in the «down» button and slid in as new, 3.8.3 check)
            let lastSeenAt = -1
            rows.forEach((r, i) => { if (r.id && seenIds.has(r.id)) lastSeenAt = i })
            rows.forEach((r, i) => {
                if (r.type === 'day') { dayLabel = r.label; const day = el('div', 'aic-day'); day.append(el('span', '', r.label)); nodes.push(day); return }
                // an event in the chat: a small note in the middle, like Telegram's service messages
                if (r.type === 'note') { const note = el('div', r.topic ? 'aic-note is-topic' : 'aic-note'); note.append(el('span', '', r.text)); nodes.push(note); return }
                const message = withFrame(r)
                const prior = r.id && !ids.has(r.id) && previous?.get(r.id)
                const node = prior && samePayload(prior.message, message) ? prior.node : renderMessage(message, ctx)
                if (!r.out && !r.pending && r.type === 'msg') incoming.push(node)
                if (r.id) bubbles.set(r.id, { message, node })
                if (startId && r.id === startId) {
                    startBar = el('div', 'aic-unread-bar')
                    startBar.append(el('span', '', 'Непрочитанные сообщения'))
                    nodes.push(startBar)
                }
                ids.add(r.id)
                byId.set(r.id, r)
                dayOf.set(r.id, dayLabel)
                // what came in since the last look slides in softly, like in Telegram
                if (!firstDraw && !seenIds.has(r.id) && lastSeenAt >= 0 && i > lastSeenAt) { node.classList.add('is-new'); if (!r.out && !r.pending) arrived++ }
                nodes.push(node)
            })
            seenIds = ids
            list.classList.toggle('is-group', isGroup)
            if (previous) syncMessageNodes(list, nodes)
            else list.replaceChildren(...nodes)
            // Reattach a playing video only if its message changed.
            round.reattach(list)
            search.refresh()
            if (!nearBottom && arrived) unseen += arrived
            if (pendingNotice && revealNotice()) return
            if (pendingQuote && revealRow(quoteRow(lastRows, pendingQuote.message))) return
            if (openAtUnread && startBar) {
                // the first unread message near the top of the window; the «down» button counts what is below
                stick = false
                unseen = unreadAtOpen
                scroll.scrollTop = Math.max(0, startBar.getBoundingClientRect().top - scroll.getBoundingClientRect().top + scroll.scrollTop - 12)
                rememberPosition()
                refreshDown()
                return
            }
            // stay at the bottom for new messages; keep the place when earlier ones load above
            if (nearBottom) scroll.scrollTop = scroll.scrollHeight
            else if (!held || !restoreMessageMark(held)) scroll.scrollTop = scroll.scrollHeight - fromBottom
            rememberPosition()
            refreshDown()
        },
        // the tab shows another chat: nothing of it is drawn and nothing can be sent until the right one is open
        setAnchored(value) {
            if (anchored === value) return
            anchored = value
            refreshDown()
        },
        setMismatch(on, openTitle) {
            const warn = q('.aic-warn')
            // another chat in the tab: said plainly; the chat still opening: the turning mark, no words
            warn.hidden = !(on && openTitle)
            warn.textContent = on && openTitle ? `Во вкладке сейчас открыт другой чат: «${openTitle}». Отправка выключена.` : ''
            composer.setBlocked(on)
            if (on) {
                lastSig = null
                round.stop()
                if (openTitle) list.replaceChildren()
                else if (!list.querySelector('.aic-opening')) list.replaceChildren(openingMark(openingFor.chat, openingFor.service))
            }
        },
        // the chat has not shown up for a while: said plainly, with the way out, instead of turning forever
        setStuck() {
            const box = list.querySelector('.aic-opening')
            if (!box || box.classList.contains('is-stuck')) return
            list.replaceChildren(stuckCard(openingFor.chat, openingFor.service, { onReload: onReloadTab, onOpenInTab }))
        },
        // the tab is reloaded from the card above: the chat is shown opening again
        setOpening() {
            lastSig = null
            list.replaceChildren(openingMark(openingFor.chat, openingFor.service))
        },
        confirmRead() {
            unreadAtOpen = 0
            if (!startId) return
            startId = ''
            list.querySelector('.aic-unread-bar')?.remove()
        },
        setCanWrite(on) {
            const firstShow = on && !shownOnce
            composer.setVisible(on)
            if (on) shownOnce = true
            // as in Telegram: the chat opens ready to type (the field was focused while still hidden, which did nothing)
            if (firstShow && !root.hidden) {
                const a = document.activeElement
                if (!a || a === document.body || a.closest?.('.ai-row, .aic')) composer.focus()
            }
        },
        // words and pictures put into the message field (a note sent on from the notes window)
        prefill: (p) => composer.prefill(p && p.text, p && p.files),
        // a pressed reaction: only that message's reactions change, at once
        showReactions(id, items) { bubbles.delete(id); return patchReactions(list, id, items) },
        hide() {
            cancelQuote()
            player.reset()
            round.stop()
            videoToken++
            closeZoom()
            closeMenu()
            closeInfo()
            askBox.hidden = true
            toggleBackgrounds(false)
            root.hidden = true
            document.body.classList.remove('all-inbox-chat-open')
            openingMotion?.cancel()
            floatingDay.reset()
            search.reset()
            lastRows = []
            incoming = []
            byId.clear()
            dayOf.clear()
            bubbles.clear()
            seenIds.clear()
            roundFrames.clear()
            reading = pendingNotice = null
            list.replaceChildren()
        },
        setTopics,
        isShown: () => !root.hidden,
        // the person really sees the newest messages: our window on screen, Centrio in focus, the conversation at its end
        isReading: () => !root.hidden && scroll.clientHeight > 0 && !lightbox.isOpen() && infoBox.hidden &&
            document.visibilityState === 'visible' && atBottom(),
        // the person is at the newest messages (not reading above): the tab behind may be brought to its newest too
        isAtBottom: () => !root.hidden && atBottom()
    }
}

module.exports = { createChatView }
