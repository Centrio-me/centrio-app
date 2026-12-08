'use strict'
// Live check of the Telegram data reader (renderer/all-inbox/data/telegram-data.js) in a running Centrio, without opening
// anything in the tab. Prints NO texts or names: only counts, kinds and which fields came filled.
// Usage: Centrio started with --remote-debugging-port=<port>; `CDP_PORT=<port> node try-telegram.js`
const { HISTORY, OLDER } = require('../../renderer/all-inbox/data/telegram-data')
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

function summary(r, t0) {
    if (!r || r.error || r.exception) return r
    const kinds = {}
    const filled = { media: 0, author: 0, avatar: 0, reply: 0, replyTitle: 0, forwarded: 0, marked: 0, album: 0, reactions: 0, waveBytes: 0, poll: 0, webpage: 0, picture: 0, read: 0, out: 0 }
    for (const m of r.messages || []) {
        kinds[m.kind] = (kinds[m.kind] || 0) + 1
        for (const k of Object.keys(filled)) { const v = m[k]; if (Array.isArray(v) ? v.length : v) filled[k]++ }
    }
    const ids = (r.messages || []).map((m) => m.id)
    return { ms: Date.now() - t0, hasTitle: !!r.title, subtitleLen: (r.subtitle || '').length, forum: r.forum, canWrite: r.canWrite, atStart: r.atStart, n: ids.length, uniqueIds: new Set(ids).size, kinds, filled }
}

;(async () => {
    const list = await (await fetch(`http://127.0.0.1:${PORT}/json/list`)).json()
    const tabs = list.filter((t) => t.type === 'webview' && /web\.telegram\.org/.test(t.url))
    const out = []
    for (const t of tabs) {
        const s = session(t)
        const before = await s.run('window.appImManager && appImManager.chat ? appImManager.chat.peerId : null')
        // a person, a group and a channel the tab is not on, among the freshest chats
        const peers = await s.run(`(async () => {
            const M = rootScope.managers, me = rootScope.myId;
            const ds = (await M.dialogsStorage.getFolderDialogs(0)).filter((d) => d.peerId !== ${JSON.stringify(before)} && d.peerId !== me);
            const pick = { user: null, group: null, channel: null };
            for (const d of ds) {
                if (d.peerId > 0) { if (!pick.user) pick.user = d.peerId; continue }
                const c = await M.appChatsManager.getChat(-d.peerId);
                if (c && c.pFlags && c.pFlags.broadcast) { if (!pick.channel) pick.channel = d.peerId } else if (!pick.group) pick.group = d.peerId;
                if (pick.user && pick.group && pick.channel) break;
            }
            return pick;
        })()`)
        const tab = { before: before ? 'some chat' : 'none', chats: {} }
        for (const [kind, peer] of Object.entries(peers || {})) {
            if (!peer) continue
            const row = {}
            let t0 = Date.now(); row.first = summary(await s.run(HISTORY(peer)), t0)
            await new Promise((r) => setTimeout(r, 3000))
            t0 = Date.now(); row.second = summary(await s.run(HISTORY(peer)), t0)
            await s.run(OLDER(peer))
            t0 = Date.now(); row.older = summary(await s.run(HISTORY(peer)), t0)
            await new Promise((r) => setTimeout(r, 2000))
            t0 = Date.now(); row.olderAgain = summary(await s.run(HISTORY(peer)), t0)
            tab.chats[kind] = row
        }
        const after = await s.run('window.appImManager && appImManager.chat ? appImManager.chat.peerId : null')
        tab.tabStayed = after === before
        out.push(tab)
        s.close()
    }
    console.log(JSON.stringify(out, null, 1))
})().catch((e) => { console.error(e); process.exit(1) })
