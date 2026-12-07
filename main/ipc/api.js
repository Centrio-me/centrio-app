const fs = require('fs')
const path = require('path')
const { pathToFileURL } = require('url')
const { ipcMain, app } = require('electron')
const api = require('../services/api')
const tracker = require('../services/tracker')
const entitlement = require('../services/entitlement')
const SIGNUP_VPN_TRIAL_STATUSES = new Set(['pending', 'active', 'expired', 'failed'])

// No answer at all from the server (DNS, refused, reset, timeout): the raw text was shown to people as
// "getaddrinfo ENOTFOUND api.centrio.me" on the sign-up screen (2026-12-07, PRO Ultra check).
const NETWORK_ERROR_CODES = new Set(['ENOTFOUND', 'EAI_AGAIN', 'ECONNREFUSED', 'ECONNRESET', 'ETIMEDOUT',
    'ECONNABORTED', 'ENETUNREACH', 'EHOSTUNREACH', 'EPIPE', 'ERR_NETWORK', 'ERR_SOCKET_CONNECTION_TIMEOUT'])

function normalizeError(error) {
    const status = error?.response?.status
    const data = error?.response?.data || {}
    if (!error?.response && (NETWORK_ERROR_CODES.has(error?.code) || error?.message === 'request-timeout')) {
        const { t } = require('../services/i18n')
        return { success: false, error: t('errors.network', 'No connection to the Centrio server. Check the internet and try again.'), code: 'network', status }
    }
    const message =
        data?.error ||
        data?.message ||
        error?.message ||
        'Unknown error'

    let code = data?.code || null

    if (!code) {
        if (status === 401) code = 'unauthorized'
        else if (status === 403) code = 'forbidden'
        else if (status === 400) code = 'bad_request'
        else if (status === 404) code = 'not_found'
        else if (status >= 500) code = 'server_error'
    }

    return {
        success: false,
        error: message,
        code,
        status
    }
}

// Images attached to a support ticket arrive from the renderer as { name, mime, data }. The server
// checks the real file type again; this keeps obviously wrong input from being sent at all.
const TICKET_CATEGORIES = ['support', 'idea', 'bug', 'question']
const TICKET_IMAGE_MIMES = ['image/png', 'image/jpeg', 'image/webp', 'image/gif']
const TICKET_IMAGE_MAX_COUNT = 4
const TICKET_IMAGE_MAX_BYTES = 5 * 1024 * 1024

function sanitizeTicketImages(images) {
    if (images == null) return { images: [] }
    if (!Array.isArray(images) || images.length > TICKET_IMAGE_MAX_COUNT) return { error: 'Too many images' }
    const out = []
    for (const image of images) {
        const data = image && image.data ? Buffer.from(image.data) : null
        if (!data || !data.length || data.length > TICKET_IMAGE_MAX_BYTES) return { error: 'Image is too large' }
        if (!TICKET_IMAGE_MIMES.includes(image.mime)) return { error: 'Only images are allowed' }
        out.push({ name: String(image.name || 'image').slice(0, 80), mime: image.mime, data })
    }
    return { images: out }
}

async function wrapApi(call) {
    try {
        const response = await call()
        return {
            success: true,
            data: response?.data
        }
    } catch (error) {
        return normalizeError(error)
    }
}

// SECURITY: called after every auth-ish endpoint that returns a fresh `user`
// object, so main.js persists `cloud.user` itself — the ONLY code path
// allowed to, since the generic store:set IPC channel now blocks that key
// (see PROTECTED_SET_KEYS in main.js). The renderer never gets a chance to
// substitute its own `plan` field: this only ever runs with data this
// process itself just received over TLS from the real backend.
async function wrapApiAndPersistUser(call) {
    const result = await wrapApi(call)
    if (result.success && result.data?.user) {
        entitlement.persistCloudUser(result.data.user)
    }
    return result
}

