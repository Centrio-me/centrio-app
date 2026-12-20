const { ipcMain } = require('electron')
const store = require('../services/store')

// ── Центр уведомлений: локальная история уведомлений от мессенджеров ────────
// BUGFIX ("центр уведомлений — туда вообще не попадают уведомления"):
// renderer/app-notif-bind.js хранил уведомления от мессенджеров
// (addMessengerNotification()) только в памяти вкладки — они (а) никогда не
// сохранялись на диск, терялись при каждом перезапуске приложения, и (б)
// затирались каждые 45 секунд периодическим опросом админ/облачных
// уведомлений (fetchNotifications() делал `notifications = notifArray`,
// то есть полную замену массива). Здесь применяем ту же схему хранения и
// трансляции, что и у уже проверенного менеджера загрузок
// (main/ipc/downloads.js): main-процесс — источник истины для локальной
// истории, electron-store — персистентность, capped размер истории,
// id-based upsert на стороне рендерера вместо блайнд-оверврайта.
//
// PRIVACY: это ЧИСТО локальная функция. Заголовок/текст уведомления никогда
// никуда не отправляются — ни на сервер Centrio, ни куда-либо ещё. AI-дайджест
// (PRO, opt-in) — отдельная, более поздняя фаза, здесь её нет и close.
// FEATURE (2026-09-10, "давай сделаем в настройках такой счётчик. Именно
// для уведомлений. Сколько уведомлений хранить" — live user request): was a
// hardcoded constant — now reads settings.notifHistoryLimit (Настройки →
// Уведомления, renderer/settings-ui.js), falling back to the same 200
// default if unset/invalid. `store` here is the real electron-store
// instance (not the renderer's cache shim), so this always reflects the
// latest saved value with no extra plumbing needed.
const DEFAULT_MAX_APP_NOTIF_HISTORY = 200
function getMaxAppNotifHistory() {
    const configured = Number(store.get('settings', {})?.notifHistoryLimit)
    return Number.isFinite(configured) && configured > 0 ? configured : DEFAULT_MAX_APP_NOTIF_HISTORY
}
// A notice that only counts messages ("Новых сообщений: 6") says the same thing every time it repeats. A flood of them once
// filled the centre with thousands of identical rows, so identical count notices of one service within ten minutes are one.
const COUNT_NOTICE_DUP_WINDOW_MS = 10 * 60 * 1000
const isCountNotice = (n) => n && (n.kind === 'count' || /^(.+): \1$/.test(String(n.title || '')))
const countKey = (n) => String(n.messengerId || n.title || '')
function collapseCountNotices(list) {
    const lastKept = new Map()
    const kept = []
    for (let i = list.length - 1; i >= 0; i--) { // the list is newest first: walk from the oldest
        const n = list[i]
        if (isCountNotice(n)) {
            const key = countKey(n)
            const at = Date.parse(n.createdAt) || 0
            const prev = lastKept.get(key)
            if (prev !== undefined && Math.abs(at - prev) < COUNT_NOTICE_DUP_WINDOW_MS) continue
            lastKept.set(key, at)
        }
        kept.push(n)
    }
    return kept.reverse()
}
let messengerNotifHistory = collapseCountNotices(store.get('messengerNotifHistory', []) || [])
let mainWindowGetter = null

function persistMessengerNotifHistory() {
    const max = getMaxAppNotifHistory()
    if (messengerNotifHistory.length > max) {
        messengerNotifHistory = messengerNotifHistory.slice(0, max)
    }
    store.set('messengerNotifHistory', messengerNotifHistory)
}

function broadcastAppNotifUpdate(record) {
    const win = mainWindowGetter && mainWindowGetter()
    if (win && !win.isDestroyed()) {
        win.webContents.send('app-notifs:item-update', record)
    }
}

function safeOn(channel, listener) {
    ipcMain.removeAllListeners(channel)
    ipcMain.on(channel, listener)
}

