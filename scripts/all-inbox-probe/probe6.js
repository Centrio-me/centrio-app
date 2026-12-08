'use strict'
// Sixth probe. MAX: reads the MAX web client's own JavaScript (public code, no user data) and lists the opcode names
// it gives its socket commands (e.g. CHAT_HISTORY=49), and around the send command, the field names of what it sends.
// Usage: `CDP_PORT=<port> node probe6.js`
const PORT = process.env.CDP_PORT || 9333

async function evalIn(target, expression) {
    const ws = new WebSocket(target.webSocketDebuggerUrl)
    await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej })
    const reply = new Promise((res) => { ws.onmessage = (e) => { const m = JSON.parse(e.data); if (m.id === 1) res(m) } })
    ws.send(JSON.stringify({ id: 1, method: 'Runtime.evaluate', params: { expression, awaitPromise: true, returnByValue: true, timeout: 120000 } }))
    const m = await Promise.race([reply, new Promise((r) => setTimeout(() => r({ error: 'timeout' }), 130000))])
    ws.close()
    if (m.error) return { error: m.error }
    if (m.result && m.result.exceptionDetails) return { exception: m.result.exceptionDetails.exception && m.result.exceptionDetails.exception.description }
    return m.result && m.result.result && m.result.result.value
}

const MAX = `(async () => {
  const urls = new Set();
  for (const s of document.scripts) if (s.src) urls.add(s.src);
  for (const e of performance.getEntriesByType('resource')) if (/\\.m?js(\\?|$)/.test(e.name)) urls.add(e.name);
  const r = { scripts: urls.size, enums: {}, sendSites: [], opcodeFile: '' };
  const re = /\\b([A-Z][A-Z0-9_]{2,40})\\s*[:=]\\s*(\\d{1,3})\\b/g;
  for (const u of urls) {
    let text = '';
    try { text = await (await fetch(u)).text(); } catch (e) { continue; }
    const found = {}; let m, hits = 0;
    while ((m = re.exec(text))) { const n = +m[2]; if (n <= 400) { found[m[1]] = n; if (/HISTORY|MSG_SEND|CHATS_LIST|PING|LOGIN|CONTACT_INFO/.test(m[1])) hits++; } }
    if (hits >= 2) {
      r.opcodeFile = u.split('/').pop();
      Object.assign(r.enums, found);
      for (const name of Object.keys(found)) if (/^MSG_|SEND|TYPING|READ|MARK/.test(name)) {
        let at = -1, k = 0;
        const use = new RegExp('\\\\.' + name + '\\\\b', 'g');
        while ((m = use.exec(text)) && k < 4) { k++; r.sendSites.push({ name, near: text.slice(Math.max(0, m.index - 500), m.index + 700) }); }
      }
    }
  }
  return r;
})()`

;(async () => {
    const list = await (await fetch(`http://127.0.0.1:${PORT}/json/list`)).json()
    const t = list.find((x) => x.type === 'webview' && /web\.max\.ru/.test(String(x.url)) && x.webSocketDebuggerUrl)
    if (!t) { console.log('no MAX tab'); return }
    const r = await evalIn(t, MAX)
    const fs = require('fs')
    fs.writeFileSync('probe6-max.json', JSON.stringify(r, null, 1))
    console.log(JSON.stringify({ scripts: r && r.scripts, opcodeFile: r && r.opcodeFile, enums: r && r.enums, sendSites: r && r.sendSites && r.sendSites.length }, null, 1))
})().catch((e) => { console.error(e); process.exit(1) })
