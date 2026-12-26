const { contextBridge, ipcRenderer, webUtils } = require('electron')

const validReceiveChannels = new Set([
    'app-hidden',
    'system-resume',
    // the main window took or lost focus (renderer/window-attention.js): a messenger tab in focus is not «away»
    'window-focus',
    'app-quitting',
    'update-available',
    'update-downloaded',
    'update-error',
    'download-progress',
    'switch-messenger-index',
    'switch-messenger-next',
    'switch-messenger-prev',
    'reload-active',
    'open-settings',
    'notification-clicked-id',
    'notification-open-chat',
    'notification-reply',
    'update-status',
    'team-event',
    // BUGFIX (2026-09-06, live report "Центрио думает" — ассистент никогда
    // не получал ответ): этот allowlist не обновлялся по мере добавления
    // новых фич, из-за чего ipcRenderer.on(...) на эти каналы молча
    // блокировался в preload (см. warning "[preload] Blocked subscription
    // to channel: ..." в chrome_debug.log) — main-процесс честно слал
    // события, renderer их просто никогда не получал. Затронуты были не
    // только ассистент, но и медиаплеер/OAuth/загрузки/диплинки/экран
    // блокировки — добавлены все каналы, которые реально шлются главным
    // процессом и на которые подписывается renderer (см. main/ipc/*.js
    // webContents.send(...) и renderer/*.js ipcRenderer.on(...)).
    'assistant:stream-chunk',
    'assistant:tool-call',
    'assistant:done',
    'assistant:error',
    'media-state',
    'downloads:item-update',
    'deep-link-route',
    'show-lock-screen',
    'oauth-add-as-service',
    'oauth-popup-started',
    'oauth-popup-done',
    'shortcut-action',
    'quick-task:add',
    'open-link-in-tab',
    'oauth-signin-finished',
    'oauth-popup-closed',
    'auto-launch-result',
    // BUGFIX (2026-09-09, "VPN постоянно отваливается") — see main/ipc/vpn.js
    // setUnexpectedExitHandler; without this in the allowlist the event
    // above would be silently swallowed here, same class of bug this
    // allowlist's own 2026-09-06 comment already documents.
    'vpn-unexpected-disconnect',
    'vpn-managed-state-changed',
    'vpn-managed-ping-progress',
    'vpn-managed-stage',
    // BUGFIX (2026-09-09, "уведомления перестали приходить в последней
    // версии" — live user report, THE actual root cause, not the macOS
    // code-signing red herring): main/services/swNotifPatcher.js and
    // main/bootstrap/registerAppEvents.js both webContents.send this channel
    // for every push notification a messenger's own Service Worker shows
    // (WhatsApp/Telegram/MAX/etc — see swNotifPatcher.js's long comment on
    // why SW-realm notifications need this separate CDP-based pipeline at
    // all). renderer/webview-notify.js subscribes via ipcRenderer.on(...) —
    // exactly the pattern this allowlist's own 2026-09-06 comment warns
    // about — and this channel had simply never been added, so EVERY
    // background-tab push notification from EVERY messenger was silently
    // dropped in preload with a console warning nobody was watching for.
    // This affects all platforms, not just unsigned macOS builds.
    'messenger-site-notification',
    // Same audit, same file (renderer/webview-notify.js) — the unread-badge
    // counterpart of the notification pipeline above, also never added.
    'messenger-unread-count',
    // Sign-in state of a messenger page (main-process poll, see startLoginStatePolling).
    'messenger-login-state',
    // Password manager: sign-in form seen / "save this password?" / auto-lock (main/services/pmWatcher.js).
    'pm:event',
    // Same audit — main/ipc/appNotifications.js sends this for live updates
    // to the in-app "Уведомления" (admin/changelog) history; renderer/
    // app-notif-bind.js subscribes but this was missing too, so that panel
    // never live-updated without a manual reopen.
    'app-notifs:item-update',
    // main/window.js sends this after restoring a saved VPN connection on
    // startup (_tryRestoreVpn); renderer/vpn-bind.js subscribes to update the
    // toggle once restore finishes, but it was missing here too — the VPN
    // button could sit on a stale "connecting..." state after launch even
    // though the connection actually came up.
    'vpn-restored',
    'vpn-restore-failed',
    // BUGFIX (2026-09-16, "ВПН сломали... визуально включается но ВА и ТГ
    // сразу отваливаются, не переподключаются" — live user report,
    // reproduced with a trivial local SOCKS5 relay with no real VPN
    // involved: WhatsApp Web itself shows "В браузере произошла ошибка
    // базы данных. Повторите привязку устройства" the moment
    // session.setProxy() changes under an already-loaded session — see the
    // matching comment in main/ipc/vpn.js). main/ipc/vpn.js now sends this
    // after every proxy application (connect/disconnect/per-app toggle) so
    // renderer/vpn-bind.js can reload the affected webview(s) instead of
    // leaving a live page to somehow survive its network context changing
    // out from under it, which WhatsApp's own code doesn't handle.
    'vpn-proxy-changed',
    // A messenger's own window was opened / closed (main/services/detachedWindows.js).
    'detached:opened',
    'detached:closed',
    // A right-click the page did not handle itself: the main window draws the menu (main/services/pageContextMenu.js).
    'pagemenu:show',
    'download-toast'
])

