'use strict'
// Second read-only probe for the «Все мессенджеры» rework. Prints NO message texts, names or phone numbers.
// WhatsApp: how to get the history of a chat that is not open (function signatures + tries). MAX: the shape of its
// WebSocket protocol (opcodes and field names only, watched for 40 s). VK: what its page API object offers.
// Usage: Centrio started with --remote-debugging-port=<port>, then `CDP_PORT=<port> node probe2.js`.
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
const err = (e) => String(e && e.message || e).slice(0, 160);
// the keys of a value, a level or two deep — never the values themselves
function shape(v, depth) {
  if (v == null) return v === null ? 'null' : 'undef';
  if (Array.isArray(v)) return depth > 0 && v.length ? ['arr' + v.length, shape(v[0], depth - 1)] : 'arr' + v.length;
  if (typeof v === 'object') { if (depth <= 0) return 'obj'; const o = {}; for (const k of Object.keys(v).slice(0, 40)) o[k] = shape(v[k], depth - 1); return o; }
  return typeof v;
}
`

const WA = `(async () => { ${SHAPE}
  const r = {}; const req = window.require; const C = req('WAWebCollections');
  const src = (f) => { try { return String(f).slice(0, 700) } catch (e) { return err(e) } };
  const L = req('WAWebChatLoadMessages'), F = req('WAWebDBMessageFindLocal');
  r.src = { loadRecentMsgs: src(L.loadRecentMsgs), loadEarlierMsgs: src(L.loadEarlierMsgs), loadMsgsPromiseLoop: src(L.loadMsgsPromiseLoop), msgFindBefore: src(F.msgFindBefore), msgFindByDirection: src(F.msgFindByDirection) };
  for (const n of ['WAWebFetchMessagesInThread', 'WAWebMsgModelFromData', 'WAWebChatMsgsCollection', 'WAWebMessageStoreService']) { try { const m = req(n); r[n] = Object.keys(m).slice(0, 30) } catch (e) { r[n] = err(e) } }
  const active = C.Chat.getActive ? C.Chat.getActive() : null;
  const activeId = active && active.id ? active.id._serialized : null;
  const chats = C.Chat.getModelsArray().filter((c) => c.t && c.id && c.id._serialized !== activeId && !/broadcast|newsletter/.test(c.id._serialized)).sort((a, b) => b.t - a.t);
  const pick = chats[3];
  if (!pick) return r;
  const n = () => pick.msgs ? pick.msgs.length : -1;
  r.lastInStore = !!(pick.msgs && pick.msgs.last && pick.msgs.last());
  r.n0 = n();
  // 1) WhatsApp's own local database, newest first
  try { const got = await Promise.race([F.msgFindByDirection({ remote: pick.id, count: 30, direction: 'before' }), wait(8000).then(() => 'timeout')]); r.findByDirection = shape(got, 2) } catch (e) { r.findByDirectionErr = err(e) }
  try { const last = pick.msgs.last && pick.msgs.last(); const got = await Promise.race([F.msgFindBefore({ remote: pick.id, count: 30, msgKey: last ? last.id : undefined }), wait(8000).then(() => 'timeout')]); r.findBefore = shape(got, 2) } catch (e) { r.findBeforeErr = err(e) }
  // 2) the load WhatsApp does when a chat is opened
  try { await Promise.race([L.loadRecentMsgs(pick), wait(8000)]); r.n1_recentChat = n() } catch (e) { r.recentChatErr = err(e) }
  try { await Promise.race([L.loadRecentMsgs({ chat: pick }), wait(8000)]); r.n2_recentObj = n() } catch (e) { r.recentObjErr = err(e) }
  try { await Promise.race([L.loadEarlierMsgs({ chat: pick }), wait(8000)]); r.n3_earlier = n() } catch (e) { r.earlierErr = err(e) }
  try { await Promise.race([L.loadEarlierMsgs(pick), wait(8000)]); r.n4_earlierChat = n() } catch (e) { r.earlierChatErr = err(e) }
  try { const ms = pick.msgs.getModelsArray(); r.types = ms.map((m) => m.type).slice(-40) } catch (e) {}
  const now = C.Chat.getActive ? C.Chat.getActive() : null;
  r.activeUnchanged = (now && now.id ? now.id._serialized : null) === activeId;
  return r;
})()`

// MAX: the page's own socket is found by its next send (it pings regularly); then its frames are watched
const MAX = `(async () => { ${SHAPE}
  const r = { frames: [] };
  const P = WebSocket.prototype, origSend = P.send;
  let sock = null;
  P.send = function (d) { if (!sock && /oneme|max/.test(String(this.url))) { sock = this; } try { const j = JSON.parse(d); r.frames.push({ dir: 'out', opcode: j.opcode, cmd: j.cmd, keys: shape(j.payload, 2) }) } catch (e) {} return origSend.apply(this, arguments) };
  const t0 = Date.now();
  while (!sock && Date.now() - t0 < 45000) await wait(500);
  if (!sock) { P.send = origSend; r.noSocket = true; return r; }
  r.url = String(sock.url).split('?')[0];
  const onMsg = (e) => { try { const j = JSON.parse(e.data); if (r.frames.length < 80) r.frames.push({ dir: 'in', opcode: j.opcode, cmd: j.cmd, keys: shape(j.payload, 2) }) } catch (x) { r.frames.push({ dir: 'in', binary: typeof e.data }) } };
  sock.addEventListener('message', onMsg);
  await wait(40000);
  sock.removeEventListener('message', onMsg);
  P.send = origSend;
  return r;
})()`

const VK = `(async () => { ${SHAPE}
  const r = {};
  const a = window.vkApi; r.vkApiType = typeof a;
  if (a) { r.vkApiKeys = Object.keys(a).slice(0, 40); r.vkApiFns = Object.keys(a).filter((k) => typeof a[k] === 'function'); try { r.vkApiProtoFns = Object.getOwnPropertyNames(Object.getPrototypeOf(a)).slice(0, 40) } catch (e) {} if (typeof a === 'function') r.vkApiSrc = String(a).slice(0, 400) }
  r.hasVk = !!window.vk; r.vkKeys = window.vk ? Object.keys(window.vk).filter((k) => !/id|name|email|phone/i.test(k)).slice(0, 60) : null;
  // the method VK's page calls itself: one conversation, answered as shape only
  const tryCall = async (label, fn) => { try { const v = await Promise.race([fn(), wait(8000).then(() => 'timeout')]); r[label] = shape(v, 3) } catch (e) { r[label + 'Err'] = err(e) } };
  if (a && typeof a.api === 'function') await tryCall('api_getConversations', () => a.api('messages.getConversations', { count: 1 }));
  if (a && typeof a.call === 'function') await tryCall('call_getConversations', () => a.call('messages.getConversations', { count: 1 }));
  if (typeof a === 'function') await tryCall('fn_getConversations', () => a('messages.getConversations', { count: 1 }));
  return r;
})()`

;(async () => {
    const list = await (await fetch(`http://127.0.0.1:${PORT}/json/list`)).json()
    const out = {}
    const jobs = []
    for (const t of list) {
        const u = String(t.url)
        if (t.type !== 'webview' || !t.webSocketDebuggerUrl) continue
        let code = null, name = null
        if (/web\.whatsapp\.com/.test(u)) { code = WA; name = 'whatsapp' }
        else if (/web\.max\.ru/.test(u)) { code = MAX; name = 'max' }
        else if (/vk\.(com|ru)/.test(u)) { code = VK; name = 'vk' }
        if (!code || jobs.some((j) => j.name === name)) continue
        jobs.push({ name, p: evalIn(t, code) })
    }
    for (const j of jobs) out[j.name] = await j.p
    console.log(JSON.stringify(out, null, 1))
})().catch((e) => { console.error(e); process.exit(1) })
