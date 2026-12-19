'use strict'

const publicErrors = new Set([
    'VPN_START_TIMEOUT', 'VPN_START_CRASHED', 'VPN_NOT_INSTALLED', 'VPN_INVALID_LINK', 'VPN_PERSONAL_UNREACHABLE'
])

// The engine starts listening before it connects upstream. Do not send tabs to that port until
// the isolated HTTPS check has succeeded and the same engine is still running.
function createPersonalVpn({ vpn, probe, route, remember, getOwner, onLog }) {
    let checking = false
    let failureCode = null
    function markFailed(error) {
        // The raw error may contain a private subscription link or engine configuration.
        failureCode = publicErrors.has(error?.code) ? error.code : 'VPN_PERSONAL_FAILED'
    }
    async function connect(parsed, link) {
        const owner = getOwner()
        const replacing = vpn.getStatus().active
        let applying = false
        checking = true
        failureCode = null
        try {
            const port = await vpn.startProxy(parsed, onLog)
            const isCurrent = () => {
                const status = vpn.getStatus()
                return owner === getOwner() && status.active && status.port === port
            }
            if (!isCurrent() || !await probe(port) || !isCurrent()) {
                throw Object.assign(new Error('Personal VPN check failed'), { code: 'VPN_PERSONAL_UNREACHABLE' })
            }
            applying = true
            await route(port)
            if (!isCurrent()) throw Object.assign(new Error('VPN changed'), { code: 'VPN_PERSONAL_UNREACHABLE' })
            remember(link)
            return vpn.getStatus()
        } catch (error) {
            if (owner === getOwner()) markFailed(error)
            if (applying || replacing) await route(null).catch(() => {})
            await vpn.stopProxy().catch(() => {})
            throw error
        } finally {
            checking = false
        }
    }

    return {
        connect,
        reset() { failureCode = null },
        markFailed,
        status() {
            const current = vpn.getStatus()
            if (checking) return { ...current, active: false, name: null, checking: true }
            return failureCode && !current.active ? { ...current, personalFailed: true, personalFailureCode: failureCode } : current
        }
    }
}

module.exports = { createPersonalVpn }
