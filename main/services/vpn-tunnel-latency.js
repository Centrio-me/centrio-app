const { spawn } = require('node:child_process')
const { lookup: systemLookup } = require('node:dns/promises')
const { createServer } = require('node:net')
const { performance } = require('node:perf_hooks')
const { buildSingboxConfig, buildXrayConfig, engineForOutbound } = require('../../server-src/src/lib/vpn-profile')
const { normalizeHostname, publicEndpoint, publicDnsCandidates } = require('./managed-vpn-latency')

const LOOPBACK = '127.0.0.1'
const PROFILES_PER_BATCH = 32
const MAX_NETWORK_WORKERS = 8
const PROBE_TIMEOUT_MS = 1800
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

async function pinOutbound(parsed, resolve) {
    const outbound = parsed?.outbound
    const port = outbound?.server_port
    const host = outbound?.server
    if (!PROTOCOLS.has(outbound?.type) || typeof host !== 'string' || host.length > 253 ||
        !Number.isInteger(port) || port < 1 || port > 65535 ||
        (outbound.tls?.insecure !== undefined && outbound.tls.insecure !== false)) return null

    // XHTTP can use another endpoint for downloads. Keep every automatic probe on its pinned address.
    const extra = outbound.transport?.type === 'xhttp' ? outbound.transport.extra : undefined
    if (extra != null && (typeof extra !== 'object' || Array.isArray(extra) ||
        Object.keys(extra).some(name => !/^[a-z][a-z0-9_]*$/i.test(name) || name.toLowerCase() === 'downloadsettings'))) return null

    const literal = publicEndpoint(host.startsWith('[') && host.endsWith(']') ? host.slice(1, -1) : host)
    if (literal) return { ...outbound, server: literal.host }
    const hostname = normalizeHostname(host)
    if (!hostname) return null
    const endpoint = await resolve(hostname)
    if (!endpoint) return null

    const tls = outbound.tls?.enabled && !outbound.tls.server_name
        ? { ...outbound.tls, server_name: hostname } : outbound.tls
    let transport = outbound.transport
    const headers = transport?.headers
    if (transport?.type === 'ws' && !Object.keys(headers ?? {}).some(key => key.toLowerCase() === 'host')) {
        transport = { ...transport, headers: { ...headers, Host: tls?.server_name ?? hostname } }
    } else if (['xhttp', 'httpupgrade'].includes(transport?.type) && !transport.host && !tls?.enabled) {
        transport = { ...transport, host: hostname }
    }
    return { ...outbound, server: endpoint.host, tls, transport }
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
        const ended = () => { exit.abort(); resolve(false) }
        child.once('error', ended)
        child.once('exit', ended)
    })
    const reported = new Promise(resolve => {
        for (const stream of [child.stdout, child.stderr]) {
            let tail = ''
            stream.on('data', chunk => {
                tail = (tail + chunk.toString('utf8')).slice(-1024)
                if (pattern.test(tail)) resolve(true)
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
            const startedAt = performance.now()
            const response = await partition.fetch(target.href, {
                cache: 'no-store', credentials: 'omit', redirect: 'error',
                signal: AbortSignal.any([signal, AbortSignal.timeout(PROBE_TIMEOUT_MS)]),
            })
            const elapsed = Math.max(1, Math.round(performance.now() - startedAt))
            await response.body?.cancel()
            return response.ok && !signal.aborted && elapsed <= PROBE_TIMEOUT_MS ? elapsed : null
        } catch { return null }
        finally {
            try { await partition.closeAllConnections() } catch {}
        }
    }

    async function checkEngine(engine, entries, slots, signal, report) {
        let owned
        try {
            const executable = getEnginePath(engine)
            if (!executable) return
            // Reservation releases are immediately followed by spawn. Only our child's readiness enables a request.
            await Promise.all(entries.map(entry => entry.reservation.close()))
            if (signal.aborted) return
            const config = JSON.stringify(buildBatchConfig(engine, entries))
            owned = manageChild(spawnProcess(executable, ['run', '-c', engine === 'xray' ? 'stdin:' : 'stdin'], {
                windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'],
            }), engine, config)
            ownedChildren.add(owned)
            signal.addEventListener('abort', owned.kill, { once: true })
            if (!await abortable(owned.ready, AbortSignal.any([signal, AbortSignal.timeout(STARTUP_TIMEOUT_MS)]))) return
            const probeSignal = AbortSignal.any([signal, owned.signal])
            const pending = entries.values()
            await Promise.all(slots.map(async slot => {
                for (const entry of pending) {
                    if (probeSignal.aborted) break
                    report(entry.id, await probe(slot, entry.port, probeSignal))
                }
            }))
        } catch { /* The unmeasured profiles are reported below. */ }
        finally {
            if (owned) signal.removeEventListener('abort', owned.kill)
            await owned?.stop()
            ownedChildren.delete(owned)
            await Promise.all(entries.map(entry => entry.reservation.close()))
            for (const entry of entries) report(entry.id, null)
        }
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
                    .then(records => publicDnsCandidates(records)[0], () => null)
                resolvedHosts.set(hostname, result)
            }
            return resolvedHosts.get(hostname)
        }
        for (let offset = 0; offset < profiles.length && !signal.aborted; offset += PROFILES_PER_BATCH) {
            const groups = new Map()
            await Promise.all(profiles.slice(offset, offset + PROFILES_PER_BATCH).map(async ({ id, parsed }) => {
                try {
                    const outbound = await pinOutbound(parsed, resolve)
                    if (!outbound || signal.aborted) return report(id, null)
                    const reservation = await reservePort()
                    const engine = engineForOutbound(outbound)
                    if (!groups.has(engine)) groups.set(engine, [])
                    groups.get(engine).push({ id, outbound, port: reservation.port, reservation })
                } catch { report(id, null) }
            }))
            const profileCount = [...groups.values()].reduce((sum, entries) => sum + entries.length, 0)
            let usedSlots = 0
            await Promise.all([...groups].map(([engine, entries], index) => {
                const available = groups.size > 1 && index === 0
                    ? Math.min(MAX_NETWORK_WORKERS - 1, Math.max(1, Math.round(entries.length / profileCount * MAX_NETWORK_WORKERS)))
                    : MAX_NETWORK_WORKERS - usedSlots
                const count = Math.min(entries.length, available)
                const slots = Array.from({ length: count }, (_, position) => usedSlots + position)
                usedSlots += count
                return checkEngine(engine, entries, slots, signal, report)
            }))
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

module.exports = { createVpnTunnelLatency }
