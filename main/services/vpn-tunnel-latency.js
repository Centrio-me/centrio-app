const { spawn } = require('node:child_process')
const { lookup: systemLookup } = require('node:dns/promises')
const { createServer } = require('node:net')
const { performance } = require('node:perf_hooks')
const { buildSingboxConfig, buildXrayConfig, engineForOutbound } = require('../../server-src/src/lib/vpn-profile')
const { normalizeHostname, publicEndpoint, publicDnsCandidates } = require('./managed-vpn-latency')

const LOOPBACK = '127.0.0.1'
const PROFILES_PER_BATCH = 32
const MAX_NETWORK_WORKERS = 8
const MAX_STARTUP_RETRIES = 12
const WARMUP_TIMEOUT_MS = 4500
const SAMPLE_TIMEOUT_MS = 1800
const PREPARE_TIMEOUT_MS = 850
const STARTUP_TIMEOUT_MS = 3500
const PROTOCOLS = new Set(['vless', 'vmess', 'trojan', 'shadowsocks', 'hysteria2'])

function abortable(promise, signal) {
    return new Promise((resolve, reject) => {
        const abort = () => reject(signal.reason)
        promise.then(
            value => { signal.removeEventListener('abort', abort); resolve(value) },
            error => { signal.removeEventListener('abort', abort); reject(error) },
        )
        if (signal.aborted) abort()
        else signal.addEventListener('abort', abort, { once: true })
    })
}

async function pinOutbounds(parsed, resolve) {
    const outbound = parsed?.outbound
    const port = outbound?.server_port
    const host = outbound?.server
    if (!PROTOCOLS.has(outbound?.type) || typeof host !== 'string' || host.length > 253 ||
        !Number.isInteger(port) || port < 1 || port > 65535 ||
        (outbound.tls?.insecure !== undefined && outbound.tls.insecure !== false)) return []

    // XHTTP can use another endpoint for downloads. Keep every automatic probe on its pinned address.
    const extra = outbound.transport?.type === 'xhttp' ? outbound.transport.extra : undefined
    if (extra != null && (typeof extra !== 'object' || Array.isArray(extra) ||
        Object.keys(extra).some(name => !/^[a-z][a-z0-9_]*$/i.test(name) || name.toLowerCase() === 'downloadsettings'))) return []

    const literal = publicEndpoint(host.startsWith('[') && host.endsWith(']') ? host.slice(1, -1) : host)
    if (literal) return [{ ...outbound, server: literal.host }]
    const hostname = normalizeHostname(host)
    if (!hostname) return []
    const endpoints = await resolve(hostname)

    const tls = outbound.tls?.enabled && !outbound.tls.server_name
        ? { ...outbound.tls, server_name: hostname } : outbound.tls
    let transport = outbound.transport
    const headers = transport?.headers
    if (transport?.type === 'ws' && !Object.keys(headers ?? {}).some(key => key.toLowerCase() === 'host')) {
        transport = { ...transport, headers: { ...headers, Host: tls?.server_name ?? hostname } }
    } else if (['xhttp', 'httpupgrade'].includes(transport?.type) && !transport.host && !tls?.enabled) {
        transport = { ...transport, host: hostname }
    }
    return endpoints.map(endpoint => ({ ...outbound, server: endpoint.host, tls, transport }))
}

function reservePort() {
    const server = createServer()
    return new Promise((resolve, reject) => {
        server.once('error', reject)
        server.listen({ host: LOOPBACK, port: 0, exclusive: true }, () => {
            let closing
            resolve({ port: server.address().port, close: () => (closing ??= new Promise(done => server.close(done))) })
        })
    })
}

function buildBatchConfig(engine, entries) {
    const xray = engine === 'xray'
    const build = xray ? buildXrayConfig : buildSingboxConfig
    const inbounds = []
    const outbounds = [xray ? { tag: 'blocked', protocol: 'blackhole' } : { tag: 'blocked', type: 'block' }]
    const rules = []
    let dns
    for (const [index, entry] of entries.entries()) {
        const config = build(entry.outbound, entry.port)
        const inboundTag = 'ping-in-' + index
        const outboundTag = 'ping-out-' + index
        inbounds.push({ ...config.inbounds[0], tag: inboundTag })
        outbounds.push({ ...config.outbounds[0], tag: outboundTag })
        rules.push(xray ? { type: 'field', inboundTag: [inboundTag], outboundTag }
            : { inbound: [inboundTag], outbound: outboundTag })
        dns ??= config.dns
    }
    if (xray) return { log: { loglevel: 'warning' }, inbounds, outbounds, routing: { rules } }
    return { log: { level: 'info', timestamp: false }, dns, inbounds,
        outbounds: [...outbounds, { type: 'direct', tag: 'direct' }], route: { rules, final: 'blocked' } }
}

