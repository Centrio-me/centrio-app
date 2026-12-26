// ==============================
// renderer.js
// Полностью адаптирован под:
// - contextIsolation: true
// - nodeIntegration: false
// - работу через window.electronAPI
// ==============================

// ==============================
// ИМПОРТЫ ВНУТРЕННИХ МОДУЛЕЙ
// ==============================
const state = require('./renderer/state')
const { tGet, applyI18n, initI18n, setCurrentLanguage, getCurrentLanguage } = require('./renderer/i18n')
const { getCurrentLocale, getUserInitial, hashPassword } = require('./renderer/helpers')
const { visibleMessengers } = require('./renderer/team-strict')
const { showTeamNotice } = require('./renderer/team-toast')
const { getFocusedMessengerId, getVisibleMessengerIds } = require('./renderer/focused-messenger')
const { paintTitlebar } = require('./renderer/titlebar-tabs')
const { createTaskCalendar } = require('./renderer/task-calendar')
const { defaultVpnFor } = require('./shared/vpn-default')
const { popularMessengers, syntaxAiPromo, folderIcons, PAGE_SIZE, isChatWidgetMessenger, getMessengerIcon } = require('./renderer/constants')
const { createCloudStore, createCloudApi } = require('./renderer/cloud')
const { createSoundsApi } = require('./renderer/sounds')
const { bindDownloads } = require('./renderer/downloads')
const { createProxyApi } = require('./renderer/proxy')
const { bindUpdater } = require('./renderer/updater')

const { createStatusBarApi } = require('./renderer/status-bar')
const { createTooltipsApi } = require('./renderer/tooltips')
const { createUnreadApi } = require('./renderer/unread')
const { createHibernation } = require('./renderer/hibernation')
const { createWorkHours } = require('./renderer/work-hours')
const { bindSettings371 } = require('./renderer/settings-371')
const { bindAssistantTools371 } = require('./renderer/assistant-tools-371')
const { createMorningSummary } = require('./renderer/morning-summary')
const { createAllInbox } = require('./renderer/all-inbox/all-inbox')
const { createAllInboxAccess } = require('./renderer/all-inbox/access')
const { createSwitcherItems } = require('./renderer/quick-switcher-items')
const { bindSettingsShell } = require('./renderer/settings-shell')
const { createLockApi } = require('./renderer/lock')
const { createCloudUiApi } = require('./renderer/cloud-ui')
const { bindSupportTicketsUi } = require('./renderer/support-tickets-ui')
const { bindCabinetAccount } = require('./renderer/cloud-account')
const { applyOrgLogo, applyBrandName } = require('./renderer/org-branding')
const { createOrgTeamApi } = require('./renderer/org-team')
// how often the account (plan, team) is asked again while the app runs, even untouched
const ACCOUNT_REFRESH_MS = 3 * 60 * 1000
const { createVaultLoginBar } = require('./renderer/vault-login-bar')
const { createTeamTasksUi } = require('./renderer/team-tasks')
const { bindRightbarCustom } = require('./renderer/rightbar-custom')
const { bindProWindow } = require('./renderer/pro-window')
const { createFoldersModern } = require('./renderer/folders-modern')
const { createContextMenusApi } = require('./renderer/context-menus')
const { bindPopupBackdrop } = require('./renderer/popup-backdrop-bind')
const { createFoldersUiApi } = require('./renderer/folders-ui')
const { createWorkspacesUiApi } = require('./renderer/workspaces-ui')
const { animateSidebarLayout } = require('./renderer/sidebar-flip')
const { createAboutCard } = require('./renderer/about-card')
const { bindHandleFx } = require('./renderer/sidebar-handle-fx')
const { createExtTools } = require('./renderer/ext-tools')
const { createQuickAnswers } = require('./renderer/quick-answers')
const { createQuickTimer } = require('./renderer/quick-timer')
const { createSpellfixPopup } = require('./renderer/spellfix-popup')
const { createColorPicker } = require('./renderer/color-picker')
const { createTranslatePopup } = require('./renderer/translate-popup')
const { createSearchUiApi } = require('./renderer/search-ui')
const { createAddModalUiApi } = require('./renderer/add-modal-ui')
const { createSettingsUiApi, updateAdaptiveTheme } = require('./renderer/settings-ui')
const { createExtensionsUiApi } = require('./renderer/extensions-ui')
const { createChangeIconUiApi } = require('./renderer/change-icon-ui')
const { createMessengerSoundUiApi } = require('./renderer/messenger-sound-ui')
const { createSidebarDndApi } = require('./renderer/sidebar-dnd-bind')
const { createWebviewNotifyApi } = require('./renderer/webview-notify')
const { createWebviewTabsApi } = require('./renderer/webview-tabs-bind')
const { createMediaPlayerUiApi } = require('./renderer/media-player-ui')
const { createSplitApi } = require('./renderer/split')
const { createOnboardingTourApi } = require('./renderer/onboarding-tour')
const { keepLocalIds } = require('./renderer/cloud-id-map')

const { bindSettingsUi } = require('./renderer/settings-bind')
const { bindLockUi } = require('./renderer/lock-bind')
const { bindCloudUi } = require('./renderer/cloud-bind')
const { bindOnboardingScreen } = require('./renderer/onboarding-auth')
if (localStorage.getItem('centrio.ui.generation') !== 'classic') document.documentElement.dataset.studio = '4'
// Resolve time-dependent colours again, even if the last session ended in daylight.
try {
    const savedTheme = localStorage.getItem('centrio.start.palette')
    if (savedTheme) {
        const { palette, fx, phase } = require('./shared/theme-fx').windowLook(savedTheme, new Date().getHours())
        const root = document.documentElement.dataset
        root.theme = palette
        if (fx) root.fx = fx
        if (phase) root.tod = phase
    }
} catch { /* use the default palette */ }
window.electronAPI?.getAppVersion?.().then(version => {
    const badge = document.getElementById('startupVersion')
    const release = /^(\d+\.\d+)\.\d+(?:-(beta|preview)\.(\d+(?:\.\d+)?))?$/i.exec(version)
    if (badge && release) badge.textContent = release[1] + (release[2] ? ' ' + release[2].toUpperCase() + ' ' + release[3] : '')
    if (!String(version).includes('-preview.')) return
    document.documentElement.dataset.previewBuild = 'true'
    for (const id of ['onbOauthTelegramBtn','onbRegTelegramBtn','oauthTelegramBtn']) {
        const note = document.createElement('p')
        note.className = 'preview-login-note'
        note.textContent = getCurrentLanguage() === 'ru'
            ? 'В Preview можно войти по почте или через Telegram. Вход через Google и Яндекс открывает основную версию.'
            : 'Use email or Telegram for Preview. Google and Yandex sign-in opens the stable app.'
        document.getElementById(id)?.after(note)
    }
}).catch(console.warn)
const { createMilestones, reachMilestone } = require('./renderer/milestones')
let appHintsRef = null
let milestonesRef = null
const { createFirstSteps } = require('./renderer/first-steps')
const { createAppHints } = require('./renderer/app-hints')
const { bindWelcomeScreen } = require('./renderer/welcome-screen')
const { bindShortcutsSettings } = require('./renderer/shortcuts-settings')
const { bindSplitFocus } = require('./renderer/split-focus')
const { bindBatteryStatus } = require('./renderer/battery-status')
const { bindMenuUi } = require('./renderer/menu-bind')
const { bindTitlebarQuickMenuUi } = require('./renderer/titlebar-quickmenu-bind')
const { createDndApi } = require('./renderer/dnd')
const { bindWindowUi } = require('./renderer/window-bind')
const { bindAppEvents } = require('./renderer/app-events-bind')
const { bindEditModalUi } = require('./renderer/edit-modal-bind')
const { bindAddModalUi } = require('./renderer/add-modal-bind')
const { bindContextActionsUi } = require('./renderer/context-actions-bind')
const { createDetachedApi } = require('./renderer/detached-windows')
const { bindChangeIconUi } = require('./renderer/change-icon-bind')
const { bindMessengerSoundUi } = require('./renderer/messenger-sound-bind')
const { bindSidebarShellUi } = require('./renderer/sidebar-shell-bind')
const { bindAppNotifUi } = require('./renderer/app-notif-bind')
const { bindTodosUi } = require('./renderer/todos-bind')
const { createPhoneLinkApi } = require('./renderer/phone-link')
// Not finished yet (owner, 2026-11-06): nothing about it is shown to people until this is switched on.
const PHONE_LINK_ENABLED = false
const { bindQuickRepliesUi } = require('./renderer/quick-replies-bind')
const { bindPasswordsUi } = require('./renderer/passwords-ui')
const { createPmBar } = require('./renderer/pm-bar')
const { createTabManager } = require('./renderer/tab-manager')
const { track } = require('./renderer/stats')
const { createSyncStatus } = require('./renderer/sync-status')
const { dedupeFolders } = require('./renderer/folders-dedupe')
const { startSplashFacts, stopSplashFacts } = require('./renderer/splash-facts')
const { bindNotesUi } = require('./renderer/notes-bind')
const { createNotesWindow } = require('./renderer/notes-window')
const { bindDownloadsUi } = require('./renderer/downloads-bind')
const { bindVpnUi, bindVpnSettings } = require('./renderer/vpn-bind')
const { bindAssistantTools } = require('./renderer/assistant-tools')
const { bindAssistantUi } = require('./renderer/assistant-bind')
const { bindAssistantSettingsUi } = require('./renderer/assistant-settings-bind')
const { cloudCopyIsRolledBack } = require('./renderer/cloud-rollback')

// ==============================
// SHIM ДЛЯ STORE
// Делаем объект, похожий на electron-store,
// чтобы старые модули не пришлось срочно переписывать
// ==============================
const storeCache = new Map()

// ==============================
// АВТО-СИНХРОНИЗАЦИЯ С ОБЛАКОМ
// BUGFIX (класс бага "настройки не сохраняются"): раньше каждый вызывающий
// код должен был САМ не забыть дёрнуть cloudSyncPush() после store.set —
// про это забывали регулярно (VPN, порядок сайдбара, окно настроек...).
// Централизуем: любая запись в один из этих ключей (это ровно то, что
// getSyncPayload() ниже реально отправляет в облако) сама планирует пуш.
// Дебаунс — чтобы пачка записей подряд (например при applySettings)
// не улетала в сеть отдельным запросом на каждую.
// ==============================
const SYNCED_STORE_KEYS = new Set([
    'messengers', 'folders', 'settings', 'security', 'lockOnStartup',
    'globalProxy', 'sidebarOrder', 'menuCollapsed', 'appZoomLevel',
    'vpnAppModes', 'extensionsState', 'splitLeftPctPref', 'splitPresets',
    'mutedMessengers', 'quickReplies', 'todos', 'pmVault', 'rightbarLayout', 'orgAssignedFolders', 'dividers', 'foldersStyle', 'folderColors'
])

// Password manager sync (PRO): the encrypted vault rides along with the settings; `apply` is set once the panel exists.
const pmSync = { blocked: false, apply: null, pending: null }

let suppressAutoCloudSync = false
let scheduleAutoCloudSync = null // назначается ниже, после создания cloudApi
let autoCloudSyncTimer = null

function notifySyncedStoreWrite(key) {
    if (!SYNCED_STORE_KEYS.has(key)) return
    if (suppressAutoCloudSync) return

    // BUGFIX (2026-09-30, "всё повываливалось из папок" после принудительного
    // закрытия — see the matching comment on cloudStore.getPendingLocalChanges
    // in renderer/cloud.js): mark, on disk, that this device has a local
    // change the cloud hasn't confirmed receiving yet. Written directly via
    // electronAPI rather than store.set()/cloudStore (both would re-enter
    // this function or aren't guaranteed constructed yet this early) — cheap
    // and safe to fire on every synced write since it's cleared right back
    // to false the moment a push actually succeeds (renderer/cloud.js).
    storeCache.set('cloud.pendingLocalChanges', true)
    if (window.electronAPI?.storeSet) window.electronAPI.storeSet('cloud.pendingLocalChanges', true)

    if (typeof scheduleAutoCloudSync !== 'function') return

    clearTimeout(autoCloudSyncTimer)
    autoCloudSyncTimer = setTimeout(scheduleAutoCloudSync, 1500)
}

const store = {
    async hydrate(keysWithDefaults = []) {
        for (const [key, def] of keysWithDefaults) {
            try {
                if (window.electronAPI?.storeGet) {
                    const value = await window.electronAPI.storeGet(key, def)
                    storeCache.set(key, value === undefined ? def : value)
                } else {
                    storeCache.set(key, def)
                }
            } catch (error) {
                console.error(`store.hydrate error for key "${key}":`, error)
                storeCache.set(key, def)
            }
        }
    },

    get(key, def) {
        return storeCache.has(key) ? storeCache.get(key) : def
    },

    async getAsync(key, def) {
        if (storeCache.has(key)) return storeCache.get(key)

        try {
            if (window.electronAPI?.storeGet) {
                const value = await window.electronAPI.storeGet(key, def)
                const finalValue = value === undefined ? def : value
                storeCache.set(key, finalValue)
                return finalValue
            }
        } catch (error) {
            console.error(`store.getAsync error for key "${key}":`, error)
        }

        storeCache.set(key, def)
        return def
    },

    set(key, value) {
        storeCache.set(key, value)
        notifySyncedStoreWrite(key)

        if (window.electronAPI?.storeSet) {
            const result = window.electronAPI.storeSet(key, value)
            // BUGFIX: writes to keys missing from main.js's ALLOWED_STORE_ROOTS
            // used to fail silently (main returns { success: false }, nobody
            // ever looked at it) — surface it loudly so this class of bug is
            // never invisible again.
            result?.then?.(res => {
                if (res && res.success === false) {
                    console.error(`[store] set('${key}') was rejected by main process:`, res.error)
                }
            })
            return result
        }

        return undefined
    },

    async setAsync(key, value) {
        storeCache.set(key, value)
        notifySyncedStoreWrite(key)

        if (window.electronAPI?.storeSet) {
            const res = await window.electronAPI.storeSet(key, value)
            if (res && res.success === false) {
                console.error(`[store] setAsync('${key}') was rejected by main process:`, res.error)
            }
            return res
        }

        return undefined
    },

    delete(key) {
        storeCache.delete(key)

        if (window.electronAPI?.storeDelete) {
            return window.electronAPI.storeDelete(key)
        }

        return undefined
    },

    // SECURITY: for keys main.js treats as protected/main-process-owned
    // (currently 'cloud.user' and 'localProTrialExpiresAt' — see
    // PROTECTED_SET_KEYS in main.js). Real persistence for those already
    // happens inside main itself (main/ipc/api.js, main/ipc/oauth.js,
    // main/services/entitlement.js) right after a genuine server response —
    // calling the regular store:set IPC channel for them would just be
    // rejected (by design) and log a "protected key" warning. This updates
    // only the renderer's own optimistic read-cache so UI (hasEffectivePro(),
    // cloudStore.getUser(), etc.) reflects the change immediately without
    // trying — and failing — to re-persist data main already wrote to disk.
    setLocal(key, value) {
        storeCache.set(key, value)
    },

    // ── Encrypted secure storage (OS safeStorage: DPAPI / Keychain / libsecret) ──
    // Writes encrypted on disk, cache holds plaintext for runtime use.
    secureSet(key, value) {
        storeCache.set(key, value) // cache as plaintext for this session
        if (window.electronAPI?.storeSecureSet) {
            return window.electronAPI.storeSecureSet(key, value)
        }
        // Fallback: plain write if secure API not yet available
        if (window.electronAPI?.storeSet) {
            return window.electronAPI.storeSet(key, value)
        }
        return undefined
    },

    async secureGetAsync(key, def = null) {
        // Return from cache first (already decrypted if hydrated)
        if (storeCache.has(key)) return storeCache.get(key)

        if (window.electronAPI?.storeSecureGet) {
            const value = await window.electronAPI.storeSecureGet(key, def)
            const final = (value === undefined || value === null) ? def : value
            storeCache.set(key, final)
            return final
        }
        // Fallback
        if (window.electronAPI?.storeGet) {
            const value = await window.electronAPI.storeGet(key, def)
            const final = (value === undefined || value === null) ? def : value
            storeCache.set(key, final)
            return final
        }
        return def
    },

    secureDelete(key) {
        storeCache.delete(key)
        if (window.electronAPI?.storeSecureDelete) {
            return window.electronAPI.storeSecureDelete(key)
        }
        if (window.electronAPI?.storeDelete) {
            return window.electronAPI.storeDelete(key)
        }
        return undefined
    }
}

// ==============================
// SHIM ДЛЯ IPC
// Имитируем старый ipcRenderer / invokeIpc,
// чтобы модули, которые их ждут, продолжили работать
// ==============================
const ipcRenderer = {
    send(channel, ...args) {
        if (window.electronAPI?.send) {
            return window.electronAPI.send(channel, ...args)
        }

        if (channel === 'set-app-zoom' && window.electronAPI?.setAppZoom) {
            return window.electronAPI.setAppZoom(args[0])
        }

        if (window.electronAPI?.ipcSend) {
            return window.electronAPI.ipcSend(channel, ...args)
        }
    },

    invoke(channel, ...args) {
        if (window.electronAPI?.invoke) {
            return window.electronAPI.invoke(channel, ...args)
        }

        if (window.electronAPI?.ipcInvoke) {
            return window.electronAPI.ipcInvoke(channel, ...args)
        }

        return Promise.resolve(null)
    },

    on(channel, listener) {
        if (window.electronAPI?.on) {
            return window.electronAPI.on(channel, listener)
        }

        if (window.electronAPI?.ipcOn) {
            return window.electronAPI.ipcOn(channel, listener)
        }
    },

    once(channel, listener) {
        if (window.electronAPI?.once) {
            return window.electronAPI.once(channel, listener)
        }
    },

    removeListener(channel, listener) {
        if (window.electronAPI?.removeListener) {
            return window.electronAPI.removeListener(channel, listener)
        }
    }
}

function invokeIpc(channel, ...args) {
    if (window.electronAPI?.invoke) {
        return window.electronAPI.invoke(channel, ...args)
    }

    if (window.electronAPI?.ipcInvoke) {
        return window.electronAPI.ipcInvoke(channel, ...args)
    }

    if (channel === 'app:getVersion' && window.electronAPI?.getAppVersion) {
        return window.electronAPI.getAppVersion()
    }

    if (channel === 'app:checkForUpdates' && window.electronAPI?.checkForUpdates) {
        return window.electronAPI.checkForUpdates()
    }

    return Promise.resolve(null)
}

const STARTUP_STAGES_FALLBACK = {
    boot:     { label: 'Initializing',         hint: 'Starting core services...' },
    store:    { label: 'Loading data',         hint: 'Reading settings and local state...' },
    i18n:     { label: 'Localization',         hint: 'Applying interface language...' },
    ui:       { label: 'Preparing UI',         hint: 'Building interface and components...' },
    bindings: { label: 'Connecting modules',   hint: 'Binding handlers and system functions...' },
    data:     { label: 'Loading workspace',    hint: 'Connecting messengers, tabs and folders...' },
    security: { label: 'Security check',       hint: 'Verifying security settings...' },
    done:     { label: 'Ready',                hint: 'Workspace is ready to use.' },
}

function getStartupStage(key) {
    const fallback = STARTUP_STAGES_FALLBACK[key] || { label: key, hint: '' }
    return {
        label: tGet(`startup.${key}.label`) || fallback.label,
        hint:  tGet(`startup.${key}.hint`)  || fallback.hint,
    }
}

function getStartupUi() {
    return {
        splash: document.getElementById('startupSplash'),
        appRoot: document.getElementById('appRoot'),
        progressFill: document.getElementById('startupProgressFill'),
        progressText: document.getElementById('startupProgressText'),
        stageText: document.getElementById('startupStageText'),
        hintText: document.getElementById('startupHintText')
    }
}

function setStartupStage(stageKey) {
    const { stageText, hintText } = getStartupUi()
    const stage = getStartupStage(stageKey)
    // Do not queue stale labels when two short phases finish in the same frame.
    if (stageText) stageText.textContent = stage.label
    if (hintText) hintText.textContent = stage.hint
}

let startupPercent = 0
function setStartupProgress(value) {
    const { progressFill, progressText } = getStartupUi()
    if (Number.isFinite(value)) startupPercent = Math.max(startupPercent, Math.min(100, Math.round(value)))
    const safeValue = startupPercent

    if (progressFill) {
        progressFill.style.width = `${safeValue}%`
        progressFill.parentElement.setAttribute('aria-valuenow', String(safeValue))
    }

    if (progressText) {
        progressText.textContent = `${safeValue}%`
    }
}

function showAppRoot() {
    const { appRoot } = getStartupUi()
    if (!appRoot) return

    appRoot.classList.remove('app-root-hidden')
    appRoot.classList.add('app-root-ready')
}

function hideStartupSplash() {
    const { splash } = getStartupUi()
    if (!splash) return
    stopSplashFacts()

    splash.classList.add('hidden')
}

function finishStartup({ locked = false } = {}) {
    showAppRoot()

    if (locked) {
        document.body.classList.add('startup-locked')
    } else {
        document.body.classList.remove('startup-locked')
    }

    requestAnimationFrame(() => {
        requestAnimationFrame(() => {
            hideStartupSplash()
        })
    })
}

function animateProgress(from, to, duration = 320) {
    const start = performance.now()
    const safeFrom = Math.max(0, Math.min(100, from))
    const safeTo = Math.max(0, Math.min(100, to))

    return new Promise((resolve) => {
        function frame(now) {
            const progress = Math.min(1, (now - start) / duration)
            const eased = 1 - Math.pow(1 - progress, 3)
            const value = safeFrom + (safeTo - safeFrom) * eased

            setStartupProgress(value)

            if (progress < 1) {
                requestAnimationFrame(frame)
                return
            }

            setStartupProgress(safeTo)
            resolve()
        }

        requestAnimationFrame(frame)
    })
}

// The per-stage minimum used to add ~2.5 s of pure waiting to EVERY launch; the stages now pass as fast as the real work does.
const MAX_STAGE_PAUSE_MS = 80
async function fakeProgressTo(target, { minStepTime: requestedStepTime = 180 } = {}) {
    const minStepTime = Math.min(requestedStepTime, MAX_STAGE_PAUSE_MS)
    const current = startupPercent
    const finalTarget = Math.max(current, Math.min(100, target))

    if (current >= finalTarget) {
        setStartupProgress(finalTarget)
        return
    }

    await Promise.all([
        animateProgress(current, finalTarget, Math.max(minStepTime, (finalTarget - current) * 4)),
        new Promise((resolve) => setTimeout(resolve, minStepTime))
    ])
}

async function advanceStartup(stageKey, percent, options = {}) {
    setStartupStage(stageKey)
    await fakeProgressTo(percent, options)
}

