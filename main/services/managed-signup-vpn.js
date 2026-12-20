const { randomUUID } = require('node:crypto')
const { hexProfileKey } = require('../../server-src/src/lib/hex-profile-key')

const MAX_TIMEOUT = 2147483647
const MAX_INITIAL_ATTEMPTS = 3
const PAID_RECHECK_MS = 30000
const PAID_LEASE_MS = 90000
const MAX_HEALTH_AGE_MS = 360000
const ACTIVE_CHECK_MS = 75000
const AUTO_PING_BUDGET_MS = 4500
const PING_BUDGET_MS = 14000
const MAX_PING_AGE_MS = 180000
const MAX_PING_SERVERS = 128
const LOCAL_CHECK_MS = 6000
const LOCAL_CHECK_VALID_MS = 120000
const RETRYABLE_AUTOSTART = new Set(['VPN_MANAGED_TUNNEL_FAILED', 'VPN_MANAGED_LIMITED'])
const failure = (errorCode, status) => ({ success: false, errorCode, status, code: status === 401 ? 'unauthorized' : undefined })
const deadline = access => Math.min(access?.expiresAt ?? 0, access?.verifiedUntil ?? Infinity)
const allowedByHealth = (keys, profile) => keys === undefined || keys.has(hexProfileKey(profile))

function readHealthyKeys(grant, now) {
    if (!Object.hasOwn(grant, 'catalogHealth')) return undefined
    const { checkedAt, keys } = grant.catalogHealth ?? {}
    if (!Number.isSafeInteger(checkedAt) || checkedAt > now + 60000 || now - checkedAt > MAX_HEALTH_AGE_MS ||
        !Array.isArray(keys) || keys.length > 2000) return new Set()
    return new Set(keys.filter(value => typeof value === 'string' && /^[a-f0-9]{64}$/.test(value)))
}

function currentHealthyKeys(access, previous) {
    return access.healthyKeys ?? (previous?.healthyKeys === undefined ? undefined : new Set())
}

function usableServer(server, healthyKeys, time) {
    return allowedByHealth(healthyKeys, server.parsed) ||
        (healthyKeys?.size > 0 && server.localCheckAt <= time && time - server.localCheckAt < LOCAL_CHECK_VALID_MS)
}

function restrictServers(servers, healthyKeys, activeId, time) {
    return healthyKeys === undefined ? servers : new Map(
        [...servers].filter(([id, server]) => id === activeId || usableServer(server, healthyKeys, time))
    )
}

function isTrustedPaidUrl(value) {
    try {
        const url = new URL(value)
        return url.origin === 'https://api.relayhub.surf' && !url.username && !url.password && !url.hash &&
            url.pathname.startsWith('/sub/') && url.pathname.length > '/sub/'.length
    } catch { return false }
}

