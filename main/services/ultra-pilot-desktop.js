const fs = require('node:fs/promises')
const path = require('node:path')
const { createUltraPilotGrant } = require('./ultra-pilot-grant')
const { createUltraPilotWindowsStorage } = require('./ultra-pilot-windows-storage')

const MAX_BYTES = 16 * 1024
let grantReader
let file

function configure() {
    if (grantReader || process.platform !== 'win32') return
    let publicKey
    try { ({ publicKey } = require('../config/ultra-pilot-key')) }
    catch (error) {
        if (error.code !== 'MODULE_NOT_FOUND') throw error
        return
    }
    const { app } = require('electron')
    if (!app) return
    file = path.join(app.getPath('userData'), 'ultra-pilot.dpapi')
    grantReader = createUltraPilotGrant({
        publicKey,
        safeStorage: createUltraPilotWindowsStorage(),
        async readEncryptedGrant() {
            const handle = await fs.open(file, 'r')
            try {
                const info = await handle.stat()
                if (!info.isFile() || info.size < 1 || info.size > MAX_BYTES) return null
                const encrypted = Buffer.alloc(info.size)
                const { bytesRead } = await handle.read(encrypted, 0, info.size, 0)
                return bytesRead === info.size ? encrypted : null
            } finally { await handle.close() }
        },
    })
}

async function hasFile() {
    configure()
    if (!grantReader) return false
    try {
        const info = await fs.stat(file)
        return info.isFile() && info.size > 0 && info.size <= MAX_BYTES
    } catch { return false }
}

async function readProfileGrant(user) {
    configure()
    if (!grantReader || !user?.id || Object.hasOwn(user, 'proUltra') || !['FREE', 'PRO'].includes(user.plan) || user.orgSummary?.orgId) return null
    return grantReader.readForUser(user.id)
}

async function project(response) {
    configure()
    if (!grantReader || response?.status !== 200 || !response.data?.user || Object.hasOwn(response.data.user, 'proUltra')) return response
    const user = response.data.user
    const grant = await readProfileGrant(user)
    const proUltra = grant ? { expiresAt: grant.expiresAt } : null
    const keepBaseExpiry = user.plan === 'PRO' && (!user.planExpiresAt || Date.parse(user.planExpiresAt) > Date.parse(grant?.expiresAt))
    const profile = grant && !keepBaseExpiry ? { ...user, plan: 'PRO', planExpiresAt: grant.expiresAt, proUltra } : { ...user, proUltra }
    return { ...response, data: { ...response.data, user: profile } }
}

module.exports = { hasFile, readProfileGrant, project }
