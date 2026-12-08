'use strict'
// Read-only probe for the «Все мессенджеры» rework: what each messenger's own data layer lets us do without the screen.
// Prints NO message texts, names or phone numbers: only module names, method names and counts.
// Usage: Centrio started with --remote-debugging-port=9333, then `node probe.js` (Node 22+, global WebSocket).
const PORT = process.env.CDP_PORT || 9333

async function evalIn(target, expression) {
    const ws = new WebSocket(target.webSocketDebuggerUrl)
    await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej })
    const id = 1
    const reply = new Promise((res) => { ws.onmessage = (e) => { const m = JSON.parse(e.data); if (m.id === id) res(m) } })
    ws.send(JSON.stringify({ id, method: 'Runtime.evaluate', params: { expression, awaitPromise: true, returnByValue: true, timeout: 30000 } }))
    const m = await Promise.race([reply, new Promise((r) => setTimeout(() => r({ error: 'timeout' }), 40000))])
    ws.close()
    if (m.error) return { error: m.error }
    if (m.result && m.result.exceptionDetails) return { exception: m.result.exceptionDetails.exception && m.result.exceptionDetails.exception.description }
    return m.result && m.result.result && m.result.result.value
}

const COMMON = `
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const hosts = () => { const s = {}; for (const e of performance.getEntriesByType('resource')) { try { const u = new URL(e.name); s[u.host + (u.host.includes('api') ? u.pathname.replace(/[0-9]{3,}/g, 'N').slice(0, 60) : '')] = 1 } catch {} } return Object.keys(s).slice(0, 80) };
const globals = () => { const f = document.createElement('iframe'); f.style.display = 'none'; document.documentElement.appendChild(f); const std = new Set(Object.keys(f.contentWindow)); f.remove(); return Object.keys(window).filter((k) => !std.has(k) && !/^(on|webkit)/.test(k)).slice(0, 200) };
`

const WA = `(async () => { ${COMMON}
  const r = {}; const req = window.require; r.hasRequire = typeof req === 'function'; if (!r.hasRequire) return r;
  const mod = (n) => { try { const m = req(n); return m ? Object.keys(m).slice(0, 60) : null } catch (e) { return 'ERR ' + String(e.message).slice(0, 80) } };
  r.modules = {};
  for (const n of ['WAWebCollections','WAWebChatLoadMessages','WAWebCmd','WAWebSendTextMsgChatAction','WAWebSendMsgChatAction','WAWebDBMessageFindLocal','WAWebMsgCollection','WAWebFindChatAction','WAWebSendSeenChatAction','WAWebUpdateUnreadChatAction','WAWebSendReactionMsgAction','WAWebMsgKey','WAWebWidFactory','WAWebMediaPrep','WAWebSendMsgCreateFromChat','WAWebChatGetters','WAWebRevokeMsgAction','WAWebEditMsgAction','WAWebForwardMessagesToChat','WAWebMediaUpload','WAWebPresenceChatAction']) r.modules[n] = mod(n);
  try { const d = req('__debug'); const all = Object.keys(d.modulesMap || {}); r.moduleCount = all.length; r.msgModules = all.filter((k) => /^WAWeb.*(Msg|Message|Send|LoadMessages|Seen|Unread|Earlier|History)/.test(k)).slice(0, 400) } catch (e) { r.debugErr = String(e.message).slice(0, 80) }
  const C = req('WAWebCollections');
  r.collections = Object.keys(C).slice(0, 80);
  r.msgEvents = !!(C.Msg && typeof C.Msg.on === 'function'); r.chatEvents = !!(C.Chat && typeof C.Chat.on === 'function');
  const active = C.Chat.getActive ? C.Chat.getActive() : null;
  const activeId = active && active.id ? active.id._serialized : null;
  const chats = C.Chat.getModelsArray().filter((c) => c.t && c.id && c.id._serialized !== activeId && !/broadcast/.test(c.id._serialized)).sort((a, b) => b.t - a.t);
  r.chatCount = C.Chat.getModelsArray().length;
  const pick = chats[8] || chats[0];
  if (!pick) return r;
  const st = () => { const s = pick.msgs && pick.msgs.msgLoadState; return { n: pick.msgs ? pick.msgs.length : -1, noEarlier: !!(s && s.noEarlierMsgs), loading: !!(s && s.isLoadingEarlierMsgs), stateKeys: s ? Object.keys(s).slice(0, 20) : null } };
  r.inactiveBefore = st();
  try {
    const L = req('WAWebChatLoadMessages');
    const t0 = Date.now(); await Promise.race([L.loadEarlierMsgs({ chat: pick }), wait(8000)]); r.loadMs = Date.now() - t0;
    r.inactiveAfter1 = st();
    await Promise.race([L.loadEarlierMsgs({ chat: pick }), wait(8000)]);
    r.inactiveAfter2 = st();
  } catch (e) { r.loadErr = String(e.message).slice(0, 120) }
  const now = C.Chat.getActive ? C.Chat.getActive() : null;
  r.activeUnchanged = (now && now.id ? now.id._serialized : null) === activeId;
  try { const ms = pick.msgs.getModelsArray(); const m = ms[ms.length - 1]; r.msgFields = m ? Object.keys(m.attributes || m).filter((k) => !/body|caption|text|vcard|thumb|notifyName/i.test(k)).slice(0, 120) : null; r.types = [...new Set(ms.map((x) => x.type))] } catch (e) { r.fieldsErr = String(e.message).slice(0, 80) }
  return r;
})()`

