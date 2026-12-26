'use strict'
// «Все мессенджеры» (3.8, first version): one list of the chats of every open messenger, freshest first. A click opens
// that chat in its own tab next to the list — replies, files and voice stay in the messenger's real interface.
// The lists are read from the tabs' pages (adapters.js) only while the panel is open; nothing leaves the computer.
const { isAway, isHidden, onAttentionChange } = require('../window-attention')
const { createRefreshGate } = require('./refresh-events')
const { adapterFor } = require('./adapters')
const { visibleMessengers } = require('../team-strict')
const { getVisibleMessengerIds } = require('../focused-messenger')
const { contactPhoto } = require('./contact-photo')
const { withListMemo, resolveListAvatars } = require('./list-memo')
const { mergeInbox, filterInbox } = require('./merge')
const { syncMessageNodes, visibleChats } = require('./message-list')
const { notifiedChat } = require('./notice')
const { showTeamNotice } = require('../team-toast')
const { attachPanelResize } = require('./panel-resize')
const { createChatController, clickAt } = require('./chat-controller')
const { chatAdapterFor } = require('./chat-adapters')
const { createTabHomes } = require('./tab-home')
const { loadingState } = require('./loading-state')
const { sharedDrafts } = require('./drafts')
const { kindFromSubtitle, createChannelMemory, withChannelKinds } = require('./channel-memory')
const { createFolderBar, FOLDER_PREFIX } = require('./folders-ui')
const { attachFolderRail } = require('./folder-rail')
const { acceptChats, holdOrder } = require('./list-stability')
const { createTimeMemory } = require('./time-memory')
const { SIGNED_OUT, nextSignedOut } = require('./signed-out')

// remembered channels (MAX does not mark them in its list): a small JSON in this computer's local storage
const channelMemory = createChannelMemory({
    get: (key) => JSON.parse(readStorage(key, 'null')),
    set: (key, value) => writeStorage(key, JSON.stringify(value))
})

// every messenger is read this often; each one shows the moment it answers, a slow one never holds the others up
const POLL_MS = 2000
// Centrio behind another window reads its chats this seldom; hidden or minimised, not at all (3.8.3 check: the lists
// of all messengers came every 2 seconds, about a megabyte a second, all day long)
const AWAY_POLL_MS = 10000
const READ_TIMEOUT_MS = 2500
const NOTICE_SETTLE_MS = 350
const OPEN_KEY = 'centrio-all-inbox-open'
const FILTER_KEY = 'centrio-all-inbox-filter'
const SOURCE_KEY = 'centrio-all-inbox-source'
// «Избранное» and other chats drawn with an icon of their own
const CHAT_ICONS = {
    saved: '<svg width="22" height="22" viewBox="0 0 24 24" fill="currentColor"><path d="M6 3h12a1 1 0 0 1 1 1v17l-7-4.2L5 21V4a1 1 0 0 1 1-1z"/></svg>'
}
const TAB_SETTLE_MS = 450
const LOCATE_TIMEOUT_MS = 8000
const PATHS_KEY = 'centrio-all-inbox-paths'
const WARM_CLASS = 'inbox-warm'
const FILTERS = ['all', 'unread', 'personal', 'groups', 'channels']
const SKELETON_ROWS = 9
// the messengers whose loading is told in the list (loading-state.js)
const LOADING_SAID_FOR = new Set(['whatsapp', 'telegram', 'max'])
const SLIDE_MS = 180
// the rows stay in their places while the mouse moves over the list; resting this long, it lets the list catch up
const HOLD_IDLE_MS = 2500
const ICONS = {
    sent: '<svg width="15" height="11" viewBox="0 0 15 11" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M1.5 6l3 3 6.5-7.5"/></svg>',
    read: '<svg width="17" height="11" viewBox="0 0 17 11" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M1.5 6l3 3 6.5-7.5M8 8.6l.9.9 6.5-7.5"/></svg>',
    pin: '<svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor"><path d="M14.5 2.6a1 1 0 0 1 1.4 0l5.5 5.5a1 1 0 0 1 0 1.4l-1.2 1.2a2 2 0 0 1-2 .5l-3 3 .2 3.3a1 1 0 0 1-1.7.8l-3.2-3.2-4.6 4.6a.9.9 0 0 1-1.3-1.3l4.6-4.6-3.2-3.2a1 1 0 0 1 .8-1.7l3.3.2 3-3a2 2 0 0 1 .5-2z"/></svg>',
    muted: '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M11 5L6 9H3v6h3l5 4z" fill="currentColor"/><path d="M22 9l-6 6M16 9l6 6"/></svg>'
}

const { runInTab } = require('./tab-read')

function readStorage(key, fallback) {
    try { return localStorage.getItem(key) || fallback } catch { return fallback }
}
function writeStorage(key, value) {
    try { localStorage.setItem(key, value) } catch {}
}

function initials(title) {
    const words = String(title || '').replace(/[^\p{L}\p{N}\s]/gu, ' ').trim().split(/\s+/).filter(Boolean)
    return ((words[0] || '?')[0] + (words[1] ? words[1][0] : '')).toUpperCase()
}

function icon(name, cls) {
    const span = document.createElement('span')
    span.className = cls
    span.innerHTML = ICONS[name]
    return span
}

// the title with the searched part marked, built from text nodes (titles come from web pages)
function titleNode(chat) {
    const span = el('span', 'ai-title')
    const m = chat.match
    if (!m) { span.textContent = chat.title; return span }
    span.append(chat.title.slice(0, m.start), el('mark', 'ai-hit', chat.title.slice(m.start, m.start + m.length)), chat.title.slice(m.start + m.length))
    return span
}

// a steady colour per name for avatars without a picture
function toneOf(title) {
    let h = 7
    for (const ch of String(title)) h = (h * 31 + ch.codePointAt(0)) | 0
    return String(Math.abs(h) % 7)
}

function el(tag, cls, text) {
    const node = document.createElement(tag)
    if (cls) node.className = cls
    if (text != null) node.textContent = text
    return node
}

/**
 * @param {{ state: object, switchTab: (id: string) => void, tGet?: (key: string, fallback: string) => string,
 *   ipcRenderer: { send: Function, invoke: Function }, canOpen?: (opts: { quiet: boolean }) => boolean }} deps
 * canOpen: the PRO and on/off check of access.js; quiet = no upgrade window (opening by itself at start-up)
 */
