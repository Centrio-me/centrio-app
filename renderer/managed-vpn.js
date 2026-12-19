const { activeProUltraExpiry } = require('../shared/vpn-default')
const { flagCountryCode, flagImgUrl, splitFlag } = require('./vpn-country-flag')
const { formatVpnDisplayName } = require('./vpn-display-name')
const { pingQuality } = require('./vpn-latency')
const MAX_TIMEOUT_MS = 2147483647
const CATALOG_REFRESH_MS = 90000
const EMPTY_CATALOG_RETRY_MS = 20000
const PING_RETRY_MS = 30000
const UNKNOWN_FLAG = 'assets/flags/xx.svg'
const MANAGED_ERROR_KEYS = {
    VPN_MANAGED_ENGINE_FAILED: 'network.managedVpnEngineFailed',
    VPN_MANAGED_TUNNEL_FAILED: 'network.managedVpnTunnelFailed',
    VPN_MANAGED_ROUTE_FAILED: 'network.managedVpnRouteFailed',
    VPN_PORT_IN_USE: 'network.managedVpnPortInUse',
    VPN_MANAGED_MANUAL_ACTIVE: 'network.managedVpnManualActive',
    VPN_NOT_INSTALLED: 'network.vpnErrNotInstalled',
    VPN_MANAGED_LIMITED: 'network.managedVpnLimited',
    VPN_MANAGED_OFFLINE: 'network.managedVpnOffline',
    VPN_MANAGED_DOWNLOAD_FAILED: 'network.vpnCatalogDownloadFailed',
    VPN_MANAGED_DEVICE_REJECTED: 'network.vpnCatalogRejected',
    VPN_MANAGED_NO_MATCH: 'network.vpnCatalogNoMatch',
}

