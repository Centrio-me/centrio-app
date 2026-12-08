'use strict'
// «Все мессенджеры» 4.0, MAX: MAX's page talks to its server over one socket (wss://api.oneme.ru/websocket) in binary
// frames — a 10-byte header (version 10, command 0 = ask / 1 = answer, number u16, opcode u16, packed flag, length 3
// bytes) and a MessagePack body, packed with LZ4 when the flag is set (checked live 2026-12-08). This helper lets
// Centrio ask MAX's own server through that same socket of the page: the answer to an ask of ours comes back with our
// number, which MAX's page does not know and passes by. Nothing is ever sent but asks that read, and a message the
// person writes. Big numbers (MAX's message ids do not fit a JS number) come as strings and go back as {i64: '…'}.
// Page script, plain ES5.

const MAX_SOCKET = `
function __mxLz4(src) {
    var out = [], i = 0;
    while (i < src.length) {
        var t = src[i++], lit = t >> 4, b;
        if (lit === 15) { do { b = src[i++]; lit += b; } while (b === 255); }
        for (var k = 0; k < lit; k++) out.push(src[i++]);
        if (i >= src.length) break;
        var off = src[i] | (src[i + 1] << 8); i += 2;
        var ml = t & 15; if (ml === 15) { do { b = src[i++]; ml += b; } while (b === 255); } ml += 4;
        var p = out.length - off; for (var q = 0; q < ml; q++) out.push(out[p + q]);
    }
    return new Uint8Array(out);
}
function __mxBig(v) { return (v >= -9007199254740991n && v <= 9007199254740991n) ? Number(v) : String(v); }
function __mxUnpack(b) {
    var dv = new DataView(b.buffer, b.byteOffset, b.byteLength), i = 0, dec = new TextDecoder();
    function str(n) { var s = dec.decode(b.subarray(i, i + n)); i += n; return s; }
    function bin(n) { var s = b.slice(i, i + n); i += n; return s; }
    function map(n) { var o = {}; for (var k = 0; k < n; k++) { var key = read(); o[String(key)] = read(); } return o; }
    function arr(n) { var a = []; for (var k = 0; k < n; k++) a.push(read()); return a; }
    // MAX wraps numbers (ids, times) as an extension of type 1 holding a MessagePack value of its own (checked live
    // 2026-12-08: every id came as an extension)
    function ext(n) { var type = dv.getInt8(i); i += 1; var data = b.subarray(i, i + n); i += n; return type === 1 ? __mxUnpack(data) : null; }
    function read() {
        var t = b[i++], v;
        if (t < 0x80) return t; if (t <= 0x8f) return map(t & 15); if (t <= 0x9f) return arr(t & 15); if (t <= 0xbf) return str(t & 31); if (t >= 0xe0) return t - 256;
        switch (t) {
            case 0xc0: return null; case 0xc2: return false; case 0xc3: return true;
            case 0xc4: return bin(b[i++]); case 0xc5: v = dv.getUint16(i); i += 2; return bin(v); case 0xc6: v = dv.getUint32(i); i += 4; return bin(v);
            case 0xc7: return ext(b[i++]); case 0xc8: v = dv.getUint16(i); i += 2; return ext(v); case 0xc9: v = dv.getUint32(i); i += 4; return ext(v);
            case 0xca: v = dv.getFloat32(i); i += 4; return v; case 0xcb: v = dv.getFloat64(i); i += 8; return v;
            case 0xcc: return b[i++]; case 0xcd: v = dv.getUint16(i); i += 2; return v; case 0xce: v = dv.getUint32(i); i += 4; return v; case 0xcf: v = dv.getBigUint64(i); i += 8; return __mxBig(v);
            case 0xd0: v = dv.getInt8(i); i += 1; return v; case 0xd1: v = dv.getInt16(i); i += 2; return v; case 0xd2: v = dv.getInt32(i); i += 4; return v; case 0xd3: v = dv.getBigInt64(i); i += 8; return __mxBig(v);
            case 0xd4: return ext(1); case 0xd5: return ext(2); case 0xd6: return ext(4); case 0xd7: return ext(8); case 0xd8: return ext(16);
            case 0xd9: return str(b[i++]); case 0xda: v = dv.getUint16(i); i += 2; return str(v); case 0xdb: v = dv.getUint32(i); i += 4; return str(v);
            case 0xdc: v = dv.getUint16(i); i += 2; return arr(v); case 0xdd: v = dv.getUint32(i); i += 4; return arr(v);
            case 0xde: v = dv.getUint16(i); i += 2; return map(v); case 0xdf: v = dv.getUint32(i); i += 4; return map(v);
        }
        throw new Error('msgpack byte ' + t);
    }
    return read();
}
function __mxPack(value) {
    var out = [], enc = new TextEncoder();
    function u16(n) { out.push((n >> 8) & 255, n & 255); }
    function u32(n) { out.push((n >>> 24) & 255, (n >>> 16) & 255, (n >>> 8) & 255, n & 255); }
    function i64(big) { var d = new DataView(new ArrayBuffer(8)); d.setBigInt64(0, big); for (var k = 0; k < 8; k++) out.push(d.getUint8(k)); }
    function head(n, small, t8, t16, t32) { if (small != null && n < 16) out.push(small | n); else if (t8 != null && n < 256) out.push(t8, n); else if (n < 65536) { out.push(t16); u16(n); } else { out.push(t32); u32(n); } }
    function write(v) {
        if (v == null) { out.push(0xc0); return; }
        if (v === true || v === false) { out.push(v ? 0xc3 : 0xc2); return; }
        if (typeof v === 'number') {
            if (Number.isInteger(v)) {
                if (v >= 0 && v < 128) out.push(v);
                else if (v < 0 && v >= -32) out.push(v & 255);
                else if (v >= 0 && v < 4294967296) { if (v < 256) out.push(0xcc, v); else if (v < 65536) { out.push(0xcd); u16(v); } else { out.push(0xce); u32(v); } }
                else if (v < 0 && v >= -2147483648) { out.push(0xd2); u32(v >>> 0); }
                else { out.push(0xd3); i64(BigInt(v)); }
            } else { var d = new DataView(new ArrayBuffer(8)); d.setFloat64(0, v); out.push(0xcb); for (var k = 0; k < 8; k++) out.push(d.getUint8(k)); }
            return;
        }
        if (typeof v === 'string') { var s = enc.encode(v); if (s.length < 32) out.push(0xa0 | s.length); else head(s.length, null, 0xd9, 0xda, 0xdb); for (var j = 0; j < s.length; j++) out.push(s[j]); return; }
        if (Array.isArray(v)) { head(v.length, 0x90, null, 0xdc, 0xdd); for (var a = 0; a < v.length; a++) write(v[a]); return; }
        if (typeof v === 'object' && typeof v.i64 === 'string' && /^-?[0-9]+$/.test(v.i64)) { out.push(0xd3); i64(BigInt(v.i64)); return; }
        if (typeof v === 'object') { var keys = Object.keys(v).filter(function (key) { return v[key] !== undefined; }); head(keys.length, 0x80, null, 0xde, 0xdf); keys.forEach(function (key) { write(key); write(v[key]); }); return; }
        out.push(0xc0);
    }
    write(value);
    return new Uint8Array(out);
}
function __mxFrame(data) {
    var u = data instanceof ArrayBuffer ? new Uint8Array(data) : new Uint8Array(data.buffer, data.byteOffset, data.byteLength);
    if (u.length < 10) return null;
    var f = { ver: u[0], cmd: u[1], seq: (u[2] << 8) | u[3], opcode: (u[4] << 8) | u[5], flag: u[6] }, body = u.subarray(10);
    try { if (f.flag && body.length) body = __mxLz4(body); f.payload = body.length ? __mxUnpack(body) : null; } catch (e) { f.bad = true; }
    return f;
}
function __mxBuild(seq, opcode, payload) {
    var body = __mxPack(payload), u = new Uint8Array(10 + body.length);
    u[0] = 10; u[1] = 0; u[2] = (seq >> 8) & 255; u[3] = seq & 255; u[4] = (opcode >> 8) & 255; u[5] = opcode & 255; u[6] = 0;
    u[7] = (body.length >> 16) & 255; u[8] = (body.length >> 8) & 255; u[9] = body.length & 255;
    u.set(body, 10);
    return u;
}
// MAX's socket of the page, found the first time the page sends on it (it pings on its own; a focus of the page makes
// it say so at once). One listener reads the answers to our asks and the server's news (a new message …).
// quiet: only the hook is put in place (the list reading of MAX's tab does it early), MAX is not nudged
function __mxSock(quiet) {
    var st = window.__ciMx || (window.__ciMx = { ws: null, seq: 60000, wait: {}, news: 0, hooked: false });
    if (st.ws && st.ws.readyState === 1) return st.ws;
    if (st.ws && st.ws.readyState > 1) st.ws = null;
    if (!st.hooked) {
        st.hooked = true;
        var P = WebSocket.prototype, send0 = P.send;
        P.send = function () {
            if (/oneme|max\\.ru/.test(String(this.url)) && st.ws !== this) {
                st.ws = this;
                this.addEventListener('message', function (e) {
                    if (typeof e.data === 'string') return;
                    var f = __mxFrame(e.data);
                    if (!f) return;
                    if (f.cmd !== 0 && st.wait[f.seq]) { var w = st.wait[f.seq]; delete st.wait[f.seq]; w(f); return; }
                    if (f.cmd === 0 && f.opcode !== 132) { st.news++; if (typeof st.onNews === 'function') try { st.onNews(f); } catch (x) {} }
                });
            }
            return send0.apply(this, arguments);
        };
    }
    if (!quiet) try { window.dispatchEvent(new Event('blur')); window.dispatchEvent(new Event('focus')); } catch (e) {}
    return null;
}
// an ask of ours: its answer, or null after ms (no socket yet, no answer); an answer with an error gives {error}
function __mxAsk(opcode, payload, ms) {
    var st = window.__ciMx, ws = __mxSock();
    st = window.__ciMx;
    if (!ws) return Promise.resolve(null);
    st.seq = st.seq >= 65000 ? 60000 : st.seq + 1;
    var seq = st.seq;
    return new Promise(function (resolve) {
        var done = false;
        st.wait[seq] = function (f) { if (done) return; done = true; resolve(f.bad ? null : (f.payload && f.payload.error ? { error: String(f.payload.error) } : f.payload || {})); };
        setTimeout(function () { if (done) return; done = true; delete st.wait[seq]; resolve(null); }, ms || 8000);
        try { ws.send(__mxBuild(seq, opcode, payload)); } catch (e) { done = true; delete st.wait[seq]; resolve(null); }
    });
}
`

module.exports = { MAX_SOCKET }
