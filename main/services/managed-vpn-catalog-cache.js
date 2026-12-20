'use strict'
// Keeps the last Centrio VPN server list (2026-12-07, PRO Ultra check). Every panel opening, every 90-second
// refresh and every automatic connection downloaded the whole list from the provider again: 8–9 seconds on a
// computer whose name lookups go through another VPN, and the panel showed «Загружаем серверы…» all that time.
// Now a saved list answers at once and a fresh copy is fetched in the background when it is older than freshMs.
// The list is tied to its subscription address, so another account or a new grant never sees an old list.

const FRESH_MS = 10 * 60 * 1000
const MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000
const MAX_LINKS = 500
const EMPTY_RETRY_MS = 90000

function createManagedCatalogCache({ fetchServers, parseLink, load = () => null, save = () => {}, clear: clearSaved = () => {},
    now = Date.now, freshMs = FRESH_MS, maxAgeMs = MAX_AGE_MS }) {
    let memory = null
    let pending = null
    let epoch = 0

    function fromSaved(url) {
        let saved
        try { saved = load() } catch { return null }
        const age = now() - saved?.at
        if (saved?.url !== url || !Array.isArray(saved.links) || !(age >= 0 && age < maxAgeMs)) return null
        const items = []
        for (const link of saved.links.slice(0, MAX_LINKS)) {
            if (typeof link !== 'string') continue
            try { items.push({ link, parsed: parseLink(link) }) } catch { /* A link the parser no longer reads is skipped. */ }
        }
        return items.length ? { url, at: saved.at, items } : null
    }

    function download(url) {
        if (pending?.url === url) return pending.promise
        const startedIn = epoch
        const promise = Promise.resolve().then(() => fetchServers(url)).then(items => {
            if (startedIn === epoch && Array.isArray(items) && items.length) {
                memory = { url, at: now(), items }
                try { save({ url, at: memory.at, links: items.map(item => item.link).slice(0, MAX_LINKS) }) } catch { /* memory copy still helps */ }
            }
            return items
        }).catch(error => {
            if (startedIn === epoch && /^VPN_SUBSCRIPTION_HTTP_(?:401|403|404|410)$/.test(error?.code)) {
                if (memory?.url === url) memory = null
                try { if (load()?.url === url) clearSaved() } catch { /* memory was already invalidated */ }
            }
            throw error
        }).finally(() => { if (pending?.promise === promise) pending = null })
        pending = { url, promise }
        return promise
    }

    async function read(url, forceRefresh = false, retryEmpty = false) {
        if (pending && pending.url !== url) {
            epoch++
            pending = null
        }
        // A user-initiated refresh must await the provider, even if a cached entry is still fresh.
        if (forceRefresh === true) return download(url)
        if (memory?.url !== url) memory = fromSaved(url)
        if (!memory) return download(url)
        const age = now() - memory.at
        if (!(age >= 0 && age < maxAgeMs)) {
            memory = null
            return download(url)
        }
        // The provider may have rotated every endpoint since the cached copy was written.
        if (retryEmpty && age >= EMPTY_RETRY_MS) {
            const previous = memory
            try { return await download(url) } catch (error) {
                // Only an automatic retry may reuse these candidates. The caller
                // checks the current grant and tests the routes again.
                const currentAge = now() - previous.at
                if (memory === previous && currentAge >= 0 && currentAge < maxAgeMs &&
                    /^(?:VPN_SUBSCRIPTION_(?:TIMEOUT|HTTP_(?:429|5\d\d))|ECONNRESET|ETIMEDOUT|EAI_AGAIN|ENOTFOUND)$/.test(error?.code)) {
                    return previous.items
                }
                throw error
            }
        }
        if (age >= freshMs) download(url).catch(() => {})
        return memory.items
    }

    function clear() {
        epoch += 1
        memory = null
        pending = null
        try { clearSaved() } catch { /* nothing saved */ }
    }

    return { read, clear }
}

module.exports = { createManagedCatalogCache }
