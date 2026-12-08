'use strict'
// Sixteenth probe, read only: 1) the Telegram tabs — is the page loaded, what does it show instead of its chats (its own
// lock, «open in another window», a sign-in, a loading screen); 2) VK — the chats of our list asked from VK's API the way our
// window asks them, with the error code where VK refuses (no texts, no names). Usage: `CDP_PORT=<port> node probe16.js`
const PORT = process.env.CDP_PORT || 9334
async function evalIn(target, expression) {
    const ws = new WebSocket(target.webSocketDebuggerUrl)
    await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej })
    const reply = new Promise((res) => { ws.onmessage = (e) => { const m = JSON.parse(e.data); if (m.id === 1) res(m) } })
    ws.send(JSON.stringify({ id: 1, method: 'Runtime.evaluate', params: { expression, awaitPromise: true, returnByValue: true, timeout: 120000 } }))
    const m = await reply
    ws.close()
    return m.result && (m.result.result ? m.result.result.value : m.result)
}
const TG = `(function () {
    function vis(sel) { var e = document.querySelector(sel); if (!e) return 'none'; var r = e.getBoundingClientRect(), cs = getComputedStyle(e); return (cs.display === 'none' || cs.visibility === 'hidden' || r.width === 0) ? 'hidden' : 'shown'; }
    var pages = [].map.call(document.querySelectorAll('#page-chats, #page-signQR, #page-signIn, #page-password, #page-passcode, .page-passcode, #auth-pages, .tabs-container'), function (e) { return (e.id || e.className.split(' ')[0]) + ':' + vis('#' + e.id); });
    var words = (document.body && document.body.innerText || '').replace(/\\s+/g, ' ');
    return { url: location.pathname + location.hash.slice(0, 1), visibility: document.visibilityState, pages: pages, chatsShown: vis('#page-chats'), managers: !!(window.rootScope && window.rootScope.managers), anotherTab: /another (tab|window)|другой вкладке|другом окне/i.test(words), passcode: /passcode|код-пароль|код пароль/i.test(words), bodyLen: words.length, chatRows: document.querySelectorAll('.chatlist-chat').length };
})()`
const VK = `(async function () {
    var api = window.vkApi; if (!api || typeof api.api !== 'function') return 'no vkApi';
    var conv = await api.api('messages.getConversations', { count: 60 }).catch(function (e) { return { err: e && (e.error_code || e.message) }; });
    if (conv.err) return { list: conv.err };
    var out = { checked: 0, ok: 0, errors: {} };
    for (var i = 0; i < (conv.items || []).length; i++) {
        var peer = conv.items[i].conversation.peer;
        var a = await api.api('messages.getHistory', { peer_id: peer.id, count: 5, extended: 1, fields: 'photo_100,online,last_seen,sex' }).then(function () { return ''; }, function (e) { return 'history ' + (e && (e.error_code || e.message || JSON.stringify(e).slice(0, 60))); });
        var b = await api.api('messages.getConversationsById', { peer_ids: peer.id, extended: 1, fields: 'photo_100,online,last_seen,sex' }).then(function () { return ''; }, function (e) { return 'conv ' + (e && (e.error_code || e.message || JSON.stringify(e).slice(0, 60))); });
        out.checked++;
        if (!a && !b) out.ok++;
        [a, b].filter(Boolean).forEach(function (x) { var k = peer.type + ': ' + x; out.errors[k] = (out.errors[k] || 0) + 1; });
        await new Promise(function (r) { setTimeout(r, 400); });
    }
    return out;
})()`
;(async () => {
    const list = await (await fetch(`http://127.0.0.1:${PORT}/json/list`)).json()
    const out = { telegram: [], vk: [] }
    for (const t of list.filter((x) => x.type === 'webview' && /web\.telegram\.org/.test(String(x.url)))) out.telegram.push(await evalIn(t, TG))
    for (const t of list.filter((x) => x.type === 'webview' && /vk\.(com|ru)/.test(String(x.url)))) out.vk.push(await evalIn(t, VK))
    console.log(JSON.stringify(out, null, 1))
})()