const invokeChannelMap = {
    'app:checkForUpdates': 'app:checkForUpdates',
    'dialog:selectDirectory': 'dialog:selectDirectory',
    'install-update': 'install-update'
}

// SECURITY (2026-09-06, аудит): раньше electronAPI.invoke(channel, ...)
// пробрасывал ЛЮБОЕ имя канала в ipcRenderer.invoke без проверки —
// invokeChannelMap был просто таблицей алиасов (3 записи), а не гейтом.
// Любой JS в контексте главного окна (например будущий supply-chain-баг в
// одной из renderer-зависимостей) мог напрямую дёрнуть store:secure-get,
// security:verify-pin или любой другой ipcMain.handle-канал в обход
// специально отобранной поверхности electronAPI. Список ниже — точное
// зеркало ВСЕХ каналов, реально зарегистрированных через
// ipcMain.handle/safeHandle в main.js и main/**/*.js (сверено программно
// с каждым вызовом invokeIpc/authorizedInvoke/electronAPI.invoke в
// renderer/*.js — ни один легитимный вызов не пропущен). webview'ы сюда
// не попадают вообще (у них свой отдельный preload, см.
// webview-preload.js) — это только про код самого главного окна.
const validInvokeChannels = new Set([
    'battery:has',
    'detached:open',
    'detached:open-link',
    'detached:retheme',
    'all-inbox:pick-files',
    'all-inbox:describe-files',
    'all-inbox:paste-image',
    'all-inbox:drop-files',
    'all-inbox:drag-start',
    'all-inbox:drag-finish',
    'all-inbox:save-picture',
    'all-inbox:save-file',
    'all-inbox:sent-file',
    'all-inbox:stash-picture',
    'all-inbox:read-files',
    'pagemenu:action',
    'pagemenu:save-image',
    'pagemenu:probe-image',
    'detached:focus',
    'detached:close',
    'detached:list',
    'detached:reopen-list',
    'detached:exec',
    'detached:insert-text',
    'detached:input',
    'shortcuts:list',
    'shortcuts:set',
    'shortcuts:reset',
    'shortcuts:recording',
    'api-assistant-usage',
    'api-chat-site-conversations',
    'api-chat-site-create',
    'api-chat-site-delete-logo',
    'api-chat-site-get',
    'api-chat-site-messages',
    'api-chat-site-reply',
    'api-chat-site-set-status',
    'api-chat-site-update',
    'api-chat-site-upload-logo',
    'api-device-trial-redeem',
    'api-get-notifications',
    'api-get-stats',
    'api-login',
    'api-logout',
    'api-me',
    'api-signup-vpn-trial',
    'api-beta-set',
    'api-email-attach-start',
    'api-email-attach-confirm',
    'api-notes-create',
    'api-notes-delete',
    'api-notes-list',
    'api-notes-reorder',
    'api-notes-folders',
    'api-notes-folder-create',
    'api-notes-folder-update',
    'api-notes-folder-delete',
    'notes-images:list',
    'notes-images:save',
    'notes-images:delete',
    'notes-images:full',
    'notes-images:delete-note',
    'api-notes-update',
    'api-org-add-task-comment',
    'api-org-create-task',
    'api-org-get-alerts',
    'api-org-get-my-structure',
    'api-org-register-device-key',
    'api-org-get-credential',
    'vault:get-public-key',
    'vault:autofill',
    'pm:status',
    'pm:setup',
    'pm:unlock',
    'pm:lock',
    'pm:change-master',
    'pm:recovery-create',
    'pm:recover',
    'pm:reset',
    'pm:set-autolock',
    'pm:list',
    'pm:save',
    'pm:delete',
    'pm:reveal',
    'pm:copy',
    'pm:matches',
    'pm:autofill',
    'pm:capture-save',
    'pm:capture-dismiss',
    'pm:export',
    'pm:merge-remote',
    'pm:adopt-remote',
    'pm:discard-remote',
    'tabs:metrics',
    'visitor:track',
    'announcements:active',
    'announcements:event',
    'pm:import-pick',
    'pm:import-commit',
    'pm:import-cancel',
    'api-org-get-task-comments',
    'api-org-get-tasks',
    'api-org-mark-tasks-seen',
    'api-org-update-task',
    'api-org-delete-task',
    'api-org-get-members',
    'api-org-get-messenger-assignments',
    'api-org-get-schedule',
    'api-org-get-quick-replies',
    'api-sync-report',
    'api-org-get-settings',
    'api-org-get-vpn',
    'api-org-push-messenger-stats',
    'api-payments-auto-renew-status',
    'api-payments-set-auto-renew',
    'api-payments-cancel-reason',
    'api-payments-list',
    'api-achievements-claim',
    'api-achievements-get',
    'api-achievements-report',
    'api-devices-list',
    'api-devices-revoke',
    'api-devices-revoke-others',
    'api-payments-renew-now',
    'api-read-all-notifications',
    'api-redeem-promo',
    'api-refresh',
    'api-register',
    'profile:sign-out',
    'profile:signed-in',
    'restore-points:list',
    'restore-points:create',
    'restore-points:remove',
    'restore-points:restore',
    'api-register-start',
    'api-register-confirm',
    'api-register-resend',
    'api-sync-pull',
    'api-unread-push',
    'api-feed-push',
    'api-e2e-phones',
    'api-e2e-confirm',
    'api-e2e-unpair',
    'api-e2e-replies',
    'api-e2e-reply-result',
    'e2e:phones',
    'e2e:begin-pairing',
    'e2e:sync-phones',
    'e2e:forget',
    'e2e:seal-feed',
    'adblock:set',
    'pagemenu:field-replace',
    'pagemenu:field-text',
    'spellfix:check',
    'adblock:status',
    'adblock:update',
    'exttools:get',
    'exttools:languages',
    'exttools:set',
    'rates:get',
    'translate:run',
    'spellcheck:add-word',
    'spellcheck:get',
    'spellcheck:remove-word',
    'spellcheck:set',
    'e2e:open-reply',
    'api-sync-push',
    'api-tickets-create',
    'api-tickets-file',
    'api-tickets-get',
    'api-tickets-list',
    'api-tickets-reply',
    'api-update-profile',
    'api-vk-desktop',
    'api-yandex-desktop',
    'app-notifs:get-history',
    'app:checkForUpdates',
    'app:getVersion',
    'apply-global-proxy',
    'apply-messenger-proxy',
    'assistant:chat',
    'assistant:get-status',
    'assistant:ollama-test',
    'assistant:tool-result',
    'check-for-updates',
    'choose-download-dir',
    'copy-image-to-clipboard',
    'copy-text-to-clipboard',
    'dialog:selectDirectory',
    'downloads:get-history',
    'downloads:open-file',
    'downloads:read-file-bytes',
    'get-auto-launch',
    'get-save-image-path',
    'get-webview-preload-path',
    'get-window-visibility-state',
    'install-update',
    'update:just-updated',
    'team:set-strict',
    'team:decide-nav',
    'api-org-push-presence',
    'api-org-get-notes',
    'api-org-read-note',
    'api-org-device-commands',
    'api-org-device-command-done',
    'team:idle-seconds',
    'team:wipe-sessions',
    'team:device-proof',
    'team-events:start',
    'team-events:stop',
    'lock-bg:choose-custom',
    'lock-bg:clear',
    'lock-bg:get',
    'lock-bg:set-preset',
    'oauth-google',
    'oauth-yandex',
    'telegram-login-cancel',
    'telegram-login-open',
    'telegram-login-start',
    'telegram-login-wait',
    'open-popup-window',
    'org-assigned-partition-register',
    'screenshot:menu',
    'screenshot:capture',
    'eyedropper:capture',
    'security:hash-pin',
    'security:verify-pin',
    'store:clear-all',
    'store:delete',
    'store:get',
    'store:secure-delete',
    'store:secure-get',
    'store:secure-set',
    'store:set',
    'test-proxy',
    'tracker:msg-received',
    'tracker:msg-sent',
    'sound:import-custom',
    'tracker:notif',
    'tracker:service-time',
    'tracker:set-active-service',
    'vpn-connect',
    'vpn-connect-saved',
    'vpn-delete-config',
    'vpn-disconnect',
    'vpn-download-and-connect',
    'vpn-get-app-modes',
    'vpn-get-subscription',
    'vpn-managed-servers',
    'vpn-managed-ping',
    'vpn-managed-autostart',
    'vpn-managed-connect',
    'vpn-managed-disconnect',
    'vpn-ping',
    'vpn-refresh-subscription',
    'vpn-set-app-vpn',
    'vpn-status',
    'weather:get',
    'weather:search-city',
    'weather:get-city',
    'weather:set-city'
])