function getWebviewPreloadPath() {
    const candidates = [
        path.join(app.getAppPath(), 'webview-preload.js'),
        path.join(process.resourcesPath, 'app.asar', 'webview-preload.js'),
        path.join(process.resourcesPath, 'app', 'webview-preload.js'),
        path.resolve(__dirname, '..', '..', 'webview-preload.js')
    ]

    const found = candidates.find((filePath) => fs.existsSync(filePath))

    if (!found) {
        throw new Error(
            `webview-preload.js not found. Checked: ${candidates.join(' | ')}`
        )
    }

    return pathToFileURL(found).toString()
}

// BUGFIX ("сайдбар не сохраняется" / "возвращает старый сайдбар" after a
// full quit): renderer's cloudSyncPush() (see renderer/sidebar-dnd-bind.js,
// renderer/split.js) is fire-and-forget — it kicks off this IPC call but
// nothing on the renderer side waits for it. With closeBehavior:"quit", the
// window's 'close' handler lets Electron proceed straight into 'before-quit'.
// Before this fix, before-quit only awaited tracker.flush() — an in-flight
// api-sync-push HTTP request could get killed mid-flight when the process
// exits. The local store.set() already wrote the correct order to disk
// synchronously, but the STALE cloud copy survives; the very next launch's
// cloudSyncPull() (renderer.js loadData()) then overwrites local with that
// stale cloud data, which looks exactly like "reverted to the old sidebar".
// Track the in-flight push promise here so before-quit (registerAppEvents.js)
// can await it before actually exiting.
let pendingSyncPush = null

function waitForPendingSyncPush() {
    return pendingSyncPush || Promise.resolve()
}

