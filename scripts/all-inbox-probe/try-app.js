'use strict'
// The new «Все мессенджеры» in the real app (Centrio started from this branch with the person's own profile and
// --remote-debugging-port): a Telegram chat and a WhatsApp chat with nothing unread are opened from the list, and it is
// checked that the conversation shows, how many messages, how fast, and that each tab kept its own chat. Prints no texts or
// names; a screenshot of each opened chat is saved next to this script (it stays on this computer).
// Usage: `CDP_PORT=<port> node try-app.js`
const fs = require('fs')
const path = require('path')
const PORT = process.env.CDP_PORT || 9333

function session(target) {
    const ws = new WebSocket(target.webSocketDebuggerUrl)
    let n = 0
    const waiting = new Map()
    ws.onmessage = (e) => { const m = JSON.parse(e.data); const w = waiting.get(m.id); if (w) { waiting.delete(m.id); w(m) } }
    const ready = new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej })
    async function send(method, params) {
        await ready
        const id = ++n
        const p = new Promise((res) => waiting.set(id, res))
        ws.send(JSON.stringify({ id, method, params }))
        return Promise.race([p, new Promise((r) => setTimeout(() => r({ error: 'timeout' }), 70000))])
    }
    async function run(expression) {
        const m = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true, timeout: 60000 })
        if (m.error) return { error: m.error }
        if (m.result && m.result.exceptionDetails) return { exception: String(m.result.exceptionDetails.exception && m.result.exceptionDetails.exception.description).slice(0, 300) }
        return m.result && m.result.result && m.result.result.value
    }
    return { run, send, close: () => ws.close() }
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

const TAB_CHAT = {
    telegram: 'window.appImManager && appImManager.chat ? String(appImManager.chat.peerId) : ""',
    max: '(function () { return location.pathname; })()',
    vk: '(function () { return location.pathname; })()',
    whatsapp: `(function () { try { if (!window.__ciWaReady && !document.querySelector('#pane-side, #main')) return ''; var C = window.require('WAWebCollections'); var a = C && C.Chat.getActive ? C.Chat.getActive() : null; return a && a.id ? String(a.id._serialized || '') : ''; } catch (e) { return ''; } })()`
}

;(async () => {
    const list = await (await fetch(`http://127.0.0.1:${PORT}/json/list`)).json()
    const main = list.find((t) => t.type === 'page' && /index\.html/.test(t.url))
    if (!main) throw new Error('no main window')
    const s = session(main)
    const out = {}
    // the panel open, its list filled
    await s.run(`(function () { var p = document.getElementById('allInboxPanel'); if (p && p.hidden) document.getElementById('allInboxBtn').click(); return true; })()`)
    for (let i = 0; i < 30; i++) { const n = await s.run(`document.querySelectorAll('#allInboxPanel .ai-row[data-id]').length`); if (n > 10) break; await sleep(1000) }
    const rows = await s.run(`(function () {
        var out = [];
        document.querySelectorAll('#allInboxPanel .ai-row[data-id]').forEach(function (r, i) {
            var id = r.dataset.id, mid = id.split('::')[0], w = document.getElementById('webview-' + mid), url = '';
            try { url = w ? w.getURL() : '' } catch (e) {}
            var service = /web\\.telegram\\.org/.test(url) ? 'telegram' : /web\\.whatsapp\\.com/.test(url) ? 'whatsapp' : /max\\.ru/.test(url) ? 'max' : /vk\\./.test(url) ? 'vk' : 'other';
            out.push({ i: i, id: id, mid: mid, service: service, unread: r.classList.contains('is-unread') });
        });
        return out;
    })()`)
    out.listRows = rows.length
    out.perService = rows.reduce((a, r) => { a[r.service] = (a[r.service] || 0) + 1; return a }, {})
    out.chats = []
    const only = (process.env.SERVICES || 'telegram,whatsapp,max,vk').split(',')
    for (const service of only) {
        const quiet = rows.filter((r) => r.service === service && !r.unread)
        const picks = quiet.length >= 3 ? quiet.slice(1, 3) : quiet.slice(0, 2)
        for (const pick of picks) {
            const tabChat = (code) => s.run(`document.getElementById('webview-${pick.mid}').executeJavaScript(${JSON.stringify(code)})`)
            const before = await tabChat(TAB_CHAT[service])
            const t0 = Date.now()
            await s.run(`(function () { var r = [].find.call(document.querySelectorAll('#allInboxPanel .ai-row[data-id]'), function (x) { return x.dataset.id === ${JSON.stringify(pick.id)}; }); if (r) r.click(); return !!r; })()`)
            let shown = null
            for (let k = 0; k < 40; k++) {
                await sleep(500)
                shown = await s.run(`(function () { var v = document.querySelector('.aic-scroll'); var list = document.querySelectorAll('.aic-list .aic-row[data-id]'); return { opening: !!document.querySelector('.aic-opening:not(.is-stuck)'), stuck: !!document.querySelector('.aic-opening.is-stuck'), messages: list.length, title: !!(document.querySelector('.aic-title') || {}).textContent, sub: !!(document.querySelector('.aic-sub') || {}).textContent, composer: !!document.querySelector('.aic-composer, [contenteditable], textarea') }; })()`)
                if (shown && (shown.messages > 0 || shown.stuck)) break
            }
            const firstMs = Date.now() - t0
            await sleep(3000)
            const later = await s.run(`document.querySelectorAll('.aic-list .aic-row[data-id]').length`)
            // scrolled to the top: earlier messages should come
            await s.run(`(function () { var v = document.querySelector('.aic-scroll'); if (v) { v.dispatchEvent(new WheelEvent('wheel', { deltaY: -800 })); v.scrollTop = 0; } return true; })()`)
            await sleep(4000)
            await s.run(`(function () { var v = document.querySelector('.aic-scroll'); if (v) { v.dispatchEvent(new WheelEvent('wheel', { deltaY: -800 })); v.scrollTop = 0; } return true; })()`)
            await sleep(4000)
            const afterOlder = await s.run(`document.querySelectorAll('.aic-list .aic-row[data-id]').length`)
            const photos = await s.run(`(function () { return { empty: document.querySelectorAll('.aic-list .aic-photo.is-empty').length, shown: document.querySelectorAll('.aic-list .aic-photo img, .aic-list .aic-album img').length }; })()`)
            const shot = await s.send('Page.captureScreenshot', { format: 'png' })
            if (shot && shot.result && shot.result.data) fs.writeFileSync(path.join(__dirname, `try-app-${service}-${pick.i}.png`), Buffer.from(shot.result.data, 'base64'))
            const after = await tabChat(TAB_CHAT[service])
            out.chats.push({ service, row: pick.i, photos, firstMs, first: shown, after3s: later, afterScrollUp: afterOlder, tabKeptItsChat: after === before, tabBefore: before ? 'a chat' : 'none' })
            await s.run(`(function () { var x = document.querySelector('.aic-x'); if (x) x.click(); return !!x; })()`)
            await sleep(1500)
        }
    }
    console.log(JSON.stringify(out, null, 1))
    s.close()
})().catch((e) => { console.error(e); process.exit(1) })
