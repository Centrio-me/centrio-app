'use strict'
// Fifth probe. MAX: its socket frames read the way MAX writes them (10-byte header, LZ4 block, MessagePack); for 15 s
// after the MAX tab is sent to another chat (and then back to the one it had), which requests MAX makes to load a
// chat and the SHAPE of its answers — field names only, ids masked. VK: the page's own API token is taken from its own
// requests (never printed) and messages.getHistory count=2 is asked with it — the shape of the answer only.
// Usage: `CDP_PORT=<port> node probe5.js`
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

const SHAPE = `
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const err = (e) => String(e && e.message || e).slice(0, 200);
function shape(v, depth) {
  if (v == null) return v === null ? 'null' : 'undef';
  if (Array.isArray(v)) return depth > 0 && v.length ? ['arr' + v.length, shape(v[0], depth - 1)] : 'arr' + v.length;
  if (v instanceof ArrayBuffer || ArrayBuffer.isView(v)) return 'bytes' + (v.byteLength || 0);
  if (typeof v === 'object') { if (depth <= 0) return 'obj'; const o = {}; for (const k of Object.keys(v).slice(0, 60)) o[/^-?[0-9]{3,}$/.test(k) ? '<num>' : k] = shape(v[k], depth - 1); return o; }
  return typeof v;
}
`

const MAX = `(async () => { ${SHAPE}
  function lz4(src) {
    const out = []; let i = 0;
    while (i < src.length) {
      const t = src[i++]; let lit = t >> 4;
      if (lit === 15) { let b; do { b = src[i++]; lit += b } while (b === 255) }
      for (let k = 0; k < lit; k++) out.push(src[i++]);
      if (i >= src.length) break;
      const off = src[i] | (src[i + 1] << 8); i += 2;
      let ml = t & 15; if (ml === 15) { let b; do { b = src[i++]; ml += b } while (b === 255) } ml += 4;
      const p = out.length - off; for (let k = 0; k < ml; k++) out.push(out[p + k]);
    }
    return new Uint8Array(out);
  }
  function unpack(b) {
    const dv = new DataView(b.buffer, b.byteOffset, b.byteLength); let i = 0;
    const str = (n) => { const s = new TextDecoder().decode(b.subarray(i, i + n)); i += n; return s };
    function read() {
      const t = b[i++];
      if (t < 0x80) return t; if (t <= 0x8f) return map(t & 15); if (t <= 0x9f) return arr(t & 15); if (t <= 0xbf) return str(t & 31); if (t >= 0xe0) return t - 256;
      switch (t) {
        case 0xc0: return null; case 0xc2: return false; case 0xc3: return true;
        case 0xc4: { const n = b[i++]; i += n; return new Uint8Array(n) } case 0xc5: { const n = dv.getUint16(i); i += 2 + n; return new Uint8Array(n) } case 0xc6: { const n = dv.getUint32(i); i += 4 + n; return new Uint8Array(n) }
        case 0xca: { const v = dv.getFloat32(i); i += 4; return v } case 0xcb: { const v = dv.getFloat64(i); i += 8; return v }
        case 0xcc: return b[i++]; case 0xcd: { const v = dv.getUint16(i); i += 2; return v } case 0xce: { const v = dv.getUint32(i); i += 4; return v } case 0xcf: { const v = Number(dv.getBigUint64(i)); i += 8; return v }
        case 0xd0: { const v = dv.getInt8(i); i += 1; return v } case 0xd1: { const v = dv.getInt16(i); i += 2; return v } case 0xd2: { const v = dv.getInt32(i); i += 4; return v } case 0xd3: { const v = Number(dv.getBigInt64(i)); i += 8; return v }
        case 0xd9: return str(b[i++]); case 0xda: { const n = dv.getUint16(i); i += 2; return str(n) } case 0xdb: { const n = dv.getUint32(i); i += 4; return str(n) }
        case 0xdc: { const n = dv.getUint16(i); i += 2; return arr(n) } case 0xdd: { const n = dv.getUint32(i); i += 4; return arr(n) }
        case 0xde: { const n = dv.getUint16(i); i += 2; return map(n) } case 0xdf: { const n = dv.getUint32(i); i += 4; return map(n) }
        case 0xd4: i += 2; return 'ext'; case 0xd5: i += 3; return 'ext'; case 0xd6: i += 5; return 'ext'; case 0xd7: i += 9; return 'ext'; case 0xd8: i += 17; return 'ext';
        case 0xc7: { const n = b[i++]; i += 1 + n; return 'ext' } case 0xc8: { const n = dv.getUint16(i); i += 3 + n; return 'ext' } case 0xc9: { const n = dv.getUint32(i); i += 5 + n; return 'ext' }
      }
      throw new Error('byte ' + t.toString(16));
    }
    function map(n) { const o = {}; for (let k = 0; k < n; k++) { const key = read(); o[String(key)] = read() } return o }
    function arr(n) { const a = []; for (let k = 0; k < n; k++) a.push(read()); return a }
    return read();
  }
  function frame(d) {
    const u = new Uint8Array(d instanceof ArrayBuffer ? d : d.buffer ? d.buffer.slice(d.byteOffset, d.byteOffset + d.byteLength) : d);
    const dv = new DataView(u.buffer);
    const f = { ver: u[0], cmd: u[1], seq: dv.getUint16(2), opcode: dv.getUint16(4), flag: u[6], len: (u[7] << 16) | (u[8] << 8) | u[9] };
    let body = u.subarray(10);
    try { if (f.flag) body = lz4(body); f.payload = body.length ? unpack(body) : null } catch (e) { f.decodeErr = err(e) }
    return f;
  }
  const r = { frames: [] };
  const P = WebSocket.prototype, origSend = P.send;
  let sock = null, recording = false;
  const note = (dir, d) => { if (!recording || r.frames.length >= 80) return; try { const f = frame(d); if (f.opcode === 132) { r.presence = (r.presence || 0) + 1; return } r.frames.push({ dir, cmd: f.cmd, seq: f.seq, opcode: f.opcode, flag: f.flag, len: f.len, err: f.decodeErr, shape: shape(f.payload, 5) }) } catch (e) { r.frames.push({ dir, err: err(e) }) } };
  P.send = function (d) { if (!sock && /oneme|max/.test(String(this.url))) sock = this; note('out', d); return origSend.apply(this, arguments) };
  const t0 = Date.now();
  while (!sock && Date.now() - t0 < 60000) await wait(300);
  if (!sock) { P.send = origSend; return { noSocket: true } }
  const onMsg = (e) => note('in', e.data);
  sock.addEventListener('message', onMsg);
  // MAX is sent to another chat of its list, as its own links do, and back to where it was
  const home = location.pathname;
  // a chat of MAX's list with nothing unread (its round counter absent), opened with its own row button — opening it must
  // not read anything away
  const cells = Array.from(document.querySelectorAll('.scrollListContent > div.item button.cell')).filter((c) => !c.querySelector('.indicator .counter, .counter'));
  r.chatCells = cells.length;
  const go = (path) => { const a = document.createElement('a'); a.href = path; a.style.display = 'none'; document.body.appendChild(a); a.click(); a.remove() };
  recording = true;
  if (cells[1]) { cells[1].click(); await wait(2500); r.openedPath = /^\\/-?[0-9]+$/.test(location.pathname); await wait(12500) } else await wait(15000);
  recording = false;
  go(home === '/' || !/^\\/-?[0-9]+$/.test(home) ? '/' : home);
  r.wentBack = true;
  await wait(1500);
  r.backHome = location.pathname === home;
  sock.removeEventListener('message', onMsg);
  P.send = origSend;
  return r;
})()`

