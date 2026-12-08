'use strict'
// Eighth probe, read only: why photos stay «Фото загружается…» in the data mode. Telegram: the state of our picture
// downloads, and one download of a photo already asked for, done again and timed (what it gives back). WhatsApp: the
// state of our pictures, and for one photo message what WhatsApp holds of its file and what our reading of it gives.
// Nothing is sent, opened or clicked. Usage: `CDP_PORT=<port> node probe8.js`
const PORT = process.env.CDP_PORT || 9333
const { WA_STORE } = require('../../renderer/all-inbox/whatsapp')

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

const TG = `(async () => {
  const r = {};
  const st = window.__ciTgData;
  const what = (v) => v == null ? String(v) : (v instanceof Blob ? 'Blob ' + v.type + ' ' + v.size : (typeof v === 'object' ? 'object ' + (v.constructor && v.constructor.name) + ' keys:' + Object.keys(v).slice(0, 8).join(',') : typeof v + ' ' + String(v).slice(0, 30)));
  if (!st) return { noState: true };
  const keys = Object.keys(st.pics || {});
  r.pics = keys.length; r.loading = st.loading;
  r.withData = keys.filter((k) => st.pics[k].data).length;
  r.busy = keys.filter((k) => st.pics[k].busy).length;
  r.tries = {}; keys.forEach((k) => { const t = st.pics[k].tries; r.tries[t] = (r.tries[t] || 0) + 1; });
  const M = window.rootScope && rootScope.managers;
  const key = keys.filter((k) => /^tgd:-?[0-9]+:[0-9]+$/.test(k) && !st.pics[k].data)[0];
  if (!M || !key) return r;
  const p = key.split(':'), peer = Number(p[1]), mid = Number(p[2]);
  const m = await M.appMessagesManager.getMessageByPeer(peer, mid);
  const photo = m && m.media && m.media.photo;
  r.hasPhoto = !!photo;
  if (!photo) return r;
  r.sizes = (photo.sizes || []).map((s) => s._ + ' ' + (s.w || 0) + 'x' + (s.h || 0) + (s.size ? ' ' + s.size : '')).slice(0, 6);
  const size = (photo.sizes || []).filter((s) => s.w && s._ !== 'photoStrippedSize' && s._ !== 'photoPathSize').sort((a, b) => a.w - b.w).filter((s) => s.w >= 420)[0];
  const time = (label, fn) => { const t0 = Date.now(); return Promise.race([Promise.resolve().then(fn).then((v) => ({ ms: Date.now() - t0, got: what(v) }), (e) => ({ ms: Date.now() - t0, err: String(e && e.message || e).slice(0, 160) })), new Promise((res) => setTimeout(() => res({ ms: 25000, got: 'no answer in 25 s' }), 25000))]).then((x) => { r[label] = x; }); };
  r.dm = typeof window.appDownloadManager;
  r.dmMethods = window.appDownloadManager ? Object.getOwnPropertyNames(Object.getPrototypeOf(window.appDownloadManager)).slice(0, 30) : [];
  await time('downloadMedia', () => appDownloadManager.downloadMedia({ media: photo, thumb: size }));
  if (appDownloadManager.downloadMediaURL) await time('downloadMediaURL', () => appDownloadManager.downloadMediaURL({ media: photo, thumb: size }));
  return r;
})()`

const WA = `(async () => { ${WA_STORE}
  const r = {};
  const img = window.__centrioInboxImages || {};
  const keys = Object.keys(img).filter((k) => /^wa/.test(k));
  r.pics = keys.length; r.withData = keys.filter((k) => img[k].data).length; r.busy = keys.filter((k) => img[k].busy).length;
  r.tries = {}; keys.forEach((k) => { const t = img[k].tries; r.tries[t] = (r.tries[t] || 0) + 1; });
  r.srcKinds = {}; keys.forEach((k) => { const s = String(img[k].src || '').slice(0, 6); r.srcKinds[s] = (r.srcKinds[s] || 0) + 1; });
  r.full = window.__ciWaFull ? Object.keys(window.__ciWaFull).length : 0; r.fullBusy = window.__ciWaFullBusy;
  const C = __waStore();
  if (!C) return r;
  let m = null;
  C.Chat.getModelsArray().some((c) => (c.msgs && c.msgs.getModelsArray ? c.msgs.getModelsArray() : []).some((x) => { if (x.type === 'image') { m = x; return true; } return false; }));
  if (!m) { r.noImage = true; return r; }
  const md = m.mediaData || {};
  r.fromMe = !!(m.id && m.id.fromMe);
  r.md = { renderableUrl: String(md.renderableUrl || '').slice(0, 6), staticUrl: String(md.staticUrl || '').slice(0, 6), mediaStage: md.mediaStage, mediaBlob: md.mediaBlob ? (md.mediaBlob.constructor && md.mediaBlob.constructor.name) : null, preview: !!md.preview, bodyThumb: /^\\/9j\\//.test(String(m.body || '')), directPath: !!m.directPath, w: m.width || md.fullWidth, h: m.height || md.fullHeight };
  const t0 = Date.now();
  const blob = await Promise.race([__waFile(m, 15000), new Promise((res) => setTimeout(() => res('timeout'), 20000))]);
  r.waFile = { ms: Date.now() - t0, got: blob === 'timeout' ? 'timeout' : blob ? (blob.constructor.name + ' ' + blob.type + ' ' + blob.size) : String(blob) };
  return r;
})()`

;(async () => {
    const list = await (await fetch(`http://127.0.0.1:${PORT}/json/list`)).json()
    const out = {}
    for (const [name, re, code] of [['telegram', /web\.telegram\.org/, TG], ['whatsapp', /web\.whatsapp\.com/, WA]]) {
        const t = list.find((x) => x.type === 'webview' && re.test(String(x.url)) && x.webSocketDebuggerUrl)
        out[name] = t ? await evalIn(t, code) : 'no tab'
    }
    console.log(JSON.stringify(out, null, 1))
})().catch((e) => { console.error(e); process.exit(1) })
