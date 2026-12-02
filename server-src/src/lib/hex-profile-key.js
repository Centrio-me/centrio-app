const { createHash } = require('node:crypto')

function stable(value) {
    if (Array.isArray(value)) return value.map(stable)
    if (value && typeof value === 'object') {
        return Object.fromEntries(Object.keys(value).sort().map(key => [key, stable(value[key])]))
    }
    return value
}

function hexProfileKey(profile) {
    const node = profile?.outbound
    if (typeof node?.type !== 'string' || typeof node.server !== 'string' ||
        !Number.isInteger(node.server_port) || node.server_port < 1 || node.server_port > 65535) return null
    const route = [node.type, node.server.toLowerCase(), node.server_port, node.flow, node.method, node.security,
        node.alter_id, node.transport, node.tls, node.obfs]
    return createHash('sha256').update('centrio-hex-profile-v1\0').update(JSON.stringify(stable(route))).digest('hex')
}

function publicHexCatalog(snapshot) {
    if (!Number.isSafeInteger(snapshot?.checkedAt) || !Array.isArray(snapshot.keys)) return null
    return { checkedAt: snapshot.checkedAt, keys: snapshot.keys.filter(key => typeof key === 'string' && /^[a-f0-9]{64}$/.test(key)) }
}

module.exports = { hexProfileKey, publicHexCatalog }
