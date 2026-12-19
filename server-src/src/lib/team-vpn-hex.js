// TEAM Ultra: the VPN provider (hex, api.relayhub.surf) client for employees' subscriptions.
// One subscription per employee on a 5-device plan (CENTRIO_TEAM_ULTRA_HEX_PLAN, 30 days), extended by days while
// the team keeps paying, frozen when the employee leaves or the team stops paying.
// Same provider and key as PRO Ultra (lib/hex-network-issuance.js) and the same defensive habits: every paid call
// carries a custom_id derived from our own record, so a retry after a lost answer can never pay twice.

const { createHash } = require('node:crypto')

const HEX_ORIGIN = 'https://api.relayhub.surf'
const HEX_API = HEX_ORIGIN + '/api/v1/vpn'
const MAX_RESPONSE_BYTES = 64 * 1024
const MAX_PRICE_MINOR = 2147483647
const PLAN_ID = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i
const OPAQUE_ID = /^[a-z0-9][a-z0-9_-]{0,127}$/i
const UTC_DATE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,9})?(?:Z|\+00:00)$/
const PLAN_CACHE_MS = 10 * 60 * 1000
const DAY_MS = 86400000
const MIN_STEP_DAYS = 3 // /renew-custom minimum
const MAX_STEP_DAYS = 30 // TEAM only commits up to one month at a time
const validStep = days => Number.isSafeInteger(days) && days >= MIN_STEP_DAYS && days <= MAX_STEP_DAYS

class TeamVpnError extends Error {
    constructor(code) {
        super(code)
        this.code = code
    }
}

function parseDate(value) {
    if (typeof value !== 'string' || !UTC_DATE.test(value)) throw new TeamVpnError('hex_response_unverified')
    const date = new Date(value)
    if (!Number.isFinite(date.getTime())) throw new TeamVpnError('hex_response_unverified')
    return date
}

function parseSubscriptionUrl(value) {
    try {
        if (typeof value !== 'string' || value.length > 4096) throw new Error()
        const url = new URL(value)
        if (url.origin !== HEX_ORIGIN || url.username || url.password || url.hash ||
            !url.pathname.startsWith('/sub/') || url.pathname === '/sub/') throw new Error()
        return url.href
    } catch {
        throw new TeamVpnError('hex_response_unverified')
    }
}

function failure(response) {
    const code = response.payload?.error_code
    if (response.status === 402 && code === 'insufficient_balance') return 'hex_insufficient_balance'
    if (response.status === 409 && code === 'max_charge_exceeded') return 'hex_max_charge_exceeded'
    if (response.status === 409 && code === 'custom_id_conflict') return 'hex_idempotency_conflict'
    if (response.status === 429) return 'hex_rate_limited'
    if (response.status === 401 || response.status === 403) return 'hex_access_denied'
    return 'hex_unavailable'
}

/** The external id our subscriptions carry at the provider: tells team subscriptions apart from PRO Ultra ones. */
const externalUserId = userId => 'team-' + userId

