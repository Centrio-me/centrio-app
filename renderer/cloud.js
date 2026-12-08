const LOGOUT_PUSH_TIMEOUT_MS = 5000
const PROFILE_LOCAL_STORAGE_KEYS = ['centrio-add-recent', 'centrio-dismissed-notifs', 'centrio.lockThrottle', 'centrio-org-alerts-seen-at', 'centrio.syncOutbox']

function createCloudStore(store) {
    return {
        getToken: () => store.get('cloud.accessToken', null),
        getRefresh: () => store.get('cloud.refreshToken', null),
        getUser: () => store.get('cloud.user', null),
        getLastSyncAt: () => store.get('cloud.lastSyncAt', null),
        getLastSyncError: () => store.get('cloud.lastSyncError', null),

        // BUGFIX (2026-09-30, live report — "разложила всё по папкам,
        // закрыла приложение принудительно, запустила и всё повываливалось
        // из папок"): local edits (folders, messenger order, etc.) are
        // written to disk immediately, but the matching cloud push is async
        // (debounced + a real network round-trip) and never awaited by any
        // caller. A hard kill (Task Manager "End Task", not the app's own
        // Выход) skips before-quit entirely, so that push can simply never
        // happen. On the NEXT launch, loadData()/applyCloudBootData() pulls
        // from the cloud and unconditionally overwrites local folders/
        // messengers/workspaces with whatever the cloud last had — which is
        // now the stale, pre-reorganization snapshot, silently destroying
        // the local work that never made it to the server. See usage in
        // notifySyncedStoreWrite() (renderer.js) and loadData() below.
        getPendingLocalChanges: () => store.get('cloud.pendingLocalChanges', false),
        setPendingLocalChanges: (value) => store.set('cloud.pendingLocalChanges', !!value),

        setAuth: (user, accessToken, refreshToken) => {
            // SECURITY: 'cloud.user' is a protected, main-process-owned key
            // (see PROTECTED_SET_KEYS in main.js) — main already persisted it
            // to disk itself, from the same server response this `user` came
            // from, before this code ever runs. Only mirror it into the
            // renderer's local read-cache here (setLocal), don't try to
            // store.set() it again — that would just be rejected.
            store.setLocal('cloud.user', user)
            // Tokens stored encrypted via OS safeStorage (DPAPI/Keychain/libsecret)
            store.secureSet('cloud.accessToken', accessToken)
            store.secureSet('cloud.refreshToken', refreshToken)
        },

        setUser: (user) => {
            store.setLocal('cloud.user', user)
        },

        setLastSyncAt: (value) => {
            store.set('cloud.lastSyncAt', value)
        },

        setLastSyncError: (value) => {
            if (value) store.set('cloud.lastSyncError', value)
            else store.delete('cloud.lastSyncError')
        },

        clear: () => {
            store.delete('cloud.user')
            store.delete('cloud.accessToken')
            store.delete('cloud.refreshToken')
            store.delete('cloud.lastSyncAt')
            store.delete('cloud.lastSyncError')
        },

        isLoggedIn: () => !!store.get('cloud.accessToken', null)
    }
}