function safeHandle(channel, handler) {
    try { ipcMain.removeHandler(channel) } catch {}
    ipcMain.handle(channel, handler)
}

// Не доверяем рендереру произвольный объект как есть — например, попытка
// протащить isRead:true в обход счётчика непрочитанных, или нехарактерно
// длинные строки. Лёгкая нормализация вместо полной схемы: соразмерно риску
// (источник — наш собственный renderer-код, не гостевой webview-контент).
function normalizeRecord(input) {
    if (!input || typeof input !== 'object') return null
    const id = typeof input.id === 'string' && input.id
        ? input.id
        : `local-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`
    return {
        id,
        title: String(input.title || '').slice(0, 500),
        body: String(input.body || '').slice(0, 2000),
        isRead: false,
        createdAt: typeof input.createdAt === 'string' ? input.createdAt : new Date().toISOString(),
        messengerId: typeof input.messengerId === 'string' ? input.messengerId.slice(0, 200) : null,
        imageUrl: null,
        actionLabel: null,
        // Кандидат-URL конкретного чата/сообщения (см. queue()'s options.data
        // extraction в registerAppEvents.js/swNotifPatcher.js) — используется
        // при клике по записи в центре уведомлений, чтобы перейти не просто
        // на вкладку мессенджера, а в нужный диалог. Только длина/тип, без
        // тяжёлой валидации: источник — наш собственный renderer-код, а
        // фактическая проверка same-origin перед навигацией делается на
        // стороне рендерера (app-notif-bind.js) непосредственно перед loadURL.
        actionUrl: typeof input.actionUrl === 'string' ? input.actionUrl.slice(0, 2000) : null,
        // short id of the page-side notification object, valid only until that page reloads
        nid: typeof input.nid === 'string' && /^n\d{1,9}$/.test(input.nid) ? input.nid : '',
        peer: typeof input.peer === 'string' && /^-?[0-9]{1,20}$/.test(input.peer) ? input.peer : '',
        messageId: typeof input.messageId === 'string' && /^[a-zA-Z0-9_@.:-]{1,128}$/.test(input.messageId) ? input.messageId : '',
        kind: input.kind === 'count' ? 'count' : ''
    }
}

function registerAppNotificationsIpc({ getMainWindow }) {
    mainWindowGetter = getMainWindow

    safeHandle('app-notifs:get-history', async () => messengerNotifHistory)

    safeOn('app-notifs:add', (_event, input) => {
        const record = normalizeRecord(input)
        if (!record) return
        // Дедуп: если рендерер уже прислал этот id раньше (например, при
        // повторном IPC после кратковременного разрыва), не плодим дубликат.
        messengerNotifHistory = messengerNotifHistory.filter(n => n.id !== record.id)
        if (isCountNotice(record)) {
            const at = Date.parse(record.createdAt) || Date.now()
            const same = messengerNotifHistory.find((n) => isCountNotice(n) && countKey(n) === countKey(record) && Math.abs((Date.parse(n.createdAt) || 0) - at) < COUNT_NOTICE_DUP_WINDOW_MS)
            if (same) return // the same count notice again: not a new notification
        }
        messengerNotifHistory.unshift(record)
        persistMessengerNotifHistory()
        broadcastAppNotifUpdate(record)
    })

    safeOn('app-notifs:mark-all-read', () => {
        messengerNotifHistory = messengerNotifHistory.map(n => ({ ...n, isRead: true }))
        persistMessengerNotifHistory()
    })

    safeOn('app-notifs:remove', (_event, id) => {
        messengerNotifHistory = messengerNotifHistory.filter(n => n.id !== id)
        persistMessengerNotifHistory()
    })

    safeOn('app-notifs:clear', () => {
        messengerNotifHistory = []
        persistMessengerNotifHistory()
    })
}

module.exports = { registerAppNotificationsIpc }
