'use strict'
// Twelfth probe (Oleg, 3.17.0): 1) the state of each WhatsApp tab (ready marks, WhatsApp's modules, chats in its store);
// 2) MAX: does the same photo come with another address when the history is asked again (read only, asks MAX's history);
// 3) Oleg's steps in the app: a WhatsApp chat opened in «Все мессенджеры», the mode left, another tab chosen, the mode
// entered again and the chat opened again — what our window shows and what the chat's reader answers each time.
// Prints no texts or names. Usage: `CDP_PORT=<port> node probe12.js` (Centrio started with --remote-debugging-port)
const path = require('path')
const PORT = process.env.CDP_PORT || 9334
const { chatAdapterFor } = require(path.join(__dirname, '../../renderer/all-inbox/chat-adapters'))
const { MAX_SOCKET } = require(path.join(__dirname, '../../renderer/all-inbox/data/max-socket'))
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

function session(target) {
    const ws = new WebSocket(target.webSocketDebuggerUrl)
    let n = 0
    const waiting = new Map()
    ws.onmessage = (e) => { const m = JSON.parse(e.data); const w = waiting.get(m.id); if (w) { waiting.delete(m.id); w(m) } }
    const ready = new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej })
    async function run(expression, ms = 60000) {
        await ready
        const id = ++n
        const p = new Promise((res) => waiting.set(id, res))
        ws.send(JSON.stringify({ id, method: 'Runtime.evaluate', params: { expression, awaitPromise: true, returnByValue: true, timeout: ms } }))
        const m = await Promise.race([p, sleep(ms + 5000).then(() => ({ error: 'timeout' }))])
        if (m.error) return { error: m.error }
        if (m.result && m.result.exceptionDetails) return { exception: String(m.result.exceptionDetails.exception && m.result.exceptionDetails.exception.description).slice(0, 300) }
        return m.result && m.result.result && m.result.result.value
    }
    return { run, close: () => ws.close() }
}

const WA_STATE = `(function () {
    var o = { ready: !!window.__ciWaReady, paneSide: !!document.querySelector('#pane-side'), main: !!document.querySelector('#main'), side: !!document.querySelector('#side'),
        grid: document.querySelectorAll('[role=grid]').length, listitems: document.querySelectorAll('[role=listitem], [role=row]').length, visibility: document.visibilityState,
        requireFn: typeof window.require, bodyKids: document.body ? document.body.children.length : -1, appKids: (document.getElementById('app') || { children: [] }).children.length };
    try { var C = window.require('WAWebCollections'); o.chats = C && C.Chat ? C.Chat.getModelsArray().length : -1; } catch (e) { o.chats = 'err ' + String(e && e.message || e).slice(0, 80); }
    try { o.version = window.Debug && window.Debug.VERSION || ''; } catch (e) {}
    o.dataState = window.__ciWaData ? Object.keys(window.__ciWaData).length : 0;
    o.fullBusy = window.__ciWaFullBusy || 0;
    return o;
})()`

const MAX_URLS = `(async function () {${MAX_SOCKET}
    __mxSock(true);
    var l = await __mxAsk(53, { marker: Date.now() }, 10000);
    var chats = (l && l.chats || []).slice(0, 12), out = { chats: chats.length, photos: 0, same: 0, changed: 0, hosts: {}, paramsChanged: {} };
    function photosOf(r) { var m = {}; (r && r.messages || []).forEach(function (x) { (x.attaches || []).forEach(function (a) { if (a._type === 'PHOTO' && a.baseUrl) m[x.id + ':' + a.photoId] = a.baseUrl; }); }); return m; }
    for (var i = 0; i < chats.length && out.photos < 30; i++) {
        var id = chats[i].id, ask = { chatId: typeof id === 'string' ? { i64: id } : id, from: Date.now() + 60000, forward: 0, backward: 40, getMessages: true };
        var a = photosOf(await __mxAsk(49, ask, 10000));
        await new Promise(function (r) { setTimeout(r, 2500); });
        ask.from = Date.now() + 60000;
        var b = photosOf(await __mxAsk(49, ask, 10000));
        Object.keys(a).forEach(function (k) {
            if (!b[k]) return;
            out.photos++;
            if (a[k] === b[k]) { out.same++; return; }
            out.changed++;
            try { var u1 = new URL(a[k]), u2 = new URL(b[k]); out.hosts[u1.host] = 1; u1.searchParams.forEach(function (v, n) { if (u2.searchParams.get(n) !== v) out.paramsChanged[n] = (out.paramsChanged[n] || 0) + 1; }); if (u1.pathname !== u2.pathname) out.paramsChanged['(path)'] = (out.paramsChanged['(path)'] || 0) + 1; } catch (e) {}
        });
    }
    return out;
})()`

