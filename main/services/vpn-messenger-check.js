const REDIRECTS = new Set([301, 302, 303, 307, 308])

// A redirect alone can also be a captive portal. Only accept a real
// response within the original messenger origin and the same time budget.
async function reachesMessenger(probeSession, url, signal) {
    try {
        let target = new URL(url)
        const origin = target.origin
        const visited = new Set()
        while (visited.size < 4 && !signal?.aborted) {
            target.hash = ''
            if (target.protocol !== 'https:' || target.origin !== origin || target.username ||
                target.password || visited.has(target.href)) return false
            visited.add(target.href)
            const response = await probeSession.fetch(target.href, {
                cache: 'no-store', credentials: 'omit', redirect: 'manual', signal
            })
            await response.body?.cancel().catch(() => {})
            if (response.ok) return true
            const next = response.headers.get('location')
            if (!next || !REDIRECTS.has(response.status)) return false
            target = new URL(next, target)
        }
    } catch { /* a timed-out or malformed response cannot confirm a route */ }
    return false
}

module.exports = { reachesMessenger }
