'use strict'
// Tenth probe, read only: where Telegram's jumping unread counter (18 ↔ 1 every 5 s) comes from. In each Telegram tab,
// every second for 15 s: which element Centrio's counter reads (the same selectors as main/bootstrap/registerAppEvents.js),
// its class and number; and what Telegram's own folder data says (unread chats). In Centrio's window: the left bar's
// badges every second for 15 s. Usage: `CDP_PORT=<port> node probe10.js`
const PORT = process.env.CDP_PORT || 9333
async function evalIn(target, expression) {
    const ws = new WebSocket(target.webSocketDebuggerUrl)
    await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej })
    const reply = new Promise((res) => { ws.onmessage = (e) => { const m = JSON.parse(e.data); if (m.id === 1) res(m) } })
    ws.send(JSON.stringify({ id: 1, method: 'Runtime.evaluate', params: { expression, awaitPromise: true, returnByValue: true, timeout: 60000 } }))
    const m = await reply
    ws.close()
    if (m.result && m.result.exceptionDetails) return { exception: String(m.result.exceptionDetails.exception && m.result.exceptionDetails.exception.description).slice(0, 300) }
    return m.result && m.result.result && m.result.result.value
}
const TG = `(async () => {
  const SEL = ['[aria-label*="unread" i]', '.ListItem-badge', '.badge', '.Badge', '.counter', '.Counter', '[class*="unread" i]', '[class*="badge" i]', '[data-testid*="unread" i]', '[data-testid*="badge" i]'];
  const vis = (el) => { const s = getComputedStyle(el); if (s.display === 'none' || s.visibility === 'hidden' || s.opacity === '0') return false; const r = el.getBoundingClientRect(); return r.width > 0 && r.height > 0; };
  const num = (v) => { const m = /(\\d+)/.exec(String(v || '')); return m ? +m[1] : null; };
  function scan() {
    for (const sel of SEL) { for (const el of document.querySelectorAll(sel)) { if (!vis(el)) continue; const a = num(el.getAttribute('aria-label')); if (a > 0) return { sel, cls: String(el.className).slice(0, 60), n: a, via: 'aria' }; const t = (el.textContent || '').trim(); if (t.length > 6) continue; const n = num(t); if (n > 0) return { sel, cls: String(el.className).slice(0, 60), n, parent: String(el.parentElement && el.parentElement.className).slice(0, 50) }; } }
    return null;
  }
  const out = { samples: [] };
  for (let i = 0; i < 15; i++) { out.samples.push(scan()); await new Promise((r) => setTimeout(r, 1000)); }
  try {
    const M = window.rootScope && rootScope.managers;
    if (M) {
      const f = await M.dialogsStorage.getFolder(0);
      out.folderKeys = f ? Object.keys(f).slice(0, 30) : null;
      if (f) for (const k of Object.keys(f)) { const v = f[k]; if (v && (v instanceof Set || v instanceof Map)) out['size_' + k] = v.size; else if (typeof v === 'number') out['num_' + k] = v; }
    }
  } catch (e) { out.folderErr = String(e && e.message || e).slice(0, 200); }
  return out;
})()`
const MAIN = `(async () => {
  const out = [];
  for (let i = 0; i < 15; i++) {
    out.push(Array.from(document.querySelectorAll('.messenger-badge, [class*="badge"]')).filter((el) => el.getBoundingClientRect().width).slice(0, 8).map((el) => { const r = el.getBoundingClientRect(); return String(el.className).split(' ')[0] + '@' + Math.round(r.y) + '=' + String(el.textContent || '').trim().slice(0, 4); }).join(' '));
    await new Promise((r) => setTimeout(r, 1000));
  }
  return out;
})()`
;(async () => {
    const list = await (await fetch(`http://127.0.0.1:${PORT}/json/list`)).json()
    const jobs = []
    list.filter((x) => x.type === 'webview' && /web\.telegram\.org/.test(String(x.url)) && x.webSocketDebuggerUrl).forEach((t, i) => jobs.push(evalIn(t, TG).then((v) => ['telegram' + (i + 1), v])))
    const main = list.find((x) => x.type === 'page' && /index\.html/.test(String(x.url)))
    if (main) jobs.push(evalIn(main, MAIN).then((v) => ['main', v]))
    const out = {}
    for (const [k, v] of await Promise.all(jobs)) out[k] = v
    console.log(JSON.stringify(out, null, 1))
})()
