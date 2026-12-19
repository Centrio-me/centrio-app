// VPN IPC-хендлеры
// Управляют подключением через sing-box, загрузкой бинарника, подписками.
// ВАЖНО: не используем wrapIpc — хендлеры сами формируют { success, ... }.
// applyVpnToEnabledSessions ниже применяет прокси только к сессиям
// мессенджеров, у которых VPN реально включён (+ defaultSession) — см.
// BUGFIX-комментарий у notifyProxyChanged о том, почему НЕ ко всем подряд.

const { app, ipcMain, session } = require('electron')
const fs   = require('fs')
const { applyProxyToSession } = require('../services/proxy')
const api = require('../services/api')
const { API_URL } = require('../config/constants')
const { createManagedSignupVpn } = require('../services/managed-signup-vpn')
const { createManagedCatalogCache } = require('../services/managed-vpn-catalog-cache')
const { createPersonalVpn } = require('../services/personal-vpn')
const { createVpnTunnelLatency } = require('../services/vpn-tunnel-latency')
const path = require('node:path')
const store = require('../services/store')
const orgAssignedPartitions = require('../services/orgAssignedPartitions')
const { encryptValue, decryptValue } = require('../services/secureStore')
const log = require('electron-log')
const { activeProUltraExpiry } = require('../../shared/vpn-default')

const MANAGED_MESSENGER_URLS = ['https://web.telegram.org/k/', 'https://web.whatsapp.com/']

// Ленивая загрузка vpn-manager (находится в корне проекта)
let vpnMgr = null
let revokeManagedVpn = async () => {}
let runVpnEngineOperation = async (operation) => operation()
let restorePersonalVpn = async () => {}
let ownsManagedRoute = () => false
function getVpn () {
    if (!vpnMgr) vpnMgr = require('../../vpn-manager')
    return vpnMgr
}

// Общий обработчик ошибок — возвращает { success: false, error: '...', errorCode }
// errorCode — стабильный код для локализованного сообщения в рендерере (см. friendlyVpnError в vpn-bind.js);
// error остаётся техническим текстом для логов на случай, если код неизвестен рендереру.
function errResult (e) {
    return {
        success:   false,
        error:     e instanceof Error ? e.message : String(e),
        errorCode: (e instanceof Error && e.code) || null
    }
}

// Прокси-настройки для включения/выключения VPN
function vpnProxyOn  (port) { return { enabled: true, type: 'socks5', host: '127.0.0.1', port } }
function vpnProxyOff ()     { return { enabled: false } }

function savedGlobalProxy () {
    const settings = store.get('globalProxy', null)
    if (!settings?.enabled) return vpnProxyOff()
    return { ...settings, password: settings.password ? decryptValue(settings.password) : null }
}

// BUGFIX (2026-09-16, "ВПН сломали... визуально включается но ВА и ТГ сразу
// отваливаются, не переподключаются" — live user report): reproduced with a
// trivial local SOCKS5 relay (direct passthrough, no real VPN node at all)
// pointed at an already-loaded WhatsApp Web session — it immediately showed
// its own "В браузере произошла ошибка базы данных. Повторите привязку
// устройства" and never recovered. session.setProxy() changes a webview's
// underlying network context in place; nothing here ever told the actual
// <webview> (which lives in the renderer, main has no DOM access to it) to
// reload afterward, so a page whose own JS doesn't gracefully handle its
// network path changing mid-session (WhatsApp Web's IndexedDB-backed
// multi-device session apparently doesn't) is left in a broken state
// indefinitely. Broadcasts to the renderer (renderer/vpn-bind.js) so it can
// reload the affected webview(s).
//
// BUGFIX (2026-09-16, live report right after: "нафига мы теперь все ссылки
// обновляем, когда подключаем... перезагружаются все вкладки мессенджеров"):
// this used to always broadcast messengerId: null, which renderer/vpn-bind.js
// treats as "reload literally every open tab" — but applyVpnToEnabledSessions
// below actually only changes the network context of messengers with VPN
// mode ENABLED (per-app toggle); apps with VPN disabled never had their
// session's proxy touched at all, so reloading them too was pure UX cost
// (lost scroll position/drafts in Mail.ru, VK, etc.) for zero benefit — and
// got much more visible once the new dual-engine download flow started
// retrying/reconnecting more. Callers now pass the actual list of affected
// messenger ids (see applyVpnToEnabledSessions' return value) instead of
// null; null is reserved for the rare case where literally every session's
// proxy was just reset (kept for setUnexpectedExitHandler's own safety net,
// see below — but even that now passes the real affected list too).
function notifyProxyChanged (getMainWindow, messengerIds = null) {
    const win = getMainWindow()
    if (win && !win.isDestroyed()) win.webContents.send('vpn-proxy-changed', { messengerIds })
}