async function bootstrap() {
    // The language comes first: the splash (stages, hints, facts) must already speak it.
    await initI18n()
    document.getElementById('startupSubtitle').textContent = tGet('startup.subtitle')
    startSplashFacts({ tGet })
    setStartupStage('boot')
    setStartupProgress(2)
    await advanceStartup('boot', 10, { minStepTime: 220 })
    await store.hydrate([
        ['menuCollapsed', false],
        ['appZoomLevel', 0],
        ['tabZoomLevel', 1],
        ['settings', {}],
        ['security', {}],
        ['pinEnabled', false],
        ['pinHash', ''],
        ['lockOnStartup', false],
        ['messengers', []],
        ['folders', []],
        ['dividers', []],
        ['sidebarOrder', []],
        ['mutedMessengers', {}],
        ['orgAssignedFolders', {}],
        ['rightbarLayout', null],
        ['foldersStyle', 'modern'],
        ['folderColors', {}],
        ['globalMuteAll', false],
        ['extensionsState', {}],
        // BUGFIX ("состояние сплита/пресеты не восстанавливаются после
        // перезапуска"): store.get() in this renderer shim is a pure
        // cache-only read (see `get(key, def)` above — never fetches, only
        // returns whatever hydrate() already populated). These keys were
        // added to split.js/renderer.js after this hydrate() list was
        // written and never added here, so every startup-time
        // store.get('split.saved', ...) etc. silently returned the default
        // (empty) no matter what was actually saved on disk.
        ['split.saved', null],
        ['splitPresets', []],
        ['filesInWindows', {}],
        // 3.7.1: hibernation, personal work hours, morning summary (renderer/hibernation.js, work-hours.js, morning-summary.js)
        ['hibernate', {}],
        ['workHours', {}],
        ['morningSummary', {}],
        ['notifOpenIn', {}],
        // 3.8.3 BUGFIX: «Все мессенджеры» (on/off, own folders) was read with the cache-only store.get() but never
        // hydrated — the mode turned itself on again after every restart and folders vanished
        ['allInbox', {}],
        // 3.9.1 BUGFIX: the per-tab microphone and camera switches (3.9.0) were never hydrated: after a restart the menu said «on»
        // again and the next click overwrote all the others
        ['mediaPermissions', {}],
        // 3.7.2 BUGFIX: these were read with the cache-only store.get() but never hydrated. 'todos' came back empty
        // on every start, and the task panel then saved that empty list over the real one (tasks lost on restart since
        // 2.5); 'tabOrder' never restored the tab order; 'globalProxy' went to the cloud empty.
        ['todos', null],
        ['tabOrder', []],
        ['globalProxy', {}],
        ['dndUntil', 0],
        ['dndLastHours', 1],
        ['quickReplies', []],
        ['pmVault', null],
        ['splitLeftPctPref', 50],
        ['gridRowPctPref', 50],
        ['gridSidePctPref', 50],
        ['gridColAPref', 33.34],
        ['customTreePref', null],
        ['gridColBPref', 66.67],
        // BUGFIX ("выбранный мессенджер не восстанавливался"): last-active
        // tab id, written by switchTab() on every tab switch.
        ['activeTabId', null],
        // BUGFIX ("ВПН стартует включённым для всех мессенджеров"): this
        // synchronous store.get() shim only ever returns whatever hydrate()
        // populated (see get(key, def) above) — never fetches on demand.
        // vpnAppModes was read synchronously in createMessengerItem() below
        // without ever being hydrated, so it always fell back to {} on every
        // startup, which (per "unset === enabled" default in main/ipc/vpn.js)
        // made every messenger's VPN badge show "protected" regardless of
        // what the user had actually toggled off before restart.
        ['vpnAppModes', {}],
        // Cloud non-secret fields
        ['cloud.user', null],
        ['cloud.lastSyncAt', null],
        ['cloud.lastSyncError', null],
        ['onboardingAuthSeen', false],
        ['milestones', {}],
        ['firstStepsActive', false],
        ['firstStepsCollapsed', false],
        ['hintsSeen', {}],
        ['localProTrialExpiresAt', null],
        // BUGFIX (2026-09-10, "в настройке ИИ-ассистент — всегда подсвечен
        // типа выбран 'Свой ключ'" — live user report): same disease as
        // every other entry's comment above — renderer/assistant-settings-bind.js
        // getConfig() reads this synchronously via store.get('assistant', {}),
        // which only ever returns whatever hydrate() populated. Never having
        // been added here meant it silently fell back to {} on every launch
        // (mode undefined → 'byok') no matter which mode (BYOK/Local/
        // Centrio AI) was actually saved from a previous session.
        ['assistant', {}]
        // NOTE: cloud.accessToken and cloud.refreshToken are hydrated below
        //       via secure (encrypted) channel to avoid plain-text disk exposure
    ])

    // Hydrate auth tokens via encrypted channel (safeStorage)
    // Migration-safe: decryptValue() returns plain value if not yet encrypted
    const _bootAccess = await store.secureGetAsync('cloud.accessToken', null)
    const _bootRefresh = await store.secureGetAsync('cloud.refreshToken', null)
    // A signed-in account whose saved sign-in cannot be read any more (e.g. the OS secure storage lost it) looks like "the app
    // forgot me": remember it so the sync status can say so instead of leaving a silent empty app.
    if (store.get('cloud.user', null) && !_bootAccess && !_bootRefresh) window.__centrioAuthLost = true

    await advanceStartup('store', 24, { minStepTime: 240 })

    // The top tabs bar is off by default for a brand-new install (no account, no messengers, onboarding not done);
    // anyone who already uses Centrio keeps what they have, and the switch in settings still turns it on.
    {
        const savedSettings = store.get('settings', {}) || {}
        const brandNew = !store.get('onboardingAuthSeen', false) && !store.get('cloud.user', null) && (store.get('messengers', []) || []).length === 0
        if (savedSettings.showTabs === undefined && brandNew) store.set('settings', { ...savedSettings, showTabs: false })
    }

    // Помечаем платформу на <body> для CSS-адаптаций
    if (window.electronAPI?.platform) {
        document.body.classList.add(`platform-${window.electronAPI.platform}`)
    }

    await initI18n()
    const _bootLanguage = getCurrentLanguage() // Сохраняем язык до loadData/cloud-sync
    document.getElementById('startupSubtitle').textContent = tGet('startup.subtitle')
    await advanceStartup('i18n', 34, { minStepTime: 220 })
    // ==============================
    // НАЧАЛЬНОЕ СОСТОЯНИЕ
    // ==============================
    state.modalFiltered = [...popularMessengers]
    state.menuCollapsed = await store.getAsync('menuCollapsed', false)
    state.sidebarBarExpanded = await store.getAsync('sidebarBarExpanded', false)
    state.appZoomLevel = await store.getAsync('appZoomLevel', 0)
    state.tabZoomLevel = await store.getAsync('tabZoomLevel', 1)

    // ==============================
    // СОЗДАНИЕ СЛУЖЕБНЫХ DOM-ЭЛЕМЕНТОВ
    // ==============================
    const folderPanel = document.createElement('div')
    folderPanel.id = 'folderPanel'
    folderPanel.className = 'folder-panel'
    folderPanel.innerHTML = `
        <div class="folder-panel-label">
            <button class="folder-panel-close" id="folderPanelClose">
                <svg width="12" height="12" viewBox="0 0 24 24" fill="none">
                    <path d="M15 18l-6-6 6-6" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"/>
                </svg>
            </button>
            <span class="folder-panel-name" id="folderPanelName"></span>
        </div>
        <div class="folder-panel-content" id="folderPanelContent"></div>
    `
    document.body.appendChild(folderPanel)

    const tooltip = document.createElement('div')
    tooltip.className = 'sidebar-tooltip'
    tooltip.id = 'sidebarTooltip'
    document.body.appendChild(tooltip)

    const pinInputNew = document.createElement('input')
    pinInputNew.type = 'tel'
    pinInputNew.maxLength = 4
    pinInputNew.autocomplete = 'off'
    pinInputNew.style.cssText = 'position:fixed;top:-999px;left:-999px;width:1px;height:1px;opacity:0;pointer-events:none;'
    pinInputNew.id = '_pinInputNew'
    document.body.appendChild(pinInputNew)

    const pinInputConfirm = document.createElement('input')
    pinInputConfirm.type = 'tel'
    pinInputConfirm.maxLength = 4
    pinInputConfirm.autocomplete = 'off'
    pinInputConfirm.style.cssText = 'position:fixed;top:-999px;left:-999px;width:1px;height:1px;opacity:0;pointer-events:none;'
    pinInputConfirm.id = '_pinInputConfirm'
    document.body.appendChild(pinInputConfirm)

    const pinDisableInput = document.createElement('input')
    pinDisableInput.type = 'tel'
    pinDisableInput.maxLength = 4
    pinDisableInput.autocomplete = 'off'
    pinDisableInput.style.cssText = 'position:fixed;top:-999px;left:-999px;width:1px;height:1px;opacity:0;'
    pinDisableInput.id = '_pinDisableInput'
    document.body.appendChild(pinDisableInput)

    // ==============================
    // ОСНОВНЫЕ DOM-ССЫЛКИ
    // ==============================
    const messengerList = document.getElementById('messengerList')
    const tabsBar = document.getElementById('tabsBar')
    const tabsContent  = document.getElementById('tabsContent')
    const contentArea  = document.getElementById('contentArea')
    const welcomeScreen = document.getElementById('welcomeScreen')
    const addModal = document.getElementById('addModal')
    const messengerGrid = document.getElementById('messengerGrid')
    const contextMenu = document.getElementById('contextMenu')
    const folderContextMenu = document.getElementById('folderContextMenu')
    const folderPickMenu = document.getElementById('folderPickMenu')
    const editModal = document.getElementById('editModal')
    const findBar = document.getElementById('findBar')
    const findInput = document.getElementById('findInput')
    const findCount = document.getElementById('findCount')
    const findAllBtn = document.getElementById('findAllBtn')
    const findAllResults = document.getElementById('findAllResults')
    const quickSearch = document.getElementById('quickSearch')
    const quickSearchInput = document.getElementById('quickSearchInput')
    const quickSearchResults = document.getElementById('quickSearchResults')
    const webviewContextMenu = document.getElementById('webviewContextMenu')
    const sidebarContextMenu = document.getElementById('sidebarContextMenu')
    const dividerContextMenu = document.getElementById('dividerContextMenu')
    const menuToggleBtn = document.getElementById('menuToggleBtn')
    const titlebarMenu = document.getElementById('titlebarMenu')
    const menuToggleIcon = document.getElementById('menuToggleIcon')
    const activityBar = document.querySelector('.activity-bar')
    const sidebarCollapseBtn = document.getElementById('sidebarCollapseBtn')


     await advanceStartup('ui', 46, { minStepTime: 260 })
    // ==============================
    // CLOUD API
    // ==============================
    const cloudStore = createCloudStore(store)
    let signupVpnDisplay = null
    let refreshOnboardingTrial
    function getSignupVpnTrial() {
        const user = cloudStore.getUser()
        if (!cloudStore.isLoggedIn() || !user?.id) return null
        if (signupVpnDisplay?.accountId === user.id) return signupVpnDisplay.trial
        return user.signupVpnTrial ?? null
    }

    function updateSignupVpnDisplay(trial, accountId) {
        if (!cloudStore.isLoggedIn() || cloudStore.getUser()?.id !== accountId) return
        const previous = getSignupVpnTrial()
        if (previous?.status === 'active' && trial?.status === 'pending') return
        if (signupVpnDisplay?.accountId === accountId &&
            previous?.status === trial?.status && previous?.expiresAt === trial?.expiresAt) return
        signupVpnDisplay = { accountId, trial }
        cloudUiApi.updateSignupVpnTrial()
        refreshOnboardingTrial?.()
    }

    const defaultVpnForAccount = url => defaultVpnFor(url, cloudStore.isLoggedIn() ? cloudStore.getUser()?.proUltra : null, getSignupVpnTrial())
    const managedVpnAutostart = window.electronAPI?.managedVpnAutostart === true
    const bootSignupVpnOwner = cloudStore.isLoggedIn() ? cloudStore.getUser()?.id : null

    let updateSignupVpnAccount
    let signupVpnReadyOwner = null
    let signupVpnBootPreferences = Promise.resolve()
    let signupVpnBootAllowed = Boolean(bootSignupVpnOwner)

    function signupVpnProfileReady(profile = cloudStore.getUser()) {
        signupVpnReadyOwner = cloudStore.isLoggedIn() ? cloudStore.getUser()?.id || null : null
        return updateSignupVpnAccount?.(profile?.id === signupVpnReadyOwner ? profile : null)
    }
    const cloudApi = createCloudApi({
        store,
        cloudStore,
        invokeIpc,
        getSyncPayload: () => {
            // FEATURE (2026-09-10, TEAM owner-control epic — assigned
            // messengers): org-assigned slots live in state.activeMessengers
            // (orgAssigned: true, see renderer/org-team.js) purely so they
            // render in the sidebar/tabs alongside personal ones — they must
            // NEVER be pushed through this sync payload. POST /api/sync
            // deleteMany+recreates the user's OWN Messenger rows from
            // whatever's sent here; letting an org-assigned entry leak in
            // would turn it into a personal messenger (surviving
            // unassignment, counting against FREE_MESSENGER_LIMIT) the next
            // time any of the user's devices syncs.
            const messengers = state.activeMessengers.filter((m) => !m.orgAssigned).map((m, idx) => ({
                id: m.id,
                name: m.name,
                url: m.url,
                icon: m.icon,
                color: m.color,
                isMuted: state.mutedMessengers[m.id] || false,
                notifSound: m.notifSound || '__default__',
                folderId: m.folderId || null,
                workspaceId: m.workspaceId || null,
                position: idx,
                zoomLevel: typeof m.zoomLevel === 'number' ? m.zoomLevel : 1
            }))

            const folders = state.folders.filter((f) => !f.orgManaged).map((f, idx) => ({
                id: f.id,
                name: f.name,
                icon: f.icon,
                workspaceId: f.workspaceId || null,
                position: idx
            }))

            // Рабочие пространства (плагин, 2026-09-14) — контейнеры ДЛЯ
            // ПАПОК (folder.workspaceId выше), а не для мессенджеров
            // напрямую. См. renderer/workspaces-ui.js.
            const workspaces = state.workspaces.filter((w) => !w.orgManaged).map((w, idx) => ({
                id: w.id,
                name: w.name,
                color: w.color || null,
                position: idx
            }))

            const settings = store.get('settings', {}) || {}

            return {
                messengers,
                folders,
                workspaces,
                settings: {
                    theme: settings.theme || 'embedded',
                    accentColor: settings.accentColor || '#7b68ee',
                    density: settings.density || 'normal',
                    language: settings.language || 'ru',
                    sidebarPosition: settings.sidebarPosition || 'left',
                    showTabs: settings.showTabs !== false,
                    notifications: settings.notifications !== false,
                    notifSound: settings.notifSound !== false,
                    foldersEnabled: settings.foldersEnabled !== false,
                    globalMuteAll: state.globalMuteAll || false,
                    extra: {
                        // Блокировка: читаем из 'security' (именно там сохраняет lock.js)
                        pinEnabled:    store.get('security', {}).enabled  || false,
                        pinHash:       store.get('security', {}).hash     || '',
                        lockOnHide:    store.get('security', {}).lockOnHide || false,
                        lockOnStartup: store.get('lockOnStartup', false),
                        tabZoomLevel:  settings.tabZoomLevel || 1,
                        activeTabId:   state.activeTabId || null,
                        // Прокси синхронизируем без пароля — пароль хранится отдельно через
                        // store.secureSet('globalProxy.password', ...) и никогда не попадает в облако
                        globalProxy:     (() => {
                            const { password, ...rest } = store.get('globalProxy', {}) || {}
                            return rest
                        })(),
                        sidebarOrder:    store.get('sidebarOrder', []),
                        menuCollapsed:   store.get('menuCollapsed', false),
                        appZoomLevel:    store.get('appZoomLevel', 0),
                        activeWorkspaceId: store.get('activeWorkspaceId', null),
                        vpnAppModes:     store.get('vpnAppModes', {}) || {},
                        // extensionsState включает состояние всех расширений, в т.ч. нативного 'split'
                        extensionsState: store.get('extensionsState', {}) || {},
                        // Позиция разделителя сплит-экрана и сохранённые пресеты — чтобы
                        // пользователь получал привычную раскладку сразу на любой машине,
                        // а не подгонял её заново при каждом входе (см. renderer/split.js).
                        splitLeftPctPref: store.get('splitLeftPctPref', 50),
                        splitPresets:     store.get('splitPresets', []) || [],
                        quickReplies:     store.get('quickReplies', []) || [],
                        // Personal tasks (PRO): synced so the phone sees and edits them; the cloud merges task by task.
                        ...((typeof hasEffectivePro === 'function' && hasEffectivePro() && store.get('todos', null)) ? { todos: store.get('todos', null) } : {}),
                        // Only the ENCRYPTED vault (useless without the master password); the key is left out entirely
                        // when not syncing, because a null would wipe the cloud copy.
                        ...((typeof hasEffectivePro === 'function' && hasEffectivePro() && !pmSync.blocked && store.get('pmVault', null)) ? { pmVault: store.get('pmVault', null) } : {}),
                        rightbarLayout:   store.get('rightbarLayout', null),
                        // Folder of each team-assigned messenger and the sidebar
                        // dividers must follow the account to every computer too.
                        orgAssignedFolders: store.get('orgAssignedFolders', {}) || {},
                        foldersStyle:     store.get('foldersStyle', 'modern') || 'modern',
                        folderColors:     store.get('folderColors', {}) || {},
                        dividers:         state.dividers || []
                    }
                }
            }
        },
        onAuthUpdated: () => {
            if (signupVpnDisplay?.accountId !== cloudStore.getUser()?.id) signupVpnDisplay = null
            updateCloudBtn()
            if (!cloudStore.isLoggedIn()) {
                signupVpnBootAllowed = false
                void signupVpnProfileReady(null)
            } else if (signupVpnReadyOwner && signupVpnReadyOwner !== cloudStore.getUser()?.id) {
                signupVpnBootAllowed = false
                signupVpnReadyOwner = null
                void updateSignupVpnAccount?.(null)
            }
        }
    })

    const { cloudSyncPush, cloudSyncPull, authorizedInvoke } = cloudApi

    // Подключаем отложенный автопуш (см. notifySyncedStoreWrite выше) —
    // до этой точки cloudSyncPush ещё не существовал.
    scheduleAutoCloudSync = () => {
        if (!cloudStore.isLoggedIn()) return
        cloudSyncPush().catch(err => console.error('[store] auto cloudSyncPush failed:', err))
    }

    // BUGFIX ("выключаю звук уведомлений — включается обратно после
    // перезапуска"): notifySyncedStoreWrite() debounce'ит автопуш на 1500мс,
    // чтобы не слать запрос на каждую отдельную запись. Если пользователь
    // меняет настройку и закрывает приложение до истечения этих 1500мс,
    // scheduleAutoCloudSync() ни разу не вызывается — pendingSyncPush в
    // main-процессе (main/ipc/api.js) остаётся пустым, и уже существующий
    // before-quit waitForPendingSyncPush() ждать нечего. Локальный диск
    // получает верное значение, но облако — нет, и следующий cloudSyncPull()
    // при старте тихо перезаписывает локальное значение старым облачным —
    // это применимо к ЛЮБОЙ настройке из SYNCED_STORE_KEYS, не только к звуку.
    // main шлёт 'app-quitting' перед quit; сбрасываем таймер и пушим сразу,
    // не дожидаясь дебаунса.
    ipcRenderer.on('app-quitting', () => {
        clearTimeout(autoCloudSyncTimer)
        autoCloudSyncTimer = null

        const ack = () => ipcRenderer.send('app-quitting-flushed')

        if (!cloudStore.isLoggedIn() || suppressAutoCloudSync) {
            ack()
            return
        }

        cloudSyncPush()
            .catch(err => console.error('[store] quit-time cloudSyncPush failed:', err))
            .finally(ack)
    })

    // После входа на новом устройстве: тянем облако → применяем → перезагружаем
    // Если облако пустое — пушим локальные данные
    // Filled once the team poller exists (it is created further down). Called
    // right after sign-in so assigned messengers, shared VPN, forced theme and
    // tasks appear immediately instead of at the next scheduled poll.
    let orgTeamTickRef = null

    async function cloudSyncAfterLogin() {
        const signedInOwner = cloudStore.getUser()?.id
        let willReload = false
        try {
            // Обновляем данные пользователя с сервера (план, аватар и т.д.)
            await cloudApi.refreshUser()
            // This account's saved profile comes back here, and another account's profile is put aside.
            // When that happens the app restarts, so nothing below may touch the store or the cloud.
            const profile = await invokeIpc('profile:signed-in')
            if (profile?.restarting) {
                willReload = true
                return
            }
            milestonesRef?.start()
            orgTeamTickRef?.()
            if (typeof updateCloudBtn === 'function') updateCloudBtn()
            updateAddButtonState()
            updateTrialStatusBar()
            // Covers the no-reload branch below (empty cloud → local push);
            // the has-data branch reloads the whole page, which re-derives
            // locks itself via loadData().
            reapplyMessengerLocks()
            reapplyExtensionLocks()
            reapplySettingsLocks()
            reapplyFolderLocks()

            reapplySoundLocks()

            // a tab this computer already has keeps its id: the sign-in of the messenger lives in the session named after it
            const cloudData = keepLocalIds(await cloudSyncPull(), store.get('messengers', []))
            // The cloud copy may be the old one restored after the servers were rebuilt: keep this computer's data then.
            const cloudRolledBack = cloudCopyIsRolledBack(cloudData, store.get('messengers', []))
            if (cloudRolledBack) console.warn('[cloud] The cloud copy is older than the rebuild — keeping local data and sending it up')
            const hasData = !cloudRolledBack && ((cloudData?.messengers?.length > 0) || (cloudData?.folders?.length > 0))
            if (hasData) {
                // Safety copy of what this computer had, in case the cloud copy turns out to be the wrong one.
                try { store.set('backup.beforeCloudApply', { at: new Date().toISOString(), messengers: store.get('messengers', []), folders: store.get('folders', []), workspaces: store.get('workspaces', []) }) } catch {}
                // Пишем данные, только что стянутые ИЗ облака — не планировать
                // автопуш этих же данных обратно (страница всё равно перезагрузится).
                suppressAutoCloudSync = true
                // Используем setAsync чтобы гарантировать запись в store до перезагрузки
                await store.setAsync('messengers', cloudData.messengers.map(m => ({
                    id: m.id,
                    name: m.name,
                    url: m.url,
                    icon: m.icon || null,
                    color: m.color || null,
                    folderId: m.folderId || null,
                    workspaceId: m.workspaceId || null,
                    notifSound: m.notifSound || '__default__',
                    zoomLevel: typeof m.zoomLevel === 'number' ? m.zoomLevel : 1
                })))
                await store.setAsync('folders', cloudData.folders || [])
                await store.setAsync('workspaces', cloudData.workspaces || [])
                if (cloudData.settings) {
                    const { extra, ...baseSettings } = cloudData.settings
                    const cur = store.get('settings', {}) || {}
                    // Language is device-local — never let cloud overwrite it
                    const merged = { ...cur, ...baseSettings }
                    if (cur.language) merged.language = cur.language
                    await store.setAsync('settings', merged)
                    if (extra) {
                        // Восстанавливаем блокировку в 'security' (именно там читает lock.js)
                        if (extra.pinEnabled !== undefined || extra.pinHash !== undefined) {
                            const sec = store.get('security', {})
                            await store.setAsync('security', {
                                ...sec,
                                enabled:    extra.pinEnabled  !== undefined ? extra.pinEnabled  : sec.enabled,
                                hash:       extra.pinHash     !== undefined ? extra.pinHash      : sec.hash,
                                lockOnHide: extra.lockOnHide  !== undefined ? extra.lockOnHide   : sec.lockOnHide
                            })
                        }
                        if (extra.lockOnStartup !== undefined) await store.setAsync('lockOnStartup', extra.lockOnStartup)
                        if (extra.globalProxy !== undefined) {
                            // Пароль прокси никогда не приходит из облака — сохраняем текущий,
                            // объединяя с остальными (безопасными) полями из облака
                            const curProxy = store.get('globalProxy', {}) || {}
                            await store.setAsync('globalProxy', { ...curProxy, ...extra.globalProxy })
                        }
                        if (extra.sidebarOrder !== undefined) await store.setAsync('sidebarOrder', extra.sidebarOrder)
                        if (extra.menuCollapsed !== undefined) await store.setAsync('menuCollapsed', extra.menuCollapsed)
                        if (extra.appZoomLevel !== undefined) await store.setAsync('appZoomLevel', extra.appZoomLevel)
                        if (extra.vpnAppModes !== undefined) await store.setAsync('vpnAppModes', extra.vpnAppModes)
                        if (extra.extensionsState !== undefined) await store.setAsync('extensionsState', extra.extensionsState)
                        if (extra.splitLeftPctPref !== undefined) await store.setAsync('splitLeftPctPref', extra.splitLeftPctPref)
                        if (extra.splitPresets !== undefined) await store.setAsync('splitPresets', extra.splitPresets)
                        if (Array.isArray(extra.quickReplies)) await store.setAsync('quickReplies', extra.quickReplies)
                        if (extra.todos && Array.isArray(extra.todos.lists)) await store.setAsync('todos', extra.todos)
                        if (extra.pmVault) { pmSync.pending = extra.pmVault; if (typeof pmSync.apply === 'function') pmSync.apply(extra.pmVault) }
                        if (extra.rightbarLayout !== undefined) await store.setAsync('rightbarLayout', extra.rightbarLayout)
                        if (extra.orgAssignedFolders && typeof extra.orgAssignedFolders === 'object') await store.setAsync('orgAssignedFolders', extra.orgAssignedFolders)
                        if (Array.isArray(extra.dividers)) await store.setAsync('dividers', extra.dividers)
                        if (typeof extra.foldersStyle === 'string') await store.setAsync('foldersStyle', extra.foldersStyle)
                        if (extra.folderColors && typeof extra.folderColors === 'object') await store.setAsync('folderColors', extra.folderColors)
                        if (extra.activeTabId !== undefined) await store.setAsync('activeTabId', extra.activeTabId)
                        if (extra.activeWorkspaceId !== undefined) await store.setAsync('activeWorkspaceId', extra.activeWorkspaceId)
                    }
                }
                const muted = {}
                cloudData.messengers.forEach(m => { if (m.isMuted) muted[m.id] = true })
                await store.setAsync('mutedMessengers', muted)
                // Перезагружаем приложение чтобы применить все данные
                sessionStorage.setItem('_centrio_post_login_reload', '1')
                willReload = true
                window.location.reload()
            } else {
                // Облако пустое — загружаем локальные данные на сервер
                await cloudSyncPush()
                // Подгружаем уведомления (пользователь залогинен, перезагрузки нет)
                appNotifApi?.fetchNotifications?.()
            }
        } catch {
            await cloudSyncPush()
        } finally {
            if (!willReload && cloudStore.getUser()?.id === signedInOwner) void signupVpnProfileReady()
        }
    }

    // ==============================
    // SOUNDS API
    // ==============================
    const soundsApi = createSoundsApi({
        store,
        ipcRenderer,
        getActiveMessengers: () => state.activeMessengers
    })

    const { playNotifSound, initSoundPicker, previewMessengerSound } = soundsApi

    // ==============================
    // DOWNLOADS API
    // ==============================
    const downloadsApi = bindDownloads({
        store,
        ipcRenderer,
        invokeIpc,
        tGet
    })

    const { updateDownloadDirUI } = downloadsApi

    // ==============================
    // STATUS BAR API
    // ==============================
    const statusBarApi = createStatusBarApi({
        store,
        state,
        tGet,
        getCurrentLocale
    })

    const { updateStatusBar, updateZoomStatus } = statusBarApi
    updateStatusBar() // сразу показываем время и дату при старте

    // ==============================
    // TOOLTIPS API
    // ==============================
    const tooltipsApi = createTooltipsApi({
        state,
        tooltip
    })

    const { showTooltip, hideTooltip } = tooltipsApi

    // ==============================
    // UNREAD API
    // ==============================
    const unreadApi = createUnreadApi({
        state,
        store,
        tGet,
        ipcRenderer,
        updateStatusBar,
        updateFolderBadge: (...args) => updateFolderBadge(...args),
        pushUnreadSummary: cloudApi.cloudPushUnreadSummary
    })

    const {
        isMessengerMuted,
        resetMessengerNotifyState,
        updateMuteIcon,
        updateContextMuteLabel,
        updateMuteAllBtn,
        updateUnreadCount,
        repaintAllUnreadBadges,
        toggleMuteAll,
        setMuteAll
    } = unreadApi

    // ==============================
    // WEBVIEW NOTIFY API
    // ==============================
    let addMessengerNotifRef = null

    // The phone link: pairing by QR, the encrypted message feed and replies typed on the phone.
    const phoneLinkApi = createPhoneLinkApi({
        state,
        cloudStore,
        cloudApi,
        invokeIpc,
        tGet,
        hasEffectivePro: () => hasEffectivePro(),
        getMessenger: (id) => (state.activeMessengers || []).find(m => m.id === id)
    })
    if (PHONE_LINK_ENABLED) phoneLinkApi.start()

    const webviewNotifyApi = createWebviewNotifyApi({
        state,
        store,
        tGet,
        ipcRenderer,
        invokeIpc,
        playNotifSound,
        isMessengerMuted,
        updateUnreadCount,
        pushFeedItem: (item) => (PHONE_LINK_ENABLED
            ? phoneLinkApi.pushFeedItem(item)
            : cloudApi.cloudPushFeedItem({ messengerId: item.messengerId, messengerName: item.messengerName, title: item.title, body: item.body })),
        addMessengerNotification: (...args) => {
            if (typeof addMessengerNotifRef === 'function') {
                addMessengerNotifRef(...args)
            }
        }
    })

    const { watchWebview } = webviewNotifyApi

    // ==============================
    // СОХРАНЕНИЕ ДАННЫХ
    // ==============================
    function saveData() {
        // See the matching comment in getSyncPayload() above — org-assigned
        // messengers must never be persisted into the personal 'messengers'
        // store key either, or they'd survive unassignment locally too.
        const messengers = state.activeMessengers.filter((m) => !m.orgAssigned).map(m => ({
            name: m.name,
            url: m.url,
            icon: m.icon,
            color: m.color,
            id: m.id,
            folderId: m.folderId || null,
            workspaceId: m.workspaceId || null,
            notifSound: m.notifSound || '__default__',
            zoomLevel: typeof m.zoomLevel === 'number' ? m.zoomLevel : 1
        }))

        // store.set('messengers', ...) returns the underlying storeSet IPC
        // promise (see `store` object above) — returned here so a caller that
        // needs the main process's store to be authoritative BEFORE a
        // dependent side effect (see addMessenger below) can `await
        // saveData()`. Existing call sites that don't await this keep
        // firing-and-forgetting exactly as before, so this is safe to add.
        const messengersSaved = store.set('messengers', messengers)
        store.set('folders', state.folders.filter((f) => !f.orgManaged))
        // Messengers assigned by a TEAM owner are never persisted themselves
        // (re-injected from the server each launch), so remember which folder
        // the user put each one into, or they'd fall out of folders on restart.
        // Entries for slots not injected yet (early saveData) are kept as-is.
        const orgFolders = { ...(store.get('orgAssignedFolders', {}) || {}) }
        state.activeMessengers.forEach((m) => {
            if (!m.orgAssigned || m.managedFolder) return
            if (m.folderId) orgFolders[m.id] = m.folderId
            else delete orgFolders[m.id]
        })
        store.set('orgAssignedFolders', orgFolders)
        store.set('dividers', state.dividers)
        store.set('mutedMessengers', state.mutedMessengers)
        store.set('globalMuteAll', state.globalMuteAll)

        if (cloudStore.isLoggedIn()) cloudSyncPush()

        return messengersSaved
    }

    // ==============================
    // СОЗДАНИЕ ЭЛЕМЕНТА МЕССЕНДЖЕРА
    // ==============================
    function createMessengerItem(messenger) {
        const item = document.createElement('div')
        item.className = 'messenger-item'
        item.id = `sidebar-${messenger.id}`

        const hostname = (() => {
            try {
                return new URL(messenger.url).hostname
            } catch {
                return ''
            }
        })()

        const iconSources = [
            getMessengerIcon(messenger),
            `https://www.google.com/s2/favicons?domain=${hostname}&sz=64`,
            `https://icon.horse/icon/${hostname}`
        ]

        const vpnModes = store.get('vpnAppModes', {}) || {}
        // По умолчанию VPN включён для всех мессенджеров (см. main/ipc/vpn.js: "true = use VPN (default)"),
        // поэтому отсутствие явного false в vpnModes означает "включён", а не "выключен".
        // Дополнительно гасим бейдж, если сам VPN сейчас не подключён (state.vpnActive) — щит не должен
        // говорить "защищено", когда туннель фактически не поднят.
        const hasVpn   = (vpnModes[messenger.id] !== false) && !!state.vpnActive

        item.innerHTML = `
            <div class="messenger-icon-wrap">
                <img class="messenger-icon"
                     src="${iconSources[0]}"
                     alt="${messenger.name}"
                     data-sources='${JSON.stringify(iconSources)}'
                     data-index="0">
                ${hasVpn ? '<span class="vpn-badge" title="VPN включён">🛡</span>' : ''}
            </div>
            <span class="messenger-name">${messenger.name}</span>
        `

        const img = item.querySelector('img')
        img.addEventListener('error', function () {
            const sources = JSON.parse(this.dataset.sources)
            const nextIndex = parseInt(this.dataset.index, 10) + 1

            if (nextIndex < sources.length) {
                this.dataset.index = String(nextIndex)
                this.src = sources[nextIndex]
                return
            }

            this.style.display = 'none'
            const letter = document.createElement('div')
            letter.className = 'messenger-letter'
            letter.textContent = messenger.name[0].toUpperCase()
            this.parentElement.insertBefore(letter, this)
        })

        item.addEventListener('click', () => {
            // SECURITY / BUGFIX (retroactive FREE-limit enforcement): messengers
            // beyond the free plan's first 3 (see reapplyMessengerLocks() below)
            // stay visible in the sidebar but must not actually switch to them —
            // otherwise a lapsed Pro/trial user could keep using messengers added
            // while still Pro forever, just by clicking the icon.
            if (isMessengerLocked(messenger.id)) {
                showUpgradeModal(
                    tGet('pro.messengerLimitTitle'),
                    tGet('pro.messengerLimitDesc').replace('{n}', FREE_MESSENGER_LIMIT)
                )
                return
            }
            switchTab(messenger.id)
        })
        item.addEventListener('contextmenu', (e) => {
            e.preventDefault()
            e.stopPropagation()
            showContextMenu(e, messenger.id)
        })

        if (isMessengerMuted(messenger.id)) updateMuteIcon(messenger.id)

        initDrag(item, messenger.id, 'messenger')
        initDropTarget(item, messenger.id, 'messenger')

        item.addEventListener('mouseenter', () => {
            if (item.closest('.folder-panel-content')) return
            showTooltip(item, messenger.name, state.unreadCounts[messenger.id] || 0)
        })

        item.addEventListener('mouseleave', hideTooltip)
        return item
    }

    // ==============================
    // АНИМАЦИЯ ДОБАВЛЕНИЯ
    // ==============================
    function animateMessengerAdd(element) {
        if (!element) return
        element.classList.add('just-added')
        element.addEventListener('animationend', () => element.classList.remove('just-added'), { once: true })
    }

    // ==============================
    // ДОБАВЛЕНИЕ В SIDEBAR
    // ==============================
    function addToSidebar(messenger) {
        const item = createMessengerItem(messenger)
        const zone = messengerList.querySelector('.sidebar-root-drop-zone')
        if (zone) messengerList.insertBefore(item, zone)
        else messengerList.appendChild(item)
        animateMessengerAdd(item)
    }

    // FEATURE (2026-09-11, "поставить его в самый верх ... с нашим логотипом"
    // — live user request): same as addToSidebar() but inserts as the very
    // first item instead of appending, used only for the chat-widget
    // messenger so it always leads the list.
    function addToSidebarPinned(messenger) {
        const item = createMessengerItem(messenger)
        messengerList.insertBefore(item, messengerList.firstChild)
        animateMessengerAdd(item)
    }

    // ==============================
    // FOLDERS UI API
    // ==============================
    let foldersModernRef = null
    const foldersUiApi = createFoldersUiApi({
        state,
        store,
        folderPanel,
        messengerList,
        renderMessengerItem: createMessengerItem,
        addToSidebar,
        saveData,
        onFolderChanged: (folderId) => foldersModernRef?.refreshFolder(folderId),
        afterPanelRender: (folderId) => foldersModernRef?.decoratePanel(folderId),
        forceWidePanel: () => !!foldersModernRef?.isModern()
    })

    const {
        updateFolderBadge,
        renderFolderPanel,
        closeFolderPanel,
        toggleFolderPanel,
        addToFolder,
        removeFolder,
        applyFoldersEnabled
    } = foldersUiApi

    // ==============================
    // WORKSPACES UI API (плагин, 2026-09-14 — второй пересмотр, см.
    // renderer/workspaces-ui.js для полного объяснения архитектуры)
    // ==============================
    const activityTop = document.querySelector('.activity-top')

    const workspacesUiApi = createWorkspacesUiApi({
        state, store, tGet, saveData, activityTop, folderIcons,
        showTooltip, hideTooltip,
        openEditModal: () => openEditModal()
    })
    workspacesUiApi.ensureSwitcher()

    // ==============================
    // LOCK API
    // ==============================
    const lockApi = createLockApi({
        state,
        store,
        tGet,
        ipcRenderer,
        hashPassword,
        pinInputNew,
        pinInputConfirm,
        pinDisableInput
    })

    const {
        isPasswordEnabled,
        updateLockBtn,
        checkLockOnStart,
        updateLockDots,
        showLockScreen,
        tryUnlock,
        updateSetPinDots,
        setActivePinBlock,
        resetPinSetup,
        savePinClick,
        handlePinInput,
        updateDisableDots,
        openPinDisableModal,
        closePinDisableModal,
        tryDisablePin,
        showForgotPinConfirm
    } = lockApi

    // BUGFIX (2026-09-06, аудит безопасности): настройка "Запрашивать PIN
    // при запуске" (lockOnStartup, renderer/settings-bind.js) годами
    // сохранялась и импортировалась/экспортировалась (see
    // main/ipc/settingsPortability.js), но checkLockOnStart() — функция,
    // явно написанная и экспортированная именно для этого случая — нигде
    // не вызывалась. show-lock-screen (app-hidden/автоблокировка по
    // бездействию) покрывает сворачивание/простой, но НЕ холодный запуск
    // приложения: пользователь, включивший эту настройку, ожидал, что
    // после полного перезапуска Centrio сразу попросит PIN, а фактически
    // сразу показывались вкладки мессенджеров без единого запроса пароля.
    if (store.get('lockOnStartup', false)) checkLockOnStart()

    // ==============================
    // CLOUD UI API
    // ==============================
    const cloudUiApi = createCloudUiApi({
        cloudStore,
        getSignupVpnTrial,
        tGet,
        getUserInitial,
        getLocalStats: () => ({
            messengers: state.activeMessengers.length,
            folders:    state.folders.length,
            lastSyncAt: cloudStore.getLastSyncAt()
        }),
        getCloudStats: async () => {
            const result = await authorizedInvoke('api-get-stats')
            return result?.success ? result.data : null
        },
        applyOrgLogo,
        getAutoRenewStatus: async () => {
            const result = await authorizedInvoke('api-payments-auto-renew-status')
            return result?.success ? result.data : null
        }
    })

    const {
        updateCloudBtn,
        updateAvatarInModal,
        openCloudLogin,
        openCloudProfile,
        renderLocalStats
    } = cloudUiApi

    // Поддержка/тикеты прямо из приложения (Pro) — см. renderer/support-tickets-ui.js
    // hasEffectivePro передан для тихого фонового поллинга бейджа в сайдбаре
    // (2026-09-29) — без него бейдж обновлялся бы только после открытия
    // попапа профиля, что убивало бы смысл "видно сразу, не открывая".
    bindCabinetAccount({ authorizedInvoke, tGet })
    bindSupportTicketsUi({
        authorizedInvoke,
        tGet,
        hasEffectivePro,
        ipcRenderer,
        playNotifSound,
        openUrl: (url) => window.electronAPI?.openExternal?.(url),
        // Same forward-reference pattern as webviewNotifyApi above (line
        // ~961) — bindAppNotifUi() (which owns the real implementation)
        // hasn't run yet at this point in init, so a ref that gets filled
        // in later is forwarded instead of the function itself.
        addMessengerNotification: (...args) => {
            if (typeof addMessengerNotifRef === 'function') {
                addMessengerNotifRef(...args)
            }
        }
    })

    // ==============================
    // ПЕРЕМЕЩЕНИЕ МЕССЕНДЖЕРА В ПАПКУ
    // ==============================
    function moveMessengerToFolder(messengerId, folderId) {
        const messenger = state.activeMessengers.find(m => m.id === messengerId)
        if (!messenger) return
        // Folders built by the team owner are read-only for the employee: nothing
        // moves into them and the messengers inside them stay put.
        if (messenger.managedFolder) return
        if (folderId && state.folders.find((f) => f.id === folderId)?.orgManaged) return

        const oldFolderId = messenger.folderId
        document.getElementById(`sidebar-${messengerId}`)?.remove()
        messenger.folderId = folderId || null

        if (folderId) {
            addToFolder(messenger, folderId)
            updateFolderBadge(folderId)
        } else {
            addToSidebar(messenger)
        }

        if (oldFolderId) updateFolderBadge(oldFolderId)

        if (state.activeFolderPanelId === folderId || state.activeFolderPanelId === oldFolderId) {
            if (state.activeFolderPanelId) renderFolderPanel(state.activeFolderPanelId)
        }

        saveData()
    }

    // ==============================
    // CONTEXT MENUS API
    // ==============================
    const contextMenusApi = createContextMenusApi({
        state,
        contextMenu,
        folderContextMenu,
        folderPickMenu,
        sidebarContextMenu,
        webviewContextMenu,
        dividerContextMenu,
        folderIcons,
        tGet,
        getActiveMessengers: () => state.activeMessengers,
        moveMessengerToFolder,
        updateContextMuteLabel,
        isWorkspacesEnabled: workspacesUiApi.isEnabled
    })

    const {
        hideAllMenus,
        showContextMenu,
        showFolderContextMenu,
        showDividerContextMenu
    } = contextMenusApi

    foldersModernRef = createFoldersModern({
        state,
        store,
        tGet,
        getLanguage: () => (store.get('settings', {}) || {}).language || 'ru',
        updateMuteIcon,
        saveData,
        pushToCloud: () => { if (cloudStore.isLoggedIn()) cloudSyncPush() },
        closeFolderPanel,
        openFolderMenu: (event, folderId) => {
            state.contextTargetFolderId = folderId
            showFolderContextMenu(event, folderId)
        }
    })

    // ==============================
    // РЕНДЕР ПАПКИ
    // ==============================
    function renderFolder(folder) {
        // Rendering the same folder again must replace it, never add a second copy next to it.
        document.getElementById(`folder-${folder.id}`)?.remove()
        const folderEl = document.createElement('div')
        folderEl.className = 'folder-item'
        folderEl.id = `folder-${folder.id}`

        const iconSvg = folderIcons[folder.icon] || folderIcons.folder
        // BUGFIX (2026-09-16, "У папок куда-то названия делись. Не показаны
        // при расширении сайдбара" — live user report): there was never a
        // visible name element here at all — .folder-header only ever held
        // the icon, with the name reachable only via a hover tooltip
        // (showTooltip below). Messengers already show .messenger-name when
        // #activityBar.sidebar-expanded (see styles.css) — folders get the
        // same treatment now via .folder-name, set through textContent (not
        // interpolated into the innerHTML template) so an untrusted folder
        // name can't inject markup.
        folderEl.innerHTML = `
            <div class="folder-header">
                <div class="folder-icon-wrap">${iconSvg}</div>
                <span class="folder-name"></span>
            </div>
            <div class="folder-children" id="folder-children-${folder.id}"></div>
        `
        folderEl.querySelector('.folder-name').textContent = folder.name
        foldersModernRef?.decorateHeader(folderEl)

        const header = folderEl.querySelector('.folder-header')
        header.addEventListener('click', () => {
            // Expanded sidebar + new look: open the folder in place.
            if (foldersModernRef?.useInline()) foldersModernRef.toggleInline(folder.id)
            else toggleFolderPanel(folder.id)
        })
        header.addEventListener('contextmenu', (e) => {
            e.preventDefault()
            e.stopPropagation()
            // the owner's folder: the menu has the mute and the colour only, and in the strict mode nothing is the employee's
            if (folder.orgManaged && state.orgStrict) return
            state.contextTargetFolderId = folder.id
            showFolderContextMenu(e, folder.id)
        })

        initDrag(folderEl, folder.id, 'folder')
        initDropTarget(folderEl, folder.id, 'folder')

        header.addEventListener('mouseenter', () => {
            const total = state.activeMessengers
                .filter(m => m.folderId === folder.id)
                .reduce((sum, m) => sum + (state.unreadCounts[m.id] || 0), 0)

            showTooltip(header, folder.name, total)
        })

        header.addEventListener('mouseleave', hideTooltip)
        const zone = messengerList.querySelector('.sidebar-root-drop-zone')
        if (zone) messengerList.insertBefore(folderEl, zone)
        else messengerList.appendChild(folderEl)
        foldersModernRef?.refreshFolder(folder.id)
    }

    // ==============================
    // РЕНДЕР РАЗДЕЛИТЕЛЯ (sidebar divider)
    // ==============================
    // Разделитель — чисто визуальная сущность сайдбара без своих данных
    // (в отличие от мессенджера/папки), нужна только для группировки иконок.
    // Хранится в state.dividers / store('dividers') и участвует в общем
    // порядке sidebarOrder наравне с мессенджерами и папками.
    function renderDivider(divider) {
        const dividerEl = document.createElement('div')
        dividerEl.className = 'sidebar-divider'
        dividerEl.id = `divider-${divider.id}`

        dividerEl.addEventListener('contextmenu', (e) => {
            e.preventDefault()
            e.stopPropagation()
            showDividerContextMenu(e, divider.id)
        })

        initDrag(dividerEl, divider.id, 'divider')
        initDropTarget(dividerEl, divider.id, 'divider')

        const zone = messengerList.querySelector('.sidebar-root-drop-zone')
        if (zone) messengerList.insertBefore(dividerEl, zone)
        else messengerList.appendChild(dividerEl)
    }

    function addDivider() {
        const divider = { id: Date.now().toString() }
        state.dividers.push(divider)
        renderDivider(divider)
        store.set('dividers', state.dividers)
        saveOrder()
    }

    function removeDivider(dividerId) {
        if (!dividerId) return
        state.dividers = state.dividers.filter(d => d.id !== dividerId)
        const el = document.getElementById(`divider-${dividerId}`)
        if (el) el.remove()
        store.set('dividers', state.dividers)
        saveOrder()
    }

    function markWebviewReady(webview) {
    if (!webview) return

    if (webview.dataset.domReadyBound === 'true') return
    webview.dataset.domReadyBound = 'true'

    webview.addEventListener('dom-ready', () => {
        webview.dataset.domReady = 'true'

        const pendingZoom = Number(webview.dataset.pendingZoom)
        if (!Number.isNaN(pendingZoom) && pendingZoom > 0) {
            try {
                webview.setZoomFactor(pendingZoom)
            } catch (error) {
                console.error('Failed to apply pending zoom:', error)
            }
            delete webview.dataset.pendingZoom
        }
    })
}

function applyZoomWhenReady(webview, zoomLevel) {
    if (!webview) return

    markWebviewReady(webview)

    // Try immediately — works if webview is already loaded.
    // setZoomFactor throws when webContents isn't ready yet; pendingZoom handles that case.
    try {
        webview.setZoomFactor(zoomLevel)
        webview.dataset.pendingZoom = String(zoomLevel)
        return
    } catch (_) {
        // webview not ready yet — defer to dom-ready via markWebviewReady
    }

    webview.dataset.pendingZoom = String(zoomLevel)
}

    // ==============================
    // ПЕРЕКЛЮЧЕНИЕ ВКЛАДКИ
    // ==============================

    // ── Tab time tracker state ────────────────────────────────────
    let _tkLastService = undefined // the messenger last reported to the usage tracker

// ── Split API (initialised below, after DOM refs are ready) ───
    let splitApi = null
    // ── Messengers in their own window (initialised after the webview API exists) ──
    let detachedApi = null
    // ── Мини-плеер медиа (initialised below, after switchTab/tGet are ready) ──
    let mediaPlayerUiApi = null

// Set once the webview API exists: brings a sleeping tab back (its page is loaded again).
let wakeTabRef = null

// TEAM strict mode (2026-11-08): personal messengers are hidden (never deleted) while the owner keeps
// the employee to the work ones; the main process also keeps team tabs on their own sites.
function applyTeamStrictMode(strict) {
    const changed = state.orgStrict === false && strict === true
    state.orgStrict = strict
    document.body.classList.toggle('team-strict', strict)
    const shown = new Set(visibleMessengers(state.activeMessengers, { strict, teamWorkspaceActive: true }).map(m => m.id))
    state.activeMessengers.forEach(m => {
        const hide = !shown.has(m.id)
        const side = document.getElementById(`sidebar-${m.id}`)
        const tab = document.getElementById(`tab-${m.id}`)
        if (side) side.hidden = hide
        if (tab) tab.hidden = hide
    })
    if (state.activeTabId && !shown.has(state.activeTabId)) {
        const first = state.activeMessengers.find(m => shown.has(m.id))
        if (first) switchTab(first.id)
    }
    const assigned = Object.fromEntries(state.activeMessengers.filter(m => m.orgAssigned).map(m => [m.id, m.url]))
    invokeIpc('team:set-strict', { strict, assigned }).catch(() => {})
    if (changed) showTeamNotice(tGet('teamControl.strictOn'))
}

function switchTab(id) {
    // told first, before any split routing: the «Все мессенджеры» chat window steps aside when the person picks another
    // messenger (renderer/all-inbox/chat-controller.js)
    document.dispatchEvent(new CustomEvent('centrio-switch-request', { detail: { id } }))
    if (state.orgStrict && !String(id).startsWith('org:') && state.activeMessengers.some(m => m.id === id && !m.orgAssigned)) return
    if (state.sleepingTabs.has(id) && typeof wakeTabRef === 'function') wakeTabRef(id)
    // A messenger in its own window: the tab shows a placeholder, and the window itself comes to the front.
    if (state.detachedTabs.has(id)) detachedApi?.focus(id)
    // A split opened from a saved preset is monolithic: a click on one of its messengers only moves the focus to that
    // pane; a click on any other messenger closes the split and opens that messenger in the full window.
    if (state.splitMode && state.splitPresetId) {
        if (splitApi?.isPresetMember?.(id)) { splitApi.focusPresetMember(id); return }
        splitApi?.exitSplitMode?.()
    }
    // In split mode route to the focused pane
    if (state.splitMode) {
        if (splitApi?.routeMessenger(id)) return
        if (state.splitLayout !== '2col') {
            if (state.splitZoneFocus !== 0) {
                splitApi?.switchGridZone(state.splitZoneFocus, id)
                return
            }
            // Zone 0 (primary): don't let it overlap another already-assigned zone
            if (state.splitZoneIds.slice(1).includes(id)) return
        } else if (state.splitFocus === 'right') {
            splitApi?.switchSplitTab(id)
            return
        } else if (id === state.splitTabId) {
            // Left pane: don't let primary overlap secondary
            return
        }
    }

    const previousTabId = state.activeTabId
    state.activeTabId = id
    // Hibernation counts idle time from the moment a tab was last in front (renderer/hibernation.js).
    if (previousTabId && previousTabId !== id) document.dispatchEvent(new CustomEvent('centrio-tab-switched', { detail: { id: previousTabId } }))
    document.dispatchEvent(new CustomEvent('centrio-tab-switched', { detail: { id } }))
    // BUGFIX ("не сохраняется выбранный мессенджер"): state.activeTabId only
    // ever lived in memory — it was read into the cloud-push payload's
    // settings.extra.activeTabId (see getPushPayload above), but nothing
    // wrote it to local persistent storage, and nothing on cloud-pull wrote
    // it back either. loadData() expected to find it at
    // store.get('settings').extra.activeTabId, a path that was never
    // populated locally by anyone — so the restore always silently fell
    // back to the first tab. Persist it directly under its own top-level key
    // (added to main.js's ALLOWED_STORE_ROOTS) instead.
    store.set('activeTabId', id)

    document.querySelectorAll('.messenger-item').forEach(item => item.classList.remove('active'))
    const sidebarItem = document.getElementById(`sidebar-${id}`)
    if (sidebarItem) {
        sidebarItem.classList.add('active')
        const folderChildren = sidebarItem.closest('.folder-children')
        if (folderChildren) folderChildren.closest('.folder-item')?.classList.add('open')
    }

    document.querySelectorAll('.tab').forEach(tabEl => tabEl.classList.remove('active'))
    const tab = document.getElementById(`tab-${id}`)
    if (tab) {
        tab.classList.add('active')
        tab.scrollIntoView({ behavior: 'smooth', block: 'nearest', inline: 'nearest' })
    }

    // BUGFIX ("окно мессенджера выше окна сплита"): onPrimaryChanged() is what
    // sets the correct inline left/top/width/height for the new primary
    // webview in split mode (2col via _applyWebviewInlineStyles, grid layouts
    // via _applyGridZoneWebview). It used to run at the very end of this
    // function, AFTER the webview already got its 'active' class added below
    // — for a webview that had never been positioned as a split pane before
    // (e.g. switching straight to a brand-new tab), that meant it briefly
    // became visible at the *default* full-size CSS geometry (webview {
    // width:100%; height:100% } / inset:0) before the correct split geometry
    // was applied a few lines later. Both happen synchronously so a normal
    // DOM element wouldn't visibly flash, but Electron's <webview> is a
    // separate compositor layer that doesn't reliably pick up a same-tick
    // follow-up resize the way regular elements do (same class of quirk
    // documented at the top of split.js re: z-index/stacking) — the
    // oversized first-paint geometry was sticking. Fix: compute the correct
    // split geometry BEFORE the webview is ever shown (before the 'active'
    // class is added), so there's no wrong size to ever get latched in.
    splitApi?.onPrimaryChanged(id)

    // BUGFIX (2026-09-11, "Онлайн чат не переключается как все вкладки" —
    // live user report): the chat-widget messenger's tab content is a plain
    // <div class="chat-widget-pane"> (see renderer/webview-tabs-bind.js's
    // addWebview() special-case), not a <webview> element — this selector
    // only ever matched real <webview> tags, so switching AWAY from the
    // chat tab never removed ITS 'active' class, leaving it visually
    // covering whatever tab you switched to (both are position:absolute;
    // inset:0 on top of each other).
    document.querySelectorAll('webview, .chat-widget-pane, .detached-pane').forEach(wv => wv.classList.remove('active'))

    const activeWebview = document.getElementById(`webview-${id}`)
    const activeMessenger = state.activeMessengers.find(m => m.id === id)

    // REDESIGN (2026-09-17, titlebar quick-menu — see
    // renderer/titlebar-quickmenu-bind.js): #tqmMute's icon reflects
    // whichever tab is now active, not just the tab that was toggled.
    // BUGFIX: this was first added to renderer/messengers.js's OWN
    // switchTab() — that entire module is never require()'d by renderer.js
    // (confirmed via grep — dead code, presumably a leftover from an earlier
    // refactor), so it silently never ran. THIS function (top-level in
    // renderer.js) is the real one every tab click actually goes through.
    document.getElementById('tqmMute')?.classList.toggle('muted', isMessengerMuted(id))

    // FEATURE (2026-09-17, "Справа от логотипа - делаем вертикальную полоску
    // и пишем после неё - иконка и название вкладки, которая сейчас
    // открыта" — live user request): #titlebarActiveTab mirrors whatever
    // messenger just became active. Same dead-code caveat as above — lives
    // here now, not in renderer/messengers.js.
    // 3.7.2: one shared painter; in a split it shows every pane (renderer/titlebar-tabs.js)
    if (activeMessenger) paintTitlebar(state)

    if (activeMessenger) {
        state.tabZoomLevel = typeof activeMessenger.zoomLevel === 'number'
            ? activeMessenger.zoomLevel
            : (store.get('tabZoomLevel', 1) || 1)
    } else {
        state.tabZoomLevel = store.get('tabZoomLevel', 1) || 1
    }

    if (activeWebview) {
        activeWebview.classList.add('active')
        applyZoomWhenReady(activeWebview, state.tabZoomLevel)
    }


    updateZoomStatus()

    // Адаптивная тема: обновить цвета под новую вкладку
    updateAdaptiveTheme(() => document.getElementById(`webview-${id}`))
}

    // ==============================
    // SEARCH UI API
    // ==============================
    createSpellfixPopup({ invokeIpc, tGet })
    const colorPicker = createColorPicker({ tGet, invokeIpc })
    const quickAnswers = createQuickAnswers({ invokeIpc, tGet, timer: createQuickTimer({ tGet }), getLang: () => getCurrentLanguage() || 'ru', pickColor: () => colorPicker.pick() })
    createTranslatePopup({ invokeIpc, tGet, getLang: () => getCurrentLanguage() || 'ru' })
    const searchUiApi = createSearchUiApi({
        quickAnswers,
        state,
        quickSearch,
        quickSearchInput,
        quickSearchResults,
        findBar,
        findInput,
        findCount,
        findAllBtn,
        findAllResults,
        tGet,
        switchTab,
        isMessengerMuted,
        updateMuteAllBtn: () => updateMuteAllBtn(),
        // 3.7.1: services, saved split screens and app actions in one list
        getSwitcherItems: createSwitcherItems({
            state,
            store,
            tGet,
            switchTab,
            getSplitApi: () => splitApi,
            openSettingsSection: (section) => {
                document.getElementById('settingsBtn')?.click()
                setTimeout(() => document.querySelector(`.settings-nav-item[data-section="${section}"]`)?.click(), 120)
            },
            openAssistant: () => document.getElementById('assistantBtn')?.click()
        })
    })

    const onboardingTourApi = createOnboardingTourApi({ store, tGet })

    const {
        openFindBar,
        closeFindBar,
        openQuickSearch,
        closeQuickSearch
    } = searchUiApi

    // ==============================
    // ПОЛУЧЕНИЕ АКТИВНОГО WEBVIEW
    // ==============================
    function getActiveWebview() {
        const id = getFocusedMessengerId(state)
        return id ? document.getElementById(`webview-${id}`) : null
    }

    // ==============================
    // ИЗМЕНЕНИЕ TAB ZOOM
    // ==============================
// Zoom of the messenger in focus (in a split: the pane in focus). A saved split keeps its own zoom per pane.
function focusedZoomLevel() {
    const id = getFocusedMessengerId(state)
    const presetZoom = splitApi?.getPresetZoom?.(id)
    if (typeof presetZoom === 'number') return presetZoom
    const own = state.activeMessengers.find(m => m.id === id)?.zoomLevel
    return typeof own === 'number' ? own : (store.get('tabZoomLevel', 1) || 1)
}

function syncZoomState() {
    state.tabZoomLevel = focusedZoomLevel()
    updateZoomStatus()
}

function applyTabZoom(level) {
    if (state.splitMode && !getFocusedMessengerId(state)) return
    const nextZoom = Math.max(0.25, Math.min(5, level))
    state.tabZoomLevel = nextZoom

    const focusedId = getFocusedMessengerId(state)
    if (!splitApi?.setPresetZoom?.(focusedId, nextZoom)) {
        store.set('tabZoomLevel', nextZoom)
        const focusedMessenger = state.activeMessengers.find(m => m.id === focusedId)
        if (focusedMessenger) {
            focusedMessenger.zoomLevel = nextZoom
        }
    }

    const webview = focusedId ? document.getElementById(`webview-${focusedId}`) : getActiveWebview()
    if (webview) {
        applyZoomWhenReady(webview, nextZoom)
    }

    saveData()
    updateZoomStatus()
}

    // ==============================
    // УДАЛЕНИЕ МЕССЕНДЖЕРА
    // ==============================
    function removeMessenger(id) {
        const messenger = state.activeMessengers.find(m => m.id === id)
        // FEATURE (2026-09-17, live request — "Он может ещё добавлять, но
        // убрать те, что там по-умолчанию, он не может"): owner-assigned
        // slots (see addOrgAssignedMessenger) can't be removed from the
        // employee side at all — context-menus.js already hides the
        // "Удалить" menu item for these, this is defense-in-depth for any
        // other call site.
        if (messenger?.orgAssigned) return
        const folderId = messenger?.folderId
        if (isChatWidgetMessenger(messenger)) destroyChatWidgetPane(id)
        detachedApi?.onMessengerRemoved(id)

        state.activeMessengers = state.activeMessengers.filter(m => m.id !== id)
        delete state.unreadCounts[id]
        delete state.rawUnreadCounts[id]
        delete state.mutedMessengers[id]
        delete state.messengerNotifyState[id]
        delete state.siteNotificationState[id]
        state.webviewWatchBound.delete(`webview-${id}`)

        document.getElementById(`sidebar-${id}`)?.remove()
        document.getElementById(`tab-${id}`)?.remove()
        document.getElementById(`webview-${id}`)?.remove()

        // Вкладка закрыта — не ждём 'ended' от её preload'а (webview уже
        // удалён из DOM и никогда его не пришлёт), прячем мини-плеер сразу,
        // если это был единственный/текущий играющий источник.
        mediaPlayerUiApi?.onMessengerRemoved(id)

        if (folderId) updateFolderBadge(folderId)

        if (state.activeMessengers.length > 0) {
            switchTab(state.activeMessengers[state.activeMessengers.length - 1].id)
        } else {
            welcomeScreen.style.display = 'flex'
            state.activeTabId = null
        }

        // Notify split API (closes split or shows picker if secondary was removed)
        splitApi?.onMessengerRemoved(id)

        tabsContent.style.pointerEvents = state.activeMessengers.length > 0 ? 'auto' : 'none'
        saveData()
        updateStatusBar()
        updateAddButtonState()
        updateTrialStatusBar()
        // Removing a messenger can free up a slot under FREE_MESSENGER_LIMIT —
        // re-check so an existing locked messenger unlocks immediately.
        reapplyMessengerLocks()
    }

    const preloadPath = window.electronAPI?.getWebviewPreloadPath
    ? await window.electronAPI.getWebviewPreloadPath()
    : ''
    // ==============================
    // МИНИ-ПЛЕЕР МЕДИА (аудио/видео во вкладках)
    // ==============================
    // Создаём до webviewTabsApi — её onMediaState передаётся туда ниже как
    // колбэк для канала 'media-state' у каждого <webview> (см. addWebview в
    // renderer/webview-tabs-bind.js).
    mediaPlayerUiApi = createMediaPlayerUiApi({
        state,
        tGet,
        switchTab,
        mediaPlayerBtn: document.getElementById('mediaPlayerBtn')
    })

    // ==============================
    // WEBVIEW TABS API
    // ==============================
    const webviewTabsApi = createWebviewTabsApi({
        state,
        store,
        tabsBar,
        tabsContent,
        findCount,
        webviewContextMenu,
        showContextMenu,
        preloadPath,
        ipcRenderer,
        invokeIpc,
        tGet,
        openFindBar,
        openSettings: () => { if (typeof openSettingsRef === 'function') openSettingsRef() },
        getActiveWebview,
        applyTabZoom,
        applyAppZoom,
        onMediaState: mediaPlayerUiApi.onMediaState,
        switchTab,
        removeMessenger,
        watchWebview,
        // FEATURE (2026-09-11, chat widget as a real messenger) — passed
        // through so addWebview() can mount renderer/chat-widget-pane.js
        // instead of a <webview> for messenger.native === 'chat-widget'.
        authorizedInvoke,
        hasEffectivePro,
        updateUnreadCount,
        // Same forward-reference pattern as openSettings just above — splitApi
        // is assigned a few lines below this call, so a getter is passed
        // instead of the (still-null) value itself.
        getSplitApi: () => splitApi
    })

    const {
        addTab,
        addWebview,
        refreshVpnHint,
        bindWebviewContextMenuActions,
        destroyChatWidgetPane
    } = webviewTabsApi

    // ==============================
    // SPLIT MODE
    // ==============================
    splitApi = createSplitApi({
        state,
        canApplyPreset: () => requirePro('extensions') && store.get('extensionsState', {})?.split === true,
        tabsContent,
        contentArea,
        store,
        switchTab,
        cloudSyncPush,
        isCloudLoggedIn: () => cloudStore.isLoggedIn(),
        applyPaneZoom: applyZoomWhenReady,
        syncZoomState,
        wakeTab: (id) => wakeTabRef?.(id)
    })

    detachedApi = createDetachedApi({
        state,
        invokeIpc,
        ipcRenderer,
        tGet,
        tabsContent,
        getMessengerById: (id) => state.activeMessengers.find((m) => m.id === id),
        getSplitApi: () => splitApi,
        getAddWebview: () => webviewTabsApi.addWebview,
        getSwitchTab: () => switchTab,
        isChatWidgetMessenger
    })
    detachedApi.bind()

    // Tab manager: put a tab to sleep (unload its page) or wake it up again.
    function markSleeping(id, sleeping) {
        document.getElementById(`sidebar-${id}`)?.classList.toggle('is-sleeping', sleeping)
        document.getElementById(`tab-${id}`)?.classList.toggle('is-sleeping', sleeping)
    }

    function sleepTab(id) {
        const messenger = state.activeMessengers.find((m) => m.id === id)
        if (!messenger || state.sleepingTabs.has(id) || state.activeTabId === id) return false
        if (state.splitMode && (state.splitTabId === id || (state.splitZoneIds || []).includes(id))) return false
        const view = document.getElementById(`webview-${id}`)
        if (!view || view.classList.contains('inbox-chat-host')) return false
        state.webviewWatchBound.delete(`webview-${id}`)
        view.remove()
        state.sleepingTabs.add(id)
        markSleeping(id, true)
        return true
    }

    function wakeTab(id) {
        if (!state.sleepingTabs.delete(id)) return
        markSleeping(id, false)
        const messenger = state.activeMessengers.find((m) => m.id === id)
        if (messenger && !document.getElementById(`webview-${id}`)) webviewTabsApi.addWebview(messenger)
    }
    wakeTabRef = wakeTab

    // Expose focus-tracker for webview-tabs-bind.js
    window.__centrioSplitFocus = (webview) => splitApi.onWebviewFocus(webview)
    window.__centrioPresetZoom = (id) => splitApi.getPresetZoom(id)

    // ==============================
    // ADD MODAL UI API
    // ==============================
    const addModalUiApi = createAddModalUiApi({
        state,
        popularMessengers,
        syntaxAiPromo,
        PAGE_SIZE,
        addModal,
        messengerGrid,
        addMessenger,
        tGet,
        hasEffectivePro,
        getFreeLimit: () => FREE_MESSENGER_LIMIT,
        showUpgrade: () => showUpgradeModal(
            tGet('pro.messengerLimitTitle'),
            tGet('pro.messengerLimitDesc').replace('{n}', FREE_MESSENGER_LIMIT)
        ),
        requirePro: (featureKey) => requirePro(featureKey),
        getDefaultVpn: defaultVpnForAccount,
        getLanguage: () => (store.get('settings', {}) || {}).language || 'ru'
    })

    const {
        fillMessengerGrid,
        updateScrollProgress,
        openModal,
        closeModal,
        onSearchInput,
        onSearchEnter
    } = addModalUiApi

    // ==============================
    // UPGRADE MODAL HELPERS
    // ==============================
    let proWindowApi = null
    function showUpgradeModal(title, desc) {
        const modal = document.getElementById('upgradeModal')
        if (!modal) return
        const titleEl = document.getElementById('upgradeModalTitle')
        const descEl  = document.getElementById('upgradeModalDesc')
        // Without a specific reason, fall back to the generic pitch instead of
        // keeping the text of whatever opened the window last.
        if (titleEl) titleEl.textContent = title || tGet('proWin.heading')
        if (descEl)  descEl.textContent  = desc  || tGet('proWin.sub')
        proWindowApi?.render()
        modal.classList.add('show')
    }
    proWindowApi = bindProWindow({
        tGet,
        getLanguage: () => (store.get('settings', {}) || {}).language || 'ru',
        openExternal: (url) => window.electronAPI?.openExternal?.(url)
    })

    const _closeUpgradeModal = () => document.getElementById('upgradeModal')?.classList.remove('show')
    document.getElementById('upgradeModalClose')?.addEventListener('click', _closeUpgradeModal)
    document.getElementById('upgradeModalLater')?.addEventListener('click', _closeUpgradeModal)
    document.getElementById('upgradeModal')?.addEventListener('click', (e) => {
        if (e.target === document.getElementById('upgradeModal')) _closeUpgradeModal()
    })
    // BUGFIX ("окна не открывают личный кабинет"): this used to be an inline
    // onclick that opened the external centrio.me/pricing marketing page —
    // a dead end with no way to actually pay. The real purchase flow (plan
    // cards + YooKassa/crypto/FRIDE buttons) lives in the in-app cloud
    // profile modal, so route there instead — via login first if the user
    // isn't authenticated yet, since a purchase needs an account.
    // Corrected per user feedback: goes to the website's personal cabinet
    // (real purchase flow — YooKassa/crypto/FRIDE method selection all live
    // there), not the in-app cloud modal.
    document.getElementById('upgradeModalBtn')?.addEventListener('click', () => {
        _closeUpgradeModal()
        window.electronAPI?.openExternal?.('https://centrio.me/dashboard')
    })

    const FREE_MESSENGER_LIMIT = 3

    // SECURITY: "Add your own messenger" (add-modal-bind.js's addCustomBtn
    // handler) is gated by requirePro('customMessenger') at click time only —
    // once addMessenger() has pushed the entry into state.activeMessengers /
    // persisted `messengers`, nothing distinguishes it from a catalog entry
    // (same {id, name, url, icon, color} shape as popularMessengers in
    // renderer/constants.js). Match by hostname rather than exact URL so a
    // catalog entry's saved url can drift slightly (a different Telegram web
    // client path, etc.) without being misclassified as "custom".
    const CATALOG_HOSTNAMES = new Set(
        popularMessengers
            .map(m => { try { return new URL(m.url).hostname } catch { return null } })
            .filter(Boolean)
    )
    function isCatalogMessenger(m) {
        if (!m || !m.url) return false
        try {
            return CATALOG_HOSTNAMES.has(new URL(m.url).hostname)
        } catch {
            return false
        }
    }

    // Учитывает не только серверный план аккаунта, но и локальный
    // 14-дневный триал для пользователей без аккаунта (онбординг →
    // «Пропустить» → api-device-trial-redeem, см. renderer/onboarding-auth.js).
    // Пока триал не истёк, устройство считается Pro независимо от того,
    // вошёл ли пользователь в аккаунт.
    // FEATURE (2026-09-10, "свяжи Pro-доступ с оплаченным местом в команде.
    // И бесплатно никому не даём" — live product decision): mirrors the
    // identical third OR branch just added to isEffectivePro() in
    // main/services/entitlement.js — orgSummary.orgProSeat is computed
    // server-side (never client-writable, arrives read-only inside the same
    // cloud.user object `plan` itself comes from) and grants Pro purely from
    // occupying one of the org's actually-PAID seats. The free base seats
    // intentionally grant nothing.
    function hasEffectivePro() {
        const user = cloudStore.getUser()
        const plan = (user?.plan || 'FREE').toUpperCase()
        if (plan !== 'FREE') return true

        const trialExpiresAt = store.get('localProTrialExpiresAt', null)
        if (trialExpiresAt && new Date(trialExpiresAt) > new Date()) return true

        if (user?.orgSummary?.orgProSeat === true) return true

        return false
    }

    // Плюсик в сайдбаре получает бейдж "PRO" и блокируется превентивно, как
    // только достигнут бесплатный лимит — раньше пользователь узнавал об
    // этом только после клика (реактивно), теперь видно сразу на кнопке.
    function updateAddButtonState() {
        const btn = document.getElementById('addMessengerBtn')
        if (!btn) return
        const atLimit = !hasEffectivePro() && state.activeMessengers.length >= FREE_MESSENGER_LIMIT
        // FEATURE (2026-09-17, live request — "может добавлять свои или
        // нет"): owner-controlled lock, independent of the Pro/free-limit
        // lock above — state.orgCanAddOwnMessengers is synced from the
        // server by renderer/org-team.js and defaults to true (undefined)
        // until that first sync completes, so it never locks the button
        // out before the org check has even run.
        const orgLocked = state.orgCanAddOwnMessengers === false
        btn.classList.toggle('add-btn-locked', atLimit || orgLocked)
    }

    // FEATURE (2026-09-17, "может как-нибудь поинтереснее обыграть? Какой-нить
    // прогресс-бар. С дня оплаты 100% до последнего дня 0%. Зеленый, в центре
    // если - оранжевый, к концу подходит - красный" — live user request):
    // #statusSubProgress's fill width/color for the compact subscription
    // caption below. Mixes the theme's OWN --success/--warning/--danger CSS
    // vars (read via getComputedStyle, not hardcoded hex) so the bar looks
    // right in every theme (dark/light/glass/dock/embedded), not just the
    // one it was designed in. Two linear segments — 100%→50% blends
    // success→warning, 50%→0% blends warning→danger — matching "green...
    // orange in the middle... red toward the end" exactly rather than a
    // straight green-to-red interpolation (which would pass through yellow,
    // not orange, at the midpoint).
    function hexToRgb (hex) {
        const m = /^#?([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(hex.trim())
        if (!m) return { r: 0, g: 0, b: 0 }
        return { r: parseInt(m[1], 16), g: parseInt(m[2], 16), b: parseInt(m[3], 16) }
    }
    function mixHex (hexA, hexB, t) {
        const a = hexToRgb(hexA), b = hexToRgb(hexB)
        const r = Math.round(a.r + (b.r - a.r) * t)
        const g = Math.round(a.g + (b.g - a.g) * t)
        const bl = Math.round(a.b + (b.b - a.b) * t)
        return `rgb(${r}, ${g}, ${bl})`
    }
    function progressColorForPercent (percent) {
        const css = getComputedStyle(document.documentElement)
        const success = css.getPropertyValue('--success').trim() || '#22c55e'
        const warning = css.getPropertyValue('--warning').trim() || '#f59e0b'
        const danger  = css.getPropertyValue('--danger').trim()  || '#ef4444'
        if (percent >= 50) return mixHex(warning, success, (percent - 50) / 50)
        return mixHex(danger, warning, percent / 50)
    }

    // The subscription pill and its bar: green all the way, red once 10 days or fewer are left (owner's request,
    // 2026-10-30). It no longer fades through orange: the only thing that matters is "time to renew".
    const SUB_URGENT_DAYS = 10
    function subColorForDays (left) {
        const css = getComputedStyle(document.documentElement)
        return left <= SUB_URGENT_DAYS
            ? (css.getPropertyValue('--danger').trim() || '#ef4444')
            : (css.getPropertyValue('--success').trim() || '#22c55e')
    }

    const STATUS_BAR_SUB_HIDDEN = true
    // Компактная подпись подписки в нижнем статус-баре, справа от счётчика
    // непрочитанных: прогресс-бар + "осталось 92 дн." + ссылка "Продлить".
    // Скрыта, если план FREE без активного локального триала (нечего
    // показывать).
    function updateTrialStatusBar() {
        const sep    = document.getElementById('statusSubSep')
        const item   = document.getElementById('statusSub')
        const text   = document.getElementById('statusSubText')
        const planEl = document.getElementById('statusSubPlan')
        const renew  = document.getElementById('statusSubRenew')
        const bar    = document.getElementById('statusSubProgress')
        const fill   = document.getElementById('statusSubProgressFill')
        if (!sep || !item || !text || !planEl || !renew || !bar || !fill) return

        // 3.7.2 (owner's decision): the days left of PRO are no longer shown in the status bar — only in the account
        // window, and only during the last 7 days (renderer/cloud-ui.js). The rest of this function is kept for now
        // so the strip can come back with one line if needed.
        if (STATUS_BAR_SUB_HIDDEN) {
            sep.style.display = 'none'
            item.style.display = 'none'
            return
        }

        const user = cloudStore.getUser()
        const plan = (user?.plan || 'FREE').toUpperCase()

        const daysLeft = (expiresAt) => {
            const msLeft = new Date(expiresAt).getTime() - Date.now()
            if (!Number.isFinite(msLeft) || msLeft <= 0) return 0
            return Math.max(1, Math.ceil(msLeft / 86400000))
        }
        const fmtShortDate = (iso) => new Date(iso).toLocaleDateString(getCurrentLanguage() || 'ru', { day: 'numeric', month: 'short' })
        // totalDays: сколько дней длится весь период — знаменатель для %.
        // Без даты начала (paid-план иногда её не присылает) берём 30 —
        // типичный биллинг-цикл, лучше разумного дефолта тут взять неоткуда.
        const percentLeft = (left, totalDays) => {
            const total = totalDays > 0 ? totalDays : 30
            return Math.max(0, Math.min(100, Math.round((left / total) * 100)))
        }

        // The bar shows the paid period that lasts longest. A team owner (or member with a team seat) may also have a
        // personal plan that ends much sooner, and the short one must not hide the long one.
        const candidates = []
        if (plan !== 'FREE') {
            const expiry = user?.planExpiresAt || null
            if (expiry) {
                const left = daysLeft(expiry)
                if (left > 0) {
                    const started = user?.planStartedAt || null
                    const totalDays = started ? Math.round((new Date(expiry) - new Date(started)) / 86400000) : 30
                    candidates.push({
                        plan: plan,
                        left,
                        since: started ? fmtShortDate(started) : '',
                        showRenew: true,
                        percent: percentLeft(left, totalDays)
                    })
                }
            }
        }
        const org = user?.orgSummary
        if (org && org.orgProSeat === true && org.orgSeatsExpiresAt) {
            const left = daysLeft(org.orgSeatsExpiresAt)
            if (left > 0) {
                candidates.push({
                    plan: 'TEAM',
                    left,
                    since: '',
                    showRenew: org.orgIsOwner === true,
                    percent: percentLeft(left, 365)
                })
            }
        }
        if (plan === 'FREE' && !candidates.length) {
            const trialExpiresAt = store.get('localProTrialExpiresAt', null)
            if (trialExpiresAt) {
                const left = daysLeft(trialExpiresAt)
                if (left > 0) {
                    const started = new Date(trialExpiresAt)
                    started.setDate(started.getDate() - 14)
                    candidates.push({
                        plan: 'TRIAL',
                        left,
                        since: fmtShortDate(started.toISOString()),
                        showRenew: false,
                        percent: percentLeft(left, 14)
                    })
                }
            }
        }
        const info = candidates.sort((a, b) => b.left - a.left)[0] || null

        sep.style.display = info ? '' : 'none'
        item.style.display = info ? '' : 'none'
        if (!info) return

        // "PRO · Осталось 24 дн." — the plan as a badge, the number of days emphasised, the colour of the whole
        // pill follows how much is left (green → orange → red, same blend as the bar).
        const unit = tGet('sidebar.daysShort') || 'дн.'
        // the plan in words, as in the account window (ПРО, ПРО Год), never the internal code PRO_YEAR
        const proWord = tGet('cloud.planPro') || 'PRO'
        const planLabels = { PRO: proWord, PRO_YEAR: `${proWord} ${tGet('cloud.planYear') || ''}`.trim(), TRIAL: `${proWord} · TRIAL` }
        planEl.textContent = planLabels[info.plan] || info.plan
        text.textContent = ''
        text.appendChild(document.createTextNode(`${tGet('sidebar.daysLeftTooltip') || 'Осталось'} `))
        const days = document.createElement('b')
        days.textContent = `${info.left} ${unit}`
        text.appendChild(days)
        item.title = info.since ? `${info.since} — ${info.left} ${unit}` : ''
        item.style.setProperty('--sub-color', subColorForDays(info.left))
        item.style.setProperty('--fill-w', `${info.percent}%`)
        item.classList.toggle('sub-urgent', info.left <= SUB_URGENT_DAYS)
        item.classList.toggle('sub-trial', info.plan === 'TRIAL')
        renew.style.display = info.showRenew || info.left <= SUB_URGENT_DAYS ? '' : 'none'
        fill.style.setProperty('--fill-w', `${info.percent}%`)
        fill.style.background = subColorForDays(info.left)
        bar.title = `${tGet('sidebar.daysLeftTooltip') || 'Осталось'}: ${info.percent}%`
    }

    document.getElementById('statusSubRenew')?.addEventListener('click', (e) => {
        e.preventDefault()
        window.electronAPI?.openExternal?.('https://centrio.me/dashboard')
    })

    // Возвращает true если план PRO/TEAM (или активен локальный триал),
    // иначе показывает модалку и возвращает false
    // featureKey: 'themes' | 'accent' | 'folders' | 'sound' | 'messengerLimit'
    function requirePro(featureKey) {
        if (hasEffectivePro()) return true
        showUpgradeModal(
            tGet(`pro.${featureKey}Title`),
            tGet(`pro.${featureKey}Desc`)
        )
        return false
    }

    // ==============================
    // РЕТРОАКТИВНАЯ БЛОКИРОВКА ЛИШНИХ МЕССЕНДЖЕРОВ (FREE-лимит)
    // ==============================
    // SECURITY / BUGFIX: addMessenger() above only blocks ADDING a new
    // messenger past FREE_MESSENGER_LIMIT. It does nothing about messengers
    // that were added while the account WAS Pro (or during an active local
    // trial) and are still sitting in state.activeMessengers/store after Pro
    // lapses — subscription expiry, cancellation, chargeback, or the local
    // 14-day trial simply running out. Without this, those extra messengers
    // stayed fully functional forever once added: the "3 messengers on FREE"
    // limit was only ever enforced going forward, never actually enforced
    // against existing state. This must be re-run every time entitlement
    // could have changed: on startup (loadData), after a post-login cloud
    // sync (cloudSyncAfterLogin), after removing a messenger (freeing up a
    // slot), after adding one, and on every periodic/focus PRO revalidation.
    //
    // Per explicit product decision: "просто первые 3" — no priority/sort
    // logic, just array order (same order already used by the sidebar and
    // tab bar). Whichever 3 happen to be first in state.activeMessengers
    // stay active; the rest lock. Deliberately NOT re-run on drag/reorder —
    // locks are only recomputed at the points above, keeping this simple.
    const lockedMessengerIds = new Set()

    function isMessengerLocked(id) {
        return lockedMessengerIds.has(id)
    }

    function reapplyMessengerLocks() {
        const pro = hasEffectivePro()
        const shouldBeLocked = new Set()
        if (!pro) {
            state.activeMessengers.forEach((m, i) => {
                // SECURITY: same lock (not delete) treatment as the free-plan
                // position cap — a custom (non-catalog) messenger added while
                // Pro must stop being usable the moment Pro lapses, exactly
                // like the count-based lock below, and unlock again the same
                // way if Pro is regained. See isCatalogMessenger() above.
                if (i >= FREE_MESSENGER_LIMIT || !isCatalogMessenger(m)) shouldBeLocked.add(m.id)
            })
        }

        let activeTabWasLocked = false

        // Unlock: Pro regained, or this messenger shifted back inside the
        // free limit after an earlier one was removed. Recreate its tab and
        // webview exactly as loadData()/addMessenger() do.
        Array.from(lockedMessengerIds).forEach(id => {
            if (shouldBeLocked.has(id)) return
            lockedMessengerIds.delete(id)
            document.getElementById(`sidebar-${id}`)?.classList.remove('messenger-item-locked')
            const messenger = state.activeMessengers.find(m => m.id === id)
            if (messenger && !document.getElementById(`tab-${id}`)) {
                addTab(messenger)
                addWebview(messenger)
            }
        })

        // Lock: newly over the limit. Detach tab + webview (mirrors
        // removeMessenger()'s DOM cleanup) but keep the sidebar icon and all
        // persisted state untouched — this is purely a visibility/access
        // lock, not a deletion.
        shouldBeLocked.forEach(id => {
            if (lockedMessengerIds.has(id)) return
            lockedMessengerIds.add(id)
            document.getElementById(`sidebar-${id}`)?.classList.add('messenger-item-locked')
            document.getElementById(`tab-${id}`)?.remove()
            document.getElementById(`webview-${id}`)?.remove()
            if (state.activeTabId === id) activeTabWasLocked = true
        })

        if (activeTabWasLocked) {
            const fallback = state.activeMessengers.find(m => !lockedMessengerIds.has(m.id))
            if (fallback) {
                switchTab(fallback.id)
            } else {
                state.activeTabId = null
                welcomeScreen.style.display = 'flex'
                tabsContent.style.pointerEvents = 'none'
            }
        }

        updateAddButtonState()
    }

    // ==============================
    // РЕТРОАКТИВНОЕ ОТКЛЮЧЕНИЕ PRO-РАСШИРЕНИЙ (extensionsState)
    // ==============================
    // SECURITY / BUGFIX: same disease as reapplyMessengerLocks() above, but
    // for the native extension toggles (adblock/screenshot/darkmode/split —
    // see NATIVE_EXTENSIONS in renderer/extensions-ui.js). Those toggles are
    // themselves Pro-gated in the UI (getUserIsPro() there) and now also
    // blocked from being forged `true` on the main-process store:set gate
    // (see main.js's extensionsState backstop), but neither of those stops a
    // flag that was legitimately switched on while the account WAS Pro from
    // silently staying `true` — and therefore functionally active — after Pro
    // lapses. Must be re-run at the same entitlement-change points as
    // reapplyMessengerLocks() (startup, post-login sync, and every
    // focus/periodic refreshUser() revalidation) — NOT on addMessenger/
    // removeMessenger, since those never change entitlement.
    const NATIVE_EXTENSION_IDS = ['adblock', 'screenshot', 'split', 'workspaces']

    function refreshWorkspaceAccess() {
        const personal = hasEffectivePro() && store.get('extensionsState', {})?.workspaces === true
        const enabled = personal || state.workspaces.some(w => w.orgManaged)
        if (workspacesUiApi.isEnabled() !== enabled) workspacesUiApi.setEnabled(enabled)
    }

    function reapplyExtensionLocks() {
        if (hasEffectivePro()) return
        const extState = store.get('extensionsState', {}) || {}
        const toDisable = NATIVE_EXTENSION_IDS.filter(id => extState[id] === true)
        if (toDisable.length === 0) return

        const nextState = { ...extState }
        toDisable.forEach(id => { nextState[id] = false })
        store.set('extensionsState', nextState)

        // Mirror onExtensionToggle(id, false)'s side effects (see EXTENSIONS
        // API section below) since that handler only fires from the settings
        // toggle's own 'change' event, never from this out-of-band
        // revalidation path.
        if (toDisable.includes('screenshot')) {
            const btn = document.getElementById('screenshotBtn')
            if (btn) btn.style.display = 'none'
        }
        if (toDisable.includes('split')) {
            const btn = document.getElementById('splitBtn')
            if (btn) btn.style.display = 'none'
            const divider = document.getElementById('tqmSplitDivider')
            if (divider) divider.style.display = 'none'
            if (state.splitMode) splitApi?.exitSplitMode?.()
        }
        if (toDisable.includes('adblock')) {
            // Main process re-derives isEnabled() straight from
            // extensionsState (see main/services/adblock.js) — this just
            // wakes it up immediately instead of waiting for the next
            // natural trigger.
            ipcRenderer.send('update-adblock-state')
        }
        // Keep folders and assignments for reactivation and respect managed workspaces.
        if (toDisable.includes('workspaces')) refreshWorkspaceAccess()
    }

    // ==============================
    // РЕТРОАКТИВНЫЙ СБРОС PRO-ТЕМЫ/АКЦЕНТА (settings.theme / settings.accentColor)
    // ==============================
    // SECURITY / BUGFIX: same disease as reapplyMessengerLocks()/
    // reapplyExtensionLocks() above. settings-bind.js's theme/accent click
    // handlers only gate *selecting* a Pro theme/accent (requirePro('themes')/
    // requirePro('accent')), and main.js's store:set backstop only strips a
    // forged value going forward. Neither undoes a theme/accent that was
    // legitimately chosen while Pro and is still sitting in the `settings`
    // store key after Pro lapses — settings-ui.js's applySettings()/
    // initSettings() would otherwise keep painting it on every load/apply
    // indefinitely. Must mirror main.js's own FREE_THEME/FREE_ACCENT defaults
    // exactly, or a downgraded user would get bounced between two different
    // "free" values depending on which layer last wrote the key.
    const FREE_THEME = 'embedded'
    const FREE_ACCENT = '#7b68ee'

    function reapplySettingsLocks() {
        if (hasEffectivePro()) return
        const settings = store.get('settings', {}) || {}
        const violatesTheme = !!settings.theme && settings.theme !== FREE_THEME
        const violatesAccent = !!settings.accentColor && settings.accentColor !== FREE_ACCENT
        if (!violatesTheme && !violatesAccent) return

        const corrected = { ...settings }
        if (violatesTheme) corrected.theme = FREE_THEME
        if (violatesAccent) corrected.accentColor = FREE_ACCENT
        store.set('settings', corrected)
        // Repaint immediately — applySettings is assigned by the time this can
        // actually run (only ever called from loadData()/cloudSyncAfterLogin()/
        // the refreshUser() revalidation callbacks, all of which fire well
        // after createSettingsUiApi() below has executed).
        if (typeof applySettings === 'function') applySettings(corrected)
    }

    // ==============================
    // РЕТРОАКТИВНОЕ РАСФОРМИРОВАНИЕ PRO-ПАПОК (state.folders)
    // ==============================
    // SECURITY / BUGFIX: same disease as reapplyMessengerLocks()/
    // reapplyExtensionLocks()/reapplySettingsLocks() above. Unlike those
    // features, folders aren't gated by a count/value check — creating ANY
    // folder at all requires Pro (context-actions-bind.js's ctxSidebarNewFolder
    // / ctxNewFolder handlers are the only two places that call
    // requirePro('folders')). edit-modal-bind.js's saveEditBtn handler, which
    // actually pushes into state.folders on `state.editMode === 'newFolder'`,
    // has no Pro check of its own — it trusts that editMode can only reach
    // 'newFolder' via one of the two gated entry points. That's fine going
    // forward (main.js's store:set backstop below closes the direct-IPC/
    // hand-edited-store-file bypass), but nothing previously undid folders
    // that already exist from a lapsed trial/subscription — they'd just keep
    // rendering and accepting new messengers forever. Reuse the exact same
    // teardown removeFolder() (folders-ui.js) already performs one folder at
    // a time — unfold every messenger back to root level, drop the folder's
    // DOM node — instead of duplicating that logic here.
    // CHANGED (2026-10-01, "опять все из папок повылетало"): this used to
    // delete EVERY folder (removeFolder + saveData, which also synced the empty
    // result to the cloud) whenever hasEffectivePro() was false. That is also
    // false whenever the app is simply signed out — after a session was ended,
    // or before the account data had loaded — so a user who lost nothing but
    // their login lost their whole folder layout. User data is never deleted
    // by a lock check: existing folders stay as they are, creating new ones
    // still requires Pro (requirePro('folders') in the two entry points), and
    // main.js's store:set backstop still refuses writes to the folders list
    // for a non-Pro account.
    function reapplyFolderLocks() {}

    // ==============================
    // РЕТРОАКТИВНЫЙ СБРОС PRO-ЗВУКОВ УВЕДОМЛЕНИЙ (messenger.notifSound)
    // ==============================
    // SECURITY / BUGFIX: same disease as the other reapply*Locks() functions
    // above. messenger-sound-ui.js's openMessengerSoundModal() gates *opening*
    // the per-messenger sound picker with requirePro('sound'), but
    // messenger-sound-bind.js's saveMessengerSoundBtn handler — which
    // actually writes messenger.notifSound — has no Pro check of its own; it
    // trusts the modal could only have been reached while Pro. Nothing
    // previously undid a custom sound left over once Pro lapses, so it would
    // keep playing indefinitely (sounds.js's playNotifSound() reads
    // messenger.notifSound unconditionally). '__default__' is the same
    // free-plan sentinel main.js's own store:set backstop resets to.
    function reapplySoundLocks() {
        if (hasEffectivePro()) return

        let changed = false
        state.activeMessengers.forEach(m => {
            if (m.notifSound && m.notifSound !== '__default__') {
                m.notifSound = '__default__'
                changed = true
            }
        })
        if (changed) saveData()
    }

    // ==============================
    // ДОБАВЛЕНИЕ МЕССЕНДЖЕРА
    // ==============================
    // options (from the "Add service" window): { folderId, vpn } — the folder to
    // drop the new tab into and whether it should use the VPN (default yes).
    async function addMessenger(messenger, options = {}) {
        // ── Plan limits ──────────────────────────────────────────
        if (!hasEffectivePro() && state.activeMessengers.length >= FREE_MESSENGER_LIMIT) {
            showUpgradeModal(
                tGet('pro.messengerLimitTitle'),
                tGet('pro.messengerLimitDesc').replace('{n}', FREE_MESSENGER_LIMIT)
            )
            return
        }

        // FEATURE (2026-09-11, chat widget as a real messenger): its own
        // Pro-gate (independent of the free messenger-count limit above —
        // this one is Pro-only regardless of how many free slots remain),
        // and only one instance makes sense (one site per account, same as
        // the backend's ChatSite.userId @unique).
        if (isChatWidgetMessenger(messenger)) {
            if (!hasEffectivePro()) {
                showUpgradeModal(
                    tGet('chatWidget.paywallTitle') || 'Онлайн-чат для сайта — Pro',
                    tGet('chatWidget.paywallDesc') || 'Подключите виджет чата на свой сайт — сообщения посетителей будут приходить прямо сюда.'
                )
                return
            }
            if (state.activeMessengers.some(isChatWidgetMessenger)) {
                switchTab(state.activeMessengers.find(isChatWidgetMessenger).id)
                return
            }
        }
        // ─────────────────────────────────────────────────────────

        const id = Date.now().toString()
        const sameCount = state.activeMessengers.filter(m => m.name.startsWith(messenger.name)).length
        const name = sameCount > 0 ? `${messenger.name} ${sameCount + 1}` : messenger.name

        const newMessenger = {
            ...messenger,
            id,
            name,
            folderId: options.folderId && state.folders.some((f) => f.id === options.folderId) ? options.folderId : null,
            // FEATURE (2026-09-14, четвёртый пересмотр — "Пространства это
            // смена всех мессенджеров и папок. Как-будто ещё аккаунт"): если
            // сейчас активно конкретное пространство (не «Все»), новый
            // мессенджер добавляется В НЕГО, а не в невидимый "общий фонд" —
            // иначе он тут же пропал бы из вида сразу после добавления,
            // ровно та путаница, о которой сообщил пользователь.
            workspaceId: (workspacesUiApi.isEnabled() && state.activeWorkspaceId) || null,
            notifSound: '__default__',
            zoomLevel: state.tabZoomLevel || store.get('tabZoomLevel', 1) || 1
        }

        // The sidebar icon reads the per-app VPN mode from the renderer store when it is created, so the
        // choice made in the add dialog ("Без VPN") must be there BEFORE the item is drawn; the IPC call below
        // only persists it in the main process and applies the proxy.
        // 3.7.3: without an explicit choice a Russian service goes without the VPN (shared/vpn-default.js)
        const useVpn = typeof options.vpn === 'boolean' ? options.vpn : defaultVpnForAccount(newMessenger.url)
        store.set('vpnAppModes', { ...(store.get('vpnAppModes', {}) || {}), [id]: useVpn })

        if (isChatWidgetMessenger(newMessenger)) {
            state.activeMessengers.unshift(newMessenger)
            addToSidebarPinned(newMessenger)
        } else {
            state.activeMessengers.push(newMessenger)
            if (newMessenger.folderId && document.getElementById(`folder-children-${newMessenger.folderId}`)) {
                addToFolder(newMessenger, newMessenger.folderId)
                updateFolderBadge(newMessenger.folderId)
            } else {
                newMessenger.folderId = null
                addToSidebar(newMessenger)
            }
        }
        addTab(newMessenger)

        // RACE FIX (see CHANGELOG 1.8.7): persist to the main-process store
        // and WAIT for it before creating the <webview> for this messenger.
        // main/bootstrap/registerAppEvents.js's will-attach-webview handler
        // validates the guest's partition against store.get('messengers') in
        // the MAIN process. addWebview() below appends a <webview> element,
        // which triggers Electron's native attach-guest-view request almost
        // immediately — if that request reaches main before this messenger's
        // id has actually been written to the main-process store (saveData()
        // persists via async IPC), the security check fails closed and the
        // tab is left permanently blank with no error visible to the user.
        // Awaiting saveData() here guarantees main's store is authoritative
        // before the webview ever asks to attach.
        await saveData()

        // The guest navigates on attachment, so its partition needs the selected route first.
        const route = await invokeIpc('vpn-set-app-vpn', id, useVpn).catch(() => null)
        if (route?.success || !useVpn) {
            addWebview(newMessenger)
            switchTab(id)
        }

        track('messenger_added', { first: state.activeMessengers.length === 1 })
        reachMilestone('service')
        appHintsRef?.onServiceAdded({
            count: state.activeMessengers.length,
            sameServiceAgain: state.activeMessengers.filter((item) => item.url === newMessenger.url).length > 1,
            hasFolders: (store.get('folders', []) || []).length > 0
        })

        welcomeScreen.style.display = 'none'
        tabsContent.style.pointerEvents = 'auto'
        state.rawUnreadCounts[id] = 0
        state.unreadCounts[id] = 0
        resetMessengerNotifyState(id, 0)

        updateStatusBar()
        updateAddButtonState()
        updateTrialStatusBar()
        reapplyMessengerLocks()
    }

    // FEATURE (2026-09-10, TEAM owner-control epic — "владелец распределяет
    // мессенджеры по сотрудникам"): mirrors addMessenger() above but is
    // meant to be called repeatedly from a background poll
    // (renderer/org-team.js), so — unlike addMessenger — it must be
    // idempotent (skip if this assignment is already injected), must NOT
    // steal focus (no unconditional switchTab), must NOT count against
    // FREE_MESSENGER_LIMIT (it's the owner's grant, not the employee's own
    // messenger), and must NOT reset an unread count already being tracked.
    // `messenger.id` is caller-supplied and stable (the assignment's own id,
    // prefixed) precisely so repeated polls recognize an already-injected
    // slot instead of duplicating it.
    function restoreOrgAssignedFolders() {
        const saved = store.get('orgAssignedFolders', {}) || {}
        state.activeMessengers.forEach((m) => {
            const folderId = saved[m.id]
            if (!m.orgAssigned || m.managedFolder || m.folderId || !folderId) return
            if (!state.folders.some((f) => f.id === folderId)) return
            if (!document.getElementById(`folder-children-${folderId}`)) return
            document.getElementById(`sidebar-${m.id}`)?.remove()
            m.folderId = folderId
            addToFolder(m, folderId)
            updateFolderBadge(folderId)
        })
    }

    // Moves an already injected assigned messenger without touching the
    // personal store (used when the owner changes its managed folder).
    function relocateOrgAssigned(existing, folderId) {
        if ((existing.folderId || null) === (folderId || null)) return
        const oldFolderId = existing.folderId
        document.getElementById(`sidebar-${existing.id}`)?.remove()
        existing.folderId = folderId || null
        if (folderId) { addToFolder(existing, folderId); updateFolderBadge(folderId) } else addToSidebar(existing)
        if (oldFolderId) updateFolderBadge(oldFolderId)
        if (state.activeFolderPanelId) renderFolderPanel(state.activeFolderPanelId)
    }

    function managedFolderTarget(rawFolderId) {
        const id = rawFolderId ? `orgf:${rawFolderId}` : null
        return id && state.folders.some((f) => f.id === id) && document.getElementById(`folder-children-${id}`) ? id : null
    }

    // Workspaces and folders created by the team owner for this employee.
    // They live in state only (never saved or synced with the personal data),
    // are marked orgManaged and cannot be edited by the employee.
    function applyOrgStructure(structure) {
        const wantedWs = new Map((structure.workspaces || []).map((w) => [`orgw:${w.id}`, w]))
        const wantedFolders = new Map((structure.folders || []).map((f) => [`orgf:${f.id}`, f]))

        // Removed by the owner
        state.folders.filter((f) => f.orgManaged && !wantedFolders.has(f.id)).forEach((f) => {
            state.activeMessengers.filter((m) => m.folderId === f.id).forEach((m) => { m.managedFolder = false; relocateOrgAssigned(m, null) })
            if (state.activeFolderPanelId === f.id) closeFolderPanel()
            document.getElementById(`folder-${f.id}`)?.remove()
        })
        state.folders = state.folders.filter((f) => !f.orgManaged || wantedFolders.has(f.id))
        state.workspaces = state.workspaces.filter((w) => !w.orgManaged || wantedWs.has(w.id))
        if (state.activeWorkspaceId && !state.workspaces.some((w) => w.id === state.activeWorkspaceId)) {
            workspacesUiApi.setActiveWorkspace(null)
        }

        wantedWs.forEach((w, id) => {
            const existing = state.workspaces.find((x) => x.id === id)
            if (existing) { existing.name = w.name; existing.color = w.color || null } else {
                state.workspaces.push({ id, name: w.name, color: w.color || null, orgManaged: true })
            }
        })

        wantedFolders.forEach((f, id) => {
            const workspaceId = f.workspaceId ? `orgw:${f.workspaceId}` : null
            const existing = state.folders.find((x) => x.id === id)
            if (existing) {
                existing.name = f.name
                existing.workspaceId = workspaceId
                const nameEl = document.querySelector(`#folder-${CSS.escape(id)} .folder-name`)
                if (nameEl) nameEl.textContent = f.name
            } else {
                const folder = { id, name: f.name, icon: 'folder', workspaceId, orgManaged: true }
                state.folders.push(folder)
                renderFolder(folder)
                document.getElementById(`folder-${id}`)?.classList.add('folder-managed')
            }
        })

        refreshWorkspaceAccess()
        workspacesUiApi.updateSwitcherLabel()
        workspacesUiApi.applyWorkspaceFilter()
        foldersModernRef?.refreshAll()
    }

    // The owner/admin chooses per assignment whether the messenger works through the VPN
    // (2026-10-02, "при добавлении сотрудникам мессенджеров нужно помечать — с VPN или без").
    // Applied on every poll, so an employee's local toggle cannot drift from the owner's choice.
    function applyOwnerVpnFlag(id, want) {
        const modes = store.get('vpnAppModes', {}) || {}
        if ((modes[id] !== false) === want) return
        invokeIpc('vpn-set-app-vpn', id, want)
            .then(() => refreshAllVpnBadges(!!state.vpnActive))
            .catch(() => {})
    }

    async function addOrgAssignedMessenger(messenger) {
        const existingMessenger = state.activeMessengers.find(m => m.id === messenger.id)
        if (existingMessenger) {
            if (messenger.useVpn !== undefined) applyOwnerVpnFlag(messenger.id, messenger.useVpn !== false)
            if (messenger.credentialAvailable !== undefined) existingMessenger.credentialAvailable = messenger.credentialAvailable
            const target = managedFolderTarget(messenger.managedFolderId)
            if (target) { existingMessenger.managedFolder = true; relocateOrgAssigned(existingMessenger, target) }
            else if (existingMessenger.managedFolder) { existingMessenger.managedFolder = false; relocateOrgAssigned(existingMessenger, null) }
            return
        }

        const savedFolders = store.get('orgAssignedFolders', {}) || {}
        const savedFolderId = savedFolders[messenger.id]
        const restoredFolderId = savedFolderId && state.folders.some((f) => f.id === savedFolderId) &&
            document.getElementById(`folder-children-${savedFolderId}`) ? savedFolderId : null

        const managedTarget = managedFolderTarget(messenger.managedFolderId)
        const { managedFolderId: _managedFolderId, useVpn: ownerUseVpn, ...messengerFields } = messenger
        const newMessenger = {
            ...messengerFields,
            orgAssigned: true,
            managedFolder: !!managedTarget,
            folderId: managedTarget || restoredFolderId,
            workspaceId: null,
            notifSound: '__default__',
            zoomLevel: state.tabZoomLevel || store.get('tabZoomLevel', 1) || 1
        }

        state.activeMessengers.push(newMessenger)
        if (newMessenger.folderId) {
            addToFolder(newMessenger, newMessenger.folderId)
            updateFolderBadge(newMessenger.folderId)
        } else {
            addToSidebar(newMessenger)
            // the tab came after the saved order was applied: put it (and the dividers around it) where the person left them
            reapplyOrderSoon()
        }
        addTab(newMessenger)

        // BUGFIX (2026-09-21, live report — "Сайты у сотрудников то
        // открываются, то белое окно показывает всегда"): main process's
        // will-attach-webview security check only ever allowed a partition
        // matching an id in store.get('messengers') — the user's OWN
        // locally-persisted list, which org-assigned messengers are
        // deliberately never written into (see main/services/
        // orgAssignedPartitions.js for the full explanation). Every org-
        // assigned webview's first attach was silently blocked, leaving a
        // permanently blank tab. Same ordering fix as addMessenger()'s
        // existing saveData()-before-addWebview() race below: register
        // this id with main FIRST and await it, so the security check
        // already knows about it before the <webview> ever asks to attach.
        await invokeIpc('org-assigned-partition-register', newMessenger.id, newMessenger.url).catch(() => {})

        // BUGFIX (2026-09-21, live report — "На team сотрудниках зачем-то
        // включает VPN на всех мессенджерах каждый раз. Не сохраняет
        // статус, если мессенджер не нуждается в vpn"): org-assigned
        // messengers are never persisted to the local store (see the
        // architecture note at the top of this feature — they're re-
        // injected fresh from the server on every sync tick instead), so
        // this function runs again from scratch on every single app
        // restart for the SAME assignment. The old unconditional
        // `vpn-set-app-vpn(id, true)` call fired every one of those times,
        // silently overwriting whatever the employee had actually toggled
        // it to (e.g. off, for a messenger that doesn't need the VPN) back
        // to "on" — the toggle looked like it never saved. VPN mode itself
        // DOES persist correctly (vpnAppModes in the store) — the bug was
        // writing over it, not failing to read it. Only default a
        // genuinely new id to "on" (mirrors the identical
        // already-tracked-vs-fresh check for unreadCounts right below).
        const vpnModes = store.get('vpnAppModes', {}) || {}
        const wantVpn = ownerUseVpn !== false
        const updateMode = vpnModes[newMessenger.id] === undefined || (ownerUseVpn !== undefined && (vpnModes[newMessenger.id] !== false) !== wantVpn)
        const useVpn = updateMode ? wantVpn : vpnModes[newMessenger.id] !== false
        const route = await invokeIpc('vpn-set-app-vpn', newMessenger.id, useVpn).catch(() => null)
        if (route?.success || !useVpn) addWebview(newMessenger)

        if (state.unreadCounts[newMessenger.id] === undefined) {
            state.rawUnreadCounts[newMessenger.id] = 0
            state.unreadCounts[newMessenger.id] = 0
            resetMessengerNotifyState(newMessenger.id, 0)
        }

        welcomeScreen.style.display = 'none'
        if (!state.activeTabId) switchTab(newMessenger.id)
        tabsContent.style.pointerEvents = 'auto'

        updateStatusBar()
    }

    // Counterpart cleanup for a slot the owner has since unassigned. Unlike
    // removeMessenger() above (built for a deliberate single manual click,
    // which always jumps focus to the last remaining tab), this only moves
    // focus if the removed tab was the one actually active — a background
    // poll silently yanking the user to a random other tab every few
    // minutes would be far more disruptive than leaving a closed tab alone.
    function removeOrgAssignedMessenger(id) {
        const wasActive = state.activeTabId === id

        state.activeMessengers = state.activeMessengers.filter(m => m.id !== id)
        delete state.unreadCounts[id]
        delete state.rawUnreadCounts[id]
        delete state.messengerNotifyState[id]
        delete state.siteNotificationState[id]
        state.webviewWatchBound.delete(`webview-${id}`)

        document.getElementById(`sidebar-${id}`)?.remove()
        document.getElementById(`tab-${id}`)?.remove()
        document.getElementById(`webview-${id}`)?.remove()

        mediaPlayerUiApi?.onMessengerRemoved(id)
        splitApi?.onMessengerRemoved(id)

        if (wasActive) {
            if (state.activeMessengers.length > 0) {
                switchTab(state.activeMessengers[0].id)
            } else {
                welcomeScreen.style.display = 'flex'
                state.activeTabId = null
            }
        }

        tabsContent.style.pointerEvents = state.activeMessengers.length > 0 ? 'auto' : 'none'
        updateStatusBar()
    }

    // ==============================
    // ИЗМЕНЕНИЕ APP ZOOM
    // ==============================
    function applyAppZoom(level) {
        state.appZoomLevel = Math.max(-3, Math.min(3, level))
        store.set('appZoomLevel', state.appZoomLevel)

        if (window.electronAPI?.setAppZoom) {
            window.electronAPI.setAppZoom(state.appZoomLevel)
        } else {
            ipcRenderer.send('set-app-zoom', state.appZoomLevel)
        }

        updateZoomStatus()
    }

    // ==============================
    // COLLAPSE/EXPAND MENU
    // ==============================
    function applyMenuCollapsed() {
        titlebarMenu.classList.toggle('collapsed', state.menuCollapsed)
        menuToggleBtn.classList.toggle('collapsed', state.menuCollapsed)

        menuToggleIcon.innerHTML = state.menuCollapsed
            ? '<path d="M9 18l6-6-6-6" stroke="currentColor" stroke-width="2" stroke-linecap="round"/>'
            : '<path d="M15 18l-6-6 6-6" stroke="currentColor" stroke-width="2" stroke-linecap="round"/>'
    }

    // Раскрываемый левый сайдбар (как во FRANZ) — независимо от меню сверху.
    const handleFx = bindHandleFx(sidebarCollapseBtn)

    function applySidebarCollapsed(animate = false) {
        if (!activityBar || !sidebarCollapseBtn) return
        // an open spaces list belongs to the layout it was opened in: close it before the panel changes shape
        workspacesUiApi.closeSwitcherMenu()
        if (animate) {
            animateSidebarLayout(activityBar, () => applySidebarCollapsed(false), handleFx.sync)
            return
        }
        activityBar.classList.toggle('sidebar-expanded', state.sidebarBarExpanded)
        handleFx.sync()
        sidebarCollapseBtn.classList.toggle('sidebar-expanded-btn', state.sidebarBarExpanded)
        const label = state.sidebarBarExpanded ? tGet('sidebar.collapse') : tGet('sidebar.expand')
        sidebarCollapseBtn.setAttribute('aria-label', label)
        sidebarCollapseBtn.setAttribute('title', label)
        const labelEl = document.getElementById('sidebarCollapseLabel')
        if (labelEl) labelEl.textContent = label
    }

    sidebarCollapseBtn?.addEventListener('click', () => {
        state.sidebarBarExpanded = !state.sidebarBarExpanded
        store.set('sidebarBarExpanded', state.sidebarBarExpanded)
        applySidebarCollapsed(true)
    })

    // ==============================
    // SIDEBAR DRAG-N-DROP API
    // ==============================

    const sidebarDndApi = createSidebarDndApi({
        state,
        store,
        messengerList,
        moveMessengerToFolder,
        saveData,
        cloudSyncPush,
        isCloudLoggedIn: () => cloudStore.isLoggedIn()
    })

    const {
        initDrag,
        initDropTarget,
        initRootDropZone,
        loadOrder,
        reapplyOrderSoon,
        saveOrder
    } = sidebarDndApi

    // ==============================
    // PROXY API
    // ==============================
    let openSettingsRef = null

    const proxyApi = createProxyApi({
        store,
        invokeIpc,
        tGet,
        openSettings: () => {
            if (typeof openSettingsRef === 'function') openSettingsRef()
        }
    })

    const {
        initProxySection,
        updateGlobalProxyBtn,
        bind: bindProxy,
        applySavedProxyOnStart,
        openProxyModal
    } = proxyApi

    // ==============================
    // SETTINGS UI API
    // ==============================
    const settingsUiApi = createSettingsUiApi({
        store,
        invokeIpc,
        tGet,
        updateDownloadDirUI,
        initProxySection,
        initSoundPicker,
        applyFoldersEnabled,
        resetPinSetup,
        setActivePinBlock,
        getActiveWebview,
        state,
    })

    const {
        applyTheme,
        applySettings,
        collectSettings,
        openSettings,
        initSettings
    } = settingsUiApi

    openSettingsRef = openSettings

    // ==============================
    // EXTENSIONS API
    // ==============================
    // notesUiApiRef заполняется ниже, когда вызывается bindNotesUi() — сам
    // onExtensionToggle определён раньше этой точки, поэтому используем
    // отложенную ссылку вместо прямого замыкания на notesUiApi.
    let notesUiApiRef = null
    let quickRepliesApiRef = null
    let todosUiApiRef = null
    let rightbarCustomApiRef = null

    function onExtensionToggle(extId, isEnabled) {
        if (extId === 'notes') {
            notesUiApiRef?.updateButtonVisibility(); quickRepliesApiRef?.updateButtonState(); rightbarCustomApiRef?.apply()
        }
        if (extId === 'screenshot') {
            const btn = document.getElementById('screenshotBtn')
            if (btn) btn.style.display = isEnabled ? 'flex' : 'none'
        }
        if (extId === 'adblock') {
            ipcRenderer.send('update-adblock-state') // If we have a dedicated IPC
            // or just rely on store change if the main process watches it
        }
        if (extId === 'split') {
            const btn = document.getElementById('splitBtn')
            if (btn) btn.style.display = isEnabled ? 'flex' : 'none'
            const divider = document.getElementById('tqmSplitDivider')
            if (divider) divider.style.display = isEnabled ? '' : 'none'
            if (!isEnabled && state.splitMode) splitApi?.exitSplitMode?.()
        }
        if (extId === 'workspaces') {
            workspacesUiApi.setEnabled(isEnabled)
        }
        // Force refresh context menus if needed
    }

    // BUGFIX (2026-09-09, "PRO поставил ручками, а плагины/нейросеть/заметки
    // не открываются" — live user report): same revalidation the
    // startup/focus/30-min handlers below already do (updateCloudBtn +
    // updateAddButtonState + reapply*Locks + notesUiApiRef), triggered
    // specifically when the Extensions tab opens — see
    // extensions-ui.js openExtensionsSection for why that's the right
    // moment. notesUiApiRef is assigned later in this file but this
    // function isn't invoked until the user actually opens the tab, so the
    // closure sees the real value by then.
    function refreshUserAndReapply() {
        return cloudApi.refreshUser().then(() => {
            if (typeof updateCloudBtn === 'function') updateCloudBtn()
            updateAddButtonState()
            updateTrialStatusBar()
            reapplyMessengerLocks()
            reapplyExtensionLocks()
            reapplySettingsLocks()
            reapplyFolderLocks()
            reapplySoundLocks()
            notesUiApiRef?.invalidate()
            notesUiApiRef?.updateButtonVisibility(); quickRepliesApiRef?.updateButtonState(); rightbarCustomApiRef?.apply()
        })
    }

    // The tools of Settings → Расширения with a state of their own (spell checker, translator, currency) and the tools of the
    // right panel that are switched on and off there (tasks, notes, quick replies, passwords)
    const PANEL_ITEM_IDS = new Set(['todos', 'notes', 'quickReplies', 'passwords'])
    const extTools = createExtTools({
        tGet,
        invokeIpc,
        getLang: () => getCurrentLanguage() || 'ru',
        isPanelItemOn: (id) => {
            if (id === 'passwords') return (store.get('settings', {}) || {}).passwordManager !== false
            const layout = store.get('rightbarLayout', null)
            return !(Array.isArray(layout && layout.hidden) && layout.hidden.includes(id) && hasEffectivePro())
        },
        setPanelItem: (id, visible) => {
            if (!PANEL_ITEM_IDS.has(id)) return
            document.dispatchEvent(new CustomEvent('rightbar-item-toggle', { detail: { id, visible } }))
        }
    })

    const extensionsUiApi = createExtensionsUiApi({
        store,
        tGet,
        requirePro,
        onExtensionToggle,
        takeScreenshot,
        refreshUser: refreshUserAndReapply,
        extTools
    })

    const { openExtensionsSection } = extensionsUiApi

    let capturing = false
    function screenshotSource() {
        const primary = !state.splitMode || (state.splitLayout === '2col' ? state.splitFocus !== 'right' : !state.splitZoneFocus)
        const chat = primary ? document.querySelector('.aic:not([hidden])') : null
        if (chat?.checkVisibility({ visibilityProperty: true })) return chat
        const guest = getActiveWebview()
        if (guest?.checkVisibility({ visibilityProperty: true })) return guest
        return null
    }

    async function takeScreenshot(mode, whole, fromSettings) {
        if (capturing) return
        capturing = true
        let status = 'failed'
        try {
            if (mode === 'menu') {
                const labels = Object.fromEntries(['messenger', 'window', 'copy', 'save', 'both']
                    .map(key => [key, tGet('extensions.screenshot.' + key)]))
                const choice = await invokeIpc('screenshot:menu', labels)
                if (!choice) { status = 'cancelled'; return }
                mode = choice.mode
                whole = choice.kind === 'window'
            }
            if (fromSettings) document.getElementById('closeSettingsBtn')?.click()
            const source = whole ? null : screenshotSource()
            const sourceId = source?.getWebContentsId?.()
            document.body.classList.add('taking-screenshot')
            document.dispatchEvent(new CustomEvent('close-all-popups'))
            // capturePage reads the last submitted frame. On Windows the GPU
            // can still show the old popover after two animation frames.
            await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(() => setTimeout(resolve, 120))))
            if (document.hidden || document.querySelector('#lockScreen')?.getClientRects().length) return
            let target = { kind: 'window' }
            if (!whole) {
                status = 'noTarget'
                if (!source || screenshotSource() !== source) return
                const { left, top, right, bottom, width, height } = source.getBoundingClientRect()
                if (!width || !height || !source.contains(document.elementFromPoint(left + width / 2, top + height / 2))) return
                if (source.matches('webview')) {
                    if (!sourceId || sourceId !== source.getWebContentsId()) return
                    target = { kind: 'guest', id: sourceId }
                } else {
                    target = { kind: 'chat', left, top, right, bottom }
                }
            }
            const result = await invokeIpc('screenshot:capture', mode, target)
            status = result?.status || 'failed'
        } catch {
            status = 'failed'
        } finally {
            capturing = false
            document.body.classList.remove('taking-screenshot')
            if (status !== 'cancelled') showTeamNotice(tGet('extensions.screenshot.' + status), 'screenshot')
        }
    }
    extensionsUiApi.bindCamera(document.getElementById('screenshotBtn'))

    // Initial screenshot button state
    const initialExtState = store.get('extensionsState', {})
    if (initialExtState.screenshot === true) {
        const btn = document.getElementById('screenshotBtn')
        if (btn) btn.style.display = 'flex'
    }

    // Initial split button state — без этого кнопка остаётся скрытой (display:none
    // из index.html) после каждого перезапуска, даже если сплит включён в настройках:
    // onExtensionToggle('split', ...) вызывается только из обработчика change тумблера,
    // а не при старте приложения.
    if (initialExtState.split === true) {
        const btn = document.getElementById('splitBtn')
        if (btn) btn.style.display = 'flex'
        const divider = document.getElementById('tqmSplitDivider')
        if (divider) divider.style.display = ''
    }

    // ==============================
    // CHANGE ICON UI API
    // ==============================
    const changeIconUiApi = createChangeIconUiApi({
        state,
        applyI18n
    })

    const {
        openChangeIconModal,
        updateChangeIconPreview,
        readIconFile
    } = changeIconUiApi

    // ==============================
    // MESSENGER SOUND UI API
    // ==============================
    const messengerSoundUiApi = createMessengerSoundUiApi({ requirePro })
    const { openMessengerSoundModal } = messengerSoundUiApi

    // ==============================
    // ЗАГРУЗКА ДАННЫХ
    // ==============================

    // BUGFIX ("на 91% долго стоит, как будто зависла"): cloudSyncPull() ниже
    // может ждать до 30с (15с таймаут запроса + 1 ретрай в api.js) на плохой
    // сети, и до этого момента loadData() ничего не рендерит — прогресс-бар
    // застревает на fake-creep потолке 91%. Стартовый пул не обязан ждать
    // полный сетевой таймаут: если он не успел за BOOT_CLOUD_PULL_TIMEOUT_MS,
    // грузимся с локальными данными (они и так самые свежие, что видело это
    // устройство) — сам запрос не отменяется и тихо доедает в фоне.
    //
    // BUGFIX (2026-09-19, live report — "Мессенджеры почему-то через раз
    // загружает в приложении. Перезашла, поменялась тема со светлой на
    // стандартную, и не открывает даже Макс"): "тихо доедает в фоне" used
    // to mean exactly that — its result, once it finally landed, was just
    // discarded. On any launch slower than the timeout, the app would run
    // that ENTIRE session on a stale local snapshot (old theme, missing
    // messengers added elsewhere) with zero chance of correcting itself —
    // purely a coin flip repeated on every restart, matching "через раз"
    // exactly. Raised the timeout (6s was too tight — plenty of ordinary
    // launches are slower than that, not just broken ones) AND, more
    // importantly, kept listening for the real pull even after the race
    // times out: once it lands late, it's still applied — persisted to
    // store so next restart is correct even if this one wasn't, and the
    // theme (the one piece safe to reapply live without touching already-
    // rendered tabs/webviews) is re-applied immediately so this session
    // self-corrects too instead of needing yet another restart.
    const BOOT_CLOUD_PULL_TIMEOUT_MS = 15000

    function raceWithTimeout(promise, ms, fallback) {
        return new Promise((resolve) => {
            const timer = setTimeout(() => resolve(fallback), ms)
            promise.then(
                (value) => { clearTimeout(timer); resolve(value) },
                () => { clearTimeout(timer); resolve(fallback) }
            )
        })
    }

    function applyCloudBootData(rawCloudData) {
        if (!(rawCloudData?.messengers?.length > 0)) return
        // a tab this computer already has keeps its id: the sign-in of the messenger lives in the session named after it
        const cloudData = keepLocalIds(rawCloudData, store.get('messengers', []))

        // The cloud copy written before the servers were rebuilt is older than this computer's data: never apply it,
        // send the local state up instead (the same way as for unconfirmed local changes below).
        if (cloudCopyIsRolledBack(cloudData, store.get('messengers', []))) {
            console.warn('[cloud] Skipped applying cloud boot data — the cloud copy is older than the rebuild')
            setTimeout(() => {
                if (cloudStore.isLoggedIn()) cloudSyncPush().catch(() => {})
            }, 3000)
            return
        }

        // BUGFIX (2026-09-30, "разложила всё по папкам, закрыла приложение
        // принудительно, запустила и всё повываливалось из папок"): this
        // function is what actually overwrites local folders/messengers/
        // workspaces with the cloud's copy on every boot. If the PREVIOUS
        // session ended (force-kill, crash, power loss) before its last
        // local edit was ever confirmed pushed (see
        // cloudStore.getPendingLocalChanges()), the cloud's copy is stale —
        // applying it here would silently throw away real, unsynced local
        // work. Keep local authoritative this boot instead, and push it up
        // to reconcile the cloud once the app has finished starting, rather
        // than pulling the stale cloud data down.
        if (cloudStore.getPendingLocalChanges()) {
            console.warn('[cloud] Skipped applying cloud boot data — unconfirmed local changes take priority')
            setTimeout(() => {
                if (cloudStore.isLoggedIn()) cloudSyncPush().catch(() => {})
            }, 3000)
            return
        }

        store.set('messengers', cloudData.messengers.map(m => ({
            id: m.id,
            name: m.name,
            url: m.url,
            icon: m.icon || null,
            color: m.color || null,
            folderId: m.folderId || null,
            workspaceId: m.workspaceId || null,
            notifSound: m.notifSound || '__default__',
            zoomLevel: typeof m.zoomLevel === 'number' ? m.zoomLevel : 1
        })))

        store.set('folders', cloudData.folders || [])
        // BUGFIX (2026-09-14, обнаружено при добавлении прямой
        // привязки мессенджер→пространство): этот отдельный
        // fast-path загрузки при старте (см. postLoginReload
        // ветку выше) никогда не писал 'workspaces' вообще —
        // пропущено при первой версии плагина, из-за чего
        // пространства могли не переживать обычный (не
        // пост-логин) перезапуск приложения при облачном логине.
        store.set('workspaces', cloudData.workspaces || [])

        if (cloudData.settings) {
            const currentSettings = store.get('settings', {}) || {}
            const { extra, ...baseSettings } = cloudData.settings
            // Language is device-local — never let cloud overwrite it
            const merged = { ...currentSettings, ...baseSettings }
            if (currentSettings.language) merged.language = currentSettings.language
            store.set('settings', merged)
            // Restore extra settings (PIN, zoom, last active tab)
            if (extra) {
                // Блокировка: пишем в 'security' (именно там читает lock.js),
                // а не в мёртвые верхнеуровневые ключи pinEnabled/pinHash
                if (extra.pinEnabled !== undefined || extra.pinHash !== undefined || extra.lockOnHide !== undefined) {
                    const sec = store.get('security', {})
                    store.set('security', {
                        ...sec,
                        enabled:    extra.pinEnabled  !== undefined ? extra.pinEnabled  : sec.enabled,
                        hash:       extra.pinHash     !== undefined ? extra.pinHash     : sec.hash,
                        lockOnHide: extra.lockOnHide  !== undefined ? extra.lockOnHide   : sec.lockOnHide
                    })
                }
                if (extra.lockOnStartup !== undefined) store.set('lockOnStartup', extra.lockOnStartup)
                if (extra.tabZoomLevel !== undefined) {
                    const s = store.get('settings', {}) || {}
                    store.set('settings', { ...s, tabZoomLevel: extra.tabZoomLevel })
                }
                if (extra.globalProxy !== undefined) {
                    const curProxy = store.get('globalProxy', {}) || {}
                    store.set('globalProxy', { ...curProxy, ...extra.globalProxy })
                }
                if (extra.sidebarOrder !== undefined) store.set('sidebarOrder', extra.sidebarOrder)
                if (extra.menuCollapsed !== undefined) store.set('menuCollapsed', extra.menuCollapsed)
                if (extra.appZoomLevel !== undefined) store.set('appZoomLevel', extra.appZoomLevel)
                if (extra.vpnAppModes !== undefined) store.set('vpnAppModes', extra.vpnAppModes)
                if (extra.extensionsState !== undefined) store.set('extensionsState', extra.extensionsState)
                if (extra.splitLeftPctPref !== undefined) store.set('splitLeftPctPref', extra.splitLeftPctPref)
                if (extra.splitPresets !== undefined) store.set('splitPresets', extra.splitPresets)
                if (Array.isArray(extra.quickReplies)) store.set('quickReplies', extra.quickReplies)
                if (extra.todos && Array.isArray(extra.todos.lists)) store.set('todos', extra.todos)
                if (extra.pmVault) { pmSync.pending = extra.pmVault; if (typeof pmSync.apply === 'function') pmSync.apply(extra.pmVault) }
                if (extra.rightbarLayout !== undefined) store.set('rightbarLayout', extra.rightbarLayout)
                if (extra.orgAssignedFolders && typeof extra.orgAssignedFolders === 'object') store.set('orgAssignedFolders', extra.orgAssignedFolders)
                if (Array.isArray(extra.dividers)) store.set('dividers', extra.dividers)
                if (typeof extra.foldersStyle === 'string') store.set('foldersStyle', extra.foldersStyle)
                if (extra.folderColors && typeof extra.folderColors === 'object') store.set('folderColors', extra.folderColors)
                // BUGFIX ("не сохраняется выбранный мессенджер"): restore
                // last-active tab from cloud too, mirroring every other
                // extra.* field here — see switchTab()/loadData() above.
                if (extra.activeTabId !== undefined) store.set('activeTabId', extra.activeTabId)
            }
        }

        const muted = {}
        cloudData.messengers.forEach(m => {
            if (m.isMuted) muted[m.id] = true
        })
        store.set('mutedMessengers', muted)
        return true
    }

    async function loadData() {
        const postLoginReload = sessionStorage.getItem('_centrio_post_login_reload')
        if (postLoginReload) {
            sessionStorage.removeItem('_centrio_post_login_reload')
            // Данные уже записаны в store до перезагрузки — пропускаем cloud pull
        } else if (cloudStore.isLoggedIn()) {
            // Пишем данные, только что стянутые ИЗ облака — не планировать
            // автопуш этих же данных обратно (см. notifySyncedStoreWrite).
            suppressAutoCloudSync = true
            const cloudPullPromise = cloudSyncPull()
            try {
                const cloudData = await raceWithTimeout(cloudPullPromise, BOOT_CLOUD_PULL_TIMEOUT_MS, null)

                if (cloudData?.messengers?.length > 0) {
                    applyCloudBootData(cloudData)
                } else {
                    // The timeout won the race — don't let the eventual real
                    // result just vanish (see the big comment above
                    // BOOT_CLOUD_PULL_TIMEOUT_MS). suppressAutoCloudSync is
                    // already back to false by the time this fires (the
                    // `finally` below runs first), which is correct: this
                    // data genuinely came from the cloud, but store.set()'s
                    // normal auto-push-back is harmless either way since
                    // it'd just be pushing the cloud's own data back to itself.
                    signupVpnBootPreferences = cloudPullPromise.then((lateData) => {
                        if (!applyCloudBootData(lateData)) return
                        const lateTheme = lateData.settings?.theme
                        if (lateTheme && typeof applyTheme === 'function') applyTheme(hasEffectivePro() ? lateTheme : FREE_THEME)
                    }).catch(() => {})
                }
            } catch (error) {
                console.error('Cloud load error:', error)
            } finally {
                suppressAutoCloudSync = false
            }
        }

        const savedMessengers = await store.getAsync('messengers', [])
        const savedFolders = await store.getAsync('folders', [])
        const savedDividers = await store.getAsync('dividers', [])
        state.mutedMessengers = await store.getAsync('mutedMessengers', {})
        state.globalMuteAll = await store.getAsync('globalMuteAll', false)
        // The team poller can run while loadData() still waits for the cloud: folders it already created for
        // this employee (orgManaged) must survive this assignment, or the next poll draws them a second time.
        const orgFoldersSoFar = state.folders.filter((f) => f.orgManaged)
        state.folders = [...(savedFolders || []), ...orgFoldersSoFar.filter((o) => !(savedFolders || []).some((f) => f.id === o.id))]
        state.dividers = savedDividers || []
        const orgWorkspacesSoFar = state.workspaces.filter((w) => w.orgManaged)
        const savedWorkspaces = (await store.getAsync('workspaces', [])) || []
        state.workspaces = [...savedWorkspaces, ...orgWorkspacesSoFar.filter((o) => !savedWorkspaces.some((w) => w.id === o.id))]
        state.activeWorkspaceId = await store.getAsync('activeWorkspaceId', null)
        if (state.activeWorkspaceId && !state.workspaces.some(w => w.id === state.activeWorkspaceId)) {
            state.activeWorkspaceId = null
        }

        updateMuteAllBtn()

        // An employee's messengers from the team owner can arrive (via the team poll) before this point; they are not
        // in the local lists, so "nothing saved" alone must not bring the welcome screen back over them.
        const hasTeamContent = state.activeMessengers.length > 0 || state.folders.length > 0
        if (savedMessengers.length === 0 && savedFolders.length === 0 && !hasTeamContent) {
            welcomeScreen.style.display = 'flex'
            tabsContent.style.pointerEvents = 'none'
            updateStatusBar()
            return
        }

        welcomeScreen.style.display = 'none'
        tabsContent.style.pointerEvents = 'auto'

        // A folder listed twice (or an empty twin of a filled folder) used to show up twice in the sidebar.
        const folderRepair = dedupeFolders(state.folders, savedMessengers)
        if (folderRepair.removed > 0) {
            state.folders = folderRepair.folders
            store.set('folders', state.folders.filter((f) => !f.orgManaged))
            console.warn('[folders] removed ' + folderRepair.removed + ' duplicate folder(s)')
        }
        state.folders.forEach((folder) => { if (!document.getElementById(`folder-${folder.id}`)) renderFolder(folder) })
        state.dividers.forEach(renderDivider)

        const settings = await store.getAsync('settings', {})
        const foldersEnabled = settings?.foldersEnabled !== false
        if (!foldersEnabled) setTimeout(() => applyFoldersEnabled(false), 100)

        // Плагин "Рабочие пространства" (2026-09-14) — включается через
        // Расширения (extensionsState), не через отдельный тумблер настроек,
        // как foldersEnabled выше. Применяем фильтр ПОСЛЕ рендера папок
        // (renderFolder цикл выше), т.к. applyWorkspaceFilter ищет уже
        // существующие #folder-* узлы.
        setTimeout(refreshWorkspaceAccess, 100)

        savedMessengers.forEach(messenger => {
            const normalizedMessenger = {
                ...messenger,
                zoomLevel: typeof messenger.zoomLevel === 'number'
                    ? messenger.zoomLevel
                    : (store.get('tabZoomLevel', 1) || 1),
                forceDarkMode: messenger.forceDarkMode || false
            }

            state.activeMessengers.push(normalizedMessenger)

            if (normalizedMessenger.folderId) addToFolder(normalizedMessenger, normalizedMessenger.folderId)
            else addToSidebar(normalizedMessenger)

            addTab(normalizedMessenger)
            addWebview(normalizedMessenger)
        })

        // The team poll starts before this function renders the folders, so
        // an assigned messenger may already be injected into the root list.
        restoreOrgAssignedFolders()
        foldersModernRef?.refreshAll()

        if (savedMessengers.length > 0) {
            // BUGFIX ("не сохраняется выбранный мессенджер"): settings.extra.activeTabId
            // was never actually written locally by anyone (see switchTab() above) —
            // read the dedicated top-level key it now persists to instead.
            const lastActiveId = await store.getAsync('activeTabId', null)
            const tabToOpen = lastActiveId && savedMessengers.find(m => m.id === lastActiveId)
                ? lastActiveId
                : savedMessengers[0].id
            switchTab(tabToOpen)
        } else if (state.activeMessengers.length > 0 && !state.activeTabId) {
            switchTab(state.activeMessengers[0].id)
        }

        loadOrder()
        initRootDropZone()
        webviewTabsApi.loadTabOrder()

        state.activeMessengers.forEach(m => {
            state.rawUnreadCounts[m.id] = 0
            state.unreadCounts[m.id] = 0
            resetMessengerNotifyState(m.id, 0)
        })

        // BUGFIX ("бейджи пропали из сайдбара, но в трее/таскбаре число
        // верное"): main-процесс начинает опрашивать каждый webview на
        // dom-ready и шлёт первый результат почти сразу — если это случится
        // ДО того, как этот код дойдёт до сброса выше (или до того, как
        // #sidebar-<id> вообще смонтирован), первый реальный счётчик либо
        // затирается сбросом в 0 сразу после, либо просто не находит DOM-
        // элемент и молча пропадает — а поскольку main не переотправляет
        // НЕИЗМЕНИВШЕЕСЯ значение повторно, бейдж в сайдбаре так и остаётся
        // пустым навсегда, хотя state.rawUnreadCounts (и потому бейдж
        // таскбара/трея, использующий те же данные) внутри всё ещё
        // правильный. Перерисовываем ещё раз спустя паузу, когда сайдбар
        // точно смонтирован и опрос точно успел хотя бы раз отработать.
        //
        // BUGFIX #2 ("иногда всё равно не отрисовывает"): a single fixed
        // 3s shot still loses the race on a slow machine / many webviews /
        // slow network — the first real dom-ready poll can land well after
        // 3s. Repaint is idempotent and cheap (skips messengers with no
        // tracked unread count), so retry a few times at increasing delays
        // instead of gambling on one fixed timeout.
        ;[3000, 6000, 10000].forEach(delay => setTimeout(repaintAllUnreadBadges, delay))

        // SECURITY / BUGFIX (retroactive FREE-limit enforcement): re-derive
        // locks against whatever entitlement state was cached at last
        // refreshUser() — the revalidation calls below will correct this
        // shortly after if the cached plan turns out to be stale.
        reapplyMessengerLocks()
        reapplyExtensionLocks()
        reapplySettingsLocks()
        reapplyFolderLocks()

        reapplySoundLocks()

        updateStatusBar()
        // Тур — только для новых пользователей (см. ветку выше с пустым
        // welcomeScreen). Раньше он запускался и здесь, безусловно, при
        // каждом старте с уже настроенными мессенджерами — из-за этого все
        // существующие пользователи (у которых settings.onboardingSeen ещё
        // не было выставлено до этого релиза) видели тур поверх, а если
        // приложение стартовало заблокированным — тур перекрывал экран PIN
        // и блокировал вход целиком.
    }

    // ==============================
    // ПРИВЯЗКА UI / EVENTS
    // ==============================
    downloadsApi.bind()
    bindProxy()
    searchUiApi.bind()
    onboardingTourApi.bind()
    bindWebviewContextMenuActions()

    const { openAssistantSection } = bindAssistantSettingsUi({
        store,
        invokeIpc,
        tGet,
        requirePro,
        hasEffectivePro,
        refreshUser: refreshUserAndReapply
    })

    bindSettingsUi({
        store,
        ipcRenderer,
        tGet,
        openSettings,
        collectSettings,
        applyTheme,
        applySettings,
        resetPinSetup,
        setActivePinBlock,
        openPinDisableModal,
        updateLockBtn,
        requirePro,
        openExtensionsSection,
        openAssistantSection,
        replayOnboardingTour: () => onboardingTourApi.start(true)
    })

    bindLockUi({
        tGet,
        state,
        store,
        isPasswordEnabled,
        showLockScreen,
        updateLockDots,
        tryUnlock,
        showForgotPinConfirm,
        handlePinInput,
        setActivePinBlock,
        savePinClick,
        resetPinSetup,
        updateSetPinDots,
        updateDisableDots,
        tryDisablePin,
        closePinDisableModal
    })

    bindChangeIconUi({
        state,
        saveData,
        hideAllMenus,
        openChangeIconModal,
        updateChangeIconPreview,
        readIconFile,
        getMessengerById: (id) => state.activeMessengers.find(m => m.id === id)
    })

    bindMessengerSoundUi({
        state,
        saveData,
        hideAllMenus,
        previewMessengerSound,
        openMessengerSoundModal,
        getMessengerById: (id) => state.activeMessengers.find(m => m.id === id)
    })

    const appHints = createAppHints({
        store,
        tGet,
        openAchievements: async () => {
            await openCloudProfile()
            document.querySelector('[data-lk-tab="achievements"]')?.click()
        }
    })
    appHintsRef = appHints
    const milestones = createMilestones({
        store,
        cloudStore,
        cloudApi,
        getServiceCount: () => state.activeMessengers.length,
        onSynced: (data) => {
            firstSteps.closeForOldAccount(data.stats.days)
            if (data.fresh.length) appHints.showAchievements(data.fresh, data.total)
        }
    })
    milestonesRef = milestones
    const firstSteps = createFirstSteps({
        store,
        tGet,
        milestones,
        cloudStore,
        cloudApi,
        openCloudLogin,
        getServiceCount: () => state.activeMessengers.length,
        openAddMessenger: () => document.getElementById('addMessengerBtn')?.click()
    })

    bindCloudUi({
        cloudStore,
        cloudApi,
        cloudSyncPush,
        cloudSyncAfterLogin,
        tGet,
        openCloudLogin,
        openCloudProfile,
        updateAvatarInModal,
        renderLocalStats,
        openUrl: (url) => window.electronAPI?.openExternal?.(url),
        renewNow: () => authorizedInvoke('api-payments-renew-now')
    })

    milestones.start()
    firstSteps.render()

    refreshOnboardingTrial = bindOnboardingScreen({
        onFinished: () => firstSteps.start(),
        store,
        cloudApi,
        cloudStore,
        getSignupVpnTrial,
        onSignupVpnTrialStatus: updateSignupVpnDisplay,
        cloudSyncAfterLogin,
        cloudSyncPush,
        tGet,
        getCurrentLanguage,
        setCurrentLanguage,
        applyI18n,
        popularMessengers,
        addMessenger,
        updateTrialStatusBar
    })

    updateAddButtonState()
    updateTrialStatusBar()

    bindMenuUi({
        state,
        store,
        ipcRenderer,
        menuToggleBtn,
        applyMenuCollapsed,
        applyAppZoom,
        openSettings
    })

    bindTitlebarQuickMenuUi({
        state,
        isMessengerMuted,
        updateMuteIcon,
        saveData
    })

    // Do not disturb: the speaker button in the title bar and its hotkey (renderer/dnd.js).
    // The assistant turns it on and off too (renderer/assistant-tools-371.js).
    window.__centrioDnd = createDndApi({ state, store, tGet, setMuteAll, isMessengerMuted, updateMuteIcon, saveData })

    bindWindowUi({
        store,
        state,
        ipcRenderer,
        switchTab,
        showLockScreen,
        openSettings,
        exitSplitMode: () => splitApi?.exitSplitMode?.(),
        // 3.7.2: a notification click stays in the split / opens the chosen preset or window (renderer/notif-target.js)
        getSplitApi: () => splitApi,
        detachMessenger: (id) => detachedApi?.detach(id)
    })

    bindAppEvents({
        state,
        quickSearch,
        findBar,
        closeQuickSearch,
        openQuickSearch,
        closeFindBar,
        openFindBar,
        switchTab,
        applyAppZoom,
        applyTabZoom,
        openSettings,
        splitApi
    })

    bindEditModalUi({
        state,
        editModal,
        folderIcons,
        saveData,
        moveMessengerToFolder,
        renderFolder,
        addToSidebar,
        getFolderById: (id) => state.folders.find(f => f.id === id),
        getMessengerById: (id) => state.activeMessengers.find(m => m.id === id),
        applyWorkspaceFilter: workspacesUiApi.applyWorkspaceFilter,
        getWorkspaceById: workspacesUiApi.getWorkspaceById,
        updateSwitcherLabel: workspacesUiApi.updateSwitcherLabel
    })

    bindAddModalUi({
        state,
        PAGE_SIZE,
        popularMessengers,
        addModal,
        closeModal,
        openModal,
        fillMessengerGrid,
        updateScrollProgress,
        onSearchInput,
        onSearchEnter,
        addMessenger,
        requirePro,
        tGet,
        freeMessengerLimit: FREE_MESSENGER_LIMIT
    })

    bindWelcomeScreen({ state, cloudStore, popularMessengers, addMessenger, openModal, onSearchInput, onSearchEnter, tGet, retryTeamSync: () => orgTeamApi.tick() })

    ipcRenderer.on('shortcut-action', (payload) => document.dispatchEvent(new CustomEvent('centrio-shortcut', { detail: payload })))
    bindSplitFocus({ state, getSettings: () => store.get('settings', {}) || {} })
    bindShortcutsSettings({ invokeIpc, tGet, getPresets: () => (splitApi && splitApi.getPresets ? splitApi.getPresets() : []) })
    bindBatteryStatus({ invokeIpc, tGet })

    // enabled — предпочтение пользователя ("использовать VPN для этого мессенджера"),
    // не факт реального подключения. Реально показываем щит только если VPN ещё и подключён
    // (state.vpnActive), иначе бейдж вводит в заблуждение ("защищено", хотя туннель не поднят).
    function updateVpnBadge(messengerId, enabled) {
        const item = document.getElementById(`sidebar-${messengerId}`)
        if (!item) return
        const wrap = item.querySelector('.messenger-icon-wrap')
        if (!wrap) return
        const existing = wrap.querySelector('.vpn-badge')
        const show = !!enabled && !!state.vpnActive
        if (show && !existing) {
            const badge = document.createElement('span')
            badge.className = 'vpn-badge'
            badge.title = 'VPN включён'
            badge.textContent = '🛡'
            wrap.appendChild(badge)
        } else if (!show && existing) {
            existing.remove()
        }
    }

    // Перерисовать бейджи VPN у всех мессенджеров сайдбара — вызывается при каждом
    // изменении реального статуса VPN (подключение/отключение), см. bindVpnUi(onVpnStatusChange).
    async function refreshAllVpnBadges (vpnActive) {
        state.vpnActive = !!vpnActive
        const modesResult = await invokeIpc('vpn-get-app-modes').catch(() => ({ modes: {} }))
        const modes = modesResult?.modes || {}
        state.activeMessengers.forEach(m => {
            updateVpnBadge(m.id, modes[m.id] !== false)
        })
    }

    // VPN toggle для конкретного мессенджера из контекстного меню
    async function toggleMessengerVpn (messengerId) {
        const modesResult = await invokeIpc('vpn-get-app-modes').catch(() => ({ modes: {} }))
        const modes = modesResult?.modes || {}
        const current = modes[messengerId] !== false
        const newEnabled = !current
        await invokeIpc('vpn-set-app-vpn', messengerId, newEnabled).catch(() => null)
        updateVpnBadge(messengerId, newEnabled)
        refreshVpnHint()
        // BUGFIX ("статус VPN сбрасывался после выхода/входа", round 2): the
        // previous fix here pushed to the cloud right after the toggle, but
        // getSyncPayload() reads vpnAppModes via the renderer's store SHIM
        // (store.get → in-memory storeCache, populated once by hydrate() at
        // startup) — not from disk. vpn-set-app-vpn above writes straight to
        // the MAIN-process store on its own dedicated IPC channel and never
        // touches storeCache, so the push below was still reading the STALE
        // pre-toggle snapshot and re-uploading it to the cloud, unchanged.
        // The very next launch's cloudSyncPull() then pulled that stale
        // (un-toggled) copy back down and overwrote the correct on-disk
        // value — exactly the "выключил ВПН, перезашёл — снова включён"
        // report. Re-fetch the authoritative modes map from main and mirror
        // it into the shim's cache before pushing, so the cloud copy (and
        // the local disk write store.set() also performs) actually reflect
        // this toggle.
        const freshModes = await invokeIpc('vpn-get-app-modes').catch(() => null)
        if (freshModes?.modes) store.set('vpnAppModes', freshModes.modes)
        if (cloudStore.isLoggedIn()) cloudSyncPush()
    }

    // При открытии контекстного меню обновляем label VPN-пункта
    document.addEventListener('contextmenu-opened', async () => {
        const id = state.contextTargetId
        if (!id) return
        const modesResult = await invokeIpc('vpn-get-app-modes').catch(() => ({ modes: {} }))
        const modes = modesResult?.modes || {}
        const enabled = modes[id] !== false
        const label = document.getElementById('ctxVpnLabel')
        if (label) label.textContent = tGet('network.vpnCtx')
        // Ползунок показывает, использует ли мессенджер VPN
        const vpnToggle = document.getElementById('ctxVpnToggle')
        if (vpnToggle) vpnToggle.classList.toggle('on', enabled)

        const m = state.activeMessengers.find(x => x.id === id)
        document.getElementById('ctxFilesToggle')?.classList.toggle('on', (store.get('filesInWindows', {}) || {})[id] === true)
        document.getElementById('ctxKeepAwakeToggle')?.classList.toggle('on', window.__centrioHibernation?.getTabChoice(id) === 'never')
        const mediaOwn = (store.get('mediaPermissions', {}) || {})[id] || {}
        document.getElementById('ctxMicToggle')?.classList.toggle('on', mediaOwn.mic !== false)
        document.getElementById('ctxCamToggle')?.classList.toggle('on', mediaOwn.camera !== false)
    })

    // Вынесена именованной function-декларацией (а не инлайн-стрелкой прямо в
    // вызове bindContextActionsUi(), как было раньше) — теперь её же вызывает
    // и модалка рабочих пространств (createWorkspacesUiApi выше, "Новое
    // пространство"/"Переименовать" — та же нативная модалка, что и у папок/
    // мессенджеров, вместо отдельного самодельного попапа с текстовым полем,
    // который пользователь не смог найти/использовать live-проверкой
    // ("Вообще не создается рабочее пространство. Никак").
    function openEditModal() {
        editModal.classList.add('show')
        const iconPickerWrap = document.getElementById('iconPickerWrap')
        const iconPicker = document.getElementById('iconPicker')
        const isFolder = state.editMode === 'folder' || state.editMode === 'newFolder'
        const isWorkspace = state.editMode === 'workspace' || state.editMode === 'newWorkspace'
        const showIconPicker = isFolder || isWorkspace
        if (iconPickerWrap) iconPickerWrap.style.display = showIconPicker ? 'block' : 'none'
        if (showIconPicker && iconPicker && !iconPicker.dataset.inited) {
            iconPicker.dataset.inited = '1'
            iconPicker.innerHTML = ''
            Object.entries(folderIcons).forEach(([key, svg]) => {
                const item = document.createElement('div')
                item.className = 'icon-picker-item'
                item.dataset.icon = key
                item.innerHTML = svg
                // FEATURE (2026-09-14, live-запрос "иконку выбирать для
                // каждого нужно" — про рабочие пространства): пикер общий
                // для папок и пространств (переиспользует тот же набор
                // иконок и DOM), но пишет в РАЗНОЕ поле state в зависимости
                // от того, какая модалка сейчас открыта — иначе выбор
                // иконки для папки и для пространства перетирали бы друг
                // друга через одно общее selectedFolderIcon.
                item.addEventListener('click', () => {
                    iconPicker.querySelectorAll('.icon-picker-item').forEach(el => el.classList.remove('selected'))
                    item.classList.add('selected')
                    if (state.editMode === 'workspace' || state.editMode === 'newWorkspace') {
                        state.selectedWorkspaceIcon = key
                    } else {
                        state.selectedFolderIcon = key
                    }
                })
                iconPicker.appendChild(item)
            })
        }
        if (showIconPicker && iconPicker) {
            const selected = isWorkspace ? (state.selectedWorkspaceIcon || 'folder') : (state.selectedFolderIcon || 'folder')
            iconPicker.querySelectorAll('.icon-picker-item').forEach(el => {
                el.classList.toggle('selected', el.dataset.icon === selected)
            })
        }

        // Плагин "Рабочие пространства" (2026-09-14, третий пересмотр) —
        // выбор пространства для папки ИЛИ для отдельного мессенджера вне
        // папки ("пусть фильтрует и отдельные мессенджеры напрямую. Это
        // важно" — live-запрос), показывается только когда плагин включён и
        // хотя бы одно пространство существует. У мессенджера ВНУТРИ папки
        // селектор скрыт — его видимость и так решает папка, назначение
        // тут не имело бы видимого эффекта и только запутало бы. У самого
        // пространства такого поля нет — не может входить само в себя.
        const wsWrap = document.getElementById('folderWorkspaceWrap')
        const wsSelect = document.getElementById('editFolderWorkspace')
        if (wsWrap && wsSelect) {
            const pendingId = document.getElementById('saveEditBtn')?.dataset.pendingMessengerId
            const isMessengerMode = state.editMode === 'messenger'
            const targetMessenger = isMessengerMode ? state.activeMessengers.find(m => m.id === pendingId) : null
            const showWs = workspacesUiApi.isEnabled() && state.workspaces.length > 0 &&
                (isFolder || (isMessengerMode && targetMessenger && !targetMessenger.folderId))
            wsWrap.style.display = showWs ? 'block' : 'none'
            if (showWs) {
                const currentFolder = state.editMode === 'folder'
                    ? state.folders.find(f => f.id === pendingId)
                    : null
                const escOpt = (s) => { const d = document.createElement('div'); d.textContent = s ?? ''; return d.innerHTML }
                wsSelect.innerHTML = `<option value="">${escOpt(tGet('workspaces.none') || 'Без пространства')}</option>` +
                    state.workspaces.map(w => `<option value="${escOpt(w.id)}">${escOpt(w.name)}</option>`).join('')
                // FEATURE (2026-09-14, четвёртый пересмотр — "как будто ещё
                // аккаунт"): у уже существующей папки/мессенджера — их
                // реальный workspaceId. У НОВОЙ папки (editMode==='newFolder')
                // — по умолчанию активное сейчас пространство, а не пусто:
                // создание "внутри" пространства должно добавлять именно в
                // него, иначе папка тут же пропала бы из вида.
                const isNew = state.editMode === 'newFolder'
                wsSelect.value = (
                    isNew ? state.activeWorkspaceId
                        : isMessengerMode ? targetMessenger?.workspaceId
                            : currentFolder?.workspaceId
                ) || ''
            }
        }
        // editMode 'workspace'/'newWorkspace' не требует своего блока здесь —
        // модалка для него это просто имя (editName) + заголовок, оба уже
        // выставлены вызывающей стороной (workspaces-ui.js) до openEditModal().
    }

    bindContextActionsUi({
        state,
        store,
        folderIcons,
        saveData,
        hideAllMenus,
        openEditModal,
        toggleMessengerVpn,
        removeMessenger,
        detachMessenger: (id) => detachedApi?.detach(id),
        moveMessengerToFolder,
        removeFolder,
        addDivider,
        removeDivider,
        updateMuteIcon,
        getMessengerById: (id) => state.activeMessengers.find(m => m.id === id),
        getFolderById: (id) => state.folders.find(f => f.id === id),
        requirePro,
        tGet,
        ipcRenderer,
        applyWorkspaceFilter: workspacesUiApi.applyWorkspaceFilter
    })

    bindPopupBackdrop({ contentArea })

    bindSidebarShellUi({
        state,
        hideAllMenus,
        closeFolderPanel,
        toggleMuteAll,
        updateUnreadCount,
        updateMuteIcon,
        getActiveMessengers: () => state.activeMessengers,
        getRawUnreadCount: (id) => state.rawUnreadCounts[id] || 0,
        sidebarContextMenu,
        tGet
    })

    // ==============================
    // ПРАВАЯ ВСТРОЕННАЯ ПАНЕЛЬ (Ассистент / Задачи / Уведомления)
    // ==============================
    // Раскрывается вбок вместе с сайдбаром (не всплывающее окно) — у каждой
    // кнопки правого сайдбара своя секция внутри #rightPanel, открыта не
    // больше одной за раз. openRightPanel/closeRightPanel передаются в
    // todos-bind.js и app-notif-bind.js вместо их прежней логики позиционирования
    // плавающего попапа.
    const rightPanelEl = document.getElementById('rightPanel')
    const rightPanelButtons = {
        assistant: document.getElementById('assistantBtn'),
        todos: document.getElementById('todosBtn'),
        notes: document.getElementById('notesBtn'),
        quickReplies: document.getElementById('quickRepliesBtn'),
        passwords: document.getElementById('passwordsBtn'),
        notifications: document.getElementById('appNotifBtn')
    }
    const rightPanelSections = {
        assistant: document.getElementById('assistantPanel'),
        todos: document.getElementById('todosPanel'),
        notes: document.getElementById('notesPanel'),
        quickReplies: document.getElementById('quickRepliesPanel'),
        passwords: document.getElementById('passwordsPanel'),
        notifications: document.getElementById('appNotifPanel')
    }
    let rightPanelActiveKey = null

    function closeRightPanel() {
        rightPanelActiveKey = null
        rightPanelEl?.classList.remove('open')
        Object.entries(rightPanelSections).forEach(([key, el]) => {
            if (splitApi.tools.has(key)) return
            el?.classList.remove('active')
            rightPanelButtons[key]?.classList.remove('active')
        })
    }

    function openRightPanel(key) {
        if (splitApi.tools.focusTool(key)) return
        document.dispatchEvent(new CustomEvent('close-all-popups'))
        rightPanelActiveKey = key
        rightPanelEl?.classList.add('open')
        Object.entries(rightPanelSections).forEach(([k, el]) => {
            if (splitApi.tools.has(k)) return
            el?.classList.toggle('active', k === key)
            rightPanelButtons[k]?.classList.toggle('active', k === key)
        })
        // A docked panel stays open while a person works in the adjacent messenger.
        // A popup shield here would eat clicks in the chat and the floating tools menu.
        if (!document.documentElement.dataset.studio) document.dispatchEvent(new CustomEvent('popup-opened'))
    }

    function toggleRightPanel(key) {
        if (rightPanelActiveKey === key) closeRightPanel()
        else openRightPanel(key)
    }

    // Намеренно НЕ слушаем 'close-all-popups' здесь: это общее событие,
    // которым пользуется весь остальной интерфейс (контекстные меню,
    // сплит-пикеры, VPN-панель и т.д.) для закрытия СВОИХ всплывающих
    // окон при разных действиях — если бы правая панель тоже закрывалась
    // по нему, она бы схлопывалась от совершенно не связанных с ней
    // кликов где угодно в приложении. Закрытие правой панели — только
    // через повторный клик по той же иконке (toggleRightPanel выше).
    // Свой close-all-popups она по-прежнему ШЛЁТ при открытии (в
    // openRightPanel), чтобы закрыть чужие попапы — просто не подписана
    // на встречные.

    const appNotifApi = bindAppNotifUi({
        cloudStore,
        invokeIpc,
        ipcRenderer,
        authorizedInvoke,
        tGet,
        state,
        store,
        toggleMuteAll,
        switchTab,
        openRightPanel: () => toggleRightPanel('notifications'),
        closeRightPanel
    })
    if (appNotifApi?.addMessengerNotification) {
        addMessengerNotifRef = appNotifApi.addMessengerNotification
    }

    todosUiApiRef = bindTodosUi({
        getNotesApi: () => notesUiApiRef,
        store,
        tGet,
        ipcRenderer,
        openRightPanel: () => toggleRightPanel('todos'),
        closeRightPanel,
        getLang: () => getCurrentLanguage() || 'ru'
    })
    // 3.7.2: a task typed in the global quick-task window (main/services/quickTask.js) lands with the other tasks.
    ipcRenderer.on('quick-task:add', (task) => {
        if (!task || typeof task.text !== 'string') return
        const dueDate = typeof task.dueDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(task.dueDate) ? task.dueDate : null
        const priority = ['none', 'low', 'medium', 'high'].includes(task.priority) ? task.priority : 'none'
        const item = todosUiApiRef?.addTask?.({ text: task.text, dueDate, priority })
        // the quick window says "added" only after this confirmation (main/services/quickTask.js)
        if (item && typeof task.id === 'string') ipcRenderer.send('quick-task:ack', task.id)
    })
    // Quick task without PRO: Enter in its window brings up the PRO offer here (main/services/quickTask.js).
    document.addEventListener('centrio-shortcut', (e) => { if (e.detail?.action === 'proUpgrade') requirePro('calendar') })

    const quickRepliesApi = quickRepliesApiRef = bindQuickRepliesUi({
        store,
        tGet,
        invokeIpc,
        openRightPanel: () => toggleRightPanel('quickReplies'),
        closeRightPanel,
        getUserIsPro: hasEffectivePro,
        requirePro
    })

    createTabManager({ state, store, invokeIpc, switchTab, sleepTab, wakeTab })
    // Unused tabs fall asleep on their own (3.7.1); settings, the tab menu and the assistant reach it through this handle.
    window.__centrioHibernation = createHibernation({ state, store, sleepTab, isMessengerMuted })
    window.__centrioSleepTab = sleepTab
    // 3.8: «Все мессенджеры» — one list of the chats of every tab, a click opens the chat in its tab
    // PRO only (alpha testing), on by default, switched off in Settings → Все мессенджеры (renderer/all-inbox/access.js)
    // «Друг Centrio» (3.8.2): beta testing in Settings → Система and the badge in the profile
    require('./renderer/beta-program').createBetaProgram({ cloudApi, cloudStore, tGet })
    // 3.10: «Привяжите почту» in the profile of a team account that has only a login
    require('./renderer/login-account').createLoginAccountCard({ cloudApi, cloudStore, tGet })
    // 3.8.7: windows from the owner (admin → «Окна в приложении»), the Santa hat on the logo during a promotion
    {
        const isShown = (node) => {
            if (!node) return false
            const css = getComputedStyle(node)
            return css.display !== 'none' && css.visibility !== 'hidden' && css.opacity !== '0'
        }
        const BUSY = ['#startupSplash', '#lockScreen', '#onboardingTour', '.onb-screen', '.modal.show', 'dialog[open]', '.ann-overlay']
        window.__centrioAnnouncements = require('./renderer/announcements').createAnnouncements({
            store,
            invokeIpc,
            openExternal: (url) => window.electronAPI?.openExternal?.(url),
            openPricing: () => showUpgradeModal(),
            canShowNow: () => !BUSY.some((selector) => [...document.querySelectorAll(selector)].some(isShown))
        })
        window.__centrioAnnouncements.start()
    }
    const allInboxAccess = createAllInboxAccess({ store, tGet, hasEffectivePro, showUpgradeModal })
    window.__centrioAllInbox = createAllInbox({ state, switchTab, wakeTab, tGet, ipcRenderer,
        canOpen: allInboxAccess.canOpen, openInSplit: splitApi.openInboxPane, store })
    if (window.__centrioAllInbox) allInboxAccess.attach(window.__centrioAllInbox)
    // Work hours (3.7.1): outside them team messengers / the person's work services stay quiet (renderer/webview-notify.js).
    window.__centrioWorkHours = createWorkHours({ state, store })
    bindSettings371({ state, store, tGet, invokeIpc, getMorningSummary: () => window.__centrioMorningSummary })
    // The settings window in the account window's look, with a search (3.7.1)
    bindSettingsShell({ tGet })

    // What the cloud/team sync did last, a manual "Sync now" and a record of failures (shown here and in the admin panel)
    createSyncStatus({
        state,
        store,
        authorizedInvoke,
        isLoggedIn: () => cloudStore.isLoggedIn(),
        runSyncNow: async () => {
            const refreshed = await cloudApi.refreshUser().then(() => true).catch(() => false)
            window.__centrioSync?.report('account', refreshed, refreshed ? {} : { code: 'network', message: 'could not refresh account data' })
            await orgTeamApi.tick()
            await cloudSyncPush()
        }
    })

    const passwordsApi = bindPasswordsUi({
        store,
        state,
        invokeIpc,
        openRightPanel: () => toggleRightPanel('passwords'),
        closeRightPanel,
        getActivePanelKey: () => rightPanelActiveKey,
        isPro: hasEffectivePro,
        pmSync
    })
    pmSync.apply = passwordsApi.applyRemote
    if (pmSync.pending) passwordsApi.applyRemote(pmSync.pending) // a pull that finished before the panel existed
    // Over the open tab: "Вставить" for a saved password, master-password prompt, "Сохранить пароль?"
    createPmBar({
        state,
        store,
        ipcRenderer,
        invokeIpc,
        openPanel: () => openRightPanel('passwords'),
        onVaultChanged: (sync) => passwordsApi.vaultChanged(sync !== false)
    })

    rightbarCustomApiRef = bindRightbarCustom({
        store,
        tGet,
        hasEffectivePro,
        requirePro,
        closeRightPanel,
        getActivePanelKey: () => rightPanelActiveKey,
        cloudSyncPush: () => { if (cloudStore.isLoggedIn()) cloudSyncPush() }
    })

    // 2026-11-11: notes open in the middle of the screen, like the tasks, with the person's folders beside them
    const notesWindow = createNotesWindow({ tGet, authorizedInvoke, getNotesApi: () => notesUiApiRef })
    // «Все мессенджеры» (3.8.3): a task or a note made of a message, a picture saved from the conversation
    document.addEventListener('all-inbox-make', async (e) => {
        const { kind, text, from, done, pictures } = e.detail || {}
        const body = String(text || '').trim()
        if (!body && kind !== 'note') return
        const say = typeof done === 'function' ? done : () => {}
        if (kind === 'task') {
            // for today: a task with no date shows in none of the panel's tabs (Сегодня, Предстоящие, Важное)
            const d = new Date()
            const today = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
            const item = todosUiApiRef?.addTask?.({ text: body.replace(/\s+/g, ' ').slice(0, 200), dueDate: today })
            say(item ? 'Задача создана' : 'Не удалось создать задачу')
        } else if (kind === 'note') {
            try {
                notesWindow.open()
                await notesUiApiRef?.createFromText?.(from ? `Из чата «${from}»` : '', body)
                // the message's pictures go into the note as its pictures
                const pics = await Promise.resolve(pictures).catch(() => [])
                const added = Array.isArray(pics) && pics.length ? await notesUiApiRef?.addPictures?.(pics) : 0
                say(added ? `Заметка создана, картинок: ${added}` : 'Заметка создана')
            } catch { say('Не удалось создать заметку') }
        }
    })
    document.addEventListener('all-inbox-save-file', async (e) => {
        const { data, name, done, save } = e.detail || {}
        // save: «Сохранить как…» of the photo viewer — the file is saved, not opened in the reader again
        const ok = await ipcRenderer.invoke('all-inbox:save-file', { data, name, save: save === true }).catch(() => false)
        if (typeof done === 'function') {
            if (ok && ok.opened) done('Открыто в просмотрщике Centrio')
            else if (ok && typeof ok.path === 'string') {
                const parts = ok.path.split(/[\\/]/)
                parts.pop()
                done(`Файл сохранён в папку «${parts.pop() || ok.path}»`)
            }
            else if (ok === false) done('Не удалось сохранить файл')
        }
    })
    document.addEventListener('all-inbox-save-picture', async (e) => {
        const { src, name, done } = e.detail || {}
        const ok = await ipcRenderer.invoke('all-inbox:save-picture', { src, name }).catch(() => false)
        if (typeof done === 'function' && ok) done('Картинка сохранена')
    })
    // a note sent on to a chat (3.8.7): its pictures wait in the temp folder, its words and pictures go into the message
    // field of the chat the person opens next in «Все мессенджеры»
    let sendHintEl = null
    function clearSendHint() { sendHintEl?.remove(); sendHintEl = null }
    document.addEventListener('all-inbox-note-delivered', clearSendHint)
    // closed without picking a chat: the note does not wait to turn up in whichever chat is opened next time
    document.addEventListener('all-inbox-closed', () => { if (window.__centrioPendingNote) window.__centrioPendingNote = null; clearSendHint() })
    async function sendNoteToChat({ text, pictures }) {
        const files = []
        for (let i = 0; i < pictures.length; i += 1) {
            const one = await ipcRenderer.invoke('all-inbox:stash-picture', { src: pictures[i], name: `Заметка ${i + 1}` }).catch(() => null)
            if (one) files.push(one)
        }
        const skipped = pictures.length - files.length
        if (!String(text || '').trim() && !files.length) {
            clearSendHint()
            sendHintEl = document.createElement('div')
            sendHintEl.className = 'ai-send-hint'
            sendHintEl.setAttribute('role', 'status')
            sendHintEl.textContent = 'Не удалось подготовить заметку к отправке'
            document.body.append(sendHintEl)
            setTimeout(clearSendHint, 4000)
            return
        }
        window.__centrioPendingNote = { text, files }
        notesWindow.close()
        window.__centrioAllInbox?.setOpen?.(true)
        clearSendHint()
        sendHintEl = document.createElement('div')
        sendHintEl.className = 'ai-send-hint'
        sendHintEl.setAttribute('role', 'status')
        const words = document.createElement('span')
        words.textContent = skipped > 0
            ? `Выберите чат: заметка появится в его поле ввода (картинок не удалось приложить: ${skipped})`
            : 'Выберите чат: заметка появится в его поле ввода'
        const cancel = document.createElement('button')
        cancel.type = 'button'
        cancel.textContent = 'Отмена'
        cancel.addEventListener('click', () => { window.__centrioPendingNote = null; clearSendHint() })
        sendHintEl.append(words, cancel)
        document.body.append(sendHintEl)
    }
    notesUiApiRef = bindNotesUi({
        store,
        tGet,
        authorizedInvoke,
        invokeIpc,
        onSendToChat: sendNoteToChat,
        onAccountChange() {
            todosUiApiRef?.closeTaskDetail?.()
            window.__centrioPendingNote = null
            clearSendHint()
        },
        // beside an open «Все мессенджеры» chat the whole notes window (folders, list, editor) stands as a column next to
        // the conversation instead of over it (Oleg, 2026-11-13: «универсальный чат + полноценное дерево заметок»); tasks
        // open in the right panel beside them
        openRightPanel: () => notesWindow.open({ docked: document.body.classList.contains('all-inbox-chat-open') }),
        closeRightPanel: () => splitApi.tools.has('notes') ? splitApi.removeTool('notes') : notesWindow.close(),
        onNotesChange: (list) => notesWindow.notesChanged(list),
        getUserIsPro: hasEffectivePro,
        requirePro
    })

    splitApi.tools.bindPanels({
        rightPanelButtons, rightPanelSections, closeRightPanel, getActiveKey: () => rightPanelActiveKey,
        allInboxAccess, notesWindow, hasEffectivePro, todosUiApiRef, passwordsApi, store
    })

    // Ассистент — реальный чат с tool-calling (см. .claude/plans/ai-assistant.plan.md).
    // assistant-tools.js собирает allowlist инструментов (переключение
    // вкладок/задачи/настройки — то, что знает только renderer), а
    // assistant-bind.js рисует чат и гоняет пинг-понг tool-call/tool-result
    // с main/ipc/assistant.js. Сам клик по кнопке #assistantBtn вешает
    // bindAssistantUi() изнутри себя (см. её btn.addEventListener) — здесь
    // отдельный обработчик больше не нужен, в отличие от прежней заглушки.
    // Morning summary + the assistant's bubble (3.7.1); created right after the assistant panel below.
    let morningSummaryApi = null
    const assistantToolsApi = bindAssistantTools({
        state,
        store,
        tGet,
        switchTab,
        openSettings,
        invokeIpc,
        authorizedInvoke,
        getRecentNotifications: appNotifApi?.getRecentNotifications,
        searchRecentNotifications: appNotifApi?.searchRecentNotifications,
        applySettings,
        mediaPlayerApi: mediaPlayerUiApi,
        // FEATURE (2026-09-21, "научить нашу нейросеть новым функциям" —
        // live request): split presets + subscription/TEAM status — see
        // list_split_presets/apply_split_preset/get_subscription_status in
        // assistant-tools.js. getSplitApi is a getter for the same
        // forward-reference reason as elsewhere in this file (splitApi is
        // assigned well before this call, but the pattern is kept
        // consistent with webviewTabsApi's identical need above).
        getSplitApi: () => splitApi,
        cloudStore,
        hasEffectivePro,
        // 3.7.1: what was missed, tab sleep, work hours, do not disturb, restore points, quick replies
        extraTools: bindAssistantTools371({ state, store, invokeIpc, buildSummary: () => morningSummaryApi?.current() })
    })

    const assistantUiApi = bindAssistantUi({
        store,
        ipcRenderer,
        invokeIpc,
        tGet,
        toolsApi: assistantToolsApi,
        openRightPanel: () => toggleRightPanel('assistant'),
        hasEffectivePro
    })
    morningSummaryApi = window.__centrioMorningSummary = createMorningSummary({
        state,
        store,
        tGet,
        switchTab,
        assistantUi: assistantUiApi,
        openAssistant: () => openRightPanel('assistant'),
        getNotifications: () => appNotifApi?.getRecentNotifications?.() || [],
        hasEffectivePro
    })

    bindDownloadsUi({
        invokeIpc,
        ipcRenderer,
        tGet
    })

    updateSignupVpnAccount = bindVpnUi({
        invokeIpc, tGet, state, ipcRenderer,
        onVpnStatusChange: refreshAllVpnBadges,
        onSignupVpnTrialStatus: updateSignupVpnDisplay,
        authorizedInvoke,
        getAccountId: () => {
            const owner = cloudStore.isLoggedIn() ? cloudStore.getUser()?.id || null : null
            return !managedVpnAutostart || owner === signupVpnReadyOwner ? owner : null
        },
        getLanguage: getCurrentLanguage
    })

    // FEATURE (2026-09-10, TEAM owner-control epic) — background poll for
    // shared VPN / forced theme / assigned messengers / read-status stats.
    // tick() itself no-ops whenever the current user isn't an org member, so
    // it's safe to always start this regardless of login state.
    const teamTasksUi = createTeamTasksUi({
        authorizedInvoke,
        cloudStore,
        tGet,
        playSound: () => playNotifSound(),
        notify: ({ title, body }) => {
            addMessengerNotifRef?.(title, body, null, 'org-task')
            ipcRenderer.send('show-notification', { title, body, messengerId: 'org-task' })
        }
    })
    const orgTeamApi = createOrgTeamApi({
        authorizedInvoke,
        invokeIpc,
        cloudStore,
        state,
        store,
        applyTheme,
        addOrgAssignedMessenger,
        removeOrgAssignedMessenger,
        refreshAllVpnBadges,
        setCanAddOwnMessengers: (allowed) => {
            state.orgCanAddOwnMessengers = allowed
            updateAddButtonState()
        },
        setStrictMode: (strict) => applyTeamStrictMode(strict),
        onTeamEvent: (handler) => ipcRenderer.on('team-event', (data) => handler(data)),
        switchToMessenger: (id) => switchTab(id),
        setTeamQuickReplies: (replies) => { window.__centrioTeamQuickReplies = Array.isArray(replies) ? replies : []; quickRepliesApi?.setTeamReplies(replies) },
        setTeamSchedule: (value) => window.__centrioWorkHours?.setTeamSchedule(value),
        applyOrgStructure,
        refreshTeamTasks: () => teamTasksUi.refresh(),
        notifyOwnerAlert: ({ title, body }) => {
            addMessengerNotifRef?.(title, body, null, 'org-alert')
            ipcRenderer.send('show-notification', { title, body, messengerId: 'org-alert' })
        },
        tGet
    })
    // "Войти автоматически": login saved by the team owner, typed in by the main process (never shown to the employee)
    createVaultLoginBar({ state, tGet, autoLogin: (id) => orgTeamApi.vaultAutoLogin(id) })
    orgTeamApi.start()
    ipcRenderer.on('system-resume', orgTeamApi.refreshPresence)
    window.addEventListener('online', orgTeamApi.refreshPresence)
    orgTeamTickRef = () => {
        orgTeamApi.refreshPresence()
        orgTeamApi.tick()
        teamTasksUi.refresh()
    }
    bindVpnSettings({
        invokeIpc,
        tGet,
        applyI18n,
        getActiveMessengers: () => state.activeMessengers,
        onAppVpnModeChange: async (messengerId, enabled) => {
            updateVpnBadge(messengerId, enabled)
            refreshVpnHint()
            // Тот же паттерн, что и toggleMessengerVpn() выше — переключатель
            // VPN из Настроек → Сеть писал только в локальный (main-process)
            // store через отдельный IPC-канал vpn-set-app-vpn, никогда не
            // затрагивая рендерер-кэш store-шима (storeCache), из которого
            // getSyncPayload() читает vpnAppModes для облачного пуша. Пуш
            // ниже раньше молча отправлял в облако устаревший снимок без
            // этого переключения — следующий cloudSyncPull() при старте тихо
            // откатывал корректное локальное значение обратно. Подтягиваем
            // актуальную карту из main и зеркалим её в кэш шима перед пушем.
            const freshModes = await invokeIpc('vpn-get-app-modes').catch(() => null)
            if (freshModes?.modes) store.set('vpnAppModes', freshModes.modes)
            if (cloudStore.isLoggedIn()) cloudSyncPush()
        }
    })

    bindUpdater({
        ipcRenderer,
        invokeIpc,
        tGet
    })

    await advanceStartup('bindings', 68, { minStepTime: 280 })

    // ==============================
    // ПЕРВИЧНЫЙ ЗАПУСК
    // ==============================
    applySavedProxyOnStart()
    applyMenuCollapsed()
    applySidebarCollapsed()

    if (state.appZoomLevel !== 0) {
        if (window.electronAPI?.setAppZoom) {
            window.electronAPI.setAppZoom(state.appZoomLevel)
        } else {
            ipcRenderer.send('set-app-zoom', state.appZoomLevel)
        }
    }

    setInterval(() => {
        if (cloudStore.isLoggedIn()) cloudSyncPush()
    }, 5 * 60 * 1000)

    // ── Usage tracker: tell the main process WHICH messengers are on screen ──────
    // The main process owns the clock: it adds time only while the app window itself has focus
    // (see main/services/tracker.js). Here we only say which messengers those are: the active tab, or in a split every
    // visible pane (3.7.2: they are all in use at once) — never a tab that is merely open in the background.
    setInterval(() => {
        paintTitlebar(state) // cheap: redraws only when panes or focus changed
        const names = getVisibleMessengerIds(state)
            .map(id => state.activeMessengers.find(m => m.id === id)?.name)
            .filter(Boolean)
        const key = names.join('\u0001')
        if (key !== _tkLastService) {
            _tkLastService = key
            invokeIpc('tracker:set-active-service', names).catch(() => {})
        }
    }, 1000)

    setInterval(updateStatusBar, 30000)

    // Phone <-> computer: quick replies and tasks edited on the phone show up here within a minute. Skipped while a
    // change of ours is still waiting to be sent (it would be overwritten), and the writes below do not trigger a push.
    async function pullListsFromPhone() {
        try {
            if (!cloudStore.isLoggedIn() || !hasEffectivePro()) return
            if (cloudStore.getPendingLocalChanges()) return
            const lists = await cloudApi.cloudPullLists()
            if (!lists) return
            suppressAutoCloudSync = true
            try {
                const sameJson = (a, b) => JSON.stringify(a) === JSON.stringify(b)
                if (Array.isArray(lists.quickReplies) && !sameJson(lists.quickReplies, store.get('quickReplies', []) || [])) {
                    store.set('quickReplies', lists.quickReplies)
                    quickRepliesApiRef?.render()
                }
                if (lists.todos && Array.isArray(lists.todos.lists) && !sameJson(lists.todos, store.get('todos', null))) {
                    store.set('todos', lists.todos)
                    todosUiApiRef?.refresh()
                }
            } finally {
                suppressAutoCloudSync = false
            }
        } catch {}
    }
    setInterval(pullListsFromPhone, 60 * 1000)
    window.addEventListener('online', updateStatusBar)
    window.addEventListener('offline', updateStatusBar)
    // Keep the generic hint. Account and messenger names must stay private before PIN entry.
    await advanceStartup('data', 82, { minStepTime: 300 })
    // Slow creep so bar doesn't freeze at 82% during cloud sync
    let _dataProgress = 82
    const _dataCreep = setInterval(() => {
        if (_dataProgress < 91) { _dataProgress += 0.4; setStartupProgress(_dataProgress) }
    }, 200)
    try {
        await loadData()
    } catch (err) {
        console.error(err)
    } finally {
        clearInterval(_dataCreep)
    }

    // ── Восстанавливаем сплит-режим если был открыт при закрытии ──
    if (initialExtState.split === true && hasEffectivePro()) splitApi.restoreSaved()
    splitApi.renderPinnedPresets()

    require('./renderer/studio').bindStudio({
        state, splitApi, store, switchTab, contentArea, hasEffectivePro, requirePro, mediaPlayerUiApi,
        onExtensionToggle, getCurrentLanguage, detachedApi, isChatWidgetMessenger, applySettings
    })

    // Обновляем уведомления после полной загрузки (на случай если при init токена ещё не было)
    // the account (plan, team) asked again from the server, and everything that depends on it put right
    function refreshAccountNow() {
        return cloudApi.refreshUser().then(user => {
            // Wait for the current plan/team and the saved per-messenger routing preferences.
            const vpnProfileReady = () => user?.id === signupVpnReadyOwner ||
                (signupVpnBootAllowed && user?.id === bootSignupVpnOwner)
            const updateVpn = user?.id && vpnProfileReady() ? signupVpnBootPreferences.then(() => {
                if (cloudStore.getUser()?.id === user.id && vpnProfileReady()) return signupVpnProfileReady(user)
            }) : null
            if (typeof updateCloudBtn === 'function') updateCloudBtn()
            updateAddButtonState()
            updateTrialStatusBar()
            reapplyMessengerLocks()
            reapplyExtensionLocks()
            reapplySettingsLocks()
            reapplyFolderLocks()
            reapplySoundLocks()
            notesUiApiRef?.invalidate()
            notesUiApiRef?.updateButtonVisibility()
            quickRepliesApiRef?.updateButtonState()
            rightbarCustomApiRef?.apply()
            return updateVpn
        })
    }
    window.__centrioRefreshAccount = refreshAccountNow
    // the name the owner gave to the program can be put on by hand (tests, pictures of the program)
    window.__centrioApplyBrandName = applyBrandName
    if (cloudStore.isLoggedIn()) {
        appNotifApi?.fetchNotifications?.()

        // Подтягиваем актуальный план (plan/planExpiresAt) с сервера при старте —
        // до этого он читался только из локального кэша, обновляемого лишь при
        // логине/регистрации/OAuth или ручном открытии профиля (cloudBtn). Если
        // пользователь оплатил Pro на сайте, а приложение уже было запущено (или
        // было закрыто и открыто заново без повторного логина), Pro-статус в UI
        // мог оставаться устаревшим сколь угодно долго.
        refreshAccountNow()
    }

    // ...и повторяем при каждом возврате фокуса на окно — типичный сценарий:
    // пользователь нажал "Купить Pro", оплатил в открывшемся браузере, вернулся
    // в уже запущенное приложение (без перезапуска и без повторного логина).
    // Тот же паттерн already используется для уведомлений в app-notif-bind.js.
    // 2026-11-11: and every few minutes even when the window is not touched — a person put back into a team (or whose
    // plan changed) in a window left in the background kept the old account: the app behaved as the free plan and,
    // not knowing the team, never heard the team's own events either
    setInterval(() => { if (cloudStore.isLoggedIn()) refreshAccountNow() }, ACCOUNT_REFRESH_MS)
    window.addEventListener('focus', () => {
        if (cloudStore.isLoggedIn()) {
            refreshAccountNow()
        } else {
            // No account — still catch a local (no-login) trial expiring
            // while the app was open. hasEffectivePro() checks
            // localProTrialExpiresAt regardless of cloud login state, so
            // this needs no server round-trip.
            reapplyMessengerLocks()
            reapplyExtensionLocks()
            reapplySettingsLocks()
            reapplyFolderLocks()

            reapplySoundLocks()
        }
    })

    // SECURITY / BUGFIX (PRO-gating audit): the two refreshUser() calls above
    // only fire on startup and on window focus. An app left open and focused
    // for a long stretch (or simply never refocused) never re-validates the
    // cached plan against the server — if a subscription lapses (payment
    // failure on auto-renew, manual cancellation, chargeback) while the
    // window stays in front, the locally cached `plan: 'PRO'` from the last
    // successful refreshUser() would otherwise keep unlocking Pro features
    // indefinitely. Revalidate periodically regardless of focus so a lapsed
    // plan gets caught within a bounded window; harmless no-op while offline
    // (refreshUser() swallows network errors and just leaves the last-known
    // cache in place, same as before).
    const PRO_REVALIDATE_INTERVAL_MS = 30 * 60 * 1000
    setInterval(() => {
        if (cloudStore.isLoggedIn()) {
            cloudApi.refreshUser().then(() => { if (typeof updateCloudBtn === 'function') updateCloudBtn(); updateAddButtonState(); updateTrialStatusBar(); reapplyMessengerLocks(); reapplyExtensionLocks(); reapplySettingsLocks(); reapplyFolderLocks(); reapplySoundLocks(); notesUiApiRef?.invalidate(); notesUiApiRef?.updateButtonVisibility(); quickRepliesApiRef?.updateButtonState(); rightbarCustomApiRef?.apply() })
        } else {
            // Same reasoning as the focus listener above: a local trial can
            // expire while the app sits open and unfocused too.
            reapplyMessengerLocks()
            reapplyExtensionLocks()
            reapplySettingsLocks()
            reapplyFolderLocks()

            reapplySoundLocks()
        }
    }, PRO_REVALIDATE_INTERVAL_MS)

    await advanceStartup('security', 94, { minStepTime: 260 })

    // «Версия» card in Settings → Система (draws #appVersionText, #updateStatusBadge and #checkUpdatesBtn, so it comes first)
    createAboutCard({
        mount: document.getElementById('versionCard'),
        tGet,
        getLang: () => getCurrentLanguage() || 'ru',
        ipcRenderer,
        store,
        getAppVersion: () => window.electronAPI?.getAppVersion?.(),
        openHistory: () => { document.getElementById('settingsModal')?.classList.remove('show'); document.getElementById('statusVersion')?.click() }
    })

    const appVersionText = document.getElementById('appVersionText')
    const statusVersionEl = document.getElementById('statusVersion')
    const checkUpdatesBtn = document.getElementById('checkUpdatesBtn')
    const updateStatusBadge = document.getElementById('updateStatusBadge')

    if (window.electronAPI?.getAppVersion) {
        try {
            const version = await window.electronAPI.getAppVersion()
            if (appVersionText) appVersionText.textContent = `v${version}`
            if (statusVersionEl) statusVersionEl.textContent = `v${version}`
        } catch (error) {
            console.error('Не удалось получить версию приложения:', error)
        }
    }

    // ── Календарь с задачами (3.7.2): дата в статусбаре → месяц с отметками задач, задачи дня и быстрое добавление ──
    createTaskCalendar({ getTodosApi: () => todosUiApiRef, tGet, getLang: () => getCurrentLanguage() || 'ru', invokeIpc, isPro: () => hasEffectivePro(), requirePro })

    // ── Попап changelog при клике на версию в статусбаре ────────────
    ;(function initVersionPopup() {
        const versionBtn  = document.getElementById('statusVersion')
        const popup       = document.getElementById('changelogPopup')
        const closeBtn    = document.getElementById('changelogPopupClose')
        if (!versionBtn || !popup) return

        // the window with the versions on the left (renderer/changelog-window.js); it is built from the lists in index.html each time
        const backdrop = document.getElementById('changelogBackdrop')
        const changelogWindow = require('./renderer/changelog-window').createChangelogWindow({ getAppVersion: () => window.electronAPI?.getAppVersion?.() })
        async function showPopup () {
            await changelogWindow?.refresh()
            if (backdrop) backdrop.style.display = 'block'
            popup.style.display = 'flex'
            closeBtn?.focus({ preventScroll: true })
        }
        function hidePopup () {
            popup.style.display = 'none'
            if (backdrop) backdrop.style.display = 'none'
        }
        function isVisible () { return popup.style.display !== 'none' }
        document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && isVisible()) { e.stopPropagation(); hidePopup() } }, true)

        versionBtn.addEventListener('click', (e) => {
            e.stopPropagation()
            isVisible() ? hidePopup() : showPopup()
        })

        if (closeBtn) {
            closeBtn.addEventListener('click', (e) => {
                e.stopPropagation()
                hidePopup()
            })
        }

        document.addEventListener('click', (e) => {
            // the window redraws its own buttons on a click (a version, a filter), so the clicked button is already out of the
            // page when this runs: the path of the event, taken at the click, tells if the click was inside the window
            const inside = e.composedPath().includes(popup)
            if (isVisible() && !inside && e.target !== versionBtn) {
                hidePopup()
            }
        })
    })()

    // The same check from two places: the About page in settings and the version history popup.
    function bindUpdateCheck(button, statusEl) {
        if (!button || !statusEl || !window.electronAPI?.checkForUpdates) return
        button.addEventListener('click', async () => {
            statusEl.textContent = tGet('settings.statusChecking')
            statusEl.dataset.state = 'checking'
            button.disabled = true

            try {
                const result = await window.electronAPI.checkForUpdates()

                if (result?.disabled) {
                    statusEl.dataset.state = 'none'
                    statusEl.textContent = tGet('settings.statusPinned')
                } else if (result?.success) {
                    // said plainly: a newer version is found (and is being downloaded) or there is none
                    const found = result.updateInfo && result.updateInfo.version
                    const current = await Promise.resolve(window.electronAPI.getAppVersion?.()).catch(() => '') || ''
                    statusEl.dataset.state = result.available ? 'found' : 'none'
                    statusEl.textContent = result.available
                        ? tGet('settings.statusAvailable').replace('{v}', found || '')
                        : tGet('settings.statusUpToDate').replace('{v}', current || found || '')
                } else {
                    statusEl.dataset.state = 'error'
                    statusEl.textContent = tGet('settings.statusError')
                    console.error('Update check error:', result?.error)
                }
            } catch (error) {
                statusEl.textContent = tGet('settings.statusError')
                console.error(error)
            } finally {
                button.disabled = false
            }
        })
    }
    bindUpdateCheck(checkUpdatesBtn, updateStatusBadge)
    bindUpdateCheck(document.getElementById('changelogCheckUpdatesBtn'), document.getElementById('changelogUpdateStatus'))

    initSettings()
    // Восстанавливаем язык из initI18n — cloud-sync или initSettings мог перезатереть storeCache
    setCurrentLanguage(_bootLanguage)
    applyI18n()
    updateCloudBtn()
    updateLockBtn()



    // Close popup on Escape
    document.addEventListener('keydown', (e) => {
        if (e.key === 'Escape') {
            const overlay = document.getElementById('extPopupOverlay')
            if (overlay && overlay.style.display !== 'none') {
                window._closeExtPopup()
            }
        }
    })
    initProxySection()
    updateGlobalProxyBtn()
    const shouldLockOnStart = isPasswordEnabled()

    if (shouldLockOnStart) {
        await advanceStartup('security', 100, { minStepTime: 260 })
        showAppRoot()
        showLockScreen()
        document.body.classList.add('startup-locked')
        ipcRenderer.send('update-tray-menu')

        setTimeout(() => {
            hideStartupSplash()
        }, 120)

        return
    }

    await advanceStartup('done', 100, { minStepTime: 240 })

    setTimeout(() => {
        finishStartup({ locked: false })
        ipcRenderer.send('update-tray-menu')
    }, 120)
}

