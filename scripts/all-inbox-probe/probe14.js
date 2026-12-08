'use strict'
// Fourteenth probe, read only: does MAX answer our ask for the words of a voice message (opcode 202, as its clients ask)?
// The newest voice or round message of the first chats is looked for, and its words are asked for up to 6 times, 2 s
// apart. Prints only the shape of the answers (keys, status, length of the words), never the words.
// Usage: `CDP_PORT=<port> node probe14.js`
const path = require('path')
const PORT = process.env.CDP_PORT || 9334
const { MAX_SOCKET } = require(path.join(__dirname, '../../renderer/all-inbox/data/max-socket'))
async function evalIn(target, expression) {
    const ws = new WebSocket(target.webSocketDebuggerUrl)
    await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej })
    const reply = new Promise((res) => { ws.onmessage = (e) => { const m = JSON.parse(e.data); if (m.id === 1) res(m) } })
    ws.send(JSON.stringify({ id: 1, method: 'Runtime.evaluate', params: { expression, awaitPromise: true, returnByValue: true, timeout: 120000 } }))
    const m = await reply
    ws.close()
    return m.result && (m.result.result ? m.result.result.value : m.result)
}
const CODE = `(async function () {${MAX_SOCKET}
    __mxSock(true);
    var l = await __mxAsk(53, { marker: Date.now() }, 10000);
    var chats = (l && l.chats || []).slice(0, 25);
    var big = function (v) { return typeof v === 'string' ? { i64: v } : v; };
    for (var i = 0; i < chats.length; i++) {
        var h = await __mxAsk(49, { chatId: big(chats[i].id), from: Date.now() + 60000, forward: 0, backward: 60, getMessages: true }, 10000);
        var msgs = (h && h.messages || []).slice().reverse();
        for (var j = 0; j < msgs.length; j++) {
            var a = (msgs[j].attaches || []).filter(function (x) { return x._type === 'AUDIO' || (x._type === 'VIDEO' && x.videoType === 1); })[0];
            if (!a) continue;
            var mediaId = a.audioId || a.videoId || a.id, answers = [];
            for (var n = 0; n < 6; n++) {
                var r = await __mxAsk(202, { chatId: big(chats[i].id), messageId: big(msgs[j].id), mediaId: big(mediaId) }, 10000);
                answers.push(r === null ? 'no answer' : { keys: Object.keys(r).join(','), status: r.transcriptionStatus, words: r.transcription ? String(r.transcription).length : 0, error: r.error ? String(r.error).slice(0, 80) : undefined });
                if (r && (r.transcription || r.error || r.transcriptionStatus === 2)) break;
                await new Promise(function (res) { setTimeout(res, 2000); });
            }
            return { kind: a._type, attachKeys: Object.keys(a).join(','), answers: answers };
        }
    }
    return 'no voice message in the first chats';
})()`
;(async () => {
    const list = await (await fetch(`http://127.0.0.1:${PORT}/json/list`)).json()
    const out = []
    for (const t of list.filter((x) => x.type === 'webview' && /web\.max\.ru/.test(String(x.url)) && x.webSocketDebuggerUrl)) out.push(await evalIn(t, CODE))
    console.log(JSON.stringify(out, null, 1))
})()
