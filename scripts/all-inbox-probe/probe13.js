'use strict'
// Thirteenth probe (Oleg, 3.17.0: a WhatsApp chat in «Все мессенджеры» ends at «Чат пока не открылся» although its reader
// answers in milliseconds): every script our window sends to the WhatsApp tabs is noted — what kind, how long, what came
// back (only its shape: null, error, keys, count of messages) — and every error of the window, while one WhatsApp chat is
// opened. Prints no texts or names. Usage: `CDP_PORT=<port> node probe13.js`
const PORT = process.env.CDP_PORT || 9334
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
        const m = await p
        if (m.result && m.result.exceptionDetails) return { exception: String(m.result.exceptionDetails.exception && m.result.exceptionDetails.exception.description).slice(0, 400) }
        return m.result && m.result.result && m.result.result.value
    }
    return { run, close: () => ws.close() }
}
const HOOK = `(function () {
    var log = window.__p13 = [];
    var errs = window.__p13e = [];
    window.addEventListener('error', function (e) { errs.push('error: ' + String(e.message).slice(0, 300) + ' @' + String(e.filename || '').split('/').pop() + ':' + e.lineno); });
    window.addEventListener('unhandledrejection', function (e) { errs.push('rejection: ' + String(e.reason && (e.reason.stack || e.reason.message) || e.reason).slice(0, 400)); });
    var ce = console.error; console.error = function () { try { errs.push('console.error: ' + [].map.call(arguments, function (a) { return String(a && a.stack || a); }).join(' ').slice(0, 400)); } catch (x) {} return ce.apply(console, arguments); };
    document.querySelectorAll('webview[id^="webview-"]').forEach(function (w) {
        var u = ''; try { u = w.getURL(); } catch (e) {}
        if (!/web\\.whatsapp\\.com/.test(u) || w.__p13) return;
        w.__p13 = true;
        var orig = w.executeJavaScript.bind(w);
        w.executeJavaScript = function (code) {
            var t0 = Date.now(), kind = /__ciSentImages/.test(code) ? 'HISTORY(memo)' : /WAWebChatLoadMessages/.test(code) ? 'HISTORY' : /chats\\.forEach|ProfilePicThumb/.test(code) ? 'LIST' : /getActive/.test(code) ? 'TAB_CHAT' : /sendSeen/.test(code) ? 'READ' : 'other(' + String(code).replace(/\\s+/g, ' ').slice(0, 60) + ')';
            var entry = { tab: w.id.slice(-4), kind: kind, len: String(code).length, at: t0 };
            log.push(entry);
            var p = orig.apply(null, arguments);
            Promise.resolve(p).then(function (r) {
                entry.ms = Date.now() - t0;
                entry.got = r === null ? 'null' : r === undefined ? 'undefined' : Array.isArray(r) ? 'array ' + r.length : typeof r === 'object' ? ('keys ' + Object.keys(r).slice(0, 14).join(',') + (r.messages ? ' messages ' + (Array.isArray(r.messages) ? r.messages.length : typeof r.messages) : '') + (r.error ? ' error ' + r.error : '')) : typeof r + ' ' + String(r).slice(0, 40);
            }, function (e) { entry.ms = Date.now() - t0; entry.got = 'REJECTED ' + String(e && e.message || e).slice(0, 300); });
            return p;
        };
    });
    return true;
})()`
const VIEW = `(function () { return { opening: !!document.querySelector('.aic-opening:not(.is-stuck)'), stuck: !!document.querySelector('.aic-opening.is-stuck'), messages: document.querySelectorAll('.aic-list .aic-row[data-id]').length }; })()`
;(async () => {
    const list = await (await fetch(`http://127.0.0.1:${PORT}/json/list`)).json()
    const main = list.find((t) => t.type === 'page' && /index\.html/.test(t.url))
    const s = session(main)
    const p = await s.run(`(function () { var p = document.getElementById('allInboxPanel'); if (p && p.hidden) document.getElementById('allInboxBtn').click(); return true; })()`)
    for (let i = 0; i < 30; i++) { if ((await s.run(`document.querySelectorAll('#allInboxPanel .ai-row[data-id]').length`)) > 10) break; await sleep(1000) }
    await s.run(HOOK)
    const pick = await s.run(`(function () { var r = [].find.call(document.querySelectorAll('#allInboxPanel .ai-row[data-id]'), function (r) { var mid = r.dataset.id.split('::')[0], w = document.getElementById('webview-' + mid), u = ''; try { u = w.getURL(); } catch (e) {} return /web\\.whatsapp\\.com/.test(u) && !r.classList.contains('is-unread'); }); if (!r) return null; r.click(); return r.dataset.id.split('::')[0].slice(-4); })()`)
    const views = []
    for (let k = 0; k < 30; k++) { await sleep(1000); views.push(await s.run(VIEW)) }
    const log = await s.run(`(function () { var t0 = window.__p13.length ? window.__p13[0].at : 0; return window.__p13.map(function (e) { return { tab: e.tab, kind: e.kind, len: e.len, t: e.at - t0, ms: e.ms, got: e.got }; }); })()`)
    const errs = await s.run(`window.__p13e`)
    console.log(JSON.stringify({ pickTab: pick, views: views.filter((v, i) => i % 3 === 0 || v.stuck), log: log.filter((e) => e.kind !== 'LIST').slice(0, 60), listCalls: log.filter((e) => e.kind === 'LIST').length, listSample: log.filter((e) => e.kind === 'LIST').slice(0, 4), errors: errs }, null, 1))
    await s.run(`(function () { var x = document.querySelector('.aic-x'); if (x) x.click(); return true; })()`)
    s.close()
})().catch((e) => { console.error(e); process.exit(1) })