function registerApiIpc() {
    ipcMain.handle('get-webview-preload-path', () => {
        return getWebviewPreloadPath()
    })

    ipcMain.handle('api-login', async (event, email, password) => {
        return wrapApiAndPersistUser(() => api.login(email, password))
    })

    ipcMain.handle('api-register', async (event, email, password, name, consent) => {
        return wrapApiAndPersistUser(() => api.register(email, password, name, consent === true))
    })

    ipcMain.handle('api-register-start', async (event, email, password, name) => {
        return wrapApi(() => api.registerStart(String(email || ''), String(password || ''), String(name || '')))
    })

    ipcMain.handle('api-register-confirm', async (event, email, code) => {
        return wrapApiAndPersistUser(() => api.registerConfirm(String(email || ''), String(code || '')))
    })

    ipcMain.handle('api-register-resend', async (event, email) => {
        return wrapApi(() => api.registerResend(String(email || '')))
    })

    ipcMain.handle('api-me', async (event, token) => {
        const result = await wrapApiAndPersistUser(() => api.me(token))
        // 3.7.4: a signed-in launch links this install to the account (once per launch, fire and forget)
        if (result.success) require('../services/visitor-tracker').linkAccount(token).catch(() => {})
        return result
    })

    ipcMain.handle('api-signup-vpn-trial', async (_event, token) => {
        const result = await wrapApi(() => api.getSignupVpnTrial(token))
        if (!result.success) {
            return { success: false, status: result.status, code: result.status === 401 ? 'unauthorized' : null }
        }
        const trial = result.data?.trial
        if (!SIGNUP_VPN_TRIAL_STATUSES.has(trial?.status) || trial.devices !== 1) {
            return { success: true, data: { trial: null } }
        }
        const expiry = typeof trial.expiresAt === 'string' ? Date.parse(trial.expiresAt) : NaN
        return {
            success: true,
            data: {
                trial: {
                    status: trial.status,
                    expiresAt: Number.isFinite(expiry) ? new Date(expiry).toISOString() : null,
                    devices: 1
                }
            }
        }
    })

    // Attach a real email to a team account that has only a login (3.10)
    ipcMain.handle('api-email-attach-start', async (event, token, email) => {
        return wrapApi(() => api.emailAttachStart(token, String(email || '')))
    })

    ipcMain.handle('api-email-attach-confirm', async (event, token, code) => {
        return wrapApi(() => api.emailAttachConfirm(token, String(code || '')))
    })

    // «Участвовать в тестировании» (3.8.2). The account is fetched again here so cloud.user (read by the updater for its
    // channel) changes at once; joining also checks for an update, so a test version that is already out comes now.
    ipcMain.handle('api-beta-set', async (event, token, enabled) => {
        if (typeof enabled !== 'boolean') return { success: false, error: 'enabled must be a boolean' }
        const result = await wrapApi(() => api.setBetaTester(token, enabled))
        if (!result.success) return result
        const me = await wrapApiAndPersistUser(() => api.me(token))
        if (enabled) require('../services/updater').checkForUpdates().catch(() => {})
        return { success: true, data: { betaTester: result.data?.betaTester === true, user: me.data?.user || null } }
    })

    ipcMain.handle('api-refresh', async (event, refreshToken) => {
        return wrapApiAndPersistUser(() => api.refresh(refreshToken))
    })

    ipcMain.handle('api-sync-push', async (event, token, arg1, arg2, arg3, arg4) => {
        const pushPromise = wrapApi(() => {
            if (
                arg1 &&
                typeof arg1 === 'object' &&
                !Array.isArray(arg1) &&
                ('messengers' in arg1 || 'folders' in arg1 || 'settings' in arg1)
            ) {
                return api.syncPush(token, arg1.messengers || [], arg1.folders || [], arg1.settings || {}, arg1.workspaces || [])
            }

            return api.syncPush(token, arg1 || [], arg2 || [], arg3 || {}, arg4 || [])
        })

        // See waitForPendingSyncPush() BUGFIX comment above.
        pendingSyncPush = pushPromise
        const result = await pushPromise
        if (pendingSyncPush === pushPromise) pendingSyncPush = null
        return result
    })

    ipcMain.handle('api-sync-pull', async (event, token) => {
        return wrapApi(() => api.syncPull(token))
    })

    ipcMain.handle('api-unread-push', async (event, token, total, byMessenger) => {
        return wrapApi(() => api.pushUnreadSummary(token, total, byMessenger))
    })

    ipcMain.handle('api-feed-push', async (event, token, items) => {
        return wrapApi(() => api.pushFeedItems(token, items))
    })

    ipcMain.handle('api-e2e-phones', async (event, token) => wrapApi(() => api.e2ePhones(token)))
    ipcMain.handle('api-e2e-confirm', async (event, token, deviceId) => wrapApi(() => api.e2eConfirmPhone(token, deviceId)))
    ipcMain.handle('api-e2e-unpair', async (event, token, deviceId) => wrapApi(() => api.e2eUnpairPhone(token, deviceId)))
    ipcMain.handle('api-e2e-replies', async (event, token) => wrapApi(() => api.e2eReplies(token)))
    ipcMain.handle('api-e2e-reply-result', async (event, token, id, status) => wrapApi(() => api.e2eReplyResult(token, id, status)))

    ipcMain.handle('api-notes-list', async (event, token, opts) => {
        return wrapApi(() => api.notesList(token, opts))
    })

    ipcMain.handle('api-notes-create', async (event, token, note) => {
        return wrapApi(() => api.notesCreate(token, note))
    })

    ipcMain.handle('api-notes-update', async (event, token, id, patch) => {
        return wrapApi(() => api.notesUpdate(token, id, patch))
    })

    ipcMain.handle('api-notes-delete', async (event, token, id) => {
        return wrapApi(() => api.notesDelete(token, id))
    })

    ipcMain.handle('api-notes-reorder', async (event, token, order) => {
        return wrapApi(() => api.notesReorder(token, order))
    })

    ipcMain.handle('api-notes-folders', async (event, token) => wrapApi(() => api.notesFolders(token)))
    ipcMain.handle('api-notes-folder-create', async (event, token, name) => wrapApi(() => api.notesFolderCreate(token, name)))
    ipcMain.handle('api-notes-folder-update', async (event, token, id, patch) => wrapApi(() => api.notesFolderUpdate(token, id, patch)))
    ipcMain.handle('api-notes-folder-delete', async (event, token, id) => wrapApi(() => api.notesFolderDelete(token, id)))

    ipcMain.handle('api-update-profile', async (event, token, data) => {
        return wrapApiAndPersistUser(() => api.updateProfile(token, data))
    })

    ipcMain.handle('api-get-stats', async (event, token) => {
        return wrapApi(() => api.getStats(token))
    })

    ipcMain.handle('api-assistant-usage', async (event, token) => {
        return wrapApi(() => api.getAssistantUsage(token))
    })

    ipcMain.handle('api-logout', async (event, token, refreshToken) => {
        void require('./vpn').revokeManagedVpn()
        return wrapApi(() => api.logout(token, typeof refreshToken === 'string' ? refreshToken : undefined))
    })

    ipcMain.handle('api-get-notifications', async (event, token) => {
        return wrapApi(() => api.getNotifications(token))
    })

    // FEATURE (2026-09-10, TEAM owner-control epic) — desktop-side reads for
    // shared VPN, forced settings, and assigned messengers; the one write is
    // read-status stats (counts/timestamps only, never message content).
    ipcMain.handle('api-org-get-vpn', async (event, token, orgId) => {
        return wrapApi(() => api.orgGetVpn(token, orgId))
    })

    ipcMain.handle('api-sync-report', async (event, token, payload) => {
        return wrapApi(() => api.syncReport(token, payload))
    })

    ipcMain.handle('api-org-get-settings', async (event, token, orgId) => {
        return wrapApi(() => api.orgGetSettings(token, orgId))
    })

    ipcMain.handle('api-org-get-messenger-assignments', async (event, token, orgId) => {
        return wrapApi(() => api.orgGetMessengerAssignments(token, orgId))
    })

    ipcMain.handle('api-org-register-device-key', async (event, token, orgId, body) => {
        return wrapApi(() => api.orgRegisterDeviceKey(token, orgId, body))
    })

    ipcMain.handle('api-org-get-credential', async (event, token, orgId, assignmentId, deviceKeyId) => {
        return wrapApi(() => api.orgGetCredential(token, orgId, assignmentId, deviceKeyId))
    })

    ipcMain.handle('api-org-get-members', async (event, token, orgId) => {
        return wrapApi(() => api.orgGetMembers(token, orgId))
    })

    ipcMain.handle('api-org-push-messenger-stats', async (event, token, orgId, stats) => {
        return wrapApi(() => api.orgPushMessengerStats(token, orgId, stats))
    })

    ipcMain.handle('api-org-push-presence', async (event, token, orgId, beat) => {
        return wrapApi(() => api.orgPushPresence(token, String(orgId || ''), beat))
    })

    ipcMain.handle('api-org-get-notes', async (event, token, orgId) => {
        return wrapApi(() => api.orgGetNotes(token, String(orgId || '')))
    })

    ipcMain.handle('api-org-read-note', async (event, token, orgId, noteId) => {
        return wrapApi(() => api.orgReadNote(token, String(orgId || ''), String(noteId || '')))
    })

    // token is null when this device signs with its own key (it may have left the team).
    ipcMain.handle('api-org-device-commands', async (event, token, deviceHeaders) => {
        return wrapApi(() => api.orgDeviceCommands(token || null, deviceHeaders || {}))
    })

    ipcMain.handle('api-org-device-command-done', async (event, token, commandId, deviceHeaders) => {
        return wrapApi(() => api.orgDeviceCommandDone(token || null, String(commandId || ''), deviceHeaders || {}))
    })

    ipcMain.handle('api-org-get-schedule', async (event, token, orgId) => {
        return wrapApi(() => api.orgGetSchedule(token, String(orgId || '')))
    })

    ipcMain.handle('api-org-get-quick-replies', async (event, token, orgId) => {
        return wrapApi(() => api.orgGetQuickReplies(token, String(orgId || '')))
    })

    ipcMain.handle('api-org-get-tasks', async (event, token, orgId) => {
        return wrapApi(() => api.orgGetTasks(token, String(orgId || '')))
    })

    ipcMain.handle('api-org-create-task', async (event, token, orgId, task) => {
        return wrapApi(() => api.orgCreateTask(token, String(orgId || ''), {
            assigneeId: String(task?.assigneeId || ''),
            title: String(task?.title || ''),
            notes: task?.notes == null ? undefined : String(task.notes),
            priority: task?.priority === 'HIGH' ? 'HIGH' : 'NORMAL',
            dueAt: task?.dueAt || null
        }))
    })

    ipcMain.handle('api-org-update-task', async (event, token, orgId, taskId, patch) => {
        const status = patch?.status === 'DONE' || patch?.status === 'OPEN' ? patch.status : undefined
        const comment = typeof patch?.comment === 'string' ? patch.comment.slice(0, 1000) : undefined
        return wrapApi(() => api.orgUpdateTask(token, String(orgId || ''), String(taskId || ''), { status, comment }))
    })

    ipcMain.handle('api-org-delete-task', async (event, token, orgId, taskId) => {
        return wrapApi(() => api.orgDeleteTask(token, String(orgId || ''), String(taskId || '')))
    })

    ipcMain.handle('api-org-get-my-structure', async (event, token, orgId) => {
        return wrapApi(() => api.orgGetMyStructure(token, String(orgId || '')))
    })

    ipcMain.handle('api-org-get-task-comments', async (event, token, orgId, taskId) => {
        return wrapApi(() => api.orgGetTaskComments(token, String(orgId || ''), String(taskId || '')))
    })

    ipcMain.handle('api-org-add-task-comment', async (event, token, orgId, taskId, body) => {
        return wrapApi(() => api.orgAddTaskComment(token, String(orgId || ''), String(taskId || ''), String(body || '').slice(0, 1000)))
    })

    ipcMain.handle('api-org-mark-tasks-seen', async (event, token, orgId) => {
        return wrapApi(() => api.orgMarkTasksSeen(token, String(orgId || '')))
    })

    ipcMain.handle('api-org-get-alerts', async (event, token, orgId, afterIso) => {
        return wrapApi(() => api.orgGetAlerts(token, String(orgId || ''), String(afterIso || '')))
    })

    // FEATURE (2026-09-21, поддержка/тикеты прямо из приложения — Pro)
    ipcMain.handle('api-tickets-list', async (event, token) => {
        return wrapApi(() => api.ticketsList(token))
    })

    ipcMain.handle('api-tickets-get', async (event, token, id) => {
        return wrapApi(() => api.ticketsGet(token, id))
    })

    ipcMain.handle('api-tickets-create', async (event, token, subject, body, category, images) => {
        const safe = sanitizeTicketImages(images)
        if (safe.error) return { success: false, error: safe.error, code: 'bad_request' }
        return wrapApi(() => api.ticketsCreate(token, subject, body, TICKET_CATEGORIES.includes(category) ? category : '', safe.images))
    })

    ipcMain.handle('api-tickets-reply', async (event, token, id, body, images) => {
        const safe = sanitizeTicketImages(images)
        if (safe.error) return { success: false, error: safe.error, code: 'bad_request' }
        return wrapApi(() => api.ticketsReply(token, id, body, safe.images))
    })

    ipcMain.handle('api-tickets-file', async (event, token, id, name) => {
        return wrapApi(() => api.ticketsFile(token, String(id || ''), String(name || '')))
    })

    ipcMain.handle('api-payments-auto-renew-status', async (event, token) => {
        return wrapApi(() => api.paymentsAutoRenewStatus(token))
    })

    ipcMain.handle('api-payments-set-auto-renew', async (event, token, enabled) => {
        return wrapApi(() => api.paymentsSetAutoRenew(token, enabled === true))
    })

    ipcMain.handle('api-payments-cancel-reason', async (event, token, reason) => {
        return wrapApi(() => api.paymentsCancelReason(token, String(reason || '')))
    })

    ipcMain.handle('api-payments-list', async (event, token) => {
        return wrapApi(() => api.paymentsList(token))
    })

    ipcMain.handle('api-achievements-get', async (event, token) => {
        return wrapApi(() => api.getAchievements(token))
    })

    ipcMain.handle('api-achievements-report', async (event, token, body) => {
        return wrapApi(() => api.reportAchievements(token, {
            keys: Array.isArray(body?.keys) ? body.keys.filter((key) => typeof key === 'string').slice(0, 30) : [],
            services: Number.isInteger(body?.services) ? body.services : 0
        }))
    })

    ipcMain.handle('api-achievements-claim', async (event, token) => {
        return wrapApi(() => api.claimAchievementReward(token))
    })

    ipcMain.handle('api-devices-list', async (event, token) => {
        return wrapApi(() => api.getDevices(token))
    })

    ipcMain.handle('api-devices-revoke', async (event, token, deviceId) => {
        return wrapApi(() => api.revokeDevice(token, encodeURIComponent(String(deviceId || ''))))
    })

    ipcMain.handle('api-devices-revoke-others', async (event, token) => {
        return wrapApi(() => api.revokeOtherDevices(token))
    })

    ipcMain.handle('api-payments-renew-now', async (event, token) => {
        return wrapApi(() => api.paymentsRenewNow(token))
    })

    // FEATURE (2026-09-11, встроенный чат-виджет — Pro)
    ipcMain.handle('api-chat-site-get', async (event, token) => {
        return wrapApi(() => api.chatSiteGet(token))
    })

    ipcMain.handle('api-chat-site-create', async (event, token, data) => {
        return wrapApi(() => api.chatSiteCreate(token, data))
    })

    ipcMain.handle('api-chat-site-update', async (event, token, siteId, data) => {
        return wrapApi(() => api.chatSiteUpdate(token, siteId, data))
    })

    ipcMain.handle('api-chat-site-conversations', async (event, token, siteId) => {
        return wrapApi(() => api.chatSiteConversations(token, siteId))
    })

    ipcMain.handle('api-chat-site-messages', async (event, token, siteId, conversationId, since) => {
        return wrapApi(() => api.chatSiteMessages(token, siteId, conversationId, since))
    })

    ipcMain.handle('api-chat-site-reply', async (event, token, siteId, conversationId, body) => {
        return wrapApi(() => api.chatSiteReply(token, siteId, conversationId, body))
    })

    ipcMain.handle('api-chat-site-set-status', async (event, token, siteId, conversationId, status) => {
        return wrapApi(() => api.chatSiteSetStatus(token, siteId, conversationId, status))
    })

    // FEATURE (2026-09-11, custom widget logo). `file` is
    // { buffer: ArrayBuffer, name: string, type: string } — Electron's IPC
    // structured-clone handles ArrayBuffer natively, so the renderer just
    // reads the picked File via FileReader.readAsArrayBuffer() and sends it
    // straight through, no base64 round-trip needed.
    ipcMain.handle('api-chat-site-upload-logo', async (event, token, siteId, file) => {
        return wrapApi(() => api.chatSiteUploadLogo(token, siteId, Buffer.from(file.buffer), file.name, file.type))
    })

    ipcMain.handle('api-chat-site-delete-logo', async (event, token, siteId) => {
        return wrapApi(() => api.chatSiteDeleteLogo(token, siteId))
    })

    ipcMain.handle('api-read-all-notifications', async (event, token) => {
        return wrapApi(() => api.readAllNotifications(token))
    })

    // SECURITY (trial-farming fix): compute hardwareId here in main — exactly
    // like api-device-trial-redeem below — and send it along with every promo
    // redemption. The renderer never supplies this value itself (nothing to
    // spoof); the server uses it to refuse a second free trial-style grant
    // on the same machine regardless of which of the two paths (anonymous
    // device trial vs. promo code on a freshly created account) was used
    // first. See landing/payments-server.js's /promo/redeem for the other
    // half of this fix.
    ipcMain.handle('api-redeem-promo', async (event, token, code) => {
        try {
            const { machineIdSync } = require('node-machine-id')
            const hardwareId = machineIdSync()
            return await wrapApi(() => api.redeemPromo(token, code, hardwareId))
        } catch (error) {
            return normalizeError(error)
        }
    })

    // Onboarding trial for users without an account — machineIdSync() with
    // no args returns node-machine-id's own SHA-256 hash of the platform
    // identifier (not the raw hardware id), so nothing identifying actually
    // leaves the device. Renders "one trial per machine" server-side by
    // that hash instead of "one trial per userId" like PRO14 above.
    ipcMain.handle('api-device-trial-redeem', async () => {
        try {
            const { machineIdSync } = require('node-machine-id')
            const hardwareId = machineIdSync()
            const result = await wrapApi(() => api.deviceTrialRedeem(hardwareId))
            // SECURITY: main persists the trial expiry itself (same rationale as
            // wrapApiAndPersistUser above) — localProTrialExpiresAt is blocked
            // on the generic store:set channel, see PROTECTED_SET_KEYS in main.js.
            if (result.success && typeof result.data?.expiresAt === 'string') {
                entitlement.persistTrialExpiry(result.data.expiresAt)
            }
            return result
        } catch (error) {
            return normalizeError(error)
        }
    })

    ipcMain.handle('api-yandex-desktop', async (event, accessToken) => {
        return wrapApiAndPersistUser(() => api.yandexDesktop(accessToken))
    })

    ipcMain.handle('api-vk-desktop', async (event, accessToken, userId) => {
        return wrapApiAndPersistUser(() => api.vkDesktop(accessToken, userId))
    })

    // ── Tracker IPC ──────────────────────────────────────────────
    // Renderer reports active-tab time every 5 min or on tab switch
    ipcMain.handle('tracker:service-time', async (event, { service, serviceTime }) => {
        try {
            tracker.addServiceTime(service, serviceTime)
            return { success: true }
        } catch {
            return { success: false }
        }
    })

    // Renderer says which messenger has the focus; the clock itself runs in main/services/tracker.js
    ipcMain.handle('tracker:set-active-service', async (event, name) => {
        try {
            // 3.7.2: a split sends the names of every visible pane; older renderers send one name
            if (Array.isArray(name)) tracker.setActiveServices(name.slice(0, 8))
            else tracker.setActiveService(typeof name === 'string' ? name : null)
            return { success: true }
        } catch {
            return { success: false }
        }
    })

    // Renderer reports message sent
    ipcMain.handle('tracker:msg-sent', async () => {
        tracker.addMsgSent(1)
        return { success: true }
    })

    // Renderer reports notification received (optionally tied to a service
    // name, e.g. 'Telegram', so the dashboard's per-service breakdown works)
    ipcMain.handle('tracker:notif', async (event, count = 1, service = null) => {
        tracker.addNotif(count, service)
        return { success: true }
    })

    // Renderer reports a message received (inferred from a site notification
    // firing — the closest reliable, source-agnostic signal we have across
    // arbitrary messenger web content)
    ipcMain.handle('tracker:msg-received', async (event, count = 1) => {
        tracker.addMsgReceived(count)
        return { success: true }
    })

    ipcMain.on('update-adblock-state', () => {
        const { updateAllSessions } = require('../services/adblock')
        updateAllSessions()
    })
}

module.exports = registerApiIpc
// SECURITY: exported so main/bootstrap/registerAppEvents.js can pin the
// expected <webview> preload path in its will-attach-webview validation
// (see that file for why this matters) without duplicating the candidate-path
// resolution logic here.
module.exports.getWebviewPreloadPath = getWebviewPreloadPath
// Exported so main/bootstrap/registerAppEvents.js's before-quit handler can
// await any in-flight cloud sync push (sidebar reorder / split presets)
// before the process actually exits — see waitForPendingSyncPush() BUGFIX
// comment above.
module.exports.waitForPendingSyncPush = waitForPendingSyncPush