// Сохраняем ссылку активного конфига — чтобы восстановить после перезапуска.
// Ссылки (vmess/vless/trojan/...) содержат креды в самом URI и подписочные
// URL нередко несут токен доступа в query — шифруем через safeStorage
// (main/services/secureStore.js) перед записью в electron-store.
function saveActiveLink (link) { store.set('vpnActiveLink', link ? encryptValue(link) : null) }

// Подписка (subscription URL) — запоминаем, чтобы можно было обновлять список серверов.
// vpnSubUrl   — последний введённый http(s) URL подписки
// vpnSubLinks — список ссылок конфигов, полученных из этой подписки (для корректного обновления)
function saveSubscription (url, links) {
    store.set('vpnSubUrl', url ? encryptValue(url) : null)
    store.set('vpnSubLinks', Array.isArray(links) ? links.map(encryptValue) : [])
}
function getSubUrl ()   { const v = store.get('vpnSubUrl', null); return v ? decryptValue(v) : null }
function getSubLinks () { return (store.get('vpnSubLinks', []) || []).map(decryptValue) }

// Per-app VPN modes: { [messengerId]: boolean }, true = use VPN (default)
function getAppModes ()             { return store.get('vpnAppModes', {}) || {} }
function setAppMode (id, enabled)   { const m = getAppModes(); m[id] = enabled; store.set('vpnAppModes', m) }

// Apply VPN proxy only to messengers that have it enabled (default = all).
// Returns the ids actually touched — apps with VPN mode disabled are left
// alone entirely (their session never had this proxy applied, so there's
// nothing to change and no reason to make their webview reload — see the
// notifyProxyChanged BUGFIX comment above).
async function applyVpnToEnabledSessions (proxySettings, strict = false, defaultSettings = proxySettings) {
    const modes = getAppModes()
    const affected = []
    try {
        const messengers = store.get('messengers', [])
        if (!strict) await applyProxyToSession(session.defaultSession, defaultSettings)
        // Team-assigned messengers are never in the personal list (see orgAssignedPartitions.js), yet their
        // sessions need the same proxy — otherwise a Telegram added by hand works through the VPN and the
        // one assigned by the owner does not (2026-11-16).
        const own = (messengers || []).filter(m => m && m.id)
        const ownIds = new Set(own.map(m => m.id))
        const everyone = own.concat(orgAssignedPartitions.list().filter(id => !ownIds.has(id)).map(id => ({ id })))
        const tasks = everyone
            .filter(m => modes[m.id] !== false)
            .map(m => {
                affected.push(m.id)
                try {
                    const ses = session.fromPartition(`persist:${m.id}`)
                    return applyProxyToSession(ses, proxySettings)
                } catch (e) { return strict ? Promise.reject(e) : Promise.resolve() }
            })
        if (strict) {
            // Wait for all writes before falling back, otherwise a late session write can overwrite the reset.
            const results = await Promise.allSettled([applyProxyToSession(session.defaultSession, defaultSettings), ...tasks])
            if (results.some(result => result.status === 'rejected')) throw new Error('managed VPN session change failed')
        } else await Promise.all(tasks)
    } catch (e) {
        if (strict) throw e
        console.error('[VPN] applyVpnToEnabledSessions error:', e.message)
    }
    return affected
}

