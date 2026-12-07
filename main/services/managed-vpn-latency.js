const { lookup: systemLookup } = require('node:dns/promises')
const { BlockList, createConnection, isIP } = require('node:net')
const { performance } = require('node:perf_hooks')
const { domainToASCII } = require('node:url')

const TCP_PROTOCOLS = new Set(['vless', 'vmess', 'trojan', 'shadowsocks'])
const RESERVED_V4 = new BlockList()
const GLOBAL_V6 = new BlockList()
const RESERVED_V6 = new BlockList()

// Match the address policy of the server-side Hex tunnel verifier.
for (const [prefix, bits] of [
    ['0.0.0.0', 8], ['10.0.0.0', 8], ['100.64.0.0', 10], ['127.0.0.0', 8], ['169.254.0.0', 16],
    ['172.16.0.0', 12], ['192.0.0.0', 24], ['192.0.2.0', 24], ['192.88.99.0', 24], ['192.168.0.0', 16],
    ['198.18.0.0', 15], ['198.51.100.0', 24], ['203.0.113.0', 24], ['224.0.0.0', 3],
]) RESERVED_V4.addSubnet(prefix, bits)
GLOBAL_V6.addSubnet('2000::', 3, 'ipv6')
for (const [prefix, bits] of [['2001::', 23], ['2001:db8::', 32], ['2002::', 16], ['3fff::', 20]]) {
    RESERVED_V6.addSubnet(prefix, bits, 'ipv6')
}

function publicEndpoint(address) {
    if (typeof address !== 'string' || address.includes('%')) return null
    const family = isIP(address)
    if (family === 4 && !RESERVED_V4.check(address, 'ipv4')) return { host: address, family }
    if (family === 6 && GLOBAL_V6.check(address, 'ipv6') && !RESERVED_V6.check(address, 'ipv6')) {
        return { host: new URL(`http://[${address}]/`).hostname.slice(1, -1), family }
    }
    return null
}

function publicDnsCandidates(records) {
    let first
    let nextSameFamily
    for (const record of Array.isArray(records) ? records : []) {
        const endpoint = publicEndpoint(record?.address)
        if (!endpoint) continue
        if (!first) first = endpoint
        else if (endpoint.family !== first.family) return [first, endpoint]
        else if (!nextSameFamily && endpoint.host !== first.host) nextSameFamily = endpoint
    }
    return [first, nextSameFamily]
}

function normalizeHostname(host) {
    if (/[\s:/\\@?#%]/u.test(host)) return ''
    const name = domainToASCII(host).toLowerCase()
    if (name.length > 253 || !/^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(name) ||
        /(?:^|\.)(?:localhost|local|internal|home\.arpa)$/.test(name)) return ''
    return name
}

function createManagedVpnLatency({ lookup = systemLookup, connect = createConnection,
    now = () => performance.now(), timeoutMs = 850, hedgeMs = 125 } = {}) {
    return async function measureManagedVpnLatency(parsed, { signal } = {}) {
        const { type, server, server_port: port } = parsed?.outbound ?? {}
        if (signal?.aborted || !TCP_PROTOCOLS.has(type) || typeof server !== 'string' || server.length > 253 ||
            !Number.isInteger(port) || port < 1 || port > 65535) return null

        const bracketed = server.startsWith('[') && server.endsWith(']')
        const host = bracketed ? server.slice(1, -1) : server
        const family = isIP(host)
        if (bracketed && family !== 6) return null
        const hostname = family ? '' : normalizeHostname(host)
        const endpoint = family ? publicEndpoint(host) : null
        if (!endpoint && !hostname) return null

        return new Promise(resolve => {
            const sockets = new Set()
            let alternate
            let hedgeTimer
            let settled = false
            const abort = () => finish(null)
            const deadline = now() + timeoutMs
            const timer = setTimeout(abort, timeoutMs)
            signal?.addEventListener('abort', abort, { once: true })

            function finish(result) {
                if (settled) return
                settled = true
                clearTimeout(timer)
                clearTimeout(hedgeTimer)
                alternate = undefined
                signal?.removeEventListener('abort', abort)
                const pendingSockets = [...sockets]
                sockets.clear()
                for (const socket of pendingSockets) socket.destroy()
                resolve(result)
            }

            function dialAlternate() {
                clearTimeout(hedgeTimer)
                const address = alternate
                alternate = undefined
                if (!settled && address) dial(address)
            }

            function dialFailed() {
                if (settled) return
                if (alternate) dialAlternate()
                else if (!sockets.size) finish(null)
            }

            function dial(address) {
                const started = now()
                if (started >= deadline) return abort()
                let socket
                try { socket = connect({ ...address, port }) } catch { return dialFailed() }
                sockets.add(socket)
                const fail = () => {
                    if (!sockets.delete(socket)) return
                    socket.destroy()
                    dialFailed()
                }
                socket.once('error', fail)
                socket.once('close', fail)
                socket.once('connect', () => {
                    if (!sockets.has(socket)) return
                    const connectedAt = now()
                    finish(connectedAt < deadline ? Math.max(0, Math.round(connectedAt - started)) : null)
                })
            }

            async function begin() {
                const [first, second] = endpoint ? [endpoint]
                    : publicDnsCandidates(await lookup(hostname, { all: true, order: 'ipv4first' }))
                if (settled || !first) return abort()
                alternate = second
                if (alternate) hedgeTimer = setTimeout(dialAlternate, hedgeMs)
                dial(first)
            }

            begin().catch(abort)
        })
    }
}

const measureManagedVpnLatency = createManagedVpnLatency()

module.exports = { createManagedVpnLatency, measureManagedVpnLatency, normalizeHostname, publicEndpoint, publicDnsCandidates }