const VK = `(async () => { ${SHAPE}
  const r = {};
  let token = '', v = '';
  const of = window.fetch;
  window.fetch = function (u, o) { try { const url = String(u && u.url || u); if (!token && /\\/method\\//.test(url)) { const p = new URLSearchParams(o && typeof o.body === 'string' ? o.body : (o && o.body instanceof URLSearchParams ? o.body.toString() : '')); if (p.get('access_token')) { token = p.get('access_token'); v = p.get('v') || ''; r.host = new URL(url).host } } } catch (e) {} return of.apply(this, arguments) };
  const t0 = Date.now();
  while (!token && Date.now() - t0 < 40000) await wait(300);
  window.fetch = of;
  r.gotToken = !!token; r.v = v;
  if (!token) return r;
  const call = async (method, params) => { const body = new URLSearchParams({ ...params, v: v || '5.199', access_token: token }); const res = await of('https://' + r.host + '/method/' + method, { method: 'POST', body, credentials: 'include' }); return res.json() };
  try {
    let conv = await call('messages.getConversations', { count: 1 });
    // VK's error says only what went wrong (a code and a sentence of VK's own), nothing of the person
    if (conv && conv.error) { r.error1 = { code: conv.error.error_code, msg: String(conv.error.error_msg).slice(0, 120), paramNames: (conv.error.request_params || []).map((p) => p.key) } }
    if (conv && conv.error) { conv = await call('messages.getConversations', { count: 1, extended: 1 }); if (conv && conv.error) r.error2 = { code: conv.error.error_code, msg: String(conv.error.error_msg).slice(0, 120) } }
    r.conversations = shape(conv, 5);
    const peer = conv && conv.response && conv.response.items && conv.response.items[0] && conv.response.items[0].conversation.peer.id;
    if (peer) { const h = await call('messages.getHistory', { peer_id: peer, count: 2, extended: 1 }); r.history = shape(h, 5) }
  } catch (e) { r.err = err(e) }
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
