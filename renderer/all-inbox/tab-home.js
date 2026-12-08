'use strict'
// «Все мессенджеры» shows the chat that is open in the messenger's own tab, so opening a chat here opens it there too. The
// chat the person had open in the tab was lost that way (Oleg, 2026-12-07: «был в веб-максе чат с тобой открыт … тыкнул
// там на макс другой и опа — и в веб он теперь активный»). The tab's own chat is noted before ours is opened in it, and put
// back when our window closes; «Открыть в мессенджере» keeps the new chat there, as asked.

// which chat the tab shows: Telegram's peer, WhatsApp's chat id, MAX's address of the chat ('' for none)
const CURRENT = {
    telegram: `(function () { try { var c = window.appImManager && appImManager.chat; return c && c.peerId ? String(c.peerId) : ''; } catch (e) { return ''; } })()`,
    whatsapp: `(function () { try { if (!window.__ciWaReady && !document.querySelector('#pane-side, #main')) return ''; var C = window.require('WAWebCollections'); var a = C && C.Chat.getActive ? C.Chat.getActive() : null; return a && a.id ? String(a.id._serialized || '') : ''; } catch (e) { return ''; } })()`,
    max: `(function () { var p = location.pathname; return p.charAt(0) === '/' && /^-?[0-9]+$/.test(p.slice(1)) ? p : ''; })()`,
}

// MAX's list without a chat open, by its own address of it
const MAX_LIST = `(function () { var a = document.createElement('a'); a.href = '/'; a.style.display = 'none'; document.body.appendChild(a); a.click(); a.remove(); return true; })()`

/**
 * The page script that brings the tab back to its own chat, or null when there is nothing to do.
 * @param {object} adapter the list adapter (adapters.js) @param {string} ref what CURRENT said before
 */
function backScript(adapter, ref) {
    if (!adapter) return null
    if (adapter.id === 'max') return ref ? adapter.navigate(ref) : MAX_LIST
    // Telegram and WhatsApp with no chat open before: the chat ours opened is left (closing it is not worth a wrong click)
    if (!ref || typeof adapter.open !== 'function') return null
    return adapter.open(ref)
}

/**
 * @param {{ run: (messengerId: string, code: string) => Promise<any> }} deps
 */
function createTabHomes({ run }) {
    // messengerId → Promise<{ adapter, ref } | null>, noted once until it is put back or let go
    const homes = new Map()

    /** Notes the tab's own chat, unless it was noted already (ours opened another one since). */
    function remember(messengerId, adapter) {
        if (!messengerId || !adapter || !CURRENT[adapter.id]) return Promise.resolve()
        if (!homes.has(messengerId)) {
            homes.set(messengerId, Promise.resolve(run(messengerId, CURRENT[adapter.id])).then(
                (ref) => ({ adapter, ref: typeof ref === 'string' ? ref : '' }),
                () => null,
            ))
        }
        return homes.get(messengerId).then(() => {})
    }

    /** The tab keeps the chat ours opened («Открыть в мессенджере»). */
    function letGo(messengerId) {
        homes.delete(messengerId)
    }

    /** @returns {Promise<boolean>} whether the tab was brought back */
    async function restore(messengerId) {
        const noted = homes.get(messengerId)
        homes.delete(messengerId)
        const home = noted ? await noted : null
        if (!home) return false
        // already there (the person chose the very chat that was open)
        const now = await Promise.resolve(run(messengerId, CURRENT[home.adapter.id])).catch(() => null)
        if (typeof now === 'string' && now === home.ref) return false
        const code = backScript(home.adapter, home.ref)
        if (!code) return false
        return (await Promise.resolve(run(messengerId, code)).catch(() => null)) === true
    }

    return { remember, letGo, restore, has: (id) => homes.has(id) }
}

module.exports = { createTabHomes, backScript, CURRENT }