const sendChannelMap = {
    'set-app-zoom': 'set-app-zoom',
    'open-url': 'open-url'
}

function mapInvokeChannel(channel) {
    return invokeChannelMap[channel] || channel
}

function mapSendChannel(channel) {
    return sendChannelMap[channel] || channel
}

function normalizePayload(channel, args) {
    if (channel === 'update-status') {
        const data = args[0]

        if (!data || typeof data !== 'object') {
            console.warn(`[preload] Invalid payload for channel "${channel}":`, data)
            return [{ status: 'unknown' }]
        }

        return [data]
    }

    return args
}

const electronAPI = {
    storeGet: (key, def) => ipcRenderer.invoke('store:get', key, def),
    storeSet: (key, value) => ipcRenderer.invoke('store:set', key, value),
    storeDelete: (key) => ipcRenderer.invoke('store:delete', key),

    // SECURITY (2026-09-06, аудит): эти три канала никогда не были
    // проброшены сюда, хотя main.js (store:secure-set/get/delete) реализует
    // их правильно (main/services/secureStore.js — OS safeStorage:
    // DPAPI/Keychain/libsecret). Из-за отсутствия моста renderer.js
    // (store.secureSet/secureGetAsync/secureDelete) молча проваливался в
    // plaintext-фолбэк (window.electronAPI.storeSet/...) на КАЖДЫЙ вызов —
    // токены входа (cloud.accessToken/refreshToken), пароль прокси
    // (globalProxy.password) и собственные API-ключи пользователя для
    // ИИ-провайдеров (assistant.byok.*.keyEnc) годами писались на диск в
    // открытом виде вместо зашифрованного. Добавлено без изменений в
    // main.js/renderer.js — там код уже был правильным.
    storeSecureSet: (key, value) => ipcRenderer.invoke('store:secure-set', key, value),
    storeSecureGet: (key, def) => ipcRenderer.invoke('store:secure-get', key, def),
    storeSecureDelete: (key) => ipcRenderer.invoke('store:secure-delete', key),

    getWebviewPreloadPath: () => ipcRenderer.invoke('get-webview-preload-path'),
    // The real path of a file the user picked (Electron no longer puts it on File#path): custom notification sounds.
    getPathForFile: (file) => { try { return webUtils.getPathForFile(file) } catch { return '' } },

    invoke: (channel, ...args) => {
        const mapped = mapInvokeChannel(channel)
        if (!validInvokeChannels.has(mapped)) {
            console.warn(`[preload] Blocked invoke to channel: ${mapped}`)
            return Promise.resolve({ success: false, error: 'blocked_channel' })
        }
        return ipcRenderer.invoke(mapped, ...args)
    },

    send: (channel, ...args) => {
        const mapped = mapSendChannel(channel)
        return ipcRenderer.send(mapped, ...args)
    },

    on: (channel, listener) => {
        if (!validReceiveChannels.has(channel)) {
            console.warn(`[preload] Blocked subscription to channel: ${channel}`)
            return () => {}
        }

        if (typeof listener !== 'function') {
            console.warn(`[preload] Listener for channel "${channel}" is not a function`)
            return () => {}
        }

        const wrapped = (_event, ...args) => {
            try {
                const normalizedArgs = normalizePayload(channel, args)
                listener(...normalizedArgs)
            } catch (error) {
                console.error(`[preload] Error while handling channel "${channel}":`, error)
            }
        }

        ipcRenderer.on(channel, wrapped)

        return () => {
            ipcRenderer.removeListener(channel, wrapped)
        }
    },

    once: (channel, listener) => {
        if (!validReceiveChannels.has(channel)) {
            console.warn(`[preload] Blocked one-time subscription to channel: ${channel}`)
            return
        }

        if (typeof listener !== 'function') {
            console.warn(`[preload] One-time listener for channel "${channel}" is not a function`)
            return
        }

        ipcRenderer.once(channel, (_event, ...args) => {
            try {
                const normalizedArgs = normalizePayload(channel, args)
                listener(...normalizedArgs)
            } catch (error) {
                console.error(`[preload] Error while handling one-time channel "${channel}":`, error)
            }
        })
    },

    removeAllListeners: (channel) => {
        if (!validReceiveChannels.has(channel)) return
        ipcRenderer.removeAllListeners(channel)
    },

    onUpdateStatus: (listener) => {
        if (typeof listener !== 'function') return () => {}
        return electronAPI.on('update-status', listener)
    },

    installUpdate: () => ipcRenderer.invoke('install-update'),

    setAppZoom: (value) => ipcRenderer.send('set-app-zoom', value),
    getAppVersion: () => ipcRenderer.invoke('app:getVersion'),
    checkForUpdates: () => ipcRenderer.invoke('app:checkForUpdates'),
    selectDirectory: () => ipcRenderer.invoke('dialog:selectDirectory'),
    openExternal: (url) => ipcRenderer.send('open-url', url),

    // VPN progress events
    onVpnProgress: (listener) => {
        let handler = null
        if (typeof listener === 'function') {
            handler = (_event, data) => listener(data)
            ipcRenderer.on('vpn-download-progress', handler)
        }
        return handler
    },
    offVpnProgress: () => {
        ipcRenderer.removeAllListeners('vpn-download-progress')
    },

    openPopupWindow: (url, opts) => ipcRenderer.invoke('open-popup-window', url, opts),
    managedVpnAutostart: process.platform === 'win32',

    // The real Chromium version of this Electron. The tabs build their user-agent from it (renderer/webview-tabs-bind.js):
    // a frozen literal next to the genuine Client Hints is exactly what anti-bot systems catch.
    chromeVersion: process.versions.chrome
}

contextBridge.exposeInMainWorld('electronAPI', electronAPI)
