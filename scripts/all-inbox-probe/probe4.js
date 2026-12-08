'use strict'
// Fourth read-only probe. MAX: the frames of its socket are binary — their first bytes (a header, no text) and whether
// they read as MessagePack, with the field NAMES only. VK: the answer of its page API call, as a shape. No texts or names.
// Usage: `CDP_PORT=<port> node probe4.js`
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
  if (typeof v === 'object') { if (depth <= 0) return 'obj'; const o = {}; for (const k of Object.keys(v).slice(0, 50)) o[/^-?[0-9]{4,}$/.test(k) ? '<num>' : k] = shape(v[k], depth - 1); return o; }
  return typeof v;
}
// a small MessagePack reader (enough to see the field names)
function unpack(buf) {
  const b = new Uint8Array(buf), dv = new DataView(b.buffer, b.byteOffset, b.byteLength); let i = 0;
  const str = (n) => { const s = new TextDecoder().decode(b.subarray(i, i + n)); i += n; return s };
  function read() {
    const t = b[i++];
    if (t < 0x80) return t;
    if (t >= 0x80 && t <= 0x8f) return map(t & 15);
    if (t >= 0x90 && t <= 0x9f) return arr(t & 15);
    if (t >= 0xa0 && t <= 0xbf) return str(t & 31);
    if (t >= 0xe0) return t - 256;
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
    throw new Error('byte ' + t.toString(16) + ' at ' + (i - 1));
  }
  function map(n) { const o = {}; for (let k = 0; k < n; k++) { const key = read(); o[String(key)] = read() } return o }
  function arr(n) { const a = []; for (let k = 0; k < n; k++) a.push(read()); return a }
  const v = read();
  return { v, used: i, total: b.length };
}
`

const MAX = `(async () => { ${SHAPE}
  const r = { frames: [] };
  const P = WebSocket.prototype, origSend = P.send;
  let sock = null;
  const look = async (dir, d) => {
    if (r.frames.length >= 30) return;
    let buf = d;
    if (d instanceof Blob) buf = await d.arrayBuffer();
    if (typeof d === 'string') { r.frames.push({ dir, text: true, len: d.length, head: d.slice(0, 1) }); return; }
    if (ArrayBuffer.isView(buf)) buf = buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength);
    const u = new Uint8Array(buf);
    const f = { dir, len: u.length, head: Array.from(u.slice(0, 12)).map((x) => x.toString(16).padStart(2, '0')).join(' ') };
    for (const skip of [0, 1, 2, 4, 8, 10]) {
      try { const p = unpack(buf.slice(skip)); if (p.used >= p.total - 2) { f.msgpackAt = skip; f.shape = shape(p.v, 3); break } } catch (e) {}
    }
    r.frames.push(f);
  };
  P.send = function (d) { if (!sock && /oneme|max/.test(String(this.url))) sock = this; try { look('out', d) } catch (e) {} return origSend.apply(this, arguments) };
  const t0 = Date.now();
  while (!sock && Date.now() - t0 < 60000) await wait(500);
  if (!sock) { P.send = origSend; r.noSocket = true; return r; }
  r.binaryType = sock.binaryType; r.protocol = sock.protocol; r.extensions = sock.extensions;
  const onMsg = (e) => { look('in', e.data) };
  sock.addEventListener('message', onMsg);
  await wait(45000);
  sock.removeEventListener('message', onMsg);
  P.send = origSend;
  return r;
})()`

const VK = `(async () => { ${SHAPE}
  const r = {};
  const parse = (v) => { if (typeof v !== 'string') return v; try { return JSON.parse(v) } catch (e) { return { notJson: true, len: v.length } } };
  try { r.conversations = shape(parse(await window.vkApi.api('messages.getConversations', { count: 1, v: '5.199' })), 4) } catch (e) { r.conversationsErr = err(e) }
  try {
    const c = parse(await window.vkApi.api('messages.getConversations', { count: 1, v: '5.199' }));
    const resp = c && (c.response || c);
    const peer = resp && resp.items && resp.items[0] && resp.items[0].conversation && resp.items[0].conversation.peer && resp.items[0].conversation.peer.id;
    if (peer) r.history = shape(parse(await window.vkApi.api('messages.getHistory', { peer_id: peer, count: 2, extended: 1, v: '5.199' })), 4);
  } catch (e) { r.historyErr = err(e) }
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
