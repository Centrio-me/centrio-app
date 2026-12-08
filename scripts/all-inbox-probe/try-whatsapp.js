'use strict'
// Live check of the WhatsApp data reader (renderer/all-inbox/data/whatsapp-data.js) in a running Centrio, without opening
// anything in the tab and without sending or marking read. Prints NO texts or names: only counts and kinds.
// Usage: Centrio started with --remote-debugging-port=<port>; `CDP_PORT=<port> node try-whatsapp.js`
const { chatAdapterFor } = require('../../renderer/all-inbox/chat-adapters')
const wa = chatAdapterFor('whatsapp').data
const PORT = process.env.CDP_PORT || 9333

function session(target) {
    const ws = new WebSocket(target.webSocketDebuggerUrl)
    let n = 0
    const waiting = new Map()
    ws.onmessage = (e) => { const m = JSON.parse(e.data); const w = waiting.get(m.id); if (w) { waiting.delete(m.id); w(m) } }
    const ready = new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej })
    async function run(expression) {
        await ready
        const id = ++n
        const p = new Promise((res) => waiting.set(id, res))
        ws.send(JSON.stringify({ id, method: 'Runtime.evaluate', params: { expression, awaitPromise: true, returnByValue: true, timeout: 60000 } }))
        const m = await Promise.race([p, new Promise((r) => setTimeout(() => r({ error: 'timeout' }), 70000))])
        if (m.error) return { error: m.error }
        if (m.result && m.result.exceptionDetails) return { exception: String(m.result.exceptionDetails.exception && m.result.exceptionDetails.exception.description).slice(0, 300) }
        return m.result && m.result.result && m.result.result.value
    }
    return { run, close: () => ws.close() }
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

function summary(r, t0) {
    if (!r || r.error || r.exception) return r
    const kinds = {}
    const filled = { media: 0, author: 0, reply: 0, forwarded: 0, reactions: 0, wave: 0, picture: 0, read: 0, out: 0 }
    for (const m of r.messages || []) {
        kinds[m.kind] = (kinds[m.kind] || 0) + 1
        for (const k of Object.keys(filled)) { const v = m[k]; if (Array.isArray(v) ? v.length : v) filled[k]++ }
    }
    const ids = (r.messages || []).map((m) => m.id)
    return { ms: Date.now() - t0, held: r.held, dropped: r.dropped, hasTitle: !!r.title, subtitleLen: (r.subtitle || '').length, canWrite: r.canWrite, atStart: r.atStart, n: ids.length, uniqueIds: new Set(ids).size, kinds, filled }
}

;(async () => {
    const list = await (await fetch(`http://127.0.0.1:${PORT}/json/list`)).json()
    const tabs = list.filter((t) => t.type === 'webview' && /web\.whatsapp\.com/.test(t.url))
    const out = []
    for (const t of tabs) {
        const s = session(t)
        const ACTIVE = wa.TAB_CHAT
        const before = await s.run(ACTIVE)
        const picks = await s.run(`(() => {
            const C = window.require('WAWebCollections'), act = ${JSON.stringify(before)};
            const all = C.Chat.getModelsArray().filter((c) => c.t && c.id && c.id._serialized !== act && !/broadcast/.test(c.id._serialized)).sort((a, b) => b.t - a.t);
            const user = all.filter((c) => c.id.server === 'c.us' || c.id.server === 'lid')
            const group = all.filter((c) => c.id.server === 'g.us')
            return { user: user[5] && user[5].id._serialized, group: group[2] && group[2].id._serialized, olderUser: user[40] && user[40].id._serialized }
        })()`)
        const tab = { chats: {} }
        for (const [kind, id] of Object.entries(picks || {})) {
            if (!id) continue
            const row = {}
            // what the store itself holds for the chat, beside what the reader made of it
            const raw = () => s.run(`(() => { const C = window.require('WAWebCollections'); const c = C.Chat.get(${JSON.stringify(id)}); const ls = c && c.msgs && c.msgs.msgLoadState || {}; const st = window.__ciWaData && window.__ciWaData[${JSON.stringify(id)}] || {}; return { hasMsgs: !!(c && c.msgs), n: c && c.msgs ? c.msgs.length : -1, arr: c && c.msgs && c.msgs.getModelsArray ? c.msgs.getModelsArray().length : -1, types: c && c.msgs ? [...new Set(c.msgs.getModelsArray().map((m) => m.type))] : [], noEarlier: !!ls.noEarlierMsgs, loadingEarlier: !!ls.isLoadingEarlierMsgs, loadingRecent: !!ls.isLoadingRecentMsgs, st: { limit: st.limit, primed: st.primed, busy: st.busy } } })()`)
            let t0 = Date.now(); row.first = summary(await s.run(wa.HISTORY(id)), t0)
            row.rawFirst = await raw()
            // how a message's key looks (types only)
            row.keyShape = await s.run(`(() => { const C = window.require('WAWebCollections'); const c = C.Chat.get(${JSON.stringify(id)}); const m = c && c.msgs && c.msgs.getModelsArray().slice(-1)[0]; if (!m) return null; const k = m.id; return { idType: typeof k, serialized: typeof (k && k._serialized), short: typeof (k && k.id), ownToString: !!(k && k.toString !== Object.prototype.toString), typeType: typeof m.type, bodyType: typeof m.body } })()`)
            await sleep(3000)
            t0 = Date.now(); row.after3s = summary(await s.run(wa.HISTORY(id)), t0)
            await s.run(wa.OLDER(id)); await sleep(3000)
            t0 = Date.now(); row.older = summary(await s.run(wa.HISTORY(id)), t0)
            await sleep(3000)
            t0 = Date.now(); row.olderAgain = summary(await s.run(wa.HISTORY(id)), t0)
            row.rawEnd = await raw()
            tab.chats[kind] = row
        }
        tab.tabStayed = (await s.run(ACTIVE)) === before
        tab.sendAvailable = await s.run(`(() => { try { const S = window.require('WAWebSendTextMsgChatAction'); return typeof S.sendTextMsgToChat === 'function' ? String(S.sendTextMsgToChat).slice(0, 200) : false } catch (e) { return String(e.message) } })()`)
        tab.prepAvailable = await s.run(`(() => { try { return typeof window.require('WAWebPrepRawMedia').prepRawMedia === 'function' && typeof window.require('WAWebMediaOpaqueData').createFromData === 'function' } catch (e) { return String(e.message) } })()`)
        out.push(tab)
        s.close()
    }
    console.log(JSON.stringify(out, null, 1))
})().catch((e) => { console.error(e); process.exit(1) })