function createTeamVpnHex({ mode, apiKey, planId, devices = 5, fetchImpl = globalThis.fetch, timeoutMs = 4000, clock = () => Date.now() } = {}) {
    const test = mode === 'test'
    if (!['test', 'live'].includes(mode) || typeof apiKey !== 'string' || apiKey.length < 16 ||
        typeof planId !== 'string' || !PLAN_ID.test(planId) || !Number.isSafeInteger(devices) || devices < 1 ||
        typeof fetchImpl !== 'function') {
        throw new TypeError('invalid_team_vpn_configuration')
    }
    const plan = planId.toLowerCase()

    async function readJson(response, signal) {
        const marker = response?.headers?.get('x-sandbox')
        if (!response || response.redirected || (test ? marker !== 'true' : marker !== null && marker !== 'false')) {
            throw new TeamVpnError('hex_sandbox_unverified')
        }
        if (!response.body || Number(response.headers.get('content-length')) > MAX_RESPONSE_BYTES) {
            throw new TeamVpnError('hex_response_unverified')
        }
        const reader = response.body.getReader()
        const chunks = []
        let size = 0
        try {
            while (!signal.aborted) {
                const { done, value } = await reader.read()
                if (done) return JSON.parse(Buffer.concat(chunks, size).toString('utf8'))
                size += value.byteLength
                if (size > MAX_RESPONSE_BYTES) break
                chunks.push(value)
            }
        } finally {
            reader.cancel().catch(() => {})
        }
        throw new TeamVpnError('hex_response_unverified')
    }

    async function request(path, method = 'GET', body) {
        const controller = new AbortController()
        const timer = setTimeout(() => controller.abort(), timeoutMs)
        try {
            const headers = { accept: 'application/json', authorization: 'Bearer ' + apiKey }
            if (body !== undefined) headers['content-type'] = 'application/json'
            const response = await fetchImpl(HEX_API + path, {
                method, headers, redirect: 'error', signal: controller.signal,
                body: body === undefined ? undefined : JSON.stringify(body)
            })
            const payload = await readJson(response, controller.signal)
            return { status: response.status, ok: response.ok, payload }
        } catch (error) {
            if (error instanceof TeamVpnError) throw error
            throw new TeamVpnError('hex_unavailable')
        } finally {
            clearTimeout(timer)
        }
    }

    let planCache = null
    /** The 5-device plan as the provider sells it now: { priceMinor (USD cents for 30 days), days, devices }. */
    async function readPlan() {
        if (planCache && clock() - planCache.at < PLAN_CACHE_MS) return planCache.plan
        const result = await request('/plans')
        const found = result.ok && result.payload?.success === true && result.payload.currency === 'USD' &&
            Array.isArray(result.payload.plans)
            ? result.payload.plans.filter(p => typeof p?.plan_uuid === 'string' && p.plan_uuid.toLowerCase() === plan)
            : []
        const p = found[0]
        if (found.length !== 1 || p.devices !== devices || p.days !== MAX_STEP_DAYS ||
            !Number.isSafeInteger(p.price_minor) || p.price_minor <= 0 || p.price_minor > MAX_PRICE_MINOR) {
            throw new TeamVpnError('hex_plan_unverified')
        }
        planCache = { at: clock(), plan: { priceMinor: p.price_minor, days: p.days, devices: p.devices } }
        return planCache.plan
    }

    async function readBalance() {
        const result = await request('/balance')
        if (!result.ok || result.payload?.success !== true || result.payload.currency !== 'USD' ||
            !Number.isSafeInteger(result.payload.spendable_minor)) throw new TeamVpnError('hex_unavailable')
        return result.payload.spendable_minor
    }

    function subscriptionFrom(value, userId, subscriptionId) {
        if (!value || typeof value.subscription_id !== 'string' || !OPAQUE_ID.test(value.subscription_id) ||
            (subscriptionId !== undefined && value.subscription_id !== subscriptionId) ||
            value.external_user_id !== externalUserId(userId) ||
            typeof value.plan_uuid !== 'string' || value.plan_uuid.toLowerCase() !== plan ||
            value.is_trial === true || value.devices !== devices ||
            !['active', 'frozen', 'expired'].includes(value.status)) throw new TeamVpnError('hex_response_unverified')
        const startsAt = parseDate(value.created_at)
        const expiresAt = parseDate(value.end_date)
        if (expiresAt <= startsAt) throw new TeamVpnError('hex_response_unverified')
        return {
            id: value.subscription_id, status: value.status, startsAt, expiresAt,
            subscriptionUrl: value.status === 'active' ? parseSubscriptionUrl(value.subscription_url) : null
        }
    }

    function customId(accessId, action) {
        if (typeof accessId !== 'string' || !OPAQUE_ID.test(accessId)) throw new TeamVpnError('invalid_access')
        return createHash('sha256').update(test ? 'centrio-hex-sandbox-team-ultra-v1\0' : 'centrio-hex-live-team-ultra-v1\0')
            .update(JSON.stringify([accessId, action])).digest('hex')
    }

    async function lookupOperation(id) {
        const result = await request('/operations/' + id)
        if (result.status === 404 && result.payload?.error_code === 'operation_not_found') return null
        if (!result.ok) throw new TeamVpnError(failure(result))
        const entry = result.payload?.operation
        if (result.payload?.success !== true || entry?.custom_id !== id) throw new TeamVpnError('hex_response_unverified')
        if (entry.status === 'failed') return { failed: true }
        if (entry.status !== 'done') throw new TeamVpnError('hex_operation_pending')
        return { result: entry.result }
    }

    // A paid call: look for an earlier attempt first, submit, and on a lost answer look again.
    async function submitPaid(path, body, prepare) {
        const prior = await lookupOperation(body.custom_id)
        if (prior?.result) return prior.result
        if (prior && !prior.failed) throw new TeamVpnError('hex_response_unverified')
        if (prepare) body = { ...body, ...await prepare() }
        let response
        try { response = await request(path, 'POST', body) } catch (error) {
            if (error.code === 'hex_sandbox_unverified') throw error
        }
        if (response?.ok) return response.payload
        if (response && response.status < 500 && response.payload?.error_code !== 'operation_in_progress') {
            throw new TeamVpnError(failure(response))
        }
        const recovered = await lookupOperation(body.custom_id)
        if (!recovered?.result) throw new TeamVpnError('hex_unavailable')
        return recovered.result
    }

    function paidResult(payload, id, cap) {
        const charge = payload?.charged_minor
        if (payload?.success !== true || payload.custom_id !== id || !Number.isSafeInteger(charge) || charge < 0 ||
            charge > cap || (payload.currency !== undefined && payload.currency !== 'USD')) {
            throw new TeamVpnError('hex_response_unverified')
        }
        return charge
    }

    /** Opens a subscription for an employee. accessId is our TeamVpnAccess row: the same row never pays twice. */
    async function issue({ accessId, userId }) {
        if (typeof userId !== 'string' || !OPAQUE_ID.test(userId)) throw new TeamVpnError('invalid_access')
        const { priceMinor } = await readPlan()
        const id = customId(accessId, 'create')
        const payload = await submitPaid('/subscriptions', {
            external_user_id: externalUserId(userId), plan_uuid: plan, custom_id: id, max_charge_minor: priceMinor,
            managed_devices: true
        })
        const chargedUsdMinor = paidResult(payload, id, priceMinor)
        const subscription = subscriptionFrom(payload.subscription, userId)
        if (subscription.status !== 'active') throw new TeamVpnError('hex_response_unverified')
        return { ...subscription, chargedUsdMinor }
    }

    /** The subscription an earlier issue() for this row opened, if the provider has it (an answer lost in transit). */
    async function findIssued({ accessId, userId }) {
        const found = await lookupOperation(customId(accessId, 'create'))
        if (!found?.result) return null
        return subscriptionFrom(found.result.subscription, userId)
    }

    const renewalId = (accessId, expiresAt) => customId(accessId, 'extend:' + expiresAt.toISOString())

    function renewalResult(payload, id, plan, userId, subscriptionId, expiresAt, quote) {
        // A recovered operation can legitimately have been for fewer days than today's request.
        const added = payload?.days_added
        if (!validStep(added) || (quote && added !== quote.days)) throw new TeamVpnError('hex_response_unverified')
        const cap = quote?.amount ?? Math.ceil(plan.priceMinor * added / plan.days)
        const chargedUsdMinor = paidResult(payload, id, cap)
        const sub = subscriptionFrom(payload.subscription, userId, subscriptionId)
        const base = sub.expiresAt.getTime() - added * DAY_MS
        if (sub.status !== 'active' || base < expiresAt.getTime() || base > Math.max(expiresAt.getTime(), clock() + 60000) ||
            (quote && Math.abs(sub.expiresAt.getTime() - quote.end) > 60000)) throw new TeamVpnError('hex_response_unverified')
        return { ...sub, chargedUsdMinor }
    }

    /** One operation per stored expiry, even if another team payment changes the shortfall during a retry. */
    async function extend({ accessId, userId, subscriptionId, days, expiresAt }) {
        if (!validStep(days) || !(expiresAt instanceof Date) || !Number.isFinite(expiresAt.getTime()) ||
            typeof subscriptionId !== 'string' || !OPAQUE_ID.test(subscriptionId) ||
            typeof userId !== 'string' || !OPAQUE_ID.test(userId)) throw new TeamVpnError('invalid_access')
        const id = renewalId(accessId, expiresAt)
        const rate = await readPlan()
        const maximum = Math.ceil(rate.priceMinor * days / rate.days)
        const path = '/subscriptions/' + subscriptionId
        let quote
        const payload = await submitPaid(path + '/renew-custom', { custom_id: id, days }, async () => {
            // Look up a possible previous payment before quoting: after a lost response Hex would
            // quote a SECOND extension from the new end date.
            const result = await request(path + '/renew-quote?days=' + days)
            if (!result.ok) throw new TeamVpnError(failure(result))
            const q = result.payload
            if (q?.success !== true || q.subscription_id !== subscriptionId || q.days !== days ||
                (q.currency !== undefined && q.currency !== 'USD') || !Number.isSafeInteger(q.charge_minor) ||
                q.charge_minor <= 0 || q.charge_minor > maximum) throw new TeamVpnError('hex_quote_unverified')
            const end = parseDate(q.end_date_after).getTime()
            const base = end - days * DAY_MS
            // An expired subscription may restart from the provider's current time.
            const now = clock()
            if (base !== expiresAt.getTime() && !(expiresAt <= now && Math.abs(base - now) <= 60000)) {
                throw new TeamVpnError('hex_quote_unverified')
            }
            if (end <= now) throw new TeamVpnError('hex_quote_unverified')
            quote = { days, end, amount: q.charge_minor }
            return { max_charge_minor: quote.amount }
        })
        return renewalResult(payload, id, rate, userId, subscriptionId, expiresAt, quote)
    }

    async function read({ userId, subscriptionId, accessId, expiresAt }) {
        const response = await request('/subscriptions/' + subscriptionId)
        if (!response.ok) throw new TeamVpnError(failure(response))
        if (response.payload?.success !== true) throw new TeamVpnError('hex_response_unverified')
        const sub = subscriptionFrom(response.payload.subscription, userId, subscriptionId)
        if (accessId && sub.status === 'active' && sub.expiresAt > expiresAt) {
            // If recovery crosses the previous expiry, preserve the cost as well as the new date.
            const id = renewalId(accessId, expiresAt)
            const prior = await lookupOperation(id)
            if (prior?.result) {
                const paid = renewalResult(prior.result, id, await readPlan(), userId, subscriptionId, expiresAt)
                if (paid.expiresAt > sub.expiresAt) throw new TeamVpnError('hex_response_unverified')
                return { ...sub, chargedUsdMinor: paid.chargedUsdMinor }
            }
        }
        return sub
    }

    /** Stops an employee's subscription (left the team, team stopped paying). Frozen or expired already = done. */
    async function freeze({ userId, subscriptionId }) {
        const current = await read({ userId, subscriptionId })
        if (current.status !== 'active') return current
        let response
        try { response = await request('/subscriptions/' + subscriptionId + '/freeze', 'POST') } catch (error) {
            if (error.code === 'hex_sandbox_unverified') throw error
        }
        if (response?.ok && response.payload?.success === true) {
            const frozen = subscriptionFrom(response.payload.subscription, userId, subscriptionId)
            if (frozen.status !== 'active') return frozen
        }
        const recovered = await read({ userId, subscriptionId })
        if (recovered.status !== 'active') return recovered
        throw new TeamVpnError('hex_freeze_pending')
    }

    return { mode, devices, issue, findIssued, extend, read, freeze, readPlan, readBalance }
}

module.exports = { createTeamVpnHex, TeamVpnError, externalUserId, MIN_STEP_DAYS, MAX_STEP_DAYS }
