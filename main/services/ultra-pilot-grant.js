const { createPublicKey, verify } = require('node:crypto')

const ACCOUNT_ID = /^[a-z0-9][a-z0-9_-]{0,127}$/i
const HEX_ORIGIN = 'https://api.relayhub.surf'
const MAX_GRANT_BYTES = 8 * 1024
const MAX_ENCRYPTED_BYTES = 16 * 1024
const decoder = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true })

function verifierKey(pem) {
    if (typeof pem !== 'string' || pem.length > 1024 || !pem.trimStart().startsWith('-----BEGIN PUBLIC KEY-----')) return null
    try {
        const key = createPublicKey(pem)
        return key.asymmetricKeyType === 'ed25519' ? key : null
    } catch { return null }
}

function decodeBase64Url(value) {
    if (typeof value !== 'string' || !/^[a-z0-9_-]+$/i.test(value)) return null
    const bytes = Buffer.from(value, 'base64url')
    return bytes.toString('base64url') === value ? bytes : null
}

function paidHexUrl(value) {
    if (typeof value !== 'string' || value.length > 4096 || value.includes('#')) return false
    const url = new URL(value)
    return value === url.href && url.origin === HEX_ORIGIN && !url.username && !url.password &&
        /^\/sub\/[^/]/.test(url.pathname) && !/%(?:2f|5c)/i.test(url.pathname)
}

function signedProof(text, userId, key, now) {
    if (typeof text !== 'string' || Buffer.byteLength(text) > MAX_GRANT_BYTES || !Number.isFinite(now)) return null
    const envelope = JSON.parse(text)
    if (!envelope || typeof envelope !== 'object' || Object.keys(envelope).length !== 2) return null
    const payload = decodeBase64Url(envelope.payload)
    const signature = decodeBase64Url(envelope.signature)
    if (!payload || signature?.length !== 64 || !verify(null, payload, key, signature)) return null

    const grant = JSON.parse(decoder.decode(payload))
    if (!grant || typeof grant !== 'object' || Object.keys(grant).length !== 6 || grant.version !== 1 ||
        grant.purpose !== 'centrio-pro-ultra-pilot' || grant.term !== 'year' || grant.userId !== userId ||
        typeof grant.expiresAt !== 'string' || !paidHexUrl(grant.subscriptionUrl)) return null
    const expiry = new Date(grant.expiresAt)
    if (!(expiry.getTime() > now) || expiry.toISOString() !== grant.expiresAt) return null
    return { accountId: userId, expiresAt: grant.expiresAt, subscriptionUrl: grant.subscriptionUrl }
}

function createUltraPilotGrant({ publicKey, safeStorage, readEncryptedGrant, clock = Date.now, platform = process.platform } = {}) {
    const key = verifierKey(publicKey)
    const supported = userId => key && platform === 'win32' && typeof userId === 'string' && ACCOUNT_ID.test(userId) &&
        safeStorage?.isEncryptionAvailable?.() === true

    function sealForUser(text, userId) {
        try {
            if (!supported(userId) || !signedProof(text, userId, key, clock())) return null
            const encrypted = safeStorage.encryptString(text)
            return Buffer.isBuffer(encrypted) && encrypted.length > 0 && encrypted.length <= MAX_ENCRYPTED_BYTES ? encrypted : null
        } catch { return null }
    }

    async function readForUser(userId) {
        try {
            if (!supported(userId) || typeof readEncryptedGrant !== 'function') return null
            const encrypted = await readEncryptedGrant()
            if (!Buffer.isBuffer(encrypted) || encrypted.length === 0 || encrypted.length > MAX_ENCRYPTED_BYTES) return null
            const text = await safeStorage.decryptString(encrypted)
            return signedProof(text, userId, key, clock())
        } catch { return null }
    }

    return { readForUser, sealForUser }
}

module.exports = { createUltraPilotGrant }
