const { getVisualMessengerOrder } = require('./tab-order')
const { getFocusedMessengerId } = require('./focused-messenger')
const { openNotifiedChat } = require('./notif-open-chat')
const { notificationTarget, telemostChatScript } = require('../shared/yandex-navigation')
const { sendReply } = require('./notif-reply')
const { pickNotificationTarget } = require('./notif-target')

const { SUPPORT_NOTIFICATION_PREFIX } = require('./support-tickets-ui')

function bindWindowUi({
    store,
    state,
    ipcRenderer,
    switchTab,
    showLockScreen,
    openSettings,
    exitSplitMode,
    getSplitApi = () => null,
    detachMessenger = null
}) {
    // Opens the messenger a notification belongs to, respecting the split on screen and the person's choice.
    let notificationSequence = 0
    function openForNotification(messengerId, notice = {}) {
        // The bell can retain an entry after its account was removed. Resolve only
        // this account, even if a different tab now has the same site or title.
        if (Array.isArray(state.activeMessengers)) {
            const account = state.activeMessengers.find(m => String(m.id) === String(messengerId))
            if (!account) return true
            messengerId = account.id
        }
        const seq = ++notificationSequence
        const current = () => seq === notificationSequence &&
            (!Array.isArray(state.activeMessengers) || state.activeMessengers.some(m => m.id === messengerId))
        const choice = (store.get('notifOpenIn', {}) || {})[messengerId]
        const restore = () => {
            if (!current()) return
            openMessenger(messengerId, choice === 'inbox' ? '' : choice)
            if (notice.nid || notice.url || notice.title) openWebsite({ ...notice, messengerId }, current)
        }
        const inbox = window.__centrioAllInbox
        if (inbox?.openNotification && pickNotificationTarget({ state, id: messengerId, choice }).kind === 'inbox') {
            Promise.resolve(inbox.openNotification({ ...notice, messengerId }, current))
                .then(handled => { if (!handled) restore() }, restore)
        } else restore()
        return true
    }

    function openMessenger(messengerId, choice) {
        const splitApi = getSplitApi()
        const presets = splitApi?.getPresets?.() || []
        const target = pickNotificationTarget({ state, id: messengerId, choice, presets })
        function focusPane() {
            // Like a sidebar click, reveal the destination before focusing its webview.
            document.dispatchEvent(new CustomEvent('centrio-switch-request', { detail: { id: messengerId } }))
            if (splitApi?.focusPresetMember) splitApi.focusPresetMember(messengerId)
            else document.getElementById(`webview-${messengerId}`)?.focus?.()
        }
        if (target.kind === 'pane') {
            focusPane()
            return
        }
        if (target.kind === 'window' && typeof detachMessenger === 'function') {
            detachMessenger(messengerId)
            return
        }
        if (target.kind === 'preset' && splitApi?.applyPreset) {
            const alreadyOpen = state.splitMode && state.splitPresetId === target.presetId
            if (alreadyOpen || splitApi.applyPreset(target.presetId)) {
                focusPane()
                return
            }
        }
        if (state.splitMode && typeof exitSplitMode === 'function') exitSplitMode()
        switchTab(messengerId)
    }

    document.getElementById('minimizeBtn')?.addEventListener('click', () => {
        ipcRenderer.send('minimize-window')
    })

    document.getElementById('maximizeBtn')?.addEventListener('click', () => {
        ipcRenderer.send('maximize-window')
    })

    document.getElementById('closeBtn')?.addEventListener('click', () => {
        ipcRenderer.send('close-window')
    })

    ipcRenderer.on('app-hidden', () => {
        const sec = store.get('security', {})
        if (sec.enabled && sec.lockOnHide) showLockScreen()
    })

    // Отправляется из main/ipc/window.js: при сворачивании/скрытии в трей (lockOnHide,
    // дублирует проверку 'app-hidden' выше на случай другого пути скрытия окна) и при
    // срабатывании автоблокировки по бездействию (powerMonitor.getSystemIdleTime()).
    ipcRenderer.on('show-lock-screen', () => {
        const sec = store.get('security', {})
        if (sec.enabled && sec.hash) showLockScreen()
    })

    ipcRenderer.on('switch-messenger-index', (index) => {
        const target = getVisualMessengerOrder(state)[index]
        if (target) switchTab(target.id)
    })

    ipcRenderer.on('switch-messenger-next', () => {
        const order = getVisualMessengerOrder(state)
        if (!order.length) return
        const idx = order.findIndex(m => m.id === state.activeTabId)
        if (idx === -1) return
        switchTab(order[(idx + 1) % order.length].id)
    })

    ipcRenderer.on('switch-messenger-prev', () => {
        const order = getVisualMessengerOrder(state)
        if (!order.length) return
        const idx = order.findIndex(m => m.id === state.activeTabId)
        if (idx === -1) return
        switchTab(order[(idx - 1 + order.length) % order.length].id)
    })

    ipcRenderer.on('reload-active', () => {
        if (!state.splitMode && document.body.classList.contains('all-inbox-chat-open')) return
        const id = getFocusedMessengerId(state)
        if (id) document.getElementById(`webview-${id}`)?.reload?.()
    })

    ipcRenderer.on('open-settings', async section => {
        if (typeof openSettings !== 'function' || document.body.classList.contains('startup-locked')) return
        await openSettings()
        if (section !== 'security' || document.body.classList.contains('startup-locked')) return
        document.querySelector('.settings-nav-item[data-section="security"]')?.click()
        const enable = document.getElementById('settingPasswordEnable')
        if (enable && !enable.checked) enable.click()
    })

    // Same parameter-shape bug as auto-launch-result in settings-bind.js —
    // preload's .on() wrapper passes the payload only, no event object, so
    // messengerId was always undefined and clicking a notification never
    // actually switched to that messenger's tab.
    //
    // A reply typed into a notification pop-up: put it into the right chat and report whether it went out.
    ipcRenderer.on('notification-reply', async (payload) => {
        if (!payload || !payload.replyId) return
        const messenger = (state.activeMessengers || []).find(m => m.id === payload.messengerId)
        const result = await sendReply(messenger, payload.nid, payload.text, { title: payload.title, body: payload.body, peer: payload.peer }, (outcome, diag) => {
            if (outcome === 'ok' && !(diag && diag.dup)) return
            const flags = ['id', 'nav', 'dom', 'msgs', 'dup'].map((k) => k + (diag && diag[k] ? 1 : 0)).join(' ') + (diag && diag.boxes != null ? ' boxes' + diag.boxes : '')
            ipcRenderer.send('notif-diag', { messenger: messenger && messenger.name, tag: 'reply', decision: outcome + ' ' + flags })
        })
        ipcRenderer.send('notification-reply-result', payload.replyId, result)
    })

    function openWebsite(payload, current = () => true) {
        if (!payload || !payload.messengerId) return
        const { messengerId, nid, url } = payload
        const openByLink = () => {
            if (!url || !current()) return
            const messenger = (state.activeMessengers || []).find(m => m.id === messengerId)
            const webview = document.getElementById(`webview-${messengerId}`)
            if (!messenger || !webview || typeof webview.loadURL !== 'function') return
            try {
                const target = notificationTarget(messenger.url, url)
                if (target) Promise.resolve(webview.loadURL(target)).catch(() => {})
            } catch {}
        }
        const fallback = async () => {
            if (!current()) return
            const messenger = state.activeMessengers?.find(m => m.id === messengerId)
            const script = payload.kind !== 'count' && telemostChatScript(messenger?.url, payload.title, url)
            if (script) {
                const pane = document.getElementById(`webview-${messengerId}`)
                if (!pane) return
                try {
                    if (await pane.executeJavaScript(script)) return
                    if (!current() || document.getElementById(`webview-${messengerId}`) !== pane) return
                    // A full reload would interrupt a meeting.
                    if (pane.isCurrentlyAudible?.()) return
                } catch { return }
            }
            openByLink()
        }
        if (nid) openNotifiedChat(messengerId, nid, fallback, current)
        else fallback()
    }
    ipcRenderer.on('notification-open-chat', payload => openWebsite(payload))

    ipcRenderer.on('notification-clicked-id', (payload) => {
        const notice = typeof payload === 'string' ? { messengerId: payload } : payload
        const messengerId = notice?.messengerId
        if (!messengerId) return
        if (String(messengerId).startsWith(SUPPORT_NOTIFICATION_PREFIX)) {
            document.dispatchEvent(new CustomEvent('open-support-ticket', { detail: { id: messengerId.slice(SUPPORT_NOTIFICATION_PREFIX.length) } }))
            return
        }
        openForNotification(messengerId, notice)
    })

    // 3.7.3: the notification centre (bell) opens a messenger the same way as a pop-up notification
    // (stays in the split, or the preset / own window chosen for it) — renderer/app-notif-bind.js
    window.__centrioOpenForNotification = openForNotification

    // 3.7.3: another service asked to open a link that belongs to a tab the person already has (Yandex Mail -> Alice):
    // that tab comes to the front and opens it. The main process found the tab by its exact host; checked here again.
    ipcRenderer.on('open-link-in-tab', (payload) => {
        const messengerId = payload && payload.messengerId
        const url = payload && payload.url
        const messenger = (state.activeMessengers || []).find((m) => m.id === messengerId)
        if (!messenger || typeof url !== 'string') return
        // same scheme, host (www ignored) and port as the tab, like main/services/linkRouting.js
        const key = (raw) => { try { const u = new URL(raw); return /^https?:$/.test(u.protocol) ? `${u.protocol}//${u.hostname.replace(/^www\./, '')}:${u.port}` : '' } catch { return '' } }
        if (!key(url) || key(url) !== key(messenger.url)) return
        const openOutside = () => ipcRenderer.send('open-url', url) // the link is never lost
        const before = document.getElementById(`webview-${messengerId}`)
        // a call or a video playing in that tab is not interrupted
        try { if (before && typeof before.isCurrentlyAudible === 'function' && before.isCurrentlyAudible()) { openOutside(); return } } catch {}
        openForNotification(messengerId) // also wakes a sleeping tab
        if (state.detachedTabs && state.detachedTabs.has(messengerId)) { openOutside(); return }
        const webview = document.getElementById(`webview-${messengerId}`)
        if (!webview || typeof webview.loadURL !== 'function') { openOutside(); return }
        const load = () => { try { webview.loadURL(url).catch(openOutside) } catch { openOutside() } }
        // a tab that was asleep is just loading again: open the link once its page is ready
        let ready
        try { ready = typeof webview.getWebContentsId === 'function' && !!webview.getWebContentsId() && !webview.isLoading() } catch { ready = false }
        if (ready) load()
        else webview.addEventListener('dom-ready', load, { once: true })
    })
}

module.exports = {
    bindWindowUi
}
