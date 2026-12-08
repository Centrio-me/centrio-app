'use strict'
// Eleventh probe, read only: how MAX's own web client asks for the transcription of a voice or round message — the
// places in its public JavaScript that speak of «transcri…», with the code around them. Usage: `CDP_PORT=<port> node probe11.js`
const PORT = process.env.CDP_PORT || 9333
const fs = require('fs')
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
    const re = /transcri/gi; let m, last = -2000;
    while ((m = re.exec(text)) && out.length < 40) { if (m.index - last < 600) continue; last = m.index; out.push({ file: u.split('/').pop(), near: text.slice(Math.max(0, m.index - 400), m.index + 500) }); }
  }
  return out;
})()`
;(async () => {
    const list = await (await fetch(`http://127.0.0.1:${PORT}/json/list`)).json()
    const t = list.find((x) => x.type === 'webview' && /web\.max\.ru/.test(String(x.url)) && x.webSocketDebuggerUrl)
    if (!t) { console.log('no MAX tab'); return }
    const r = await evalIn(t, CODE)
    fs.writeFileSync('probe11-max.json', JSON.stringify(r, null, 1))
    console.log('places:', r && r.length, '— written to probe11-max.json (MAX public code)')
})()