function createManagedSignupVpn({ accountId, readAccess, readPaidAccess, currentToken = () => null,
    fetchServers, engineActive, startEngine, probe, useProxy, stopEngine, changed,
    isAutostartBlocked = () => false, setAutostartDisabled = () => {},
    reportTunnelState = () => {},
    measureProfiles = async () => {},
    trace = () => {}, onStage = () => {},
    lastServer = () => null, rememberServer = () => {},
    now = Date.now, schedule = setTimeout, cancel = clearTimeout }) {
    let tail = Promise.resolve()
    let cleanup = Promise.resolve()
    let generation = 0
    let catalog = null
    let active = null
    let ownsEngine = false
    let timeout = null
    let paidRecheck = null
    let autostartAttempted = false
    let paidRetryAt = 0
    let pingBatch = 0
    let pingRun = null

    function run(operation) {
        const next = tail.then(async () => { await cleanup; return operation() })
        tail = next.catch(() => {})
        return next
    }

    function pingSample(server) {
        if (server.pingMs === undefined) return {}
        const age = now() - server.pingMeasuredAt
        if (!Number.isSafeInteger(server.pingMs) || !(age >= 0 && age < MAX_PING_AGE_MS)) return { pingMs: null }
        return { pingMs: server.pingMs, ...(server.pingStale ? { pingStale: true } : {}) }
    }

    function pingScore(server) {
        const { pingMs, pingStale } = pingSample(server)
        return typeof pingMs === 'number' ? pingMs + (pingStale ? PING_BUDGET_MS + 1 : 0) : Infinity
    }

    const snapshot = () => ({ success: true, data: {
        servers: catalog ? [...catalog.servers.values()].map(server => ({
            id: server.id, name: server.name, ...pingSample(server)
        })) : [],
        activeServerId: active?.id ?? null,
        activeSource: active?.source ?? null,
        // A server picked by hand that opens Centrio but not Telegram and WhatsApp (a Moscow exit).
        activeLimited: active?.limited === true
    } })

    function withCurrentCatalog(result, owner, revision) {
        return owner === accountId() && revision === generation && catalog?.owner === owner && deadline(catalog) > now()
            ? { ...result, data: snapshot().data }
            : result
    }

    async function measureCatalog(owner, revision, { current = catalog, missingOnly = false,
        budget = AUTO_PING_BUDGET_MS, onProgress = () => {} } = {}) {
        const isCurrent = () => current && owner === accountId() && revision === generation && catalog?.owner === owner &&
            catalog.source === current.source && catalog.subscriptionUrl === current.subscriptionUrl &&
            deadline(catalog) > now() && deadline(current) > now()
        if (!isCurrent()) return
        const selected = [...current.servers.values()].filter(server => {
            const previous = pingSample(server)
            return !missingOnly || typeof previous.pingMs !== 'number' || previous.pingStale
        }).sort((a, b) => (a.pingAttemptBatch ?? 0) - (b.pingAttemptBatch ?? 0)).slice(0, MAX_PING_SERVERS)
        if (!selected.length) return

        pingRun?.abort()
        const controller = new AbortController()
        pingRun = controller
        const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(budget)])
        const batch = ++pingBatch
        const pending = new Map(selected.map(server => [server.id, server.link]))
        function onResult(id, result) {
            if (signal.aborted || !isCurrent() || !pending.has(id)) return
            const server = catalog.servers.get(id)
            const link = pending.get(id)
            pending.delete(id)
            if (!server || server.link !== link) return
            server.pingAttemptBatch = batch
            if (Number.isSafeInteger(result) && result >= 0 && result <= budget) {
                server.pingMs = result
                server.pingMeasuredAt = now()
                server.pingStale = false
            } else if (typeof pingSample(server).pingMs === 'number') server.pingStale = true
            else server.pingMs = null
            onProgress({ id, ...pingSample(server) })
        }
        try {
            await measureProfiles(selected.map(({ id, parsed }) => ({ id, parsed })), { signal, onResult })
        } catch {
            // A measurement failure must not block an independently checked connection.
        } finally {
            if (pingRun === controller) pingRun = null
        }
    }

    function disarm() {
        if (timeout !== null) cancel(timeout)
        if (paidRecheck !== null) cancel(paidRecheck)
        timeout = null
        paidRecheck = null
    }

    async function stopActive({ alreadyStopped = false, lost = false } = {}) {
        if (!active) return
        // Drop active-only exceptions, keep recent independent tunnel checks for rollback.
        const current = catalog?.servers.get(active.id)
        if (current && !usableServer(current, catalog.healthyKeys, now())) catalog.servers.delete(active.id)
        const recover = lost && catalog?.source === active.source && catalog.owner === accountId()
            && deadline(catalog) > now() && !isAutostartBlocked(catalog.owner)
            ? { owner: catalog.owner, source: active.source } : null
        if (recover) autostartAttempted = false
        active = null
        try { await useProxy(null) } finally {
            try { if (!alreadyStopped) await stopEngine() } finally { ownsEngine = false; changed(recover) }
        }
    }

    function invalidate() {
        generation++
        pingRun?.abort()
        catalog = null
        autostartAttempted = false
        paidRetryAt = 0
        disarm()
        if (active) cleanup = stopActive().catch(() => {})
        else changed()
        return cleanup
    }

    function invalidatePaid() {
        if (catalog?.source === 'paid') return invalidate()
        generation++
        pingRun?.abort()
        return cleanup
    }

    function armExpiry() {
        disarm()
        if (!catalog) return
        const current = catalog
        timeout = schedule(() => {
            if (catalog !== current) return
            if (deadline(current) > now()) return armExpiry()
            return invalidate().catch(() => {})
        }, Math.min(MAX_TIMEOUT, Math.max(0, deadline(current) - now())))
        timeout?.unref?.()
        if (current.source === 'paid' && active) {
            paidRecheck = schedule(() => recheckPaid(current).catch(() => {}), PAID_RECHECK_MS)
            paidRecheck?.unref?.()
        }
    }

    async function readGrant(source, token, owner, revision) {
        if (!owner || owner !== accountId() || revision !== generation || typeof token !== 'string' || !token) {
            return { error: failure('VPN_MANAGED_UNAVAILABLE') }
        }
        let response
        const askedAt = now()
        try { response = await (source === 'paid' ? readPaidAccess(token) : readAccess(token)) } catch (error) {
            trace('grant', source, error?.response?.status ?? 'failed', now() - askedAt)
            if (revision !== generation || owner !== accountId()) return { error: failure('VPN_MANAGED_UNAVAILABLE') }
            const status = error?.response?.status
            if (status === 404 || status === 410) return { unavailable: true }
            // No answer at all: the panel says «Нет связи с сервером Centrio» instead of «Серверы недоступны».
            return { error: failure(status ? 'VPN_MANAGED_UNAVAILABLE' : 'VPN_MANAGED_OFFLINE', status), transient: !status || status === 429 || status >= 500 }
        }
        trace('grant', source, response?.status, now() - askedAt)
        if (revision !== generation || owner !== accountId()) return { error: failure('VPN_MANAGED_UNAVAILABLE') }
        const body = response?.data
        const grant = source === 'paid' ? body?.data : body
        if (source === 'paid') {
            if (response?.status === 200 && body?.success === false && grant?.status === 'not_enabled') return { unavailable: true }
            if (response?.status !== 200 || body?.success !== true || grant?.status !== 'active') {
                return { error: failure('VPN_MANAGED_UNAVAILABLE') }
            }
        }
        const { accountId: responseOwner, subscriptionUrl, expiresAt } = grant || {}
        const expiry = typeof expiresAt === 'string' ? Date.parse(expiresAt) : NaN
        if (responseOwner !== owner || typeof subscriptionUrl !== 'string' || !Number.isFinite(expiry) || expiry <= now() ||
            (source === 'paid' && !isTrustedPaidUrl(subscriptionUrl))) {
            return { error: failure('VPN_MANAGED_UNAVAILABLE') }
        }
        return {
            source, subscriptionUrl, expiresAt: expiry, verifiedUntil: source === 'paid' ? now() + PAID_LEASE_MS : null,
            healthyKeys: readHealthyKeys(grant, Number.isFinite(response.serverTime) ? response.serverTime : now())
        }
    }

    async function clearCatalog() {
        pingRun?.abort()
        catalog = null
        autostartAttempted = false
        disarm()
        await stopActive()
    }

    async function authorize(token, owner, revision, preferredSource) {
        if (readPaidAccess && (preferredSource !== 'trial' || catalog?.source === 'paid')) {
            const paid = await readGrant('paid', token, owner, revision)
            if (revision !== generation || owner !== accountId()) return { error: failure('VPN_MANAGED_UNAVAILABLE') }
            if (catalog?.source === 'paid' && (paid.unavailable || (paid.error && !paid.transient))) {
                if (paid.error?.status === 401 && catalog.owner === owner) {
                    // Keep the selection for token refresh, but require a new grant before routing again.
                    catalog = { ...catalog, verifiedUntil: 0 }
                    autostartAttempted = false
                    disarm()
                    await stopActive().catch(() => {})
                } else await clearCatalog()
            }
            if (!paid.unavailable) return paid
        }
        const trial = await readGrant('trial', token, owner, revision)
        if (trial.unavailable) await clearCatalog()
        return trial
    }

    async function recheckPaid(current) {
        if (catalog !== current || !active) return
        const revision = generation
        const access = await readGrant('paid', currentToken(), current.owner, revision)
        if (revision !== generation || catalog?.source !== 'paid' || catalog.owner !== current.owner ||
            catalog.subscriptionUrl !== current.subscriptionUrl) return
        // A refresh can replace the catalog without changing the grant being revoked.
        if (access.unavailable) return invalidate()
        if (catalog !== current) return
        if (current.owner !== accountId() || deadline(current) <= now() ||
            (!access.transient && access.subscriptionUrl !== current.subscriptionUrl)) return invalidate()
        if (!access.transient) {
            current.expiresAt = access.expiresAt
            current.verifiedUntil = access.verifiedUntil
        }
        armExpiry()
    }

    async function checkRunningRoute(route, missing) {
        if (!engineActive()) return false
        if (!missing && now() - route.checkedAt < ACTIVE_CHECK_MS) return true
        // A shared monitor and the user's ISP can see different routes. Check
        // the existing local proxy in isolation, without touching messenger tabs.
        for (let attempt = 0; attempt < 2; attempt++) {
            if (attempt) await new Promise(resolve => setTimeout(resolve, 400))
            if (active !== route || !engineActive()) return false
            const result = await probe(route.port, missing).catch(() => false)
            if (active !== route || !engineActive()) return false
            if (result === true || result === 'limited') {
                route.checkedAt = now()
                if (missing) route.limited = result === 'limited'
                return true
            }
        }
        return false
    }

    // The provider may serve two disjoint pools. If the monitor has a fresh
    // list for only one of them, test this grant's routes via isolated TLS
    // requests. Never accept a raw TCP connection or a previous user's probe.
    async function verifyOtherPool(items, existing) {
        const selected = new Map()
        const checked = new Map()
        const seen = new Set()
        for (const { link, parsed } of items) {
            if (typeof link !== 'string' || seen.has(link) || !parsed?.name || !hexProfileKey(parsed)) continue
            seen.add(link)
            const id = existing.get(link)?.id ?? randomUUID()
            selected.set(id, { id, parsed, link })
            if (selected.size === MAX_PING_SERVERS) break
        }
        if (!selected.size) return checked
        pingRun?.abort()
        const controller = new AbortController()
        pingRun = controller
        const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(LOCAL_CHECK_MS)])
        try {
            const candidates = [...selected.values()].map(({ id, parsed }) => ({ id, parsed }))
            await measureProfiles(candidates, { signal, onResult(id, ms) {
                if (signal.aborted || !selected.has(id) || !Number.isSafeInteger(ms) || ms < 1 || ms > LOCAL_CHECK_MS) return
                const at = now()
                checked.set(selected.get(id).link, { id, localCheckAt: at, pingMeasuredAt: at, pingMs: ms, pingStale: false })
            } })
        } catch { /* Only completed, successful tunnel checks are usable. */ }
        finally {
            controller.abort()
            if (pingRun === controller) pingRun = null
        }
        return checked
    }

    async function list(token, preferredSource, { replaceTrial = false, forceRefresh = false } = {}) {
        const owner = accountId()
        const revision = generation
        const hasCurrentConnection = () => active && catalog?.owner === owner && owner === accountId() && deadline(catalog) > now()
        const access = await authorize(token, owner, revision, preferredSource)
        if (access.transient) {
            if (!forceRefresh && hasCurrentConnection()) return snapshot()
            return withCurrentCatalog(access.error, owner, revision)
        }
        if (access.error || access.unavailable) return access.error ?? snapshot()

        let items
        const fetchedAt = now()
        const sameSubscription = () => catalog?.owner === owner && catalog.source === access.source &&
            catalog.subscriptionUrl === access.subscriptionUrl
        const downloadFailure = code => {
            if (!forceRefresh && sameSubscription() && hasCurrentConnection()) return snapshot()
            return sameSubscription() ? withCurrentCatalog(failure(code), owner, revision) : failure(code)
        }
        try {
            const retryEmpty = sameSubscription() && !catalog.servers.size && Boolean(access.healthyKeys?.size)
            items = await fetchServers(access.subscriptionUrl, forceRefresh, retryEmpty)
            trace('catalog', items?.length, now() - fetchedAt)
        } catch (error) {
            trace('catalog', 'failed', now() - fetchedAt)
            return downloadFailure(error?.code === 'VPN_SUBSCRIPTION_UNSUPPORTED'
                ? 'VPN_MANAGED_DEVICE_REJECTED' : 'VPN_MANAGED_DOWNLOAD_FAILED')
        }
        if (revision !== generation || owner !== accountId() || deadline(access) <= now()) return failure('VPN_MANAGED_UNAVAILABLE')
        if (!Array.isArray(items) || !items.length) return downloadFailure('VPN_MANAGED_DOWNLOAD_FAILED')
        const previous = catalog
        const sameCatalog = sameSubscription()
        const healthyKeys = currentHealthyKeys(access, sameCatalog ? previous : null)
        const existing = new Map(sameCatalog
            ? [...previous.servers.values()].map(server => [server.link, server]) : [])
        const running = sameCatalog && active ? previous.servers.get(active.id) : null
        let confirmed = false
        if (running && items.some(item => item.link === running.link)) {
            const route = active
            confirmed = await checkRunningRoute(route, !allowedByHealth(healthyKeys, running.parsed))
            if (catalog !== previous || active !== route || owner !== accountId() ||
                revision !== generation || deadline(access) <= now()) return failure('VPN_MANAGED_UNAVAILABLE')
        }
        let localChecks
        if (healthyKeys?.size && !items.some(({ parsed }) => allowedByHealth(healthyKeys, parsed))) {
            localChecks = await verifyOtherPool(items, existing)
            if (catalog !== previous || owner !== accountId() || revision !== generation || deadline(access) <= now()) {
                return failure('VPN_MANAGED_UNAVAILABLE')
            }
        }
        const servers = new Map()
        const seen = new Set()
        for (const { link, parsed } of items) {
            if (typeof link !== 'string' || typeof parsed?.name !== 'string' || !parsed.outbound ||
                seen.has(link)) continue
            const local = localChecks?.get(link)
            if (link === running?.link ? !confirmed : !local && !allowedByHealth(healthyKeys, parsed)) continue
            seen.add(link)
            const old = existing.get(link)
            const id = old?.id ?? local?.id ?? randomUUID()
            // A partial recovery of the monitor may list the next choice but
            // omit the working tunnel. Preserve its successful local check.
            const checkedActive = link === running?.link && confirmed && !active?.limited &&
                healthyKeys?.size && !allowedByHealth(healthyKeys, parsed)
            servers.set(id, { id, name: parsed.name.slice(0, 120), link, parsed,
                pingMs: old?.pingMs, pingMeasuredAt: old?.pingMeasuredAt, pingStale: old?.pingStale,
                pingAttemptBatch: old?.pingAttemptBatch, localCheckAt: checkedActive ? active?.checkedAt : undefined, ...local })
        }
        if (active?.source === 'trial' && access.source === 'paid' && (!replaceTrial || !servers.size)) {
            return forceRefresh ? withCurrentCatalog(failure('VPN_MANAGED_UNAVAILABLE'), owner, revision) : snapshot()
        }
        if (previous && previous.source !== access.source) autostartAttempted = false
        catalog = { ...access, owner, healthyKeys, servers }
        trace('verified profiles', servers.size, 'of', items.length, 'health', healthyKeys?.size ?? 'unknown')
        if (active && !servers.has(active.id)) {
            try { await stopActive({ lost: !replaceTrial }) }
            catch { return withCurrentCatalog(failure('VPN_MANAGED_ROUTE_FAILED'), owner, revision) }
        }
        armExpiry()
        if (!servers.size && healthyKeys?.size) return withCurrentCatalog(failure('VPN_MANAGED_NO_MATCH'), owner, revision)
        return snapshot()
    }

    async function connect(token, serverId, preferredSource) {
        const owner = accountId()
        const revision = generation
        const access = await authorize(token, owner, revision, preferredSource)
        if (!owner || owner !== accountId() || revision !== generation) return failure('VPN_MANAGED_UNAVAILABLE')
        if (access.transient && catalog?.owner === owner && deadline(catalog) > now() && catalog.servers.has(serverId)) {
            setAutostartDisabled(owner, false)
        }
        if (access.error || access.unavailable) return access.error ?? failure('VPN_MANAGED_UNAVAILABLE')
        if (catalog?.subscriptionUrl !== access.subscriptionUrl || catalog.source !== access.source || catalog.owner !== owner) {
            return failure('VPN_MANAGED_UNAVAILABLE')
        }
        const healthyKeys = currentHealthyKeys(access, catalog)
        const requested = catalog.servers.get(serverId)
        if (requested) setAutostartDisabled(owner, false)
        const servers = restrictServers(catalog.servers, healthyKeys, active?.id, now())
        catalog = { ...catalog, healthyKeys, servers, expiresAt: Math.min(catalog.expiresAt, access.expiresAt), verifiedUntil: access.verifiedUntil }
        armExpiry()
        if (active && !servers.has(active.id)) {
            try { await stopActive() }
            catch { return withCurrentCatalog(failure('VPN_MANAGED_ROUTE_FAILED'), owner, revision) }
        }
        if (requested && !servers.has(serverId)) return withCurrentCatalog(failure('VPN_MANAGED_TUNNEL_FAILED'), owner, revision)
        const previous = active
        const result = await activate(serverId, owner, revision)
        if (result.success || owner !== accountId() || revision !== generation) return result
        if (previous && !active && previous.id !== serverId && previous.source === catalog?.source) {
            await activate(previous.id, owner, revision, previous.automatic, { allowLimited: true })
        }
        return withCurrentCatalog(result, owner, revision)
    }

    async function measure(token, preferredSource, missingOnly = false, onProgress) {
        const owner = accountId()
        const revision = generation
        const prepared = await run(async () => {
            if (owner && owner === accountId() && revision === generation && typeof token === 'string' && token &&
                token === currentToken() && catalog?.owner === owner && catalog.source === preferredSource && deadline(catalog) > now()) {
                return { current: catalog }
            }
            const access = await authorize(token, owner, revision, preferredSource)
            if (access.error || access.unavailable) return { error: access.error ?? failure('VPN_MANAGED_UNAVAILABLE') }
            if (owner !== accountId() || revision !== generation || catalog?.owner !== owner ||
                catalog.subscriptionUrl !== access.subscriptionUrl || catalog.source !== access.source) {
                return { error: failure('VPN_MANAGED_UNAVAILABLE') }
            }
            const healthyKeys = currentHealthyKeys(access, catalog)
            const servers = restrictServers(catalog.servers, healthyKeys, active?.id, now())
            catalog = { ...catalog, healthyKeys, servers, expiresAt: Math.min(catalog.expiresAt, access.expiresAt), verifiedUntil: access.verifiedUntil }
            armExpiry()
            if (active && !servers.has(active.id)) {
                try { await stopActive({ lost: true }) }
                catch { return { error: withCurrentCatalog(failure('VPN_MANAGED_ROUTE_FAILED'), owner, revision) } }
            }
            return { current: catalog }
        })
        if (prepared.error) return prepared.error
        await measureCatalog(owner, revision, { current: prepared.current, missingOnly: missingOnly === true,
            budget: PING_BUDGET_MS, onProgress })
        return owner === accountId() && revision === generation && catalog?.source === prepared.current.source &&
            catalog.subscriptionUrl === prepared.current.subscriptionUrl && deadline(catalog) > now()
            ? snapshot() : failure('VPN_MANAGED_UNAVAILABLE')
    }

    async function autostart(token, expectedOwner, preferredSource) {
        const owner = accountId()
        const revision = generation
        if (!owner || owner !== expectedOwner) return failure('VPN_MANAGED_UNAVAILABLE')
        if (preferredSource === 'trial' && catalog?.source === 'paid' && catalog.expiresAt <= now()) await clearCatalog()
        const wantsPaid = preferredSource === 'paid'
        const switchingGrant = wantsPaid && catalog?.source === 'trial'
        if ((autostartAttempted || active) && !switchingGrant) return snapshot()
        if (wantsPaid && now() < paidRetryAt) return snapshot()
        const trial = switchingGrant && active ? { catalog, serverId: active.id, automatic: active.automatic } : null
        const result = await list(token, preferredSource, { replaceTrial: wantsPaid && !isAutostartBlocked(owner) })
        if (!result.success || !result.data.servers.length) return result
        if (owner !== accountId() || revision !== generation) return failure('VPN_MANAGED_UNAVAILABLE')
        if (engineActive() || isAutostartBlocked(owner)) return result

        // The server that worked last time is tried first, without waiting for a fresh latency scan.
        let lastLink = null
        try { lastLink = lastServer(owner) } catch { /* no saved server */ }
        const remembered = typeof lastLink === 'string'
            ? [...catalog.servers.values()].find(server => server.link === lastLink) ?? null : null
        if (!remembered) await measureCatalog(owner, revision, { missingOnly: true })
        if (owner !== accountId() || revision !== generation || !catalog?.servers.size || deadline(catalog) <= now()) {
            return failure('VPN_MANAGED_UNAVAILABLE')
        }
        const byPing = () => [...catalog.servers.values()].sort((a, b) => pingScore(a) - pingScore(b))
        const first = remembered && catalog.servers.get(remembered.id) === remembered ? remembered : byPing()[0]
        autostartAttempted = true
        let limited = null
        let connected = await activate(first.id, owner, revision, true)
        if (connected.errorCode === 'VPN_MANAGED_LIMITED') limited = first.id
        if (!trial) {
            const canRetry = () => RETRYABLE_AUTOSTART.has(connected.errorCode) && owner === accountId() &&
                revision === generation && !isAutostartBlocked(owner) && catalog?.servers.size
            // The remembered server stopped working: rank the others by latency before trying them.
            if (first === remembered && canRetry()) await measureCatalog(owner, revision)
            const others = canRetry() ? byPing().filter(server => server.id !== first.id) : []
            for (const candidate of others.slice(0, MAX_INITIAL_ATTEMPTS - 1)) {
                if (!canRetry()) break
                connected = await activate(candidate.id, owner, revision, true)
                if (connected.errorCode === 'VPN_MANAGED_LIMITED') limited ??= candidate.id
            }
        }
        // Only servers that cannot reach the messengers answered: better a limited route than none at all.
        if (!connected.success && limited && RETRYABLE_AUTOSTART.has(connected.errorCode) &&
            owner === accountId() && revision === generation && !isAutostartBlocked(owner)) {
            connected = await activate(limited, owner, revision, true, { allowLimited: true })
        }
        if (connected.success || owner !== accountId() || revision !== generation) return connected

        const withCatalog = () => withCurrentCatalog(connected, owner, revision)
        if (!wantsPaid) return withCatalog()

        autostartAttempted = false
        paidRetryAt = now() + PAID_RECHECK_MS
        if (!trial || active || engineActive() || isAutostartBlocked(owner)) return withCatalog()

        const verifiedTrial = await readGrant('trial', token, owner, revision)
        if (verifiedTrial.subscriptionUrl !== trial.catalog.subscriptionUrl || deadline(verifiedTrial) <= now()) return withCatalog()
        const healthyKeys = currentHealthyKeys(verifiedTrial, trial.catalog)
        const servers = restrictServers(trial.catalog.servers, healthyKeys, undefined, now())
        if (!servers.has(trial.serverId)) return withCatalog()
        catalog = { ...trial.catalog, ...verifiedTrial, healthyKeys, servers }
        armExpiry()
        const restored = await activate(trial.serverId, owner, revision, trial.automatic)
        return restored.success ? restored : withCatalog()
    }

    // A probe answers true (Centrio and the messengers are reachable), 'limited' (Centrio only: a Moscow exit,
    // 2026-12-07) or false. A person's own choice may use a limited server; the automatic pick avoids it.
    async function activate(serverId, owner, revision, automatic = false, { allowLimited = !automatic } = {}) {
        const server = catalog?.servers.get(serverId)
        const isCurrent = () => revision === generation && owner === accountId() && deadline(catalog) > now() &&
            (!automatic || !isAutostartBlocked(owner))
        if (!server || !isCurrent()) {
            return failure('VPN_MANAGED_UNAVAILABLE')
        }
        if (active?.id === serverId && engineActive()) return snapshot()
        if (!usableServer(server, catalog.healthyKeys, now())) return failure('VPN_MANAGED_UNAVAILABLE')
        // Telegram and WhatsApp are covered with «Подключаем VPN…» until the connect request ends (main/ipc/vpn.js).
        try { onStage('connecting') } catch { /* only the panel text */ }
        if (active) {
            try { await stopActive() }
            catch { return failure('VPN_MANAGED_ROUTE_FAILED') }
        }
        if (!isCurrent()) return failure('VPN_MANAGED_UNAVAILABLE')
        if (engineActive()) return failure('VPN_MANAGED_MANUAL_ACTIVE')

        let port
        ownsEngine = true
        const startedAt = now()
        try {
            port = await startEngine(server.parsed)
            trace('engine', now() - startedAt)
        } catch (error) {
            ownsEngine = false
            const engineCode = error?.code
            return failure(engineCode === 'VPN_NOT_INSTALLED' || engineCode === 'VPN_PORT_IN_USE' || engineCode === 'VPN_MANAGED_MANUAL_ACTIVE'
                ? engineCode : 'VPN_MANAGED_ENGINE_FAILED')
        }
        const discard = async () => {
            try { await stopEngine() } catch {} finally { ownsEngine = false }
        }
        const currentBeforeProbe = isCurrent()
        // The panel reads «Проверяем Telegram…» while the messengers are checked through the new tunnel.
        if (currentBeforeProbe) try { onStage('checking') } catch { /* only the panel text */ }
        const probedAt = now()
        const verdict = currentBeforeProbe ? await probe(port).catch(() => false) : false
        const reachable = verdict === true || (verdict === 'limited' && allowLimited)
        trace('probe', verdict === true ? 'ok' : verdict === 'limited' ? 'limited' : 'failed', now() - probedAt)
        const currentAfterProbe = isCurrent()
        const runningAfterProbe = engineActive()
        if (!reachable || !currentAfterProbe || !runningAfterProbe) {
            if (!currentAfterProbe) reportTunnelState(currentBeforeProbe ? 'lease-after' : 'lease-before')
            else if (!runningAfterProbe) reportTunnelState('engine-exit')
            await discard()
            return failure(verdict === 'limited' && currentAfterProbe && runningAfterProbe
                ? 'VPN_MANAGED_LIMITED' : 'VPN_MANAGED_TUNNEL_FAILED')
        }
        try {
            await useProxy(port)
            if (!isCurrent() || !engineActive()) throw new Error('managed VPN changed during connection')
        } catch {
            try { await useProxy(null) } catch {} finally { await discard() }
            return failure('VPN_MANAGED_ROUTE_FAILED')
        }
        active = { id: serverId, port, checkedAt: now(), automatic, source: catalog.source, limited: verdict !== true }
        if (verdict === true) {
            try { rememberServer(owner, server.link) } catch { /* the next start measures again */ }
        }
        armExpiry()
        changed()
        return snapshot()
    }

    async function disconnect(owner) {
        if (!owner || owner !== accountId() || (catalog && catalog.owner !== owner)) return failure('VPN_MANAGED_UNAVAILABLE')
        setAutostartDisabled(owner, true)
        await stopActive()
        return snapshot()
    }

    function engineExited() {
        if (active) cleanup = stopActive({ alreadyStopped: true, lost: true }).catch(() => {})
        return cleanup
    }

    return {
        run, list: (token, preferredSource, force) => list(token, preferredSource, { forceRefresh: force === true }),
        connect, measure, autostart, disconnect, invalidate, invalidatePaid, engineExited,
        hasActive: () => active !== null, hasAutomaticRoute: () => active?.automatic === true, ownsEngine: () => ownsEngine
    }
}

module.exports = { createManagedSignupVpn }