function manageChild(child, engine, config) {
    const pattern = engine === 'xray' ? /\bXray\s+\S+\s+started\b/i : /\bsing-box started\b/i
    const exit = new AbortController()
    const completion = new Promise(resolve => {
        const ended = reason => { exit.abort(); resolve(reason) }
        child.once('error', () => ended('unavailable'))
        child.once('exit', code => ended(Number.isInteger(code) && code !== 0 ? 'rejected' : 'unavailable'))
    })
    const reported = new Promise(resolve => {
        for (const stream of [child.stdout, child.stderr]) {
            let tail = ''
            stream.on('data', chunk => {
                tail = (tail + chunk.toString('utf8')).slice(-1024)
                if (pattern.test(tail)) resolve('ready')
            })
        }
    })
    child.stdin.on('error', () => {})
    child.stdin.end(config)
    let killRequested = false
    const kill = () => {
        if (killRequested || exit.signal.aborted) return
        killRequested = true
        try { child.kill('SIGKILL') } catch {}
    }
    return {
        ready: Promise.race([reported, completion]), signal: exit.signal, kill,
        async stop() {
            kill()
            if (exit.signal.aborted) return
            let timer
            try {
                await Promise.race([completion, new Promise(resolve => { timer = setTimeout(resolve, 300) })])
            } finally { clearTimeout(timer) }
        },
    }
}

// Keep one isolated connection for this route only. Consuming the small /health
// response lets Chromium reuse it. Never score the initial SOCKS/TLS handshake.
async function measureWarmLatency(partition, url, signal, clock = () => performance.now()) {
    async function request(limit) {
        const timeout = AbortSignal.any([signal, AbortSignal.timeout(limit)])
        const start = clock()
        const response = await partition.fetch(url, {
            cache: 'no-store', credentials: 'omit', redirect: 'error', signal: timeout
        })
        const elapsed = clock() - start
        if (!response.ok || response.redirected || Number(response.headers?.get('content-length')) > 16384) {
            await response.body?.cancel()
            return null
        }
        await response.arrayBuffer()
        return timeout.aborted || elapsed > limit ? null : Math.max(1, Math.round(elapsed))
    }
    if (signal.aborted || await request(WARMUP_TIMEOUT_MS).catch(() => null) === null) return null
    const times = []
    for (let i = 0; i < 3 && !signal.aborted; i++) {
        const ms = await request(SAMPLE_TIMEOUT_MS).catch(() => null)
        if (ms !== null) times.push(ms)
    }
    if (signal.aborted || times.length < 2) return null
    times.sort((a, b) => a - b)
    return times.length === 3 ? times[1] : Math.round((times[0] + times[1]) / 2)
}

