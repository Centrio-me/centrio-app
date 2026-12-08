'use strict'
// Ninth probe, read only: why Telegram's unread counter jumps (1 ↔ 18). For 30 s, every second: Telegram's page title
// (digits and the shape only, words kept since they are Telegram's own: «Telegram Web», «1 new message»), whether the
// page has focus, and the first visible badge the counter reads. Usage: `CDP_PORT=<port> node probe9.js`
const PORT = process.env.CDP_PORT || 9333
async function evalIn(target, expression) {
    const ws = new WebSocket(target.webSocketDebuggerUrl)
    await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej })
    const reply = new Promise((res) => { ws.onmessage = (e) => { const m = JSON.parse(e.data); if (m.id === 1) res(m) } })
    ws.send(JSON.stringify({ id: 1, method: 'Runtime.evaluate', params: { expression, awaitPromise: true, returnByValue: true, timeout: 60000 } }))
    const m = await reply
    ws.close()
    return m.result && m.result.result && m.result.result.value
}
const CODE = `(async () => {
  const out = [];
  for (let i = 0; i < 30; i++) {
    const b = Array.from(document.querySelectorAll('.badge, .Badge, .counter')).filter((el) => { const r = el.getBoundingClientRect(); return r.width && r.height; }).slice(0, 4).map((el) => (el.className.split(' ')[0] || '') + ':' + String(el.textContent || '').trim().slice(0, 4));
    out.push({ t: i, title: String(document.title).replace(/[^0-9()\\sA-Za-zА-Яа-я]/g, '').slice(0, 40), focus: document.hasFocus(), hidden: document.hidden, badges: b });
    await new Promise((r) => setTimeout(r, 1000));
  }
  return out;
})()`
;(async () => {
    const list = await (await fetch(`http://127.0.0.1:${PORT}/json/list`)).json()
    const t = list.find((x) => x.type === 'webview' && /web\.telegram\.org/.test(String(x.url)) && x.webSocketDebuggerUrl)
    console.log(t ? JSON.stringify(await evalIn(t, CODE)) : 'no tab')
})()
