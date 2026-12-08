'use strict'
// Fifteenth probe — a stability run of «Все мессенджеры» (owner, 2026-12-08: «нет стабильности», a chat that opens on one
// computer and not on another, MAX pictures that keep jumping). Read only: chats with nothing unread are opened one after
// the other from our list, each watched for 15 s: how fast it shows, whether it ends at «Чат пока не открылся», whether a
// picture once shown turns back into «Фото загружается…» (blinking), and whether the feed moves by itself (jumps).
// A chat named in FIND (part of its title, e.g. FIND="Алекс Фрол") is opened too and said which messenger it is in.
// Prints no texts and no names except the one asked for in FIND. Usage: `CDP_PORT=<port> [FIND=...] [PER=6] node probe15.js`
const PORT = process.env.CDP_PORT || 9334
const PER = Number(process.env.PER || 6)
const FIND = process.env.FIND || ''
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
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
        ws.send(JSON.stringify({ id, method: 'Runtime.evaluate', params: { expression, awaitPromise: true, returnByValue: true, timeout: 30000 } }))
        const m = await p
        if (m.result && m.result.exceptionDetails) return { exception: String(m.result.exceptionDetails.exception && m.result.exceptionDetails.exception.description).slice(0, 300) }
        return m.result && m.result.result && m.result.result.value
    }
    return { run, close: () => ws.close() }
}
const ROWS = `(function () {
    var out = [];
    document.querySelectorAll('#allInboxPanel .ai-row[data-id]').forEach(function (r, i) {
        var id = r.dataset.id, mid = id.split('::')[0], w = document.getElementById('webview-' + mid), url = '';
        try { url = w ? w.getURL() : ''; } catch (e) {}
        var service = /web\\.telegram\\.org/.test(url) ? 'telegram' : /web\\.whatsapp\\.com/.test(url) ? 'whatsapp' : /max\\.ru/.test(url) ? 'max' : /vk\\.(com|ru)/.test(url) ? 'vk' : /instagram/.test(url) ? 'instagram' : 'other';
        var t = r.querySelector('.ai-title, .ai-name, [class*=title]');
        out.push({ i: i, id: id, service: service, tab: mid.slice(-4), unread: r.classList.contains('is-unread'), title: t ? t.textContent.trim() : '' });
    });
    return out;
})()`
// one look at the open chat: which rows show a picture, which a placeholder, and where the newest row stands on screen
const LOOK = `(function () {
    var list = document.querySelectorAll('.aic-list .aic-row[data-id]'), shown = [], empty = [];
    list.forEach(function (r) {
        var id = r.dataset.id;
        if (r.querySelector('.aic-photo img, .aic-album img')) shown.push(id);
        if (r.querySelector('.aic-photo.is-empty')) empty.push(id);
    });
    var sc = document.querySelector('.aic-scroll'), last = list[list.length - 1];
    return { stuck: !!document.querySelector('.aic-opening.is-stuck'), opening: !!document.querySelector('.aic-opening:not(.is-stuck)'), messages: list.length, shown: shown, empty: empty,
        lastTop: last && sc ? Math.round(last.getBoundingClientRect().top - sc.getBoundingClientRect().top) : null, scrollTop: sc ? Math.round(sc.scrollTop) : null, height: sc ? sc.scrollHeight : null };
})()`
async function watch(s, row) {
    const t0 = Date.now()
    await s.run(`(function () { var r = [].find.call(document.querySelectorAll('#allInboxPanel .ai-row[data-id]'), function (x) { return x.dataset.id === ${JSON.stringify(row.id)}; }); if (r) r.click(); return !!r; })()`)
    let firstAt = null, stuck = false, prev = null, blinks = 0, jumps = 0, maxEmpty = 0, everShown = new Set(), last = null
    for (let k = 0; k < 30; k++) {
        await sleep(500)
        const v = await s.run(LOOK)
        if (!v || v.exception) continue
        last = v
        if (v.stuck) stuck = true
        if (firstAt === null && v.messages > 0) firstAt = Date.now() - t0
        v.shown.forEach((id) => everShown.add(id))
        blinks += v.empty.filter((id) => everShown.has(id)).length
        if (firstAt !== null && Date.now() - t0 > firstAt + 3000) {
            maxEmpty = Math.max(maxEmpty, v.empty.length)
            // the person did not scroll: the newest row moving on screen is a jump of the feed
            if (prev && prev.lastTop !== null && v.lastTop !== null && Math.abs(v.lastTop - prev.lastTop) > 4 && v.messages === prev.messages) jumps++
        }
        prev = v
    }
    await s.run(`(function () { var x = document.querySelector('.aic-x'); if (x) x.click(); return true; })()`)
    await sleep(800)
    return { service: row.service, tab: row.tab, row: row.i, openMs: firstAt, stuck, messages: last && last.messages, photos: last && last.shown.length, stillLoadingAtEnd: last && last.empty.length, blinks, jumps }
}
;(async () => {
    const list = await (await fetch(`http://127.0.0.1:${PORT}/json/list`)).json()
    const main = list.find((t) => t.type === 'page' && /index\.html/.test(t.url))
    const s = session(main)
    const version = await s.run(`(function () { try { return require('electron') && '' } catch (e) { return '' } })()`)
    await s.run(`(function () { var p = document.getElementById('allInboxPanel'); if (p && p.hidden) document.getElementById('allInboxBtn').click(); return true; })()`)
    for (let i = 0; i < 40; i++) { if ((await s.run(`document.querySelectorAll('#allInboxPanel .ai-row[data-id]').length`)) > 20) break; await sleep(1000) }
    await sleep(3000)
    const rows = await s.run(ROWS)
    const out = { rows: rows.length, perService: {}, found: [], chats: [] }
    rows.forEach((r) => { out.perService[r.service] = (out.perService[r.service] || 0) + 1 })
    if (FIND) for (const r of rows.filter((x) => x.title.toLowerCase().includes(FIND.toLowerCase()))) out.found.push({ title: r.title, unread: r.unread, ...(await watch(s, r)) })
    const byTab = {}
    rows.forEach((r) => { if (!r.unread && r.service !== 'other') (byTab[r.tab] = byTab[r.tab] || []).push(r) })
    for (const tab of Object.keys(byTab)) for (const r of byTab[tab].slice(0, PER)) out.chats.push(await watch(s, r))
    const bad = out.chats.filter((c) => c.stuck || c.blinks || c.jumps || c.openMs === null)
    out.summary = { opened: out.chats.length, stuck: out.chats.filter((c) => c.stuck).length, neverShown: out.chats.filter((c) => c.openMs === null).length, withBlinks: out.chats.filter((c) => c.blinks).length, withJumps: out.chats.filter((c) => c.jumps).length, bad: bad.length }
    console.log(JSON.stringify(out, null, 1))
    s.close()
})().catch((e) => { console.error(e); process.exit(1) })