// ==============================
// ЗАПУСК BOOTSTRAP
// ==============================
bootstrap().catch((err) => {
    stopSplashFacts()
    console.error('Renderer bootstrap error:', err)

    const appRoot = document.getElementById('appRoot')
    const splash = document.getElementById('startupSplash')
    const stageText = document.getElementById('startupStageText')
    const status = document.getElementById('startupSlow')
    document.getElementById('startupFact')?.replaceChildren()
    document.getElementById('startupHintText')?.replaceChildren()

    if (stageText) {
        stageText.textContent = 'Ошибка запуска'
    }

    if (status) {
        status.textContent = 'Не удалось завершить загрузку. Открываем интерфейс…'
    }

    setStartupProgress(100)

    setTimeout(() => {
        if (appRoot) {
            appRoot.classList.remove('app-root-hidden')
            appRoot.classList.add('app-root-ready')
        }

        if (splash) {
            splash.classList.add('hidden')
        }
    }, 500)
})

window.showConfirmModal = function ({
  title = 'Подтверждение',
  message = 'Вы уверены?',
  confirmText = 'OK',
  cancelText = 'Отмена',
  danger = false
} = {}) {
  return new Promise((resolve) => {
    const modal = document.getElementById('confirmModal');
    const titleEl = document.getElementById('confirmTitle');
    const messageEl = document.getElementById('confirmMessage');
    const okBtn = document.getElementById('confirmOkBtn');
    const cancelBtn = document.getElementById('confirmCancelBtn');
    const closeBtn = document.getElementById('confirmCloseBtn');

    if (!modal || !titleEl || !messageEl || !okBtn || !cancelBtn || !closeBtn) {
      resolve(false);
      return;
    }

    titleEl.textContent = title;
    messageEl.textContent = message;
    okBtn.textContent = confirmText;
    cancelBtn.textContent = cancelText;

    okBtn.classList.remove('vsc-btn', 'vsc-btn-danger');
    okBtn.classList.add(danger ? 'vsc-btn-danger' : 'vsc-btn');

    let done = false;

    const cleanup = () => {
      modal.classList.remove('show');
      okBtn.removeEventListener('click', onOk);
      cancelBtn.removeEventListener('click', onCancel);
      closeBtn.removeEventListener('click', onCancel);
      modal.removeEventListener('mousedown', onOverlayClick);
      document.removeEventListener('keydown', onKeyDown);
    };

    const finish = (value) => {
      if (done) return;
      done = true;
      cleanup();
      resolve(value);
    };

    const onOk = () => finish(true);
    const onCancel = () => finish(false);

    const onOverlayClick = (e) => {
      if (e.target === modal) {
        finish(false);
      }
    };

    const onKeyDown = (e) => {
      if (!modal.classList.contains('show')) return;

      if (e.key === 'Escape') {
        e.preventDefault();
        finish(false);
      }

      if (e.key === 'Enter') {
        e.preventDefault();
        finish(true);
      }
    };

    okBtn.addEventListener('click', onOk);
    cancelBtn.addEventListener('click', onCancel);
    closeBtn.addEventListener('click', onCancel);
    modal.addEventListener('mousedown', onOverlayClick);
    document.addEventListener('keydown', onKeyDown);

    modal.classList.add('show');
    okBtn.focus();
  });
};
