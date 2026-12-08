'use strict'
// Third read-only probe: MAX's local database (store names, counts, the SHAPE of one record — no values) and how VK's
// page calls its API (the source of vkApi.api, and the method names its own requests use for 30 s). No texts or names.
// Usage: `CDP_PORT=<port> node probe3.js`
const PORT = process.env.CDP_PORT || 9333

async function evalIn(target, expression) {
    const ws = new WebSocket(target.webSocketDebuggerUrl)
    await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej })
    const reply = new Promise((res) => { ws.onmessage = (e) => { const m = JSON.parse(e.data); if (m.id === 1) res(m) } })
    ws.send(JSON.stringify({ id: 1, method: 'Runtime.evaluate', params: { expression, awaitPromise: true, returnByValue: true, timeout: 90000 } }))
    const m = await Promise.race([reply, new Promise((r) => setTimeout(() => r({ error: 'timeout' }), 100000))])
    ws.close()
    if (m.error) return { error: m.error }
    if (m.result && m.result.exceptionDetails) return { exception: m.result.exceptionDetails.exception && m.result.exceptionDetails.exception.description }
    return m.result && m.result.result && m.result.result.value
}

const SHAPE = `
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const err = (e) => String(e && e.message || e).slice(0, 200);
function shape(v, depth) {
  if (v == null) return v === null ? 'null' : 'undef';
  if (Array.isArray(v)) return depth > 0 && v.length ? ['arr' + v.length, shape(v[0], depth - 1)] : 'arr' + v.length;
  if (v instanceof ArrayBuffer || ArrayBuffer.isView(v)) return 'bytes' + (v.byteLength || 0);
  if (typeof v === 'object') { if (depth <= 0) return 'obj'; const o = {}; for (const k of Object.keys(v).slice(0, 50)) o[k] = shape(v[k], depth - 1); return o; }
  return typeof v;
}
`

const MAX = `(async () => { ${SHAPE}
  const r = { dbs: [] };
  const names = (await indexedDB.databases()).map((d) => d.name).filter((n) => /^max-db/.test(n));
  for (const name of names) {
    const db = await new Promise((res, rej) => { const q = indexedDB.open(name); q.onsuccess = () => res(q.result); q.onerror = () => rej(q.error) });
    const info = { stores: {} };
    for (const s of Array.from(db.objectStoreNames)) {
      try {
        const tx = db.transaction(s, 'readonly'), os = tx.objectStore(s);
        const count = await new Promise((res) => { const q = os.count(); q.onsuccess = () => res(q.result); q.onerror = () => res(-1) });
        const one = await new Promise((res) => { const q = os.openCursor(null, 'prev'); q.onsuccess = () => res(q.result ? { key: shape(q.result.key, 1), value: shape(q.result.value, 3) } : null); q.onerror = () => res(null) });
        info.stores[s] = { count, keyPath: os.keyPath, indexes: Array.from(os.indexNames), last: one };
      } catch (e) { info.stores[s] = err(e) }
    }
    db.close();
    r.dbs.push(info);
  }
  // the page's own modules (SvelteKit): which ones hold a socket client or a store
  r.scripts = Array.from(document.scripts).map((s) => (s.src || '').replace(/^https?:\\/\\/[^/]+/, '')).filter(Boolean).slice(0, 30);
  return r;
})()`

const VK = `(async () => { ${SHAPE}
  const r = {};
  try { r.apiSrc = String(window.vkApi.api).slice(0, 1500) } catch (e) { r.apiSrcErr = err(e) }
  // what the page's own requests to its API look like: method names and parameter NAMES, watched for 30 s
  const seen = [];
  const of = window.fetch;
  window.fetch = function (u, o) { try { const url = String(u && u.url || u); if (/\\/method\\//.test(url)) { let ps = []; try { ps = Array.from(new URLSearchParams(o && o.body || '').keys()) } catch (e) {} seen.push({ via: 'fetch', method: url.split('/method/')[1].split('?')[0], params: ps.filter((k) => k !== 'access_token'), hasToken: /access_token/.test(String(o && o.body || '') + url) }) } } catch (e) {} return of.apply(this, arguments) };
  const XO = XMLHttpRequest.prototype.open, XS = XMLHttpRequest.prototype.send;
  XMLHttpRequest.prototype.open = function (m, u) { this.__ciU = String(u); return XO.apply(this, arguments) };
  XMLHttpRequest.prototype.send = function (b) { try { if (/\\/method\\//.test(this.__ciU)) { let ps = []; try { ps = Array.from(new URLSearchParams(typeof b === 'string' ? b : '').keys()) } catch (e) {} seen.push({ via: 'xhr', method: this.__ciU.split('/method/')[1].split('?')[0], params: ps.filter((k) => k !== 'access_token') }) } } catch (e) {} return XS.apply(this, arguments) };
  // a quiet call of the page's own API object in the two shapes it may take
  const tryCall = async (label, fn) => { try { const v = await Promise.race([fn(), wait(8000).then(() => 'timeout')]); r[label] = shape(v, 3) } catch (e) { r[label + 'Err'] = err(e) + ' | ' + shape(e, 2) } };
  await tryCall('a', () => window.vkApi.api('messages.getConversations', { count: 1, v: '5.199' }));
  await tryCall('b', () => window.vkApi.api({ method: 'messages.getConversations', params: { count: 1 } }));
  await wait(30000);
  window.fetch = of; XMLHttpRequest.prototype.open = XO; XMLHttpRequest.prototype.send = XS;
  r.seen = seen.slice(0, 40);
  return r;
})()`

;(async () => {
    const list = await (await fetch(`http://127.0.0.1:${PORT}/json/list`)).json()
    const jobs = []
    for (const t of list) {
        const u = String(t.url)
        if (t.type !== 'webview' || !t.webSocketDebuggerUrl) continue
        let code = null, name = null
        if (/web\.max\.ru/.test(u)) { code = MAX; name = 'max' }
        else if (/vk\.(com|ru)/.test(u)) { code = VK; name = 'vk' }
        if (!code || jobs.some((j) => j.name === name)) continue
        jobs.push({ name, p: evalIn(t, code) })
    }
    const out = {}
    for (const j of jobs) out[j.name] = await j.p
    console.log(JSON.stringify(out, null, 1))
})().catch((e) => { console.error(e); process.exit(1) })