function createAllInbox({ state, switchTab, wakeTab, tGet, ipcRenderer, canOpen, openInSplit, store = null }) {
    // a word the language has not got shows as its fallback (tGet gives the key back for a missing one)
    const t = (key, fallback) => {
        if (typeof tGet !== 'function') return fallback
        const full = `v380.allInbox.${key}`
        const got = tGet(full)
        return typeof got === 'string' && got && got !== full ? got : fallback
    }
    const button = document.getElementById('allInboxBtn')
    const panel = document.getElementById('allInboxPanel')
    if (!button || !panel) return null

    const listEl = panel.querySelector('.ai-list')
    const searchEl = panel.querySelector('.ai-search')
    const countEl = panel.querySelector('.ai-count')
    const badgeEl = button.querySelector('.ai-badge')
    const filterButtons = [...panel.querySelectorAll('[data-ai-filter]')]
    const rail = attachFolderRail({ panel, store, foldersLabel: t('folders', 'Папки') })

    let open = false
    let timer = null
    const reads = new Map()
    const snapshots = new Map()
    const unreadByAccount = new Map()
    let paintFrame = 0
    let sources = []
    const lastChats = new Map()
    const services = new Map()
    const savedFilter = readStorage(FILTER_KEY, 'all')
    let filter = FILTERS.includes(savedFilter) || String(savedFilter).startsWith(FOLDER_PREFIX) ? savedFilter : 'all'
    let loadedOnce = false
    let folderBar = null
    // a list the person changed (filter, search, messenger) is drawn at once, without sliding
    let quietOnce = false
    const clearEl = panel.querySelector('.ai-search-clear')
    let source = readStorage(SOURCE_KEY, '')
    let lastListSig = ''
    let rowCache = new Map()
    const sourcesEl = document.createElement('div')
    sourcesEl.className = 'ai-sources'
    sourcesEl.setAttribute('role', 'toolbar')
    sourcesEl.setAttribute('aria-label', t('sources', 'Мессенджеры'))
    // the messengers that do not fit are reached by arrows at the ends of the row (Oleg, 2026-11-12: only four were seen,
    // nothing told the row scrolls); a fade marks the side where more are hidden
    const sourcesWrap = document.createElement('div')
    sourcesWrap.className = 'ai-sources-wrap'
    const sourceArrows = ['prev', 'next'].map((side) => {
        const b = document.createElement('button')
        b.type = 'button'
        b.className = `ai-sources-arrow is-${side}`
        b.tabIndex = -1
        b.setAttribute('aria-label', side === 'prev' ? t('sourcesPrev', 'Назад') : t('sourcesNext', 'Ещё мессенджеры'))
        b.innerHTML = `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="${side === 'prev' ? 'M15 6l-6 6 6 6' : 'M9 6l6 6-6 6'}"/></svg>`
        b.addEventListener('click', () => sourcesEl.scrollBy({ left: (side === 'prev' ? -1 : 1) * sourcesEl.clientWidth * 0.8, behavior: 'smooth' }))
        return b
    })
    sourcesWrap.append(sourceArrows[0], sourcesEl, sourceArrows[1])
    panel.querySelector('.ai-tools')?.append(sourcesWrap)
    function updateSourceEnds() {
        const more = sourcesEl.scrollWidth - sourcesEl.clientWidth > 2
        const atStart = sourcesEl.scrollLeft <= 2
        const atEnd = sourcesEl.scrollLeft >= sourcesEl.scrollWidth - sourcesEl.clientWidth - 2
        sourcesWrap.classList.toggle('has-prev', more && !atStart)
        sourcesWrap.classList.toggle('has-next', more && !atEnd)
    }
    sourcesEl.addEventListener('scroll', updateSourceEnds, { passive: true })
    if (typeof ResizeObserver === 'function') new ResizeObserver(updateSourceEnds).observe(sourcesEl)
    // the rows of filters and messengers scroll sideways with the ordinary mouse wheel
    for (const strip of [sourcesEl, panel.querySelector('.ai-filters')]) {
        strip?.addEventListener('wheel', (e) => {
            if (strip.getAttribute('aria-orientation') === 'vertical') return
            if (Math.abs(e.deltaY) <= Math.abs(e.deltaX) || strip.scrollWidth <= strip.clientWidth) return
            e.preventDefault()
            strip.scrollLeft += e.deltaY
        }, { passive: false })
    }
    let activeId = ''
    // each click on a chat gets its number; a slower earlier click, or one the person has since closed, gives up
    let openToken = 0
    let paths = {}
    try { paths = JSON.parse(readStorage(PATHS_KEY, '{}')) || {} } catch { paths = {} }
    const contentArea = document.getElementById('contentArea')
    // a chat whose open window says «… подписчиков» / «… участников» is a channel / group from now on (channel-memory.js)
    const onSubtitle = (chat, subtitle) => {
        const kind = kindFromSubtitle(subtitle)
        if (!chat || !kind || channelMemory.kindOf(chat.messengerId, chat.title) === kind) return
        channelMemory.remember(chat.messengerId, chat.title, kind)
        lastListSig = ''
        render()
    }
    // the chat each messenger's tab had open before ours was opened in it (tab-home.js)
    const tabHomes = createTabHomes({ run: (id, code) => { const v = webviewOf(id); return v ? runInTab(v, code, READ_TIMEOUT_MS) : Promise.resolve(null) } })
    const chats = contentArea ? createChatController({ state, webviewOf: (id) => document.getElementById(`webview-${id}`), host: contentArea, ipcRenderer, onSubtitle, onClosed: () => { openToken++ },
        onNavigate: chat => {
            openToken++
            activeId = chat.id
            for (const row of listEl.querySelectorAll('.ai-row')) row.classList.toggle('is-active', row.dataset.id === activeId)
        },
        // Ask just the tab that acknowledged the read. The usual poll covers a read already in flight.
        onRead: (id) => { if (open && loadedOnce) readAll(id) },
        // the right chat not in the tab: it is opened again (chat-controller.js); the second time not by a remembered address
        onReopen: (chat, attempt) => {
            const token = openToken
            const stale = () => token !== openToken || !open || chat.id !== activeId
            return bringTabToChat(chat, { stale, remember: true, forget: attempt > 1 })
        },
        // «Открыть в мессенджере» from a split: the messenger comes into the focused pane
        onOpenTab: (chat) => {
            if (state.splitMode || state.activeTabId !== chat.messengerId) switchTab(chat.messengerId)
            // a chat read by its id (4.0) is not open in the tab: it is opened there now, and stays (tab-home.js letGo)
            const view = webviewOf(chat.messengerId)
            let id = ''
            try { id = adapterFor(view?.getURL() || '')?.id || '' } catch {}
            const token = openToken
            if (chatAdapterFor(id)?.data) bringTabToChat(chat, { stale: () => token !== openToken }).catch(() => {})
        },
        onHidden: (chat, why) => {
            stopLocate()
            unhostTabs(); activeId = ''; listEl.querySelectorAll('.ai-row.is-active').forEach((r) => r.classList.remove('is-active'))
            // the messenger's tab goes back to the chat it had open, unless the person goes on there with ours (tab-home.js)
            if (chat && why === 'tab') tabHomes.letGo(chat.messengerId)
            else if (chat) tabHomes.restore(chat.messengerId).catch(() => {})
        } }) : null

    function webviewOf(messengerId) {
        return document.getElementById(`webview-${messengerId}`)
    }

    // MAX's virtual list can take several seconds to scan. A tab may become
    // visible between polls, including through a split layout change.
    const scans = new Map()
    function stopScan(id) {
        const scan = scans.get(id)
        if (!scan) return
        scans.delete(id)
        scan.observer?.disconnect()
        try {
            if (adapterFor(scan.view.getURL())?.STOP_SWEEP === scan.stop) scan.view.executeJavaScript(scan.stop).catch(() => {})
        } catch { /* the tab has gone away */ }
    }
    function listScript(adapter, view, id) {
        if (!adapter.listScript) return adapter.LIST
        const visible = () => getVisibleMessengerIds(state).includes(id) || state.detachedTabs?.has(id) ||
            view.matches?.('.active, .split-secondary, .split-grid-tile, .inbox-chat-host')
        const sweep = !visible()
        if (!sweep || scans.get(id)?.view !== view) stopScan(id)
        if (sweep && adapter.STOP_SWEEP && !scans.has(id)) {
            const observer = typeof MutationObserver === 'function'
                ? new MutationObserver(() => { if (visible()) stopScan(id) }) : null
            observer?.observe(view, { attributes: true, attributeFilter: ['class'] })
            scans.set(id, { view, observer, stop: adapter.STOP_SWEEP })
        }
        return adapter.listScript({ sweep })
    }

    let lastReadAt = 0
    // reads in a row that came short, per tab (list-stability.js), and reads in a row on a sign-in page (signed-out.js)
    const shortReads = new Map()
    const signedOutReads = new Map()
    // since when each messenger has been without any chats to show (loading-state.js)
    const loadingSince = new Map()
    // a messenger with no chats yet: «… загружается», later «… не отвечает» with «Перезагрузить», instead of nothing at all
    function loadingOf(m, service) {
        if (lastChats.has(m.id)) return { messenger: { ...m, service: services.get(m.id) || service || '' }, chats: lastChats.get(m.id) }
        let known = service
        if (!known) { try { known = adapterFor(m.url)?.id || '' } catch { known = '' } }
        // only where the page tells for sure that it is signed out (main sign-in check): a VK or Instagram sign-in page
        // it does not recognise would be said to «not answer»
        if (!LOADING_SAID_FOR.has(known)) return null
        if (!loadingSince.has(m.id)) loadingSince.set(m.id, Date.now())
        const said = loadingState({ since: loadingSince.get(m.id), now: Date.now(), login: state.loginStates?.[m.id] })
        // out of its account (a sign-in page): left out, as before
        if (!said && state.loginStates?.[m.id] === 'out') return null
        return { messenger: { ...m, service: known }, chats: [], loading: said || '' }
    }
    function reloadTab(id) {
        try { webviewOf(id)?.reload() } catch {}
        loadingSince.set(id, Date.now())
        lastListSig = ''
        sourcesEl.dataset.sig = ''
        readAll()
    }
    // the clock of MAX chats seen before, kept while MAX gives only the day (time-memory.js)
    const times = createTimeMemory()
    // avatars cross from each tab once per session (list-memo.js); per tab, as two Telegram accounts share chat keys
    const listSessions = new Map()
    const listAvatars = new Map()
    const newListSession = (id) => { listSessions.set(id, `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 7)}`); return listSessions.get(id) }
    const listSessionOf = (id) => listSessions.get(id) || newListSession(id)
    const avatarsOf = (id) => listAvatars.get(id) || (listAvatars.set(id, new Map()), listAvatars.get(id))
    const accounts = () => visibleMessengers(state.activeMessengers || [], { strict: !!state.orgStrict, teamWorkspaceActive: true })
    const kept = m => lastChats.has(m.id) ? { messenger: { ...m, service: services.get(m.id) || '' }, chats: lastChats.get(m.id) } : null

    function clearAccount(id) {
        signals.clear(id)
        for (const map of [snapshots, lastChats, listSessions, listAvatars, shortReads, loadingSince, services, unreadByAccount]) map.delete(id)
        stopScan(id)
        // A hover hold must never retain a row from an account which just disappeared.
        if (hold.rows) hold.rows = hold.rows.filter(c => c.messengerId !== id)
        if (activeId.startsWith(id + '::')) {
            tabHomes.letGo(id)
            chats?.close()
        }
    }

    function isCurrent(id, job) {
        return open && reads.get(id) === job && webviewOf(id) === job.view &&
            accounts().some(m => m.id === id) && !state.sleepingTabs?.has(id)
    }

    async function readOne(m, job) {
        if (state.loginStates?.[m.id] === 'out') {
            clearAccount(m.id)
            sharedDrafts.forgetAccount(m.id)
            return { messenger: { ...m, service: adapterFor(m.url)?.id || '' }, chats: [], signedOut: true }
        }
        // a sleeping tab has no page at all: it keeps the chats it gave last time (it vanished from the list)
        if (state.sleepingTabs?.has(m.id)) return kept(m)
        const view = job.view
        if (!view || typeof view.executeJavaScript !== 'function') return kept(m)
        let url
        // a tab reloading cannot say its address for a moment: its last chats stay (the list blinked)
        try { url = view.getURL() } catch { return kept(m) }
        const adapter = adapterFor(url)
        // the page is not on its site yet (still starting, or stuck before it)
        if (!adapter) return loadingOf(m)
        // out of its account: its old chats are not shown as if all was well, the list says to sign in again
        if (SIGNED_OUT[adapter.id]) {
            const said = await runInTab(view, SIGNED_OUT[adapter.id], READ_TIMEOUT_MS)
            if (!isCurrent(m.id, job)) return kept(m)
            const s = nextSignedOut(signedOutReads.get(m.id) || 0, typeof said === 'boolean' ? said : null)
            signedOutReads.set(m.id, s.streak)
            // on first load, one clear sign-in page is enough
            if (s.signedOut || (said === true && !lastChats.has(m.id))) {
                clearAccount(m.id)
                sharedDrafts.forgetAccount(m.id)
                view.classList.remove(WARM_CLASS)
                services.set(m.id, adapter.id)
                return { messenger: { ...m, service: adapter.id }, chats: [], signedOut: true }
            }
        }
        // MAX walks its list through only while the person is not looking at that tab
        const script = listScript(adapter, view, m.id)
        const raw = await runInTab(view, withListMemo(script, listSessionOf(m.id)), READ_TIMEOUT_MS)
        if (!isCurrent(m.id, job)) return kept(m)
        // A changed site can return placeholders with none of the expected
        // fields. Treat those the same as a temporary empty result.
        const valid = Array.isArray(raw) ? raw.filter(c => typeof c?.title === 'string' && c.title.trim()) : null
        const { chats, missing } = resolveListAvatars(valid, avatarsOf(m.id))
        // an avatar we never got (an answer lost on the way): everything comes again on the next read
        if (missing) newListSession(m.id)
        // a messenger that was never opened since start-up does not start in a page without layout
        // (Telegram waits for a frame to draw): it gets an invisible layout until its chats show up
        view.classList.toggle(WARM_CLASS, !lastChats.has(m.id) && !(Array.isArray(chats) && chats.length))
        // an empty, broken or suddenly short answer does not wipe the chats shown (list-stability.js)
        const taken = acceptChats(lastChats.get(m.id), chats, shortReads.get(m.id) || 0)
        shortReads.set(m.id, taken.strikes)
        // nothing ever came from it: it is said to be loading, not left out
        if (!lastChats.has(m.id) && !(Array.isArray(taken.chats) && taken.chats.length)) return loadingOf(m, adapter.id)
        if (!Array.isArray(taken.chats)) return kept(m)
        loadingSince.delete(m.id)
        lastChats.set(m.id, taken.chats)
        services.set(m.id, adapter.id)
        return { messenger: { ...m, service: adapter.id }, chats: taken.chats }
    }

    // Only the owner of this account can publish its snapshot. A slow tab never
    // holds a lock on the others, and an event during a read requests one follow-up.
    function refreshAccount(m, urgent) {
        const id = m.id
        const view = webviewOf(id)
        const pending = reads.get(id)
        if (pending && pending.view === view) {
            if (urgent) pending.again = true
            return pending.promise
        }
        const job = { view, again: false }
        reads.set(id, job)
        unreadByAccount.set(id, state.unreadCounts?.[id] || 0)
        job.promise = readOne(m, job).catch(() => kept(m)).then(result => {
            if (reads.get(id) !== job) return
            reads.delete(id)
            if (!open || webviewOf(id) !== view || !accounts().some(a => a.id === id)) return
            if (result) snapshots.set(id, result)
            else snapshots.delete(id)
            if (!paintFrame) paintFrame = requestAnimationFrame(paintAccounts)
            if (job.again && !result?.signedOut && !isHidden()) return refreshAccount(m, false)
        })
        return job.promise
    }

    function paintAccounts() {
        paintFrame = 0
        if (!open) return
        const shown = accounts()
        const visible = new Set(shown.map(m => m.id))
        for (const id of snapshots.keys()) if (!visible.has(id)) clearAccount(id)
        sources = shown.map(m => snapshots.get(m.id)).filter(Boolean)
        if (sources.length || !reads.size) loadedOnce = true
        render()
    }

    async function readAll(onlyId) {
        if (!open || isHidden()) return
        const targeted = typeof onlyId === 'string'
        if (loadedOnce && isAway() && Date.now() - lastReadAt < AWAY_POLL_MS) return
        if (!targeted) lastReadAt = Date.now()
        const shown = accounts()
        const visible = new Set(shown.map(m => m.id))
        for (const id of reads.keys()) if (!visible.has(id)) reads.delete(id)
        for (const id of scans.keys()) if (!visible.has(id) || state.sleepingTabs?.has(id)) stopScan(id)
        const todo = targeted ? shown.filter(m => m.id === onlyId) : shown
        await Promise.all(todo.map(m => refreshAccount(m, targeted)))
        if (!open || (!paintFrame && todo.length)) return
        if (paintFrame) cancelAnimationFrame(paintFrame)
        paintAccounts()
    }

    function available(id) {
        return open && id && !isAway() && !state.sleepingTabs?.has(id) &&
            state.loginStates?.[id] !== 'out' && accounts().some(m => m.id === id)
    }
    const signals = createRefreshGate(id => {
        if (!available(id)) return
        chats?.refresh?.(id)
        readAll(id)
    })
    document.addEventListener('inbox-message', e => {
        const id = e.detail?.messengerId
        if (available(id)) signals.signal(id, true)
    })
    document.addEventListener('unread-count-changed', e => {
        const id = e.detail?.messengerId
        if (!available(id)) return
        const count = state.unreadCounts?.[id] || 0
        if (unreadByAccount.get(id) === count) return
        unreadByAccount.set(id, count)
        signals.signal(id)
    })

    // Drop old read ownership, not snapshots, drafts, or in-flight sends.
    // The guest element can stay the same after a sleep or route change.
    function recover(id) {
        if (!open) return
        if (id) reads.delete(id)
        else reads.clear()
        signals.clear(id)
        chats?.recover?.(id)
        if (!isAway()) readAll(id)
    }
    window.addEventListener?.('online', () => recover())
    document.addEventListener('inbox-guest-ready', e => {
        const id = e.detail?.messengerId
        if (id && open && state.loginStates?.[id] !== 'out') recover(id)
    })
    ipcRenderer?.on?.('system-resume', () => recover())
    ipcRenderer?.on?.('vpn-proxy-changed', payload => {
        if (!open) return
        const ids = payload?.messengerIds
        if (!Array.isArray(ids)) return recover()
        for (const m of accounts()) if (ids.includes(m.id)) recover(m.id)
    })

    document.addEventListener('login-state-changed', e => {
        const id = e.detail?.messengerId
        if (!id) return
        if (e.detail.state === 'out') {
            reads.delete(id)
            clearAccount(id)
            signedOutReads.delete(id)
            sharedDrafts.forgetAccount(id)
            const m = accounts().find(m => m.id === id)
            if (m) snapshots.set(id, { messenger: { ...m, service: adapterFor(m.url)?.id || '' }, chats: [], signedOut: true })
            if (open) paintAccounts()
        } else if (open) readAll(id)
    })

    function rowFor(chat, previous) {
        const row = el('button', `ai-row${chat.unread ? ' is-unread' : ''}${chat.id === activeId ? ' is-active' : ''}${chat.muted ? ' is-muted' : ''}`)
        row.type = 'button'
        row.dataset.id = chat.id

        const reusable = !chat.icon && previous?.avatar && chat.avatar && previous.row.querySelector('.ai-ava:not(.is-icon)')
        const ava = reusable || el('div', `ai-ava${chat.icon ? ` is-icon is-${chat.icon}` : ''}`)
        if (chat.icon && CHAT_ICONS[chat.icon]) {
            ava.innerHTML = CHAT_ICONS[chat.icon]
        } else {
            ava.dataset.tone = toneOf(chat.title)
            contactPhoto(ava, chat.avatar, initials(chat.title))
        }
        // Keep the decoded photo when only preview, unread count or presence changed.
        if (reusable) ava.querySelectorAll('.ai-service, .ai-online').forEach(node => node.remove())
        if (chat.messengerIcon) {
            const mark = el('img', 'ai-service')
            mark.src = chat.messengerIcon
            mark.alt = chat.messengerName
            mark.title = chat.messengerName
            if (chat.accountTone >= 0) mark.dataset.acc = String(chat.accountTone)
            ava.appendChild(mark)
        }
        if (chat.online) ava.append(el('span', 'ai-online'))

        const body = el('div', 'ai-body')
        const top = el('div', 'ai-top')
        top.append(titleNode(chat))
        if (chat.muted) { const m = icon('muted', 'ai-muted'); m.title = t('muted', 'Без звука'); top.append(m) }
        const meta = el('span', 'ai-meta')
        if (chat.outState) meta.append(icon(chat.outState, `ai-ticks is-${chat.outState}`))
        meta.append(el('span', 'ai-time', chat.timeLabel))
        top.append(meta)

        const bottom = el('div', 'ai-bottom')
        // what you typed and did not send (here or in the messenger) is shown in place of the last message
        const draft = chat.id === activeId ? '' : (sharedDrafts.take(chat.id).replace(/\s+/g, ' ').trim() || chat.draft)
        const preview = el('span', 'ai-preview')
        if (chat.typing) { preview.classList.add('is-typing'); preview.append(chat.typing, el('span', 'ai-dots')) }
        else if (draft && !chat.unread) preview.append(el('span', 'ai-draft', t('draft', 'Черновик') + ': '), draft)
        else preview.textContent = chat.preview
        bottom.append(preview)
        if (chat.mentions) { const at = el('span', 'ai-mention', '@'); at.title = t('mentions', 'Вас упомянули'); bottom.append(at) }
        if (chat.unread) bottom.append(el('span', `ai-unread${chat.muted ? ' is-muted' : ''}`, chat.unread > 999 ? '999+' : String(chat.unread)))
        else if (chat.pinned) { const p = icon('pin', 'ai-pin'); p.title = t('pinned', 'Закреплён'); bottom.append(p) }
        body.append(top, bottom)

        row.title = chat.accountLabel ? `${chat.title} — ${chat.messengerName}` : chat.title
        row.append(ava, body)
        row.addEventListener('click', () => openChat(chat))
        return row
    }

    // everything a row shows: the same string means the same row
    function rowSig(c) {
        return [c.id, c.unread, c.muted ? 1 : 0, c.timeLabel, c.preview, c.avatar.length, c.title, c.icon, c.online ? 1 : 0, c.outState,
            c.pinned ? 1 : 0, c.accountLabel, c.accountTone, c.draft, c.mentions, c.typing, sharedDrafts.take(c.id), c.match ? `${c.match.start}:${c.match.length}` : '',
            c.id === activeId ? 1 : 0].join('|')
    }

    function skeleton(rows = SKELETON_ROWS) {
        const frag = document.createDocumentFragment()
        for (let i = 0; i < rows; i++) {
            const row = el('div', 'ai-row is-skeleton')
            row.style.setProperty('--w1', `${45 + (i * 17) % 35}%`)
            row.style.setProperty('--w2', `${60 + (i * 23) % 30}%`)
            row.append(el('div', 'ai-ava'), el('div', 'ai-body'))
            frag.append(row)
        }
        return frag
    }

    const signedOutIds = () => new Set(sources.filter((s) => s.signedOut).map((s) => s.messenger.id))

    // one round button per messenger tab: the list can be narrowed to it
    function renderSources(all) {
        const present = sources.map((src) => src.messenger)
        const off = signedOutIds()
        const waiting = new Map(sources.filter((s) => s.loading).map((s) => [s.messenger.id, s.loading]))
        if (source && !present.some((m) => m.id === source)) source = ''
        const sig = present.map((m) => m.id + ':' + (off.has(m.id) ? 'off' : '') + (waiting.get(m.id) || '') + all.filter((c) => c.messengerId === m.id && c.unread > 0 && !c.muted).length).join('|') + '#' + source
        if (sourcesEl.dataset.sig === sig) return
        sourcesEl.dataset.sig = sig
        sourcesEl.replaceChildren()
        sourcesEl.hidden = present.length < 2
        for (const m of present) {
            const b = el('button', `ai-src${source === m.id ? ' is-on' : ''}${source && source !== m.id ? ' is-dim' : ''}${off.has(m.id) ? ' is-off' : ''}`)
            b.type = 'button'
            b.title = off.has(m.id) ? t('signedOutChip', '{name}: нужно войти в аккаунт заново').replace('{name}', m.name) : m.name
            b.setAttribute('aria-pressed', String(source === m.id))
            if (m.icon) {
                const img = el('img'); img.src = m.icon; img.alt = ''
                const tone = all.find((c) => c.messengerId === m.id)?.accountTone
                if (tone >= 0) img.dataset.acc = String(tone)
                b.append(img)
            }
            b.append(el('span', 'ai-src-name', m.name))
            // still loading: a turning ring; not answering: «!»
            if (waiting.get(m.id) === 'loading') b.append(el('span', 'ai-src-spin'))
            else if (waiting.get(m.id) === 'stuck') { b.classList.add('is-stuck'); b.append(el('span', 'ai-src-warn', '!')) }
            const unread = all.filter((c) => c.messengerId === m.id && c.unread > 0 && !c.muted).length
            if (unread) b.append(el('span', 'ai-src-dot', unread > 99 ? '99+' : String(unread)))
            b.addEventListener('click', () => {
                source = source === m.id ? '' : m.id
                writeStorage(SOURCE_KEY, source)
                lastListSig = ''
                quietOnce = true
                render()
                listEl.scrollTop = 0
            })
            sourcesEl.append(b)
        }
        sourcesEl.querySelector('.ai-src.is-on')?.scrollIntoView({ block: 'nearest', inline: 'nearest' })
        sourcesWrap.hidden = sourcesEl.hidden
        updateSourceEnds()
    }

    // how many rows are drawn: grows by a page as the list is scrolled to its end, starts again on a new filter or search
    const DRAW_PAGE = 120
    let drawLimit = DRAW_PAGE
    let hasMore = false
    let drawnFor = ''
    listEl.addEventListener('scroll', () => {
        if (!open || !hasMore) return
        if (listEl.scrollTop + listEl.clientHeight < listEl.scrollHeight - 600) return
        drawLimit += DRAW_PAGE
        quietOnce = true
        render()
    }, { passive: true })

    // While the mouse moves over the list its rows keep their places (a chat lifted by a new message moved the row the
    // person was about to click, 3.15.3); resting a moment, or leaving the list, lets it catch up — sliding into place
    let drawnChats = []
    const hold = { on: false, rows: null, key: '', limit: 0, timer: null }
    function releaseHold() {
        clearTimeout(hold.timer)
        hold.timer = null
        if (!hold.on) return
        hold.on = false
        hold.rows = null
        render()
    }
    function keepHold() {
        if (!hold.on) {
            hold.on = true
            hold.rows = drawnChats.slice()
            hold.key = drawnFor
            hold.limit = drawLimit
        }
        clearTimeout(hold.timer)
        hold.timer = setTimeout(releaseHold, HOLD_IDLE_MS)
    }
    listEl.addEventListener('pointermove', keepHold, { passive: true })
    listEl.addEventListener('pointerleave', releaseHold)
    listEl.addEventListener('wheel', keepHold, { passive: true })

    // «WhatsApp вышел из аккаунта»: instead of its old chats, a line that says so and opens it to sign in again
    function signedOutNotice(m) {
        const box = el('div', 'ai-notice is-signed-out')
        box.setAttribute('role', 'status')
        if (m.icon) { const img = el('img', 'ai-notice-icon'); img.src = m.icon; img.alt = ''; box.append(img) }
        box.append(el('span', 'ai-notice-text', t('signedOut', '«{name}» вышел из аккаунта: его чаты не обновляются').replace('{name}', m.name)))
        const go = el('button', 'ai-notice-btn', t('signIn', 'Войти'))
        go.type = 'button'
        go.addEventListener('click', () => switchTab(m.id))
        box.append(go)
        return box
    }

    // «WhatsApp загружается…» (several at once in one card) / «WhatsApp не отвечает · Перезагрузить» at the top of the list, in
    // the messenger's colour. Drawn once other chats are there: at start-up the shimmering rows and the buttons' rings say it
    function loadingNotice(srcs) {
        const m = srcs[0].messenger
        const stuck = srcs[0].loading === 'stuck'
        const box = el('div', `ai-notice ai-loading${stuck ? ' is-stuck' : ''}`)
        box.dataset.service = srcs.length === 1 ? m.service || '' : ''
        box.setAttribute('role', 'status')
        const logo = el('div', 'ai-loading-logo')
        if (m.icon) { const img = el('img'); img.src = m.icon; img.alt = ''; logo.append(img) }
        const words = el('div', 'ai-loading-words')
        const names = srcs.map((s) => s.messenger.name).join(', ')
        const title = stuck ? t('notAnswering', '{name} не отвечает').replace('{name}', m.name)
            : srcs.length === 1 ? t('loadingTitle', '{name} загружается…').replace('{name}', m.name) : t('loadingMany', 'Загружаются: {names}').replace('{names}', names)
        words.append(el('div', 'ai-loading-title', title),
            el('div', 'ai-loading-text', stuck ? t('notAnsweringText', 'Вкладка зависла на загрузке') : t('loadingText', 'Чаты появятся здесь через пару секунд')))
        if (srcs.length > 1) words.firstChild.title = names
        box.append(logo, words)
        if (stuck) {
            const again = el('button', 'ai-loading-btn', t('reload', 'Перезагрузить'))
            again.type = 'button'
            again.addEventListener('click', () => reloadTab(m.id))
            box.append(again)
        }
        return box
    }

    // an empty list says why: a search that found nothing, a messenger with nothing in this filter, or nothing at all
    function emptyNotice(asked) {
        const box = el('div', 'ai-empty')
        const named = source && sources.find((s) => s.messenger.id === source)?.messenger
        if (asked) box.textContent = t('nothingFound', 'Ничего не найдено по запросу «{q}»').replace('{q}', asked)
        else if (named) box.textContent = t('emptySource', 'В «{name}» здесь пока пусто').replace('{name}', named.name)
        else box.textContent = sources.length ? t('empty', 'Здесь пока пусто') : t('noSources', 'Откройте Telegram, WhatsApp, MAX или ВКонтакте: их чаты появятся здесь')
        // one messenger chosen (its button may have scrolled out of sight): the way back to all of them
        if (named) {
            const all = el('button', 'ai-empty-btn', t('allSources', 'Показать все мессенджеры'))
            all.type = 'button'
            all.addEventListener('click', () => { source = ''; writeStorage(SOURCE_KEY, source); lastListSig = ''; quietOnce = true; render() })
            box.append(document.createElement('br'), all)
        }
        return box
    }

    function render() {
        const query = searchEl ? searchEl.value : ''
        const viewKey = [filter, query, source].join('|')
        if (viewKey !== drawnFor) { drawnFor = viewKey; drawLimit = DRAW_PAGE }
        const known = withChannelKinds(sources, channelMemory)
        const all = mergeInbox(known, Date.now(), {}, times)
        const chatIds = folderBar ? folderBar.chatsOf(filter) : null
        // «Неотсортированные»: the chats in none of the person's folders
        const sorted = folderBar ? folderBar.sortedIds() : new Set()
        const unsorted = filter === 'unsorted'
        const list = filterInbox(all, { unreadOnly: filter === 'unread', kind: chatIds || unsorted ? '' : filter, chatIds, query, messengerId: source })
            .filter((c) => !unsorted || !sorted.has(c.id))
        if (clearEl) clearEl.hidden = !query
        renderSources(all)
        const unreadChats = all.filter((c) => c.unread > 0 && !c.muted).length
        if (badgeEl) { badgeEl.hidden = unreadChats === 0; badgeEl.textContent = unreadChats > 99 ? '99+' : String(unreadChats) }
        if (countEl) { countEl.textContent = String(all.length); countEl.title = `Всего чатов: ${all.length}` }
        filterButtons.forEach((b) => { const on = b.dataset.aiFilter === filter; b.classList.toggle('is-on', on); b.setAttribute('aria-pressed', String(on)) })
        // unread chats of every filter and folder, in the column — counted in one pass over the list (3.8.3: with every
        // chat listed, counting each filter separately stalled typing)
        if (rail) {
            const byKind = { personal: 0, groups: 0, channels: 0 }
            const unreadIds = new Set()
            for (const c of all) {
                if (!(c.unread > 0) || c.muted) continue
                unreadIds.add(c.id)
                if (c.kind === 'user' || c.kind === 'bot' || c.kind === 'saved') byKind.personal++
                else if (c.kind === 'group') byKind.groups++
                else if (c.kind === 'channel') byKind.channels++
            }
            let unsortedUnread = 0
            for (const id of unreadIds) if (!sorted.has(id)) unsortedUnread++
            for (const b of filterButtons) {
                const f = b.dataset.aiFilter
                // «Все» showed the same count as «Непрочитанные» right under it (Oleg, 2026-11-13): only the latter has it
                rail.setCount(b, f === 'all' ? 0 : f === 'unread' ? unreadChats : f === 'unsorted' ? unsortedUnread : (byKind[f] || 0))
                // «Неотсортированные» means something only once there are own folders
                if (f === 'unsorted') b.hidden = !(folderBar && folderBar.hasFolders())
            }
            if (folderBar) folderBar.setCounts((ids) => { let n = 0; for (const id of ids) if (unreadIds.has(id)) n++; return n })
        }
        panel.querySelectorAll('.ai-folder').forEach((b) => b.classList.toggle('is-on', FOLDER_PREFIX + b.dataset.aiFolder === filter))

        // only the first rows are drawn; more come as the list is scrolled down (3.8.3: with every chat of every
        // messenger listed, drawing them all on each update stalled typing)
        hasMore = list.length > drawLimit
        let shown = list.slice(0, drawLimit)
        // the mouse over the list: the rows keep their places, with fresh contents (list-stability.js); a new filter,
        // search or messenger is the person's own change and is drawn at once
        if (hold.on && hold.rows?.length && hold.key === viewKey) {
            // A just-read row drops out of the Unread filter. Keep its place under
            // the pointer, but use the current counter until the hold ends.
            const fresh = filter === 'unread' ? new Map(all.map(c => [c.id, c])) : null
            const held = fresh ? hold.rows.map(c => fresh.get(c.id) || c) : hold.rows
            shown = holdOrder(list, held, drawLimit > hold.limit ? drawLimit : held.length)
        }
        drawnChats = shown
        // messengers out of their account say so at the top of the list, with the way to sign in again
        const off = sources.filter((s) => s.signedOut && (!source || s.messenger.id === source)).map((s) => s.messenger)
        // messengers still loading or not answering, under them
        const waiting = sources.filter((s) => s.loading && (!source || s.messenger.id === source))
        // the list is drawn again only when something in it changed: no blinking pictures, hover and scroll stay
        const sigs = shown.map(rowSig)
        const sig = sigs.join(';') + '#' + loadedOnce + '#' + (list.length > shown.length ? list.length : '') + '#' + off.map((m) => m.id).join(',') +
            '#' + waiting.map((s) => s.messenger.id + ':' + s.loading).join(',')
        const photoChanged = shown.some(c => c.avatar !== rowCache.get(c.id)?.avatar)
        if (sig === lastListSig && !photoChanged) return
        lastListSig = sig
        const keepScroll = listEl.scrollTop
        // Most polls change just a badge, preview or photo. Detaching unrelated
        // rows also drops keyboard focus and can interrupt a click in progress.
        const sameOrder = list.length > 0 && shown.length > 0 && !off.length && !waiting.length &&
            listEl.children.length === shown.length && shown.every((c, i) => listEl.children[i].dataset.id === c.id)
        // where each chat stood before: a chat lifted by a new message slides to its place instead of jumping
        const before = !sameOrder && !quietOnce ? visibleChats(listEl) : null
        const focusedId = document.activeElement?.parentNode === listEl ? document.activeElement.dataset.id : null
        quietOnce = false
        const nodes = off.map(signedOutNotice)
        for (const s of waiting) if (s.loading === 'stuck') nodes.push(loadingNotice([s]))
        const loadingNow = waiting.filter((s) => s.loading === 'loading')
        if (loadingNow.length && list.length) nodes.push(loadingNotice(loadingNow))
        if (!list.length) {
            listEl.replaceChildren(...nodes)
            rowCache = new Map()
            if (!loadedOnce || loadingNow.length) { listEl.append(skeleton(waiting.length ? 3 : SKELETON_ROWS)); return }
            if (waiting.length) return
            if (off.length && source) return
            listEl.append(emptyNotice(query.trim()))
            return
        }
        // a chat that did not change keeps its row (and its decoded picture); only changed ones are built again
        const next = new Map()
        shown.forEach((chat, i) => {
            const kept = rowCache.get(chat.id)
            const row = kept && kept.sig === sigs[i] && kept.avatar === chat.avatar ? kept.row : rowFor(chat, kept)
            next.set(chat.id, { sig: sigs[i], row, avatar: chat.avatar })
            if (chat.id === activeId && chat.avatar !== kept?.avatar) chats?.updatePhoto(chat)
            if (!sameOrder) nodes.push(row)
            else if (row !== listEl.children[i]) listEl.children[i].replaceWith(row)
        })
        rowCache = next
        if (!sameOrder) {
            syncMessageNodes(listEl, nodes)
            if (listEl.scrollTop !== keepScroll) listEl.scrollTop = keepScroll
            slide(before)
        }
        const focused = next.get(focusedId)?.row
        if (focused && document.activeElement !== focused) focused.focus({ preventScroll: true })
    }

    const calm = () => window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
    function slide(before) {
        if (!before?.size) return
        const after = visibleChats(listEl)
        // A new conversation above the viewport must not push the rows being
        // read down by one. Do not follow a chat that jumped to the very top.
        if (listEl.scrollTop > 0) {
            for (const [id, { top, height }] of after) {
                const delta = top - before.get(id)?.top
                if (!Number.isFinite(delta) || Math.abs(delta) > height + 1) continue
                if (Math.abs(delta) >= 1) listEl.scrollTop += delta
                break
            }
            return
        }
        if (calm()) return
        for (const [id, { row, top }] of after) {
            const was = before.get(id)?.top
            if (was === undefined) { row.animate([{ opacity: 0, transform: 'translateY(-6px)' }, { opacity: 1, transform: 'none' }], { duration: SLIDE_MS, easing: 'ease-out' }); continue }
            const dy = was - top
            if (Math.abs(dy) < 1) continue
            row.animate([{ transform: `translateY(${dy}px)` }, { transform: 'none' }], { duration: SLIDE_MS, easing: 'cubic-bezier(.2, .8, .2, 1)' })
        }
    }

    // The tab under our window holds the chat being read. In a split the person's panes stay as they are: the messenger is
    // not put into a pane (that moved it there and our window closed at once — MAX and WhatsApp did not open from a
    // triple split, owner 2026-11-13); its page is kept laid out, unseen, under our window instead.
    const HOST_CLASS = 'inbox-chat-host'
    function hostTab(id) {
        document.querySelectorAll(`webview.${HOST_CLASS}`).forEach((v) => { if (v.id !== `webview-${id}`) v.classList.remove(HOST_CLASS) })
        webviewOf(id)?.classList.add(HOST_CLASS)
    }
    const unhostTabs = () => document.querySelectorAll(`webview.${HOST_CLASS}`).forEach((v) => v.classList.remove(HOST_CLASS))

    // Cancel the search inside the guest too. Ignoring just the returned point
    // would still let the old search scroll the list for up to eight seconds.
    let locating = null
    function stopLocate() {
        const pending = locating
        locating = null
        if (!pending?.stop) return
        try { pending.view.executeJavaScript(pending.stop).catch(() => {}) } catch {}
    }
    document.addEventListener('centrio-switch-request', stopLocate)

    // Brings the tab to the chat: Telegram by its id, MAX by the address it had before, otherwise a real click on the
    // chat in the messenger's own list. «forget» drops a remembered address that led elsewhere.
    async function bringTabToChat(chat, { stale = () => false, forget = false, remember = false } = {}) {
        const view = webviewOf(chat.messengerId)
        if (!view || stale()) return false
        let adapter = null
        try { adapter = adapterFor(view.getURL()) } catch {}
        if (!adapter) return false
        const superseded = () => stale() || view !== webviewOf(chat.messengerId)
        if (remember) {
            await tabHomes.remember(chat.messengerId, adapter)
            if (superseded()) return false
        }
        const run = (code, ms = READ_TIMEOUT_MS) => runInTab(view, code, ms)
        if (forget && paths[chat.id]) { delete paths[chat.id]; writeStorage(PATHS_KEY, JSON.stringify(paths)) }
        const knownPath = paths[chat.id]
        let opened = false
        if (typeof adapter.open === 'function') {
            // Telegram opens a chat by its id itself: nothing is clicked
            opened = (await run(adapter.open(chat.key))) === true
        } else if (knownPath && typeof adapter.navigate === 'function') {
            // MAX: a chat opened before is opened again by its address
            opened = (await run(adapter.navigate(knownPath))) === true
        }
        if (superseded()) return false
        if (opened) return true
        // the first time: a real click on the chat in the messenger's own list (the pages ignore synthetic ones)
        stopLocate()
        const lookup = { view, stop: adapter.STOP_LOCATE }
        locating = lookup
        const point = await run(adapter.locate(chat.key), LOCATE_TIMEOUT_MS)
        if (locating !== lookup) return false
        if (superseded() || !point || typeof point.x !== 'number') { stopLocate(); return false }
        locating = null
        clickAt(view, point)
        return true
    }

    const allowed = () => !canOpen || canOpen({ quiet: true })
    function supportsNotice(messenger) {
        if (!allowed()) return false
        let adapter = adapterFor(messenger.url)
        if (!adapter) {
            try { adapter = adapterFor(webviewOf(messenger.id)?.getURL()) } catch { return false }
        }
        return !!adapter && !!chatAdapterFor(adapter.id)
    }

    // A cold inbox has no list. Read just the notifying account before changing
    // the layout, with no background scroll of MAX and no navigation of the tab.
    async function openNotification(notice, current = () => true) {
        const id = notice.messengerId
        const account = () => visibleMessengers(state.activeMessengers || [], { strict: !!state.orgStrict, teamWorkspaceActive: true })
            .find(m => m.id === id)
        const m = account(), v = webviewOf(id)
        if (!m || !v || !allowed() || state.sleepingTabs?.has(id) || state.detachedTabs?.has(id)) return false
        const adapter = adapterFor(v.getURL())
        if (!adapter || !chats || !chatAdapterFor(adapter.id)) return false
        const token = openToken, tab = state.activeTabId, wasOpen = open
        const script = adapter.listScript ? adapter.listScript({ sweep: false, notice }) : adapter.LIST
        const whatsapp = adapter.id === 'whatsapp'
        const stale = () => !current() || token !== openToken || state.activeTabId !== tab || open !== wasOpen ||
            !account() || !allowed() || v !== webviewOf(id) || state.detachedTabs?.has(id) || state.sleepingTabs?.has(id) ||
            adapterFor(v.getURL()) !== adapter
        let found = null
        // A service worker may announce a message just before WhatsApp updates its in-page chat store.
        // Retry one successful but inconclusive lookup. Never stack retries on a stalled tab.
        for (let attempt = 0; attempt < 2; attempt++) {
            if (attempt) {
                await new Promise(resolve => setTimeout(resolve, NOTICE_SETTLE_MS))
                if (stale()) return true
            }
            const raw = await runInTab(v, withListMemo(script, listSessionOf(id)), READ_TIMEOUT_MS)
            if (stale()) return true
            const fresh = resolveListAvatars(raw, avatarsOf(id))
            if (fresh.missing) newListSession(id)
            if (!Array.isArray(fresh.chats)) {
                if (!whatsapp) return false
                break
            }
            const list = mergeInbox([{ messenger: { ...m, service: adapter.id }, chats: fresh.chats }], Date.now())
            found = notifiedChat(list, adapter.id, notice)
            if (found || !whatsapp || notice.kind === 'count') break
        }
        if (!found && !whatsapp && notice.kind !== 'count') return false
        if (!open) setOpen(true, { quiet: true })
        if (!open) return false
        if (found) {
            const target = { messageId: notice.messageId, body: notice.body }
            if (activeId === found.id && chats.isOpen()) chats.revealNotice(target)
            else await openChat({ ...found, notice: target })
        } else if (whatsapp && notice.kind !== 'count') {
            // An uncertain match must not discard the current split, draft or selection.
            showTeamNotice(t('noticeUnknown', 'Не удалось определить чат WhatsApp. Выберите его в списке чатов.'))
            if (wasOpen) readAll(id)
        }
        return true
    }

    async function openChat(chat) {
        if (chat.id === activeId && chats?.isOpen() && !chat.notice && !window.__centrioPendingNote) return
        const id = chat.messengerId
        const account = visibleMessengers(state.activeMessengers || [], { strict: !!state.orgStrict, teamWorkspaceActive: true })
            .find(m => m.id === id)
        if (!open || !account || !allowed() || state.loginStates?.[id] === 'out') return
        if (state.detachedTabs?.has(id)) { switchTab(id); return }
        const waking = state.sleepingTabs?.has(id)
        if (waking) wakeTab?.(id)
        const view = webviewOf(id)
        if (!view) return
        let adapter = null
        try { adapter = adapterFor(view.getURL()) } catch {}
        if (!adapter && waking) adapter = adapterFor(account.url)
        if (!adapter) return
        const byId = !!chatAdapterFor(adapter.id)?.data
        stopLocate()
        const token = ++openToken
        const inSplit = !!state.splitMode
        // stale: a later click, the panel closed, or the person went to another tab themselves meanwhile
        let tabAtStart = null
        const stale = () => token !== openToken || !open || (tabAtStart !== null && state.activeTabId !== tabAtStart)
        // Reading by id needs a live webview, not an activation. Keep the main tab,
        // zoom, focus and split layout unchanged until «Открыть в мессенджере».
        stopScan(id)
        if (inSplit || byId) hostTab(id)
        else { unhostTabs(); switchTab(id); tabAtStart = state.activeTabId }
        activeId = chat.id
        listEl.querySelectorAll('.ai-row.is-active').forEach((r) => r.classList.remove('is-active'))
        listEl.querySelector(`.ai-row[data-id="${CSS.escape(chat.id)}"]`)?.classList.add('is-active')
        const run = (code, ms = READ_TIMEOUT_MS) => runInTab(view, code, ms)
        // Reading by id leaves the tab alone. Only remember its position if a fallback actually needs to move it.
        if (byId) {
            chats?.open(chat, adapter.id)
            return
        }
        // our conversation window comes at once with «Открываю чат…»; the tab behind it is brought to the chat meanwhile.
        // Once the right chat is confirmed open, its address is remembered for next time
        chats?.open(chat, adapter.id, async () => {
            if (!adapter.PATH) return
            const path = await run(adapter.PATH)
            if (path && !stale()) { paths[chat.id] = path; writeStorage(PATHS_KEY, JSON.stringify(paths)) }
        })
        // the chat the tab has open now is noted before ours is opened in it, to be put back when ours closes (tab-home.js)
        const noted = tabHomes.remember(chat.messengerId, adapter)
        await new Promise((r) => setTimeout(r, TAB_SETTLE_MS))
        await noted
        if (stale()) return
        const brought = await bringTabToChat(chat, { stale })
        if (stale()) return
        if (!brought) { chats?.close(); return }
        setTimeout(() => { if (!stale()) readAll() }, 900)
    }

    // The sidebar can sit on either side and is moved at start-up: the list always goes between it and the page
    function place() {
        const bar = document.getElementById('activityBar')
        const content = document.getElementById('contentArea')
        if (!content) return
        if (bar && bar.nextElementSibling !== panel && (bar.compareDocumentPosition(content) & Node.DOCUMENT_POSITION_FOLLOWING)) bar.after(panel)
        else if (!bar || !(bar.compareDocumentPosition(content) & Node.DOCUMENT_POSITION_FOLLOWING)) content.before(panel)
    }

    // the list is as wide as the person made it (its edge next to the page is dragged)
    const resize = attachPanelResize({ panel, contentOf: () => document.getElementById('contentArea') })

    let splitHost = null
    let removePane = null
    function setOpen(next, { quiet = false } = {}) {
        if (next && canOpen && !canOpen({ quiet })) return
        if (next && state.splitMode && !splitHost && openInSplit?.()) return
        if (!next && splitHost) { removePane(); return }
        if (next && splitHost && open) return
        open = next
        if (open) { if (!splitHost) { place(); resize.placeEdge() } }
        else {
            openToken++
            signals.clear()
            reads.clear()
            if (paintFrame) cancelAnimationFrame(paintFrame)
            paintFrame = 0
            for (const id of scans.keys()) stopScan(id)
            chats?.close()
            document.querySelectorAll(`webview.${WARM_CLASS}`).forEach((v) => v.classList.remove(WARM_CLASS))
        }
        document.body.classList.toggle('all-inbox-open', open && !splitHost)
        if (!open) document.dispatchEvent(new CustomEvent('all-inbox-closed'))
        button.classList.toggle('active', open)
        panel.hidden = !open
        if (!splitHost) writeStorage(OPEN_KEY, open ? '1' : '')
        clearInterval(timer)
        timer = null
        if (open) {
            readAll()
            rail?.revealSelection()
            timer = setInterval(readAll, POLL_MS)
        }
    }

    // back to the window: the list is read at once, not at the next tick
    onAttentionChange(() => { if (open && !isAway()) readAll() })

    function mountSplit(host, remove) {
        const wasOpen = open
        const chat = contentArea.querySelector('.aic')
        splitHost = host
        removePane = remove
        document.body.classList.remove('all-inbox-open')
        host.append(panel)
        if (chat) host.append(chat)
        resize.setSplitHost(host)
        setOpen(true, { quiet: true })
        return () => {
            splitHost = removePane = null
            if (chat) contentArea.append(chat)
            place()
            resize.setSplitHost(null)
            if (wasOpen && !state.splitMode && (!canOpen || canOpen({ quiet: true }))) {
                setOpen(true, { quiet: true })
            } else setOpen(false)
        }
    }

    button.addEventListener('click', () => setOpen(!open))
    panel.querySelector('.ai-close')?.addEventListener('click', () => setOpen(false))
    searchEl?.addEventListener('input', () => { quietOnce = true; render() })
    clearEl?.addEventListener('click', (e) => { e.preventDefault(); searchEl.value = ''; render(); searchEl.focus() })
    // ↑/↓ walk the list (from the search field too), Enter opens, Esc clears the search
    function moveFocus(step) {
        const rows = [...listEl.querySelectorAll('.ai-row:not(.is-skeleton)')]
        if (!rows.length) return
        const at = rows.indexOf(document.activeElement)
        const next = rows[Math.max(0, Math.min(rows.length - 1, at < 0 ? 0 : at + step))]
        next.focus()
        next.scrollIntoView({ block: 'nearest' })
    }
    panel.addEventListener('keydown', (e) => {
        if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); moveFocus(e.key === 'ArrowDown' ? 1 : -1); return }
        if (e.key === 'Enter' && e.target === searchEl) { e.preventDefault(); listEl.querySelector('.ai-row:not(.is-skeleton)')?.click(); return }
        if (e.key === 'Escape' && searchEl && searchEl.value) { e.preventDefault(); searchEl.value = ''; render(); searchEl.focus() }
    })
    // Ctrl+F (or «/») goes to the search; inside an open conversation Ctrl+F is left to it
    document.addEventListener('keydown', (e) => {
        if (!open || !searchEl) return
        const active = document.activeElement
        if (splitHost && !splitHost.contains(active)) return
        const typing = /^(INPUT|TEXTAREA)$/.test(active?.tagName || '') || active?.isContentEditable
        // an open conversation keeps Ctrl+F for itself unless the person is in the list (chat-view.js)
        const inChat = active?.closest?.('.aic') || (document.querySelector('.aic:not([hidden])') && !panel.contains(active))
        if (((e.ctrlKey || e.metaKey) && e.code === 'KeyF' && !inChat) || (e.key === '/' && !typing && !inChat)) {
            e.preventDefault()
            searchEl.focus()
            searchEl.select()
        }
    })
    function selectFilter(next) {
        filter = next
        writeStorage(FILTER_KEY, filter)
        lastListSig = ''
        quietOnce = true
        render()
        rail?.revealSelection()
        listEl.scrollTop = 0
    }
    filterButtons.forEach((b) => b.addEventListener('click', () => selectFilter(b.dataset.aiFilter)))

    // own folders (3.8.3): chips after the filters, a right click on a chat puts it into one (folders-ui.js)
    folderBar = store ? createFolderBar({ panel, store, isOn: (f) => f === filter, onSelect: selectFilter, onChange: () => { lastListSig = ''; render() } }) : null
    if (!FILTERS.includes(filter) && !(folderBar && folderBar.exists(filter))) filter = 'all'
    if (rail && !rail.autoFiltersOn() && rail.isKindFilter(filter)) filter = 'all'
    // the filters by kind switched on or off in the mode's settings (access.js)
    document.addEventListener('all-inbox-autofilters', () => {
        if (!rail) return
        const on = rail.applyAutoFilters()
        if (!on && rail.isKindFilter(filter)) selectFilter('all')
    })
    listEl.addEventListener('contextmenu', (e) => {
        const row = e.target.closest('.ai-row[data-id]')
        if (row && folderBar) folderBar.chatMenu(e, row.dataset.id)
    })

    if (readStorage(OPEN_KEY, '') === '1') setOpen(true, { quiet: true })
    return { setOpen, mountSplit, refresh: readAll, isOpen: () => open, openChatView: (chat, adapterId) => chats?.open(chat, adapterId),
        supportsNotice, openNotification }
}

module.exports = { createAllInbox }