function bindManagedVpn({ document, authorizedInvoke, invokeIpc, tGet, onLayout, onPingBusy, autoStart = false, getAccountId, getLanguage,
    onSourceChange = () => {}, isManualActive = () => false,
    now = Date.now, schedule = setTimeout, cancel = clearTimeout, scheduleCatalog = setTimeout, cancelCatalog = clearTimeout,
    schedulePing = setTimeout, cancelPing = clearTimeout }) {
    const controls = document.getElementById('vpnManagedControls')
    const picker = document.getElementById('vpnManagedPicker')
    const list = document.getElementById('vpnManagedServers')
    const action = document.getElementById('vpnManagedAction')
    const message = document.getElementById('vpnManagedResult')
    const headerStatus = document.getElementById('vpnPanelStatus')
    const headerStatusText = document.getElementById('vpnPanelStatusText')
    const pingButton = document.getElementById('vpnRefreshPing')
    const reload = document.getElementById('vpnReloadServers')
    const reloadLabel = document.getElementById('vpnReloadLabel')
    if (!controls || !picker || !list || !action || !message) return null
    const setPingBusy = onPingBusy ?? (active => {
        if (!pingButton) return
        pingButton.disabled = active
        pingButton.setAttribute('aria-busy', String(active))
    })

    let activeServerId = null
    let activeSource = null
    let selectedServerId = null
    let rows = new Map()
    let generation = 0
    let busy = false
    let phase = null
    // 'checking' while Telegram and WhatsApp are tried through the new tunnel (main/services/managed-signup-vpn.js).
    let stage = null
    let activeLimited = false
    let switching = false
    let owner = null
    let trialEntitled = false
    let paidUntil = 0
    let paidTimer = null
    let source = null
    let statusMessageKey = null
    let catalogTimer = null
    let catalogScope = null
    let catalogRead = null
    let catalogRevision = 0
    let pingRead = null
    let pingRequestId = 0
    let pingRevision = 0
    let lastPingAttemptAt = null
    let reloading = false
    let reloadTimer = null
    let recoveryTimer = null
    let recoveries = []
    let recovering = false
    const recoveryLimitReached = () => recoveries.filter(at => now() - at < 300000).length >= 3

    function cancelRecovery() {
        if (recoveryTimer !== null) cancel(recoveryTimer)
        recoveryTimer = null
    }

    // Only the engine can report losing a previously working route. Every retry goes back through
    // authorization, the health filter, the user's VPN preferences and the ordinary tunnel checks.
    function recoverRoute(lost) {
        if (controls.hidden || !lost || lost.owner !== owner || lost.source !== source || isManualActive()) return
        cancelRecovery()
        activeServerId = null
        activeSource = null
        recoveries = recoveries.filter(at => now() - at < 300000)
        if (recoveryLimitReached()) return render('network.vpnRecoveryStopped')
        const attempt = async () => {
            if (controls.hidden || lost.owner !== owner || lost.source !== source || activeServerId || isManualActive()) {
                return cancelRecovery()
            }
            if (busy) {
                recoveryTimer = schedule(attempt, 1000)
                return
            }
            recoveryTimer = null
            recoveries.push(now())
            return request(() => authorizedInvoke('vpn-managed-autostart', owner, source), 'recover')
        }
        recoveryTimer = schedule(attempt, [2000, 10000, 30000][recoveries.length])
        render(null)
    }

    function showReloadState(updated = false) {
        if (!reload || !reloadLabel) return
        if (reloadTimer !== null) cancel(reloadTimer)
        reloadTimer = null
        reload.setAttribute('aria-busy', String(reloading))
        reloadLabel.textContent = tGet(reloading ? 'network.vpnReloading' : updated ? 'network.vpnReloaded' : 'network.vpnReloadList')
        if (updated) reloadTimer = schedule(() => showReloadState(), 2200)
    }

    function render(messageKey = statusMessageKey) {
        statusMessageKey = messageKey
        const connected = Boolean(activeServerId) && phase !== 'connecting'
        picker.disabled = busy || !rows.size || isManualActive()
        if (reload) reload.disabled = busy
        list.setAttribute('aria-busy', String(busy))
        for (const [id, { element, input }] of rows) {
            input.checked = id === selectedServerId
            element.classList.toggle('selected', input.checked)
            element.classList.toggle('active', connected && id === activeServerId)
        }
        const canCancel = recoveryTimer !== null || recovering
        action.disabled = busy && !canCancel
        action.setAttribute('data-recovering', String(canCancel))
        const disconnectStyle = canCancel || connected || phase === 'disconnecting'
        action.classList.toggle('vpn-main-disconnect', disconnectStyle)
        action.classList.toggle('vpn-main-connect', !disconnectStyle)
        const actionKey = canCancel ? 'network.vpnCancelRecovery' : phase === 'disconnecting' ? 'network.vpnDisconnecting'
            : phase === 'connecting' ? 'network.vpnConnecting'
                : connected ? 'network.vpnDisconnect' : rows.size ? 'network.vpnConnect' : 'network.vpnManagedRetry'
        action.textContent = tGet(actionKey)
        if (headerStatus && headerStatusText && !isManualActive()) {
            // Green «Подключён · Нидерланды» only once Telegram and WhatsApp opened through the server; while it
            // connects the header said «Отключён» (2026-12-07).
            const limited = connected && activeLimited
            headerStatus.setAttribute('data-state', recoveryTimer !== null ? 'busy' : phase ? (phase === 'connecting' && stage === 'checking' ? 'checking' : phase)
                : limited ? 'limited' : connected ? 'on' : 'off')
            // «Беларусь · Minsk» in the list, «Подключён · Беларусь» in the header.
            const country = connected ? rows.get(activeServerId)?.displayName?.split(' · ')[0] : null
            const statusText = recoveryTimer !== null ? tGet('network.vpnRecovering') : phase === 'disconnecting' ? tGet('network.vpnDisconnecting')
                : phase === 'connecting' ? tGet(stage === 'checking' ? 'network.vpnChecking' : 'network.vpnConnecting')
                    : connected ? tGet('network.vpnStatusOn') + (country ? ' · ' + country : '') : tGet('network.vpnStatusOff')
            if (headerStatusText.textContent !== statusText) headerStatusText.textContent = statusText
        }
        message.textContent = recoveryTimer !== null ? tGet('network.vpnRecoveryHint')
            : phase ? '' : messageKey ? tGet(messageKey)
            : connected && activeLimited ? tGet('network.managedVpnLimited')
                : (connected && !headerStatusText ? tGet('network.vpnManagedConnected') : '')
        onLayout()
    }

    function chooseServer(id, connectWhenOff = true) {
        if (controls.hidden || busy || isManualActive() || !rows.has(id) || id === activeServerId) return
        if (activeServerId) {
            // The row being connected is the one marked while it connects (the old one stayed ticked).
            selectedServerId = id
            return request(() => authorizedInvoke('vpn-managed-connect', id, source), 'switch')
        }
        if (!connectWhenOff && id === selectedServerId) return
        selectedServerId = id
        if (connectWhenOff) return request(() => authorizedInvoke('vpn-managed-connect', id, source), 'connect')
        render(null)
    }

    function createRow(id, name, countryCode, locale) {
        const element = document.createElement('label')
        element.className = 'vpn-config-item vpn-managed-choice'
        const input = document.createElement('input')
        input.className = 'vpn-managed-radio'
        input.type = 'radio'
        input.name = 'vpn-managed-server'
        input.value = id
        input.addEventListener('click', () => {
            if (!activeServerId && !picker.disabled) return chooseServer(id)
        })
        input.addEventListener('change', () => {
            if (!input.checked || picker.disabled) return
            return chooseServer(id, false)
        })
        input.addEventListener('keydown', event => {
            if (event.key !== 'Enter' || picker.disabled) return
            event.preventDefault()
            if (!event.repeat) return chooseServer(id)
        })

        const label = document.createElement('span')
        label.className = 'vpn-config-label'
        const flag = document.createElement('img')
        flag.className = 'vpn-flag-img'
        flag.alt = ''
        const title = document.createElement('span')
        title.className = 'vpn-config-name'
        title.textContent = name
        const { emoji, label: shortName } = splitFlag(name, true)
        const displayName = formatVpnDisplayName(shortName, emoji ? flagCountryCode(emoji) : countryCode, locale)
        const flagUrl = emoji ? flagImgUrl(emoji) : countryCode ? `assets/flags/${countryCode}.svg` : UNKNOWN_FLAG
        title.title = displayName
        const row = { id, element, input, name, countryCode, locale, latency: null, displayName: shortName || name }
        if (flagUrl !== UNKNOWN_FLAG) {
            flag.addEventListener('load', () => {
                if (flag.getAttribute('src') === flagUrl) {
                    flag.alt = emoji
                    title.textContent = displayName
                    row.displayName = displayName
                }
            })
            flag.addEventListener('error', () => {
                if (flag.getAttribute('src') !== flagUrl) return
                title.textContent = name
                flag.alt = ''
                flag.style.display = ''
                flag.src = UNKNOWN_FLAG
            })
        }
        flag.src = flagUrl
        label.append(flag, title)
        const latency = document.createElement('span')
        latency.className = 'vpn-managed-latency'
        const state = document.createElement('span')
        state.className = 'vpn-managed-choice-state'
        state.setAttribute('aria-hidden', 'true')
        element.append(input, label, latency, state)
        row.latency = latency
        return row
    }

    function setServers(servers, seenPingRevision = pingRevision) {
        const next = new Map()
        const locale = getLanguage?.() || 'en'
        for (const server of servers) {
            if (typeof server?.id !== 'string' || typeof server?.name !== 'string' || next.has(server.id)) continue
            const name = server.name.trim() || tGet('network.vpnManagedServer')
            const countryCode = typeof server.countryCode === 'string' && /^[a-z]{2}$/i.test(server.countryCode)
                ? server.countryCode.toLowerCase() : null
            const previous = rows.get(server.id)
            const row = previous?.name === name && previous.countryCode === countryCode && previous.locale === locale
                ? previous : createRow(server.id, name, countryCode, locale)
            // A connection or catalog reply can carry the latency from before the current scan.
            const newerPing = previous?.pingRevision > seenPingRevision ? previous : null
            row.pingRevision = newerPing?.pingRevision ?? 0
            applyPing(row, newerPing ?? server)
            next.set(server.id, row)
        }
        orderServers(next)
    }

    // The connected server stays on top; the rest by latency.
    function orderServers(next = rows) {
        const rank = row => row.id === activeServerId ? -1 : typeof row.pingMs === 'number' ? (row.pingStale ? 1 : 0) : 2
        const ordered = [...next].sort(([, a], [, b]) => rank(a) - rank(b) || (a.pingMs ?? 0) - (b.pingMs ?? 0))
        const previousRows = [...rows.values()]
        if (next.size !== rows.size || ordered.some(([, row], index) => row !== previousRows[index])) {
            const focused = document.activeElement
            list.replaceChildren(...ordered.map(([, row]) => row.element))
            if (focused && ordered.some(([, row]) => row.input === focused)) focused.focus({ preventScroll: true })
        }
        rows = new Map(ordered)
        if (rows.has(activeServerId)) selectedServerId = activeServerId
        else if (!rows.has(selectedServerId)) selectedServerId = rows.keys().next().value ?? null
    }

    function applySnapshot(snapshot, seenPingRevision) {
        catalogRevision++
        activeServerId = snapshot.activeServerId
        activeSource = snapshot.activeSource
        activeLimited = snapshot.activeLimited === true
        setServers(snapshot.servers, seenPingRevision)
    }

    async function request(run, operation = 'list') {
        const wasReloading = reloading
        if (operation !== 'list' && operation !== 'reload') cancelRecovery()
        recovering = operation === 'recover'
        if (operation === 'connect' || operation === 'switch') recoveries = []
        const listRequest = operation === 'list' || operation === 'reload'
        const requestGeneration = ++generation
        const seenPingRevision = pingRead?.startRevision ?? pingRevision
        busy = true
        reloading = operation === 'reload'
        if (reloading || wasReloading || reloadTimer !== null) showReloadState()
        switching = operation === 'switch'
        // A switch reads «Подключение…»: «Отключение…» made people think the VPN was being turned off.
        phase = operation === 'disconnect' ? 'disconnecting' : (switching || operation === 'connect' || operation === 'recover' ? 'connecting' : null)
        stage = null
        // A list kept from the last time (main/services/managed-vpn-catalog-cache.js) stays in view while it refreshes.
        render(listRequest && !rows.size ? 'network.vpnManagedLoading' : listRequest ? statusMessageKey : null)
        let result
        try { result = await run() } catch {}
        if (requestGeneration !== generation || controls.hidden) return

        busy = false
        recovering = false
        reloading = false
        phase = null
        stage = null
        switching = false
        const snapshot = result?.data
        const hasSnapshot = Array.isArray(snapshot?.servers)
        if (hasSnapshot) applySnapshot(snapshot, seenPingRevision)
        if (operation === 'reload') showReloadState(Boolean(result?.success && hasSnapshot && rows.size))
        if (!result?.success || !hasSnapshot) {
            if (listRequest && !hasSnapshot) {
                activeServerId = null
                activeSource = null
                setServers([])
            }
            const code = result?.errorCode
            const fallback = listRequest ? 'network.vpnManagedUnavailable' : 'network.vpnManagedConnectFailed'
            render(typeof code === 'string' && Object.hasOwn(MANAGED_ERROR_KEYS, code) ? MANAGED_ERROR_KEYS[code] : fallback)
            if (listRequest && hasSnapshot) maybeRefreshLatency()
            return
        }

        render(!rows.size && !activeServerId ? 'network.vpnManagedUnavailable' : null)
        if (listRequest) maybeRefreshLatency()
    }

    function refresh(force = false) {
        if (controls.hidden || busy) return
        if (force === true) return request(() => authorizedInvoke('vpn-managed-servers', source, true), 'reload')
        return request(() => authorizedInvoke('vpn-managed-servers', source))
    }

    reload?.addEventListener('click', () => refresh(true))

    async function refreshCatalog() {
        if (controls.hidden || busy || catalogRead) return
        const read = { generation, seenPingRevision: pingRead?.startRevision ?? pingRevision }
        catalogRead = read
        try {
            const wasEmpty = !rows.size && !activeServerId
            const result = await authorizedInvoke('vpn-managed-servers', source)
            if (catalogRead !== read || read.generation !== generation || controls.hidden ||
                !Array.isArray(result?.data?.servers)) return
            if (!result.success) {
                if (result.errorCode === 'VPN_MANAGED_NO_MATCH') {
                    applySnapshot(result.data, read.seenPingRevision)
                    render(MANAGED_ERROR_KEYS.VPN_MANAGED_NO_MATCH)
                }
                return
            }
            applySnapshot(result.data, read.seenPingRevision)
            const available = Boolean(rows.size || activeServerId)
            // Right after a Centrio server restart the list is empty for a minute or two (2026-12-07). The
            // automatic connection gave up then; it runs as soon as servers appear.
            if (autoStart && wasEmpty && available && !activeServerId && recoveryTimer === null && !recoveryLimitReached()) {
                catalogRead = null
                return request(() => authorizedInvoke('vpn-managed-autostart', owner, source))
            }
            const recovered = ['network.vpnManagedUnavailable', 'network.vpnCatalogDownloadFailed',
                'network.vpnCatalogRejected', 'network.vpnCatalogNoMatch', 'network.managedVpnOffline'].includes(statusMessageKey)
            const messageKey = !available ? 'network.vpnManagedUnavailable' : recovered ? null : statusMessageKey
            render(messageKey)
            maybeRefreshLatency()
        } catch { /* An automatic refresh leaves the existing catalog in place. */ }
        finally { if (catalogRead === read) catalogRead = null }
    }

    function renderLatency(row) {
        const measured = typeof row.pingMs === 'number'
        const checking = pingRead?.targets.has(row.id) && !pingRead.received.has(row.id)
        row.latency.classList.toggle('vpn-ping-pending', Boolean(checking))
        row.latency.setAttribute('data-quality', checking ? 'pending' : pingQuality(row.pingMs, row.pingStale))
        row.latency.textContent = checking ? tGet('network.vpnPinging')
            : measured ? (row.pingStale ? '≈' : '') + tGet('network.vpnPingMs', { ms: row.pingMs }) : ''
        row.latency.title = checking ? '' : row.pingStale ? tGet('network.vpnPingLastMeasured')
            : measured ? tGet('network.vpnPingThroughTunnel') : tGet('network.vpnPingUnavailable')
    }

    function isMeasuredPing(value) {
        return Number.isSafeInteger(value) && value >= 0
    }

    function applyPing(row, sample) {
        row.pingMs = isMeasuredPing(sample.pingMs) ? sample.pingMs : sample.pingMs === null ? null : undefined
        row.pingStale = typeof row.pingMs === 'number' && sample.pingStale === true
        renderLatency(row)
    }

    function isCurrentPing(read) {
        return pingRead === read && read.owner === owner && read.source === source && !controls.hidden
    }

    function receivePing(read, sample) {
        const row = rows.get(sample?.id)
        if (!row || (sample.pingMs !== null && !isMeasuredPing(sample.pingMs))) return false
        read.received.add(row.id)
        row.pingRevision = ++pingRevision
        applyPing(row, sample)
        return true
    }

    function pingProgress(update) {
        const { requestId, samples } = update ?? {}
        const read = pingRead
        if (!read || requestId !== read.id || !Array.isArray(samples) || !isCurrentPing(read)) return
        // Rows stay in place while the latency is measured (they jumped every 180 ms); they are sorted once it ends.
        for (const sample of samples) receivePing(read, sample)
    }

    function maybeRefreshLatency() {
        if (!pingButton || !rows.size) return
        const elapsed = lastPingAttemptAt === null ? Infinity : now() - lastPingAttemptAt
        if (elapsed >= 0 && elapsed < PING_RETRY_MS) return
        if ([...rows.values()].some(row => row.pingMs == null || row.pingStale)) void refreshLatency(true)
    }

    async function refreshLatency(missingOnly = false) {
        if (controls.hidden || busy || pingRead || !rows.size) return
        const targets = new Set([...rows.values()]
            .filter(row => !missingOnly || row.pingMs == null || row.pingStale).map(row => row.id))
        const read = { owner, source, generation, catalogRevision, id: ++pingRequestId, startRevision: pingRevision,
            targets, received: new Set(), sortTimer: null }
        pingRead = read
        lastPingAttemptAt = now()
        setPingBusy(true)
        for (const row of rows.values()) renderLatency(row)
        try {
            const result = await authorizedInvoke('vpn-managed-ping', source, missingOnly === true, read.id)
            if (isCurrentPing(read) && result?.success && Array.isArray(result.data?.servers)) {
                for (const sample of result.data.servers) {
                    if (read.targets.has(sample?.id) && !read.received.has(sample.id)) receivePing(read, sample)
                }
                // Reauthorization can change the catalog. Keep any newer route or catalog request authoritative.
                if (read.generation === generation && read.catalogRevision === catalogRevision && !catalogRead) {
                    applySnapshot(result.data, read.startRevision)
                } else orderServers()
                render()
            }
        } catch { /* Leave the last successful measurements visible. */ }
        finally {
            if (pingRead === read) releaseLatency()
        }
    }

    function releaseLatency() {
        if (pingRead?.sortTimer != null) cancelPing(pingRead.sortTimer)
        pingRead = null
        for (const row of rows.values()) renderLatency(row)
        setPingBusy(false)
    }

    function resetCatalogSchedule() {
        if (catalogTimer !== null) cancelCatalog(catalogTimer)
        catalogTimer = null
        catalogRead = null
        const scope = source ? Symbol() : null
        catalogScope = scope
        if (!scope) return
        let emptyDelay = EMPTY_CATALOG_RETRY_MS
        const arm = () => {
            const available = rows.size || activeServerId
            const delay = available ? CATALOG_REFRESH_MS : emptyDelay
            emptyDelay = available ? EMPTY_CATALOG_RETRY_MS : Math.min(CATALOG_REFRESH_MS, emptyDelay * 2)
            catalogTimer = scheduleCatalog(async () => {
                if (catalogScope !== scope) return
                await refreshCatalog()
                if (catalogScope === scope) arm()
            }, delay)
            catalogTimer?.unref?.()
        }
        arm()
    }

    action.addEventListener('click', () => {
        if (!controls.hidden && (recovering || recoveryTimer !== null)) return request(() => invokeIpc('vpn-managed-disconnect', owner), 'disconnect')
        if (controls.hidden || busy) return
        if (activeServerId) return request(() => invokeIpc('vpn-managed-disconnect', owner), 'disconnect')
        if (selectedServerId) return chooseServer(selectedServerId)
        return refresh(true)
    })

    function syncEntitlement(ownerChanged, retryPaid = false) {
        const nextSource = !owner ? null : paidUntil > now() ? 'paid' : trialEntitled ? 'trial' : null
        if (ownerChanged || source !== nextSource) {
            cancelRecovery()
            recoveries = []
            recovering = false
            source = nextSource
            generation += 1
            busy = false
            reloading = false
            showReloadState()
            phase = null
            switching = false
            activeServerId = null
            activeSource = null
            setServers([])
            controls.hidden = !source
            onSourceChange(Boolean(source))
            statusMessageKey = null
            message.textContent = ''
            releaseLatency()
            lastPingAttemptAt = null
            resetCatalogSchedule()
            if (!source) return onLayout()
        } else if (!retryPaid || source !== 'paid' || busy || activeSource === 'paid' || recoveryTimer !== null || recoveryLimitReached()) {
            return
        }
        return autoStart
            ? request(() => authorizedInvoke('vpn-managed-autostart', owner, source))
            : refresh()
    }

    function setPaidUntil(expiry) {
        if (expiry === paidUntil) return
        if (paidTimer !== null) cancel(paidTimer)
        paidUntil = expiry
        paidTimer = null
        if (!paidUntil) return
        const expectedOwner = owner
        const arm = () => schedule(() => {
            if (owner !== expectedOwner || paidUntil !== expiry) return
            if (expiry > now()) { paidTimer = arm(); return }
            paidTimer = null
            paidUntil = 0
            return syncEntitlement(false)
        }, Math.min(MAX_TIMEOUT_MS, Math.max(0, expiry - now())))
        paidTimer = arm()
    }

    function syncOwner() {
        const nextOwner = getAccountId?.() ?? null
        if (owner === nextOwner) return false
        owner = nextOwner
        trialEntitled = false
        setPaidUntil(0)
        return true
    }

    return {
        refresh,
        syncStatus() { if (!controls.hidden) render() },
        refreshLatency,
        pingProgress,
        stageChanged(payload) {
            const next = payload?.stage === 'checking' ? 'checking' : null
            if (phase !== 'connecting' || next === stage) return
            stage = next
            render(null)
        },
        routeChanged(change) {
            if (change?.active) cancelRecovery()
            if (change?.recover) return recoverRoute(change.recover)
            if (phase === 'disconnecting' && change?.active === false) {
                activeServerId = null
                activeSource = null
                if (switching) phase = 'connecting'
                render(null)
            }
        },
        hasPaid() {
            return paidUntil > now()
        },
        setEntitlement(nextEntitlement) {
            const ownerChanged = syncOwner()
            trialEntitled = Boolean(nextEntitlement)
            return syncEntitlement(ownerChanged)
        },
        setProfile(profile) {
            const ownerChanged = syncOwner()
            if (profile?.id === owner && Object.hasOwn(profile, 'proUltra')) {
                setPaidUntil(activeProUltraExpiry(profile.proUltra, now()))
            }
            return syncEntitlement(ownerChanged, true)
        }
    }
}

module.exports = { bindManagedVpn }
