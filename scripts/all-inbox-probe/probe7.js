'use strict'
// Seventh probe, read only. MAX through Centrio's own asks on MAX's socket (renderer/all-inbox/data/max-socket.js):
// the chat list (53), names of the people of private chats (32), the history of one chat without unread (49) — field
// names and counts only, names and texts masked — and how the names we make match MAX's list on screen.
// Usage: `CDP_PORT=<port> node probe7.js`
const PORT = process.env.CDP_PORT || 9333
const { MAX_SOCKET } = require('../../renderer/all-inbox/data/max-socket')
const { MAX_DATA_HELPER } = require('../../renderer/all-inbox/data/max-data')
const { maxTitleOf } = require('../../renderer/all-inbox/max-title')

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

const CODE = `(async () => { ${MAX_SOCKET}
  var __ciMaxTitle = (${maxTitleOf.toString()});
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const mask = (s) => { s = String(s == null ? '' : s); return s ? s[0] + '…(' + s.length + ')' : '' };
  function shape(v, depth) {
    if (v == null) return v === null ? 'null' : 'undef';
    if (Array.isArray(v)) return depth > 0 && v.length ? ['arr' + v.length, shape(v[0], depth - 1)] : 'arr' + v.length;
    if (v instanceof Uint8Array) return 'bytes' + v.length;
    if (typeof v === 'object') { if (depth <= 0) return 'obj'; const o = {}; for (const k of Object.keys(v).slice(0, 60)) o[/^-?[0-9]{3,}$/.test(k) ? '<num>' : k] = shape(v[k], depth - 1); return o; }
    return typeof v;
  }
  const r = {};
  let t0 = Date.now();
  while (!__mxSock() && Date.now() - t0 < 45000) await wait(500);
  r.socketAfterMs = Date.now() - t0;
  if (!window.__ciMx || !window.__ciMx.ws) { r.noSocket = true; return r; }
  t0 = Date.now();
  const list = await __mxAsk(53, { marker: Date.now() }, 10000);
  r.listMs = Date.now() - t0;
  if (!list || list.error) { r.listErr = list ? list.error : 'no answer'; return r; }
  const chats = list.chats || [];
  r.listShape = shape(list, 1);
  r.chatShape = chats[0] ? shape(chats[0], 2) : null;
  r.chats = chats.length; r.marker = typeof list.marker;
  r.types = {}; chats.forEach((c) => { r.types[c.type] = (r.types[c.type] || 0) + 1; });
  // me: the one person in every private chat
  const seen = {};
  chats.filter((c) => c.type === 'DIALOG').forEach((c) => Object.keys(c.participants || {}).forEach((id) => { seen[id] = (seen[id] || 0) + 1; }));
  const dialogs = chats.filter((c) => c.type === 'DIALOG').length;
  const me = Object.keys(seen).filter((id) => seen[id] === dialogs)[0] || '';
  r.meFound = !!me;
  const others = [];
  chats.forEach((c) => { if (c.type === 'DIALOG') { const o = Object.keys(c.participants || {}).filter((id) => id !== me)[0] || me; others.push(Number(o)); } });
  t0 = Date.now();
  const people = others.length ? await __mxAsk(32, { contactIds: others.slice(0, 100) }, 10000) : null;
  r.contactsMs = Date.now() - t0;
  r.contactsShape = people && people.contacts && people.contacts[0] ? shape(people.contacts[0], 3) : (people && people.error) || shape(people, 1);
  const byId = {};
  (people && people.contacts || []).forEach((p) => { byId[p.id] = p; });
  r.nameTypes = {}; (people && people.contacts || []).forEach((p) => (p.names || []).forEach((n) => { r.nameTypes[n.type] = (r.nameTypes[n.type] || 0) + 1; }));
  const nameOf = (p) => { if (!p) return ''; const ns = p.names || []; const pick = ns.filter((n) => n.type === 'CUSTOM')[0] || ns[0]; return pick ? (pick.name || [pick.firstName, pick.lastName].filter(Boolean).join(' ')) : ''; };
  const titles = chats.map((c) => c.type === 'DIALOG' ? (String(Object.keys(c.participants || {}).filter((id) => id !== me)[0] || me) === me ? 'Избранное' : nameOf(byId[Object.keys(c.participants || {}).filter((id) => id !== me)[0]])) : (c.title || ''));
  // MAX's list on screen, as Centrio reads it
  const txt = (el) => String(el && (el.innerText || el.textContent) || '').trim();
  const dom = Array.from(document.querySelectorAll('.scrollListContent > div.item button.cell')).map((c) => __ciMaxTitle(c, txt).title).filter(Boolean);
  r.domTitles = dom.length;
  r.domMatched = dom.filter((t) => titles.indexOf(t) >= 0).length;
  r.domUnmatched = dom.filter((t) => titles.indexOf(t) < 0).map(mask).slice(0, 10);
  r.ourUnmatchedNear = titles.filter((t) => dom.indexOf(t) < 0).map(mask).slice(0, 10);
  // the matching Centrio itself does now (max-data.js)
  try {
    ${MAX_DATA_HELPER}
    await __mxdList(true);
    const norm = (t) => String(t).replace(/\s+/g, ' ').trim();
    r.appMatched = dom.filter((t) => __mxd.titles[norm(t)] != null).length;
    r.appUnmatched = dom.filter((t) => __mxd.titles[norm(t)] == null).map(mask);
    r.appPages = Object.keys(__mxd.chats).length;
  } catch (e) { r.appErr = String(e && e.message || e).slice(0, 200); }
  // one chat with nothing unread, its newest 15 messages
  const quiet = chats.filter((c) => !(c.newMessages > 0) && c.type !== 'CHANNEL')[1] || chats[0];
  if (quiet) {
    t0 = Date.now();
    const h = await __mxAsk(49, { chatId: quiet.id, from: Date.now(), forward: 0, backward: 15, getMessages: true }, 10000);
    r.historyMs = Date.now() - t0;
    if (!h || h.error) r.historyErr = h ? h.error : 'no answer';
    else {
      const ms = h.messages || [];
      r.historyShape = shape(h, 1); r.messages = ms.length;
      r.msgShape = ms[0] ? shape(ms[ms.length - 1], 3) : null;
      r.idType = ms[0] ? typeof ms[0].id : '';
      r.order = ms.length > 1 ? (ms[0].time <= ms[ms.length - 1].time ? 'old-first' : 'new-first') : '';
      r.attachTypes = {}; r.linkTypes = {}; r.elementTypes = {}; r.statuses = {}; r.mine = 0;
      ms.forEach((m) => {
        (m.attaches || []).forEach((a) => { r.attachTypes[a._type] = (r.attachTypes[a._type] || 0) + 1; });
        if (m.link) r.linkTypes[m.link.type] = (r.linkTypes[m.link.type] || 0) + 1;
        (m.elements || []).forEach((e) => { r.elementTypes[e.type] = (r.elementTypes[e.type] || 0) + 1; });
        if (m.status) r.statuses[m.status] = (r.statuses[m.status] || 0) + 1;
        if (String(m.sender) === me) r.mine++;
      });
      const withAttach = ms.filter((m) => m.attaches && m.attaches.length)[0];
      if (withAttach) r.attachShape = shape(withAttach.attaches[0], 3);
      const withLink = ms.filter((m) => m.link)[0];
      if (withLink) r.linkShape = shape(withLink.link, 3);
      const withReact = ms.filter((m) => m.reactionInfo)[0];
      if (withReact) r.reactShape = shape(withReact.reactionInfo, 3);
    }
  }
  r.news = window.__ciMx.news;
  r.stillOnline = window.__ciMx.ws.readyState === 1;
  return r;
})()`

;(async () => {
    const list = await (await fetch(`http://127.0.0.1:${PORT}/json/list`)).json()
    const t = list.find((x) => x.type === 'webview' && /web\.max\.ru/.test(String(x.url)) && x.webSocketDebuggerUrl)
    if (!t) { console.log('no MAX tab'); return }
    console.log(JSON.stringify(await evalIn(t, CODE), null, 1))
})().catch((e) => { console.error(e); process.exit(1) })