function registerVpnIpc ({ getMainWindow }) {
    let proxyChanges = Promise.resolve()
    const traceManaged = (...details) => {
        if (process.env.CENTRIO_VPN_DIAGNOSTICS === '1') log.info('[VPN] Managed diagnostics', ...details)
    }
    const savedAutostartDisabled = store.get('vpnManagedAutostartDisabled', [])
    const autostartDisabled = new Set(Array.isArray(savedAutostartDisabled) ? savedAutostartDisabled : [])
    // TEAM Ultra (2026-12-08): the team pays Centrio VPN for its employees, so it starts for them like for PRO Ultra.
    // Other teams keep the owner's settings (and the owner's own shared VPN always wins: it sets vpnActiveLink).
    const teamUltra = user => Boolean(user?.orgSummary?.orgId) && activeProUltraExpiry(user?.proUltra) > 0
    const usesTeamSettings = user => (user?.plan === 'TEAM' || Boolean(user?.orgSummary?.orgId)) && !teamUltra(user)
    const managedAccountId = () => store.get('cloud.user', null)?.id

    function setAutostartDisabled(owner, disabled) {
        if (autostartDisabled.has(owner) === disabled) return
        if (disabled) autostartDisabled.add(owner)
        else autostartDisabled.delete(owner)
        try { store.set('vpnManagedAutostartDisabled', [...autostartDisabled]) } catch {
            console.error('[VPN] Could not save the managed VPN preference')
        }
    }

    function changeRoutes(operation) {
        const next = proxyChanges.then(operation)
        proxyChanges = next.catch(() => {})
        return next
    }

    // 'connecting' → 'checking' (Telegram and WhatsApp through the new tunnel) → 'idle'.
    function sendManagedStage(stage) {
        const win = getMainWindow()
        if (win && !win.isDestroyed()) win.webContents.send('vpn-managed-stage', { stage })
    }

    function emitManagedChange(recover = null) {
        const win = getMainWindow()
        if (win && !win.isDestroyed()) win.webContents.send('vpn-managed-state-changed', { active: managed.hasActive(), recover })
    }

    const managedHealthUrl = new URL('/health', API_URL).href
    const measureProfiles = createVpnTunnelLatency({
        session,
        probeUrl: managedHealthUrl,
        getEnginePath(engine) {
            if (!app.isPackaged) return engine === 'xray' ? getVpn().getXrayPath() : getVpn().getSingboxPath()
            const name = engine === 'xray' ? 'xray' : 'sing-box'
            return path.join(process.resourcesPath, 'engines', engine, name + (process.platform === 'win32' ? '.exe' : ''))
        }
    })
    app.once('before-quit', measureProfiles.close)

    // Saved encrypted: a server link carries the person's access key (secureStore, like vpnActiveLink).
    function readSecretJson(key) {
        const value = store.get(key, null)
        if (!value) return null
        try { return JSON.parse(decryptValue(value)) } catch { return null }
    }
    const catalogCache = createManagedCatalogCache({
        fetchServers: url => getVpn().fetchManagedSubscription(url),
        parseLink: link => getVpn().parseVpnLink(link),
        load: () => readSecretJson('vpnManagedCatalog'),
        save: value => store.set('vpnManagedCatalog', encryptValue(JSON.stringify(value))),
        clear: () => store.delete('vpnManagedCatalog')
    })

    // Messengers are checked as well (2026-12-07): servers with a Moscow exit open api.centrio.me but neither
    // Telegram nor WhatsApp, so a health check alone let the automatic pick land people on a dead chat.
    // Any HTTP answer counts: a blocked route never gets one.
    async function reachesMessenger(probeSession, url, signal) {
        try {
            const response = await probeSession.fetch(url, {
                cache: 'no-store', credentials: 'omit', redirect: 'manual', signal
            })
            await response.body?.cancel().catch(() => {})
            return true
        } catch (error) {
            traceManaged('messenger', new URL(url).host, error?.name, String(error?.message).slice(0, 120))
            return false
        }
    }

    async function probeManagedTunnel(port, checkMessengers = true) {
        const healthUrl = managedHealthUrl
        const probeSession = session.fromPartition('centrio-managed-vpn-health')
        let stage = 'close'
        try {
            await probeSession.closeAllConnections()
            stage = 'proxy'
            await probeSession.setProxy({ proxyRules: `socks5://127.0.0.1:${port}`, proxyBypassRules: '<-loopback>' })
            stage = 'resolve'
            if (await probeSession.resolveProxy(healthUrl) !== `SOCKS5 127.0.0.1:${port}`) {
                log.warn('[VPN] Managed probe resolved an unexpected route')
                return false
            }
            stage = 'fetch'
            // A blocked route hangs as long as a slow one answers late: a far server (2 s round trip to Tokyo,
            // 2026-12-07) needed more than 6 s and read as blocked. The messengers get 6 s or three times what
            // Centrio itself took through the same server, whichever is longer, at most 15 s.
            const startedAt = Date.now()
            const messengerTimeout = new AbortController()
            const messengerCap = setTimeout(() => messengerTimeout.abort(), 15000)
            const messengers = Promise.all((checkMessengers ? MANAGED_MESSENGER_URLS : []).map(url =>
                reachesMessenger(probeSession, url, messengerTimeout.signal)))
            messengers.catch(() => {}).finally(() => clearTimeout(messengerCap))
            let response
            try {
                response = await probeSession.fetch(healthUrl, {
                    cache: 'no-store', credentials: 'omit', redirect: 'error', signal: AbortSignal.timeout(6000)
                })
            } catch (error) {
                messengerTimeout.abort()
                throw error
            }
            const budget = Math.min(15000, Math.max(6000, 3 * (Date.now() - startedAt)))
            setTimeout(() => messengerTimeout.abort(), Math.max(0, startedAt + budget - Date.now())).unref?.()
            if (!response.ok) log.warn('[VPN] Managed probe HTTP status', response.status)
            stage = 'body'
            await response.body?.cancel()
            if (!response.ok) {
                messengerTimeout.abort()
                traceManaged('probe', 'http-error')
                return false
            }
            stage = 'messengers'
            const reached = await messengers
            // A fresh tunnel sometimes drops the first messenger request (Tokyo read as blocked once, then opened
            // Telegram in 2 s, 2026-12-07): the ones that did not answer get one more try before the verdict.
            if (!reached.every(Boolean)) {
                traceManaged('probe', 'messengers retry', reached.map(Number).join(''))
                await Promise.all(MANAGED_MESSENGER_URLS.map(async (url, index) => {
                    if (!reached[index]) reached[index] = await reachesMessenger(probeSession, url, AbortSignal.timeout(6000))
                }))
            }
            traceManaged('probe', 'ok', 'messengers', reached.map(Number).join(''))
            return reached.every(Boolean) ? true : 'limited'
        } catch (error) {
            const code = /\bERR_[A-Z0-9_]{2,45}\b/.exec(String(error?.message))?.[0] ??
                (/^(?:AbortError|TimeoutError|TypeError)$/.test(error?.name) ? error.name : 'UNKNOWN')
            log.warn('[VPN] Managed probe failed', stage, code)
            return false
        } finally {
            try { await probeSession.closeAllConnections() }
            catch { log.warn('[VPN] Managed probe cleanup failed') }
        }
    }

    const personal = createPersonalVpn({
        vpn: getVpn(),
        getOwner: managedAccountId,
        probe: port => probeManagedTunnel(port, false),
        route: port => changeRoutes(async () => {
            const proxy = port ? vpnProxyOn(port) : vpnProxyOff()
            const affected = await applyVpnToEnabledSessions(proxy, true, port ? proxy : savedGlobalProxy())
            notifyProxyChanged(getMainWindow, affected)
        }),
        remember: saveActiveLink,
        onLog: line => {
            const win = getMainWindow()
            if (win && !win.isDestroyed()) win.webContents.send('vpn-log', line)
        }
    })
    const managed = createManagedSignupVpn({
        accountId: managedAccountId,
        readAccess: token => api.getSignupVpnTrialAccess(token),
        readPaidAccess: token => api.getUltraVpnAccess(token),
        currentToken: () => decryptValue(store.get('cloud.accessToken', null)),
        fetchServers: catalogCache.read,
        lastServer: owner => {
            const saved = readSecretJson('vpnManagedLastServer')
            return saved?.owner === owner && typeof saved.link === 'string' ? saved.link : null
        },
        rememberServer: (owner, link) => store.set('vpnManagedLastServer', encryptValue(JSON.stringify({ owner, link }))),
        engineActive: () => getVpn().getStatus().active,
        isAutostartBlocked: owner => autostartDisabled.has(owner) || Boolean(
            store.get('vpnActiveLink', null) || store.get('globalProxy', null)?.enabled ||
            usesTeamSettings(store.get('cloud.user', null))
        ),
        setAutostartDisabled,
        startEngine: async parsed => {
            const vpn = getVpn()
            try { return await vpn.startProxy(parsed, undefined, { managed: true }) }
            catch (error) {
                const code = /^(?:VPN_[A-Z0-9_]{2,45}|EACCES|EPERM|ENOENT|EADDRINUSE)$/.test(error?.code)
                    ? error.code : 'UNKNOWN'
                traceManaged('engine', vpn.engineForOutbound(parsed.outbound), code)
                throw error
            }
        },
        probe: probeManagedTunnel,
        measureProfiles,
        reportTunnelState: state => log.warn('[VPN] Managed tunnel changed during preflight', state),
        trace: (...details) => traceManaged(...details),
        onStage: stage => sendManagedStage(stage),
        useProxy: (port) => changeRoutes(async () => {
            const settings = port ? vpnProxyOn(port) : vpnProxyOff()
            const action = port ? 'apply' : 'clear'
            try {
                const affected = await applyVpnToEnabledSessions(settings, true, port ? settings : savedGlobalProxy())
                notifyProxyChanged(getMainWindow, affected)
                traceManaged('routes', action, 'ok', affected.length)
            } catch (error) {
                traceManaged('routes', action, 'failed')
                throw error
            }
        }),
        stopEngine: () => getVpn().stopProxy(),
        changed: emitManagedChange
    })
    runVpnEngineOperation = managed.run
    restorePersonalVpn = () => managed.run(async () => {
        const owner = managedAccountId()
        const vpn = getVpn()
        const value = store.get('vpnActiveLink', null)
        if (!value || managed.hasActive() || vpn.getStatus().active) return
        try {
            const link = decryptValue(value)
            if (!link || /^https?:\/\//i.test(link)) throw new Error('Missing saved profile')
            const status = await personal.connect(vpn.parseVpnLink(link), link)
            const win = getMainWindow()
            if (win && !win.isDestroyed()) win.webContents.send('vpn-restored', status)
        } catch (error) {
            if (owner !== managedAccountId()) return
            personal.markFailed(error)
            const win = getMainWindow()
            if (win && !win.isDestroyed()) win.webContents.send('vpn-restore-failed')
        }
    })
    ownsManagedRoute = (messengerId) => managed.hasActive() && (messengerId === undefined || getAppModes()[messengerId] !== false)
    revokeManagedVpn = () => managed.invalidate().catch(() => {})
    store.onDidChange('cloud', (next, previous) => {
        const joinedTeam = usesTeamSettings(next?.user) && !usesTeamSettings(previous?.user)
        const accountChanged = next?.user?.id !== previous?.user?.id || (!next?.accessToken && previous?.accessToken)
        if (accountChanged) {
            personal.reset()
            catalogCache.clear()
            store.delete('vpnManagedLastServer')
        }
        if (accountChanged || (joinedTeam && managed.hasAutomaticRoute())) {
            void revokeManagedVpn()
        } else if (next?.user?.id && next.user.proUltra === null && previous?.user?.proUltra !== null) {
            void managed.invalidatePaid().catch(() => {})
        }
    })
    let quitting = false
    app.on('will-quit', (event) => {
        if (quitting || !managed.hasActive()) return
        quitting = true
        event.preventDefault()
        const timeout = setTimeout(() => app.quit(), 3500)
        void revokeManagedVpn().finally(() => { clearTimeout(timeout); app.quit() })
    })

    function handleManaged(channel, action, serialize = true) {
        ipcMain.handle(channel, (event, ...args) => {
            if (event.sender !== getMainWindow()?.webContents || event.senderFrame !== event.sender.mainFrame) {
                return { success: false, errorCode: 'VPN_MANAGED_UNAVAILABLE' }
            }
            const disconnect = channel === 'vpn-managed-disconnect'
            const trace = disconnect || channel === 'vpn-managed-connect' || channel === 'vpn-managed-autostart'
            const requestArgs = disconnect && !args.length ? [managedAccountId()] : args
            // «Отключить» waited behind a running automatic connection (13 s on 2026-12-07). Marking the choice
            // at once makes that connection stop at its next check, so the queue clears in moments.
            if (disconnect && requestArgs[0] && requestArgs[0] === managedAccountId()) setAutostartDisabled(requestArgs[0], true)
            const requestedAt = Date.now()
            let startedAt = requestedAt
            const run = () => { startedAt = Date.now(); return action(...requestArgs) }
            const result = serialize ? managed.run(run) : run()
            const connecting = channel === 'vpn-managed-connect' || channel === 'vpn-managed-autostart'
            return result.finally(() => { if (connecting) sendManagedStage('idle') }).then(result => {
                if (trace || channel === 'vpn-managed-servers') {
                    traceManaged(channel, result?.errorCode ?? (result?.data?.activeServerId ? 'active' : 'idle'),
                        `waited ${startedAt - requestedAt} ms, took ${Date.now() - startedAt} ms`)
                }
                return result
            }, () => {
                if (trace) traceManaged(channel, 'internal-error')
                return { success: false, errorCode: 'VPN_MANAGED_UNAVAILABLE' }
            })
        })
    }

    function handleManualConnection(channel, action) {
        ipcMain.handle(channel, (event, ...args) => managed.run(() => {
            if (managed.hasActive()) return { success: false, errorCode: 'VPN_MANAGED_ACTIVE' }
            return action(event, ...args)
        }))
    }

    handleManaged('vpn-managed-servers', managed.list)
    handleManaged('vpn-managed-ping', (token, source, missingOnly, requestId) => {
        return managed.measure(token, source, missingOnly, sample => {
            if (!Number.isSafeInteger(requestId) || requestId < 0) return
            const win = getMainWindow()
            if (win && !win.isDestroyed()) win.webContents.send('vpn-managed-ping-progress', { requestId, samples: [sample] })
        })
    }, false)
    handleManaged('vpn-managed-autostart', managed.autostart)
    handleManaged('vpn-managed-connect', async (...args) => {
        const result = await managed.connect(...args)
        // A failed personal auto-restore can leave a dormant startup link. Only retire that preference
        // after a user-selected Centrio route has actually passed the tunnel checks.
        if (result.success && result.data?.activeServerId) {
            personal.reset()
            if (store.get('vpnActiveLink', null)) saveActiveLink(null)
        }
        return result
    })
    handleManaged('vpn-managed-disconnect', managed.disconnect)

    // BUGFIX (2026-09-09, live user reports, "VPN постоянно отваливается...
    // не пропускает трафик"): see the matching BUGFIX comment in
    // vpn-manager.js above setUnexpectedExitHandler for the full root cause
    // — an unexpected sing-box exit used to leave every messenger session
    // permanently pointed at the now-dead SOCKS5 port, with the renderer
    // never told anything happened (vpn-status is pull-only, see
    // renderer/vpn-bind.js). Wire the same reset an explicit disconnect
    // already does, and push 'vpn-unexpected-disconnect' so the VPN panel
    // (if open) refreshes instead of silently showing a stale "connected"
    // state while every tab is actually broken.
    getVpn().setUnexpectedExitHandler(() => {
        if (managed.ownsEngine()) {
            // A local port is not a connection. A failed acceptance probe never routed app sessions.
            if (!managed.hasActive()) return
            void managed.engineExited().catch(() => {})
        } else {
            personal.markFailed()
            applyVpnToEnabledSessions(vpnProxyOff()).then((affected) => {
                notifyProxyChanged(getMainWindow, affected)
            }).catch((e) => {
                console.error('[VPN] failed to reset sessions after unexpected exit:', e.message)
            })
        }
        const win = getMainWindow()
        if (win) win.webContents.send('vpn-unexpected-disconnect')
    })

    // ── Получить текущий статус (БЕЗ авто-восстановления — оно теперь в window.js after did-finish-load) ──
    ipcMain.handle('vpn-status', async () => {
        try {
            const status = personal.status()
            if (managed.hasActive()) return { ...status, managed: true }
            return managed.ownsEngine() ? { ...status, active: false, name: null } : status
        } catch (e) {
            return { active: false, port: 7890, name: null, configs: [] }
        }
    })

    // Движок определяется протоколом ссылки: hysteria2:// идёт на sing-box
    // (единственное, чего не умеет Xray-core), всё остальное — на Xray-core
    // (нужен для XHTTP/Reality — не поддерживались sing-box, см. vpn-manager.js).
    function binPathForEngine (vpn, engine) {
        return engine === 'xray' ? vpn.getXrayPath() : vpn.getSingboxPath()
    }
    function downloadEngine (vpn, engine, onProgress) {
        return engine === 'xray' ? vpn.downloadXray(onProgress) : vpn.downloadSingbox(onProgress)
    }

    // ── Подключить (ссылка или URL подписки) ──────────────────────
    handleManualConnection('vpn-connect', async (event, link) => {
        try {
            const vpn = getVpn()

            // Подписка: только HTTPS → скачать, распарсить, сохранить все, подключить к первому
            if (link.startsWith('http://') || link.startsWith('https://')) {
                if (link.startsWith('http://')) {
                    return { success: false, error: 'Subscription URL must use HTTPS (plain HTTP is not allowed)' }
                }
                const items = await vpn.fetchSubscription(link)
                if (!items || items.length === 0) {
                    return { success: false, error: 'Configurations not found in subscription' }
                }

                const engine = vpn.engineForOutbound(items[0].parsed.outbound)
                if (!fs.existsSync(binPathForEngine(vpn, engine))) {
                    return { success: false, needsDownload: true, engine }
                }

                for (const item of items) vpn.saveConfig(item.parsed.name, item.link)
                saveSubscription(link, items.map(i => i.link))

                const status = await personal.connect(items[0].parsed, items[0].link)
                return { success: true, status, imported: items.length }
            }

            // Одиночная VPN-ссылка
            const parsed = vpn.parseVpnLink(link)
            const engine = vpn.engineForOutbound(parsed.outbound)
            if (!fs.existsSync(binPathForEngine(vpn, engine))) {
                return { success: false, needsDownload: true, engine }
            }

            vpn.saveConfig(parsed.name, link)

            const status = await personal.connect(parsed, link)
            return { success: true, status }

        } catch (e) {
            return errResult(e)
        }
    })

    // ── Скачать движок (Xray-core или sing-box, по ссылке) и подключить ──
    handleManualConnection('vpn-download-and-connect', async (event, link) => {
        try {
            const vpn = getVpn()
            const win = getMainWindow()

            // Подписка: только HTTPS
            if (link.startsWith('http://') || link.startsWith('https://')) {
                if (link.startsWith('http://')) {
                    return { success: false, error: 'Subscription URL must use HTTPS (plain HTTP is not allowed)' }
                }
                const items = await vpn.fetchSubscription(link)
                if (!items || items.length === 0) {
                    return { success: false, error: 'Configurations not found in subscription' }
                }

                const engine = vpn.engineForOutbound(items[0].parsed.outbound)
                await downloadEngine(vpn, engine, (progress) => {
                    if (win) win.webContents.send('vpn-download-progress', progress)
                })

                for (const item of items) vpn.saveConfig(item.parsed.name, item.link)
                saveSubscription(link, items.map(i => i.link))

                const status = await personal.connect(items[0].parsed, items[0].link)
                return { success: true, status, imported: items.length }
            }

            // Одиночная ссылка
            const parsed = vpn.parseVpnLink(link)
            const engine = vpn.engineForOutbound(parsed.outbound)
            await downloadEngine(vpn, engine, (progress) => {
                if (win) win.webContents.send('vpn-download-progress', progress)
            })

            vpn.saveConfig(parsed.name, link)

            const status = await personal.connect(parsed, link)
            return { success: true, status }

        } catch (e) {
            return errResult(e)
        }
    })

    // ── Подключить по сохранённой ссылке (из списка) ──────────────
    handleManualConnection('vpn-connect-saved', async (event, link) => {
        try {
            const vpn     = getVpn()
            const parsed  = vpn.parseVpnLink(link)
            const engine  = vpn.engineForOutbound(parsed.outbound)
            if (!fs.existsSync(binPathForEngine(vpn, engine))) return { success: false, needsDownload: true, engine }

            const status = await personal.connect(parsed, link)
            return { success: true, status }
        } catch (e) {
            return errResult(e)
        }
    })

    // ── Отключить VPN ─────────────────────────────────────────────
    ipcMain.handle('vpn-disconnect', () => {
        const owner = managedAccountId()
        const managedAtRequest = managed.hasActive()
        if (owner && (managedAtRequest || getVpn().getStatus().active)) setAutostartDisabled(owner, true)
        return managed.run(async () => {
            if (owner !== managedAccountId()) return { success: false, errorCode: 'VPN_MANAGED_UNAVAILABLE' }
            try {
                const vpn = getVpn()
                if (managedAtRequest || managed.hasActive()) {
                    const result = await managed.disconnect(owner)
                    return result.success ? { success: true, status: vpn.getStatus() } : result
                }
                await vpn.stopProxy()
                const affected = await applyVpnToEnabledSessions(vpnProxyOff())  // только те, у кого реально был включён VPN
                notifyProxyChanged(getMainWindow, affected)
                saveActiveLink(null)
                personal.reset()
                return { success: true, status: vpn.getStatus() }
            } catch (e) {
                return errResult(e)
            }
        })
    })

    // ── Пинг конфига (TCP-замер до сервера) ──────────────────────
    ipcMain.handle('vpn-ping', async (event, link) => {
        try {
            const ms = await getVpn().pingConfig(link)
            return { success: true, ms }
        } catch (e) {
            return { success: true, ms: null }
        }
    })

    // ── Удалить сохранённый конфиг ────────────────────────────────
    ipcMain.handle('vpn-delete-config', async (event, id) => {
        try {
            const configs = getVpn().deleteConfig(id)
            return { success: true, configs }
        } catch (e) {
            return errResult(e)
        }
    })

    // ── Получить сохранённый URL подписки (для отображения в выпадающем списке) ──
    ipcMain.handle('vpn-get-subscription', () => {
        return { success: true, url: getSubUrl() }
    })

    // ── Обновить список серверов из подписки ──────────────────────
    // Заново скачивает подписку по сохранённому URL, добавляет новые серверы,
    // удаляет исчезнувшие (которые ранее пришли из этой же подписки), обновляет имена.
    ipcMain.handle('vpn-refresh-subscription', async (event, explicitUrl) => {
        try {
            const vpn = getVpn()
            const url = (explicitUrl && /^https?:\/\//.test(explicitUrl)) ? explicitUrl : getSubUrl()
            if (!url) return { success: false, error: 'No subscription saved' }

            const items = await vpn.fetchSubscription(url)
            if (!items || items.length === 0) {
                return { success: false, error: 'Configurations not found in subscription' }
            }

            const newLinks = items.map(i => i.link)
            const oldLinks = getSubLinks()

            // Удаляем серверы, которые были в старой подписке, но исчезли в новой
            for (const oldLink of oldLinks) {
                if (!newLinks.includes(oldLink)) {
                    const cfg = vpn.getSavedConfigs().find(c => c.link === oldLink)
                    if (cfg) vpn.deleteConfig(cfg.id)
                }
            }

            // Добавляем/обновляем актуальные серверы
            for (const item of items) vpn.saveConfig(item.parsed.name, item.link)
            saveSubscription(url, newLinks)

            return { success: true, status: vpn.getStatus(), imported: items.length }
        } catch (e) {
            return errResult(e)
        }
    })

    // ── Per-app VPN modes ─────────────────────────────────────────
    ipcMain.handle('vpn-get-app-modes', () => {
        return { success: true, modes: getAppModes() }
    })

    ipcMain.handle('vpn-set-app-vpn', (_event, messengerId, enabled) => managed.run(() => changeRoutes(async () => {
        try {
            setAppMode(messengerId, !!enabled)
            const vpn = getVpn()
            const st  = vpn.getStatus()
            if (st.active) {
                const proxy = enabled ? vpnProxyOn(st.port) : vpnProxyOff()
                const ses = session.fromPartition(`persist:${messengerId}`)
                await applyProxyToSession(ses, proxy)
                notifyProxyChanged(getMainWindow, [messengerId])
            }
            return { success: true }
        } catch (e) {
            return errResult(e)
        }
    })))
}

module.exports = registerVpnIpc
module.exports.restorePersonalVpn = () => restorePersonalVpn()
module.exports.revokeManagedVpn = () => revokeManagedVpn()
module.exports.runVpnEngineOperation = (operation) => runVpnEngineOperation(operation)
module.exports.ownsManagedRoute = (messengerId) => ownsManagedRoute(messengerId)
