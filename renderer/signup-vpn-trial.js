const STATUS_KEYS = new Map([
    ['pending', 'network.vpnTrialPending'],
    ['active', 'network.vpnTrialActive'],
    ['expired', 'network.vpnTrialExpired'],
    ['failed', 'network.vpnTrialFailed']
])
const RETRY_DELAY_MS = 10000
const STARTUP_RETRY_LIMIT = 3
const MAX_TIMEOUT_MS = 2147483647

function formatExpiry(expiry, language) {
    const options = { dateStyle: 'medium', timeStyle: 'short' }
    try { return new Intl.DateTimeFormat(language, options).format(expiry) }
    catch { return new Intl.DateTimeFormat(undefined, options).format(expiry) }
}

function isTransientFailure(response) {
    if (!response) return true
    if (response.success) return false
    return response.code === 'network' || response.status === 429 || response.status >= 500 ||
        (response.status == null && response.code == null)
}

function bindSignupVpnTrialStatus({
    card, status, getAccountId, fetchTrial, tGet, getLanguage, onLayout = () => {},
    onEntitlement = () => {}, onStatus = () => {}, watchInBackground = false,
    // Платный PRO Ultra важнее пробного: карточка «Пробный доступ истёк» его только путает.
    isPaidActive = () => false,
    schedule = setTimeout, cancel = clearTimeout, now = Date.now
}) {
    let panelOpen = false
    let accountId = null
    let generation = 0
    let statusTimer = null
    let checking = false
    let startupRetries = 0
    let cardWanted = false

    function applyCardVisibility() {
        const hidden = !cardWanted || Boolean(isPaidActive())
        if (card.hidden === hidden) return false
        card.hidden = hidden
        return true
    }

    function clearStatus() {
        generation += 1
        checking = false
        startupRetries = 0
        if (statusTimer !== null) cancel(statusTimer)
        statusTimer = null
        status.textContent = ''
        onEntitlement(false)
        cardWanted = false
        if (applyCardVisibility()) onLayout()
    }

    function scheduleUpdate(callback, delay) {
        statusTimer = schedule(() => {
            statusTimer = null
            return callback()
        }, delay)
    }

    function scheduleExpiry(expiry, trial, owner) {
        scheduleUpdate(() => {
            if (expiry > now()) return scheduleExpiry(expiry, trial, owner)
            status.textContent = tGet(STATUS_KEYS.get('expired'))
            onEntitlement(false)
            onLayout()
            onStatus({ ...trial, status: 'expired' }, owner)
        }, Math.min(Math.max(0, expiry - now()), MAX_TIMEOUT_MS))
    }

    async function refresh(retrying = false) {
        if ((!panelOpen && !watchInBackground) || !accountId || (watchInBackground && checking)) return
        const requestAccountId = accountId
        const requestGeneration = ++generation
        checking = true
        let response
        try { response = await fetchTrial() } catch {}
        if (generation !== requestGeneration || getAccountId() !== requestAccountId) return
        checking = false
        if (isTransientFailure(response) && (retrying || (watchInBackground && startupRetries < STARTUP_RETRY_LIMIT))) {
            if (!retrying) startupRetries += 1
            scheduleUpdate(() => refresh(retrying), RETRY_DELAY_MS)
            return
        }
        startupRetries = 0

        const trial = response?.success ? response.data?.trial : null
        const key = STATUS_KEYS.get(trial?.status)
        if (!key || trial.devices !== 1) {
            clearStatus()
            if (response?.success) onStatus(null, requestAccountId)
            return
        }

        const expiry = trial.status === 'active' && typeof trial.expiresAt === 'string' ? Date.parse(trial.expiresAt) : NaN
        const activeUntil = Number.isFinite(expiry) && expiry > now()
        status.textContent = activeUntil
            ? tGet('network.vpnTrialActiveUntil', { date: formatExpiry(expiry, getLanguage()) })
            : tGet(Number.isFinite(expiry) ? STATUS_KEYS.get('expired') : key)
        cardWanted = true
        applyCardVisibility()
        onEntitlement(activeUntil)
        onLayout()

        if (trial.status === 'pending') scheduleUpdate(() => refresh(true), RETRY_DELAY_MS)
        if (activeUntil) scheduleExpiry(expiry, trial, requestAccountId)
        onStatus(Number.isFinite(expiry) && !activeUntil ? { ...trial, status: 'expired' } : trial, requestAccountId)
    }

    return {
        open() {
            panelOpen = true
            if (watchInBackground && accountId === getAccountId()) {
                if (statusTimer === null) return refresh()
                return
            }
            accountId = getAccountId()
            clearStatus()
            return refresh()
        },
        close() {
            panelOpen = false
            if (!watchInBackground) clearStatus()
        },
        // Вызывается при обновлении профиля: платный доступ мог появиться или закончиться.
        paidChanged() {
            if (applyCardVisibility()) onLayout()
        },
        accountChanged() {
            const nextAccountId = getAccountId()
            if (nextAccountId === accountId) return
            accountId = nextAccountId
            clearStatus()
            return refresh()
        }
    }
}

module.exports = { bindSignupVpnTrialStatus }