const TG = `(async () => { ${COMMON}
  const r = {}; const rs = window.rootScope; r.hasRootScope = !!rs; if (!rs) return r;
  const m = rs.managers; r.hasManagers = !!m;
  r.rootScopeFns = Object.keys(rs).filter((k) => typeof rs[k] === 'function').slice(0, 40);
  r.hasListener = typeof rs.addEventListener === 'function';
  const im = window.appImManager; r.hasImManager = !!im; const activeBefore = im && im.chat ? im.chat.peerId : null;
  try {
    const dialogs = await m.dialogsStorage.getFolderDialogs(0);
    r.dialogCount = dialogs.length;
    const pick = dialogs.filter((d) => d.peerId !== activeBefore)[6];
    if (pick) {
      const t0 = Date.now();
      const h = await m.appMessagesManager.getHistory({ peerId: pick.peerId, limit: 40 });
      r.historyMs = Date.now() - t0; r.historyKeys = h ? Object.keys(h) : null; r.historyLen = h && h.history ? h.history.length : -1; r.count = h && h.count;
      if (h && h.history && h.history.length) {
        const older = await m.appMessagesManager.getHistory({ peerId: pick.peerId, offsetId: h.history[h.history.length - 1], limit: 40 });
        r.olderLen = older && older.history ? older.history.length : -1;
        const msg = await m.appMessagesManager.getMessageByPeer(pick.peerId, h.history[0]);
        r.msgFields = msg ? Object.keys(msg).filter((k) => !/message|entities/i.test(k)) : null;
      }
    }
  } catch (e) { r.err = String(e && e.message || e).slice(0, 160) }
  r.activeUnchanged = (im && im.chat ? im.chat.peerId : null) === activeBefore;
  r.hosts = hosts();
  return r;
})()`

const GENERIC = `(async () => { ${COMMON}
  const r = {}; r.url = location.origin + location.pathname.replace(/[0-9]{3,}/g, 'N');
  r.globals = globals(); r.hosts = hosts();
  try { r.idb = (await indexedDB.databases()).map((d) => d.name).slice(0, 30) } catch (e) {}
  try { r.localStorageKeys = Object.keys(localStorage).map((k) => k.replace(/[0-9]{5,}/g, 'N')).slice(0, 60) } catch (e) {}
  r.hasWebpack = Object.keys(window).filter((k) => /webpack|__NEXT|__REDUX|__APOLLO|__vite/i.test(k));
  return r;
})()`

;(async () => {
    const list = await (await fetch(`http://127.0.0.1:${PORT}/json/list`)).json()
    const out = { targets: list.map((t) => ({ type: t.type, url: String(t.url).split('?')[0].slice(0, 60) })) }
    for (const t of list) {
        const u = String(t.url)
        if (!t.webSocketDebuggerUrl) continue
        let code = null, name = null
        if (/web\.whatsapp\.com/.test(u)) { code = WA; name = 'whatsapp' }
        else if (/web\.telegram\.org/.test(u)) { code = TG; name = 'telegram' }
        else if (/max\.ru/.test(u)) { code = GENERIC; name = 'max' }
        else if (/vk\.(com|ru)/.test(u)) { code = GENERIC; name = 'vk' }
        if (!code || out[name]) continue
        out[name] = await evalIn(t, code)
    }
    console.log(JSON.stringify(out, null, 1))
})().catch((e) => { console.error(e); process.exit(1) })
