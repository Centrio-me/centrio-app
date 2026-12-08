'use strict'
// Seventeenth probe, read only: how Telegram Web's own code sends a file — the places in its public JavaScript that define or
// call sendFile / sendAlbum, with the code around them (to send files from «Все мессенджеры» the way Telegram itself does).
// Usage: `CDP_PORT=<port> node probe17.js` → probe17-tg.json next to this script (Telegram's public code only)
const fs = require('fs')
const path = require('path')
const PORT = process.env.CDP_PORT || 9334
async function evalIn(target, expression) {
    const ws = new WebSocket(target.webSocketDebuggerUrl)
    await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej })
    const reply = new Promise((res) => { ws.onmessage = (e) => { const m = JSON.parse(e.data); if (m.id === 1) res(m) } })
    ws.send(JSON.stringify({ id: 1, method: 'Runtime.evaluate', params: { expression, awaitPromise: true, returnByValue: true, timeout: 120000 } }))
    const m = await reply
    ws.close()
    return m.result && m.result.result && m.result.result.value
}
const CODE = `(async () => {
  const urls = new Set();
  for (const s of document.scripts) if (s.src) urls.add(s.src);
  for (const e of performance.getEntriesByType('resource')) if (/\\.m?js(\\?|$)/.test(e.name)) urls.add(e.name);
  const out = [];
  for (const u of urls) {
    let text = '';
    try { text = await (await fetch(u)).text(); } catch (e) { continue; }
    const re = /sendFile\\(|sendAlbum\\(|sendGrouped|isMedia:/g; let m, last = -3000;
    while ((m = re.exec(text)) && out.length < 40) { if (m.index - last < 800) continue; last = m.index; out.push({ file: u.split('/').pop(), near: text.slice(Math.max(0, m.index - 600), m.index + 900) }); }
  }
  return { managers: !!(window.rootScope && rootScope.managers && rootScope.managers.appMessagesManager), places: out };
})()`
;(async () => {
    const list = await (await fetch(`http://127.0.0.1:${PORT}/json/list`)).json()
    const t = list.find((x) => x.type === 'webview' && /web\.telegram\.org/.test(String(x.url)) && x.webSocketDebuggerUrl)
    if (!t) { console.log('no Telegram tab'); return }
    const r = await evalIn(t, CODE)
    fs.writeFileSync(path.join(__dirname, 'probe17-tg.json'), JSON.stringify(r, null, 1))
    console.log('managers:', r && r.managers, 'places:', r && r.places && r.places.length, '— written to probe17-tg.json')
})()