function createVpnTunnelLatency({ getEnginePath, probeUrl, session, lookup = systemLookup, spawnProcess = spawn } = {}) {
    const target = new URL(probeUrl)
    if (target.protocol !== 'https:' || target.username || target.password || target.hash) {
        throw new TypeError('VPN latency requires a fixed HTTPS probe')
    }
    let tail = Promise.resolve()
    const lifetime = new AbortController()
    const ownedChildren = new Set()

    async function probe(slot, port, signal) {
        const partition = session.fromPartition('centrio-vpn-ping-' + slot, { cache: false })
        try {
            await partition.closeAllConnections()
            const proxy = LOOPBACK + ':' + port
            await partition.setProxy({ mode: 'fixed_servers', proxyRules: 'socks5://' + proxy, proxyBypassRules: '<-loopback>' })
            if (await partition.resolveProxy(target.href) !== 'SOCKS5 ' + proxy || signal.aborted) return null
            return await measureWarmLatency(partition, target.href, signal)
        } catch { return null }
        finally {
            try { await partition.closeAllConnections() } catch {}
        }
    }

    async function checkEngine(engine, executable, entries, slots, signal, report) {
        let owned
        const prepared = (await Promise.all(entries.map(async entry => {
            try {
                const reservation = await reservePort()
                return { ...entry, port: reservation.port, reservation }
            } catch { return null }
        }))).filter(Boolean)
        try {
            if (!prepared.length || signal.aborted) return false
            let config
            try { config = JSON.stringify(buildBatchConfig(engine, prepared)) }
            catch { return true }
            // Reservation releases are immediately followed by spawn. Only our child's readiness enables a request.
            await Promise.all(prepared.map(entry => entry.reservation.close()))
            if (signal.aborted) return false
            owned = manageChild(spawnProcess(executable, ['run', '-c', engine === 'xray' ? 'stdin:' : 'stdin'], {
                windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'],
            }), engine, config)
            ownedChildren.add(owned)
            signal.addEventListener('abort', owned.kill, { once: true })
            const startup = await abortable(owned.ready, AbortSignal.any([signal, AbortSignal.timeout(STARTUP_TIMEOUT_MS)]))
            if (startup !== 'ready') return startup === 'rejected'
            const probeSignal = AbortSignal.any([signal, owned.signal])
            const pending = prepared.values()
            await Promise.all(slots.map(async slot => {
                for (const entry of pending) {
                    if (probeSignal.aborted) break
                    report(entry.id, await probe(slot, entry.port, probeSignal))
                }
            }))
            return false
        } catch { /* The unmeasured profiles are reported below. */ }
        finally {
            if (owned) signal.removeEventListener('abort', owned.kill)
            await owned?.stop()
            ownedChildren.delete(owned)
            await Promise.all(prepared.map(entry => entry.reservation.close()))
        }
        return false
    }

    async function checkGroup(engine, entries, slots, signal, report) {
        const executable = getEnginePath(engine)
        const cohorts = [entries]
        for (const cohort of cohorts) {
            if (signal.aborted) return
            const rejected = executable && await checkEngine(engine, executable, cohort, slots, signal, report)
            // A malformed profile can reject the entire config. Retry with smaller disjoint cohorts.
            if (rejected && cohort.length > 1 && cohorts.length + 2 <= MAX_STARTUP_RETRIES + 1) {
                const middle = Math.ceil(cohort.length / 2)
                cohorts.push(cohort.slice(0, middle), cohort.slice(middle))
            } else {
                for (const entry of cohort) report(entry.id, null)
            }
        }
    }

    async function measureCohort(entries, signal, report) {
        const groups = new Map()
        for (const entry of entries) {
            const engine = engineForOutbound(entry.outbound)
            if (!groups.has(engine)) groups.set(engine, [])
            groups.get(engine).push(entry)
        }
        let usedSlots = 0
        await Promise.all([...groups].map(([engine, group], index) => {
            const available = groups.size > 1 && index === 0
                ? Math.min(MAX_NETWORK_WORKERS - 1, Math.max(1, Math.round(group.length / entries.length * MAX_NETWORK_WORKERS)))
                : MAX_NETWORK_WORKERS - usedSlots
            const count = Math.min(group.length, available)
            const slots = Array.from({ length: count }, (_, position) => usedSlots + position)
            usedSlots += count
            return checkGroup(engine, group, slots, signal, report)
        }))
    }

    async function measureBatch(profiles, signal, onResult) {
        const resolvedHosts = new Map()
        const reported = new Set()
        const report = (id, value) => {
            if (signal.aborted || reported.has(id)) return
            reported.add(id)
            onResult(id, value)
        }
        const resolve = hostname => {
            if (!resolvedHosts.has(hostname)) {
                const preparation = AbortSignal.any([signal, AbortSignal.timeout(PREPARE_TIMEOUT_MS)])
                const result = abortable(lookup(hostname, { all: true, order: 'ipv4first' }), preparation)
                    .then(records => publicDnsCandidates(records).filter(Boolean), () => [])
                resolvedHosts.set(hostname, result)
            }
            return resolvedHosts.get(hostname)
        }
        const alternates = new Map()
        for (let offset = 0; offset < profiles.length && !signal.aborted; offset += PROFILES_PER_BATCH) {
            const prepared = await Promise.all(profiles.slice(offset, offset + PROFILES_PER_BATCH).map(async ({ id, parsed }) => {
                try {
                    return { id, outbounds: await pinOutbounds(parsed, resolve) }
                } catch { return { id, outbounds: [] } }
            }))
            const entries = []
            const nextAddress = new Map()
            for (const { id, outbounds } of prepared) {
                const [outbound, alternate] = outbounds
                if (!outbound || signal.aborted) {
                    report(id, null)
                    continue
                }
                entries.push({ id, outbound })
                if (alternate) nextAddress.set(id, alternate)
            }
            await measureCohort(entries, signal, (id, value) => {
                if (signal.aborted || reported.has(id) || alternates.has(id)) return
                const outbound = nextAddress.get(id)
                if (value === null && outbound) alternates.set(id, { id, outbound })
                else report(id, value)
            })
        }
        // A retry must not take a worker from a profile that has not had a first attempt.
        const pending = [...alternates.values()]
        for (let offset = 0; offset < pending.length && !signal.aborted; offset += PROFILES_PER_BATCH) {
            await measureCohort(pending.slice(offset, offset + PROFILES_PER_BATCH), signal, report)
        }
    }

    function measureProfiles(profiles, { signal, onResult = () => {} } = {}) {
        const effectiveSignal = signal ? AbortSignal.any([signal, lifetime.signal]) : lifetime.signal
        const operation = tail.then(() => measureBatch(profiles, effectiveSignal, onResult))
        tail = operation.catch(() => {})
        return operation
    }
    measureProfiles.close = () => {
        lifetime.abort()
        for (const owned of ownedChildren) owned.kill()
    }
    return measureProfiles
}

module.exports = { createVpnTunnelLatency, measureWarmLatency }