function createCloudApi({
    store,
    cloudStore,
    invokeIpc,
    getSyncPayload,
    onAuthUpdated
}) {
    let refreshPromise = null

    function isUnauthorizedResult(result) {
        if (!result || result.success !== false) return false

        const errorText = String(result.error || '').toLowerCase()
        const codeText = String(result.code || '').toLowerCase()

        return (
            codeText === 'unauthorized' ||
            codeText === 'token_expired' ||
            codeText === 'invalid_token' ||
            errorText.includes('unauthorized') ||
            errorText.includes('jwt expired') ||
            errorText.includes('token expired') ||
            errorText.includes('invalid token') ||
            errorText.includes('forbidden')
        )
    }

    function applyAuthData(data) {
        if (!data) return false

        const currentUser = cloudStore.getUser()
        const nextUser = data.user || currentUser || null
        const nextAccessToken = data.accessToken || cloudStore.getToken()
        const nextRefreshToken = data.refreshToken || cloudStore.getRefresh()

        if (!nextAccessToken) return false

        cloudStore.setAuth(nextUser, nextAccessToken, nextRefreshToken)

        if (typeof onAuthUpdated === 'function') {
            onAuthUpdated(nextUser)
        }

        return true
    }

    function forceLogout() {
        // The most confusing failure of all: the app signs out by itself and everything from the account disappears.
        window.__centrioSync?.report('account', false, { code: 'session_expired', message: 'forced logout (token refresh failed)' })
        cloudStore.clear()
        if (typeof onAuthUpdated === 'function') onAuthUpdated(null)
    }

    // Resolves 'ok' | 'rejected' | 'transient'.
    //  - 'rejected': the server itself says this session is invalid or expired (401/403) — the only case that signs the user out;
    //  - 'transient': no connection, a timeout, a busy server (429/5xx) or an unreadable answer — the session may well be fine,
    //    so the user stays signed in and we simply try again. (Before, ANY failure here signed the user out for good: a
    //    laptop that woke up before its network, or a VPN that was still connecting, cost the employee their whole account.)
    async function cloudRefreshToken() {
        if (refreshPromise) return refreshPromise

        refreshPromise = (async () => {
            try {
                const refresh = cloudStore.getRefresh()
                if (!refresh) return 'rejected'

                const result = await invokeIpc('api-refresh', refresh)
                if (!result.success) return (result.status === 401 || result.status === 403) ? 'rejected' : 'transient'

                const data = result.data || {}
                if (!data.accessToken) return 'transient'

                applyAuthData(data)
                return 'ok'
            } catch {
                return 'transient'
            } finally {
                refreshPromise = null
            }
        })()

        return refreshPromise
    }

    let retryTimer = null
    function scheduleRefreshRetry() {
        if (retryTimer) return
        retryTimer = setTimeout(() => {
            retryTimer = null
            if (cloudStore.getRefresh()) cloudRefreshToken().catch(() => {})
        }, 30 * 1000)
    }

    async function authorizedInvoke(channel, ...args) {
        const token = cloudStore.getToken()
        if (!token) {
            return {
                success: false,
                error: 'Not authenticated',
                code: 'unauthorized'
            }
        }

        let result = await invokeIpc(channel, token, ...args)
        if (result.success) return result

        if (!isUnauthorizedResult(result)) return result

        const outcome = await cloudRefreshToken()
        if (outcome === 'transient') {
            window.__centrioSync?.report('account', false, { code: 'network', message: 'could not reach the server to renew the session; staying signed in' })
            scheduleRefreshRetry()
            return { success: false, error: 'Server unreachable', code: 'network' }
        }
        if (outcome !== 'ok') {
            forceLogout()
            return {
                success: false,
                error: 'Session expired',
                code: 'session_expired'
            }
        }

        const nextToken = cloudStore.getToken()
        if (!nextToken) {
            forceLogout()
            return {
                success: false,
                error: 'Session expired',
                code: 'session_expired'
            }
        }

        result = await invokeIpc(channel, nextToken, ...args)
        if (!result.success && isUnauthorizedResult(result)) {
            forceLogout()
            return {
                success: false,
                error: 'Session expired',
                code: 'session_expired'
            }
        }

        return result
    }

    async function cloudSyncPush() {
        try {
            if (!cloudStore.getToken()) {
                return {
                    success: false,
                    error: 'Not authenticated',
                    code: 'unauthorized'
                }
            }

            const payload = getSyncPayload()
            const result = await authorizedInvoke(
                'api-sync-push',
                payload.messengers,
                payload.folders,
                payload.settings,
                payload.workspaces
            )

            if (result.success) {
                cloudStore.setLastSyncAt(new Date().toISOString())
                cloudStore.setLastSyncError(null)
                // The cloud now genuinely has this device's latest local
                // edit — see getPendingLocalChanges() above for why this
                // matters on the next boot.
                cloudStore.setPendingLocalChanges(false)
                window.__centrioSync?.report('push', true)
            } else {
                cloudStore.setLastSyncError(result.error || 'Sync push failed')
                window.__centrioSync?.report('push', false, { code: result.code || result.status || 'error', message: result.error })
            }

            return result
        } catch (e) {
            console.error('cloudSyncPush error:', e)
            cloudStore.setLastSyncError(e?.message || 'Sync push failed')
            window.__centrioSync?.report('push', false, { code: 'network', message: e?.message })
            return {
                success: false,
                error: e?.message || 'Sync push failed'
            }
        }
    }

    async function cloudPushUnreadSummary(total, byMessenger) {
        try {
            if (!cloudStore.getToken()) return { success: false, error: 'Not authenticated', code: 'unauthorized' }
            return await authorizedInvoke('api-unread-push', total, byMessenger)
        } catch (e) {
            console.error('cloudPushUnreadSummary error:', e)
            return { success: false, error: e?.message || 'Unread summary push failed' }
        }
    }

    // Whether the server wants notification texts for the phone's feed. It does only after the user switched the feed
    // on in the mobile app; while it does not, ask again at most once in a few minutes instead of on every message.
    const FEED_RECHECK_MS = 5 * 60 * 1000
    let feedWanted = null
    let feedCheckedAt = 0

    async function cloudPushFeedItem(item) {
        try {
            if (!cloudStore.getToken()) return { success: false, error: 'Not authenticated', code: 'unauthorized' }
            if (feedWanted === false && Date.now() - feedCheckedAt < FEED_RECHECK_MS) return { success: true, skipped: true }
            const result = await authorizedInvoke('api-feed-push', [item])
            if (result && result.success) {
                feedWanted = result.data?.enabled !== false
                feedCheckedAt = Date.now()
            }
            return result
        } catch (e) {
            console.error('cloudPushFeedItem error:', e)
            return { success: false, error: e?.message || 'Feed push failed' }
        }
    }

    // Just the two lists the phone also edits (quick replies, tasks), read from the cloud without touching the
    // "last sync" bookkeeping. Null when there is nothing usable.
    async function cloudPullLists() {
        try {
            if (!cloudStore.getToken()) return null
            const result = await authorizedInvoke('api-sync-pull')
            if (!result || !result.success) return null
            const extra = result.data?.settings?.extra
            if (!extra || typeof extra !== 'object') return null
            return { quickReplies: Array.isArray(extra.quickReplies) ? extra.quickReplies : null, todos: extra.todos || null }
        } catch (e) {
            return null
        }
    }

    // The server side of the phone link, with the same token renewal as every other call.
    const E2E_OPS = new Set(['phones', 'confirm', 'unpair', 'replies', 'reply-result'])
    async function cloudE2e(op, ...args) {
        if (!E2E_OPS.has(op) || !cloudStore.getToken()) return { success: false, error: 'Not authenticated', code: 'unauthorized' }
        try {
            return await authorizedInvoke('api-e2e-' + op, ...args)
        } catch (e) {
            return { success: false, error: e?.message || 'E2E call failed' }
        }
    }

    async function cloudSyncPull() {
        try {
            if (!cloudStore.getToken()) return null

            const result = await authorizedInvoke('api-sync-pull')
            if (!result.success) {
                cloudStore.setLastSyncError(result.error || 'Sync pull failed')
                window.__centrioSync?.report('pull', false, { code: result.code || result.status || 'error', message: result.error })
                return null
            }

            cloudStore.setLastSyncAt(new Date().toISOString())
            cloudStore.setLastSyncError(null)
            window.__centrioSync?.report('pull', true)
            return result.data
        } catch (e) {
            cloudStore.setLastSyncError(e?.message || 'Sync pull failed')
            window.__centrioSync?.report('pull', false, { code: 'network', message: e?.message })
            return null
        }
    }

    async function login(email, password) {
        const result = await invokeIpc('api-login', email, password)
        if (!result.success) return result

        const data = result.data || {}
        applyAuthData(data)
        cloudStore.setLastSyncError(null)

        return result
    }

    async function register(email, password, name, consent) {
        const result = await invokeIpc('api-register', email, password, name, consent === true)
        if (!result.success) return result

        const data = result.data || {}
        applyAuthData(data)
        cloudStore.setLastSyncError(null)

        return result
    }

    // Registration by email: the server mails a 6-digit code (start), the account is created only after the
    // code is entered (confirm). The tokens arrive with the confirm answer, exactly like a normal register.
    async function registerStart(email, password, name) {
        return invokeIpc('api-register-start', email, password, name)
    }

    async function registerResend(email) {
        return invokeIpc('api-register-resend', email)
    }

    async function registerConfirm(email, code) {
        const result = await invokeIpc('api-register-confirm', email, code)
        if (!result.success) return result

        const data = result.data || {}
        applyAuthData(data)
        cloudStore.setLastSyncError(null)

        return result
    }

    async function oauthGoogle() {
        const result = await invokeIpc('oauth-google')
        if (!result.success) return result

        const data = result.data || {}
        applyAuthData(data)
        cloudStore.setLastSyncError(null)

        return result
    }

    async function oauthYandex() {
        const result = await invokeIpc('oauth-yandex')
        if (!result.success) return result

        const data = result.data || {}
        applyAuthData(data)
        cloudStore.setLastSyncError(null)

        return result
    }

    const getAchievements = () => authorizedInvoke('api-achievements-get')
    const reportAchievements = (body) => authorizedInvoke('api-achievements-report', body)
    const claimAchievementReward = () => authorizedInvoke('api-achievements-claim')

    // onReady gets the QR code as soon as the server has made it, then this waits for the confirmation in the bot.
    async function oauthTelegram(onReady) {
        const started = await invokeIpc('telegram-login-start')
        if (!started.success) return started
        onReady?.(started.data)
        const result = await invokeIpc('telegram-login-wait')
        if (!result.success) return { ...result, cancelled: result.error === 'telegram-cancelled' }

        applyAuthData(result.data || {})
        cloudStore.setLastSyncError(null)

        return result
    }

    async function updateProfile(dataPatch) {
        const result = await authorizedInvoke('api-update-profile', dataPatch)
        if (!result.success) return result

        const returnedUser = result.data?.user
        if (returnedUser) {
            cloudStore.setUser(returnedUser)
            if (typeof onAuthUpdated === 'function') onAuthUpdated(returnedUser)
            return result
        }

        const currentUser = cloudStore.getUser() || {}
        const nextUser = { ...currentUser, ...dataPatch }
        cloudStore.setUser(nextUser)

        if (typeof onAuthUpdated === 'function') onAuthUpdated(nextUser)

        return result
    }

    async function refreshUser() {
        try {
            if (!cloudStore.getToken()) return null
            const result = await authorizedInvoke('api-me')
            if (!result.success) return null
            const user = result.data?.user || result.data
            if (user && user.email) {
                cloudStore.setUser(user)
                if (typeof onAuthUpdated === 'function') onAuthUpdated(user)
                return user
            }
            return null
        } catch {
            return null
        }
    }

    async function redeemPromo(code) {
        const result = await authorizedInvoke('api-redeem-promo', code)
        if (result.success) await refreshUser()
        return result
    }

    // Signing out saves the profile and restarts the app as new; the profile returns at the next sign-in to this
    // account (main/ipc/profile.js). The cloud gets the latest changes first, but a slow network must not hold the
    // person on this screen: if it does not answer in time, the local copy still has everything.
    async function logout() {
        const userId = cloudStore.getUser()?.id
        const pushed = await Promise.race([
            cloudSyncPush().then(result => !!result?.success).catch(() => false),
            new Promise(resolve => setTimeout(() => resolve(false), LOGOUT_PUSH_TIMEOUT_MS))
        ])
        try {
            if (cloudStore.getToken()) {
                await authorizedInvoke('api-logout', cloudStore.getRefresh())
            }
        } catch {}
        for (const key of PROFILE_LOCAL_STORAGE_KEYS) {
            try { localStorage.removeItem(key) } catch {}
        }
        // the team's work sign-ins on this computer end with a sign-out the person chose (renderer/org-team.js)
        if (userId) { try { localStorage.setItem('centrio-team-signed-out', String(userId)) } catch {} }
        await invokeIpc('profile:sign-out', userId, pushed)
    }

    return {
        cloudRefreshToken,
        cloudSyncPush,
        cloudSyncPull,
        cloudPushUnreadSummary,
        cloudPushFeedItem,
        cloudPullLists,
        cloudE2e,
        login,
        register,
        registerStart,
        registerConfirm,
        registerResend,
        oauthGoogle,
        oauthYandex,
        oauthTelegram,
        getAchievements,
        reportAchievements,
        claimAchievementReward,
        openTelegramLogin: () => invokeIpc('telegram-login-open'),
        cancelTelegramLogin: () => invokeIpc('telegram-login-cancel'),
        updateProfile,
        redeemPromo,
        logout,
        refreshUser,
        authorizedInvoke
    }
}

module.exports = {
    createCloudStore,
    createCloudApi
}