const PANEL_OPEN = `(function () { var p = document.getElementById('allInboxPanel'); return !!(p && !p.hidden); })()`
const TOGGLE = `(function () { document.getElementById('allInboxBtn').click(); return true; })()`
const VIEW = `(function () { return { opening: !!document.querySelector('.aic-opening:not(.is-stuck)'), stuck: !!document.querySelector('.aic-opening.is-stuck'), messages: document.querySelectorAll('.aic-list .aic-row[data-id]').length }; })()`

;(async () => {
    const out = { wa: [], max: [], steps: [] }
    const list = await (await fetch(`http://127.0.0.1:${PORT}/json/list`)).json()
    for (const t of list.filter((x) => x.type === 'webview' && /web\.whatsapp\.com/.test(String(x.url)))) { const s = session(t); out.wa.push(await s.run(WA_STATE, 10000)); s.close() }
    for (const t of list.filter((x) => x.type === 'webview' && /web\.max\.ru/.test(String(x.url)))) { const s = session(t); out.max.push(await s.run(MAX_URLS, 120000)); s.close() }

    const main = list.find((t) => t.type === 'page' && /index\.html/.test(t.url))
    if (!main) { console.log(JSON.stringify(out, null, 1)); return }
    const s = session(main)
    const wa = chatAdapterFor('whatsapp').data
    const step = async (what, extra = {}) => { out.steps.push({ what, t: new Date().toISOString().slice(11, 19), view: await s.run(VIEW), ...extra }) }
    const open = async () => { if (!(await s.run(PANEL_OPEN))) await s.run(TOGGLE); for (let i = 0; i < 30; i++) { if ((await s.run(`document.querySelectorAll('#allInboxPanel .ai-row[data-id]').length`)) > 10) break; await sleep(1000) } }
    const rawRead = async (mid, key) => {
        const t0 = Date.now()
        const r = await s.run(`Promise.race([document.getElementById('webview-${mid}').executeJavaScript(${JSON.stringify(wa.HISTORY(key))}).then(function (r) { return r === null ? 'null' : r && r.error ? 'error ' + r.error : r && r.messages ? 'messages ' + r.messages.length : typeof r; }, function (e) { return 'rejected ' + String(e && e.message || e).slice(0, 120); }), new Promise(function (r) { setTimeout(function () { r('no answer in 20 s'); }, 20000); })])`, 30000)
        return { answer: r, ms: Date.now() - t0 }
    }
    await open()
    const rows = await s.run(`(function () { var out = []; document.querySelectorAll('#allInboxPanel .ai-row[data-id]').forEach(function (r) { var id = r.dataset.id, mid = id.split('::')[0], w = document.getElementById('webview-' + mid), url = ''; try { url = w ? w.getURL() : ''; } catch (e) {} if (/web\\.whatsapp\\.com/.test(url) && !r.classList.contains('is-unread')) out.push({ id: id, mid: mid, key: id.split('::').slice(1).join('::') }); }); return out; })()`)
    const others = await s.run(`(function () { return [].map.call(document.querySelectorAll('webview[id^="webview-"]'), function (w) { var u = ''; try { u = w.getURL(); } catch (e) {} return { mid: w.id.slice(8), tg: /web\\.telegram\\.org/.test(u) }; }); })()`)
    const tg = (others || []).find((x) => x.tg)
    const byTab = {}
    for (const r of rows || []) if (!byTab[r.mid]) byTab[r.mid] = r
    for (const pick of Object.values(byTab)) {
        for (let round = 1; round <= 3; round++) {
            await open()
            await s.run(`(function () { var r = [].find.call(document.querySelectorAll('#allInboxPanel .ai-row[data-id]'), function (x) { return x.dataset.id === ${JSON.stringify(pick.id)}; }); if (r) r.click(); return !!r; })()`)
            let v = null
            const t0 = Date.now()
            for (let k = 0; k < 64; k++) { await sleep(500); v = await s.run(VIEW); if (v && (v.messages > 0 || v.stuck)) break }
            await step(`tab ${pick.mid.slice(-4)} round ${round}: chat opened`, { ms: Date.now() - t0, raw: await rawRead(pick.mid, pick.key) })
            // the mode left, another messenger chosen for a while, as Oleg did
            await s.run(TOGGLE)
            if (tg) await s.run(`(function () { var b = document.getElementById('sidebar-${tg.mid}'); if (b) b.click(); return !!b; })()`)
            await sleep(round === 3 ? 60000 : 8000)
            await step(`tab ${pick.mid.slice(-4)} round ${round}: after the mode was left`, { raw: await rawRead(pick.mid, pick.key) })
        }
    }
    console.log(JSON.stringify(out, null, 1))
    s.close()
})().catch((e) => { console.error(e); process.exit(1) })
