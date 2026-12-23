'use strict'
// «Все мессенджеры» 4.0, «данные вместо экрана»: a WhatsApp chat is read from WhatsApp's own store in the tab
// (WAWebCollections), by the chat's id — not from the conversation the tab draws. Nothing is opened in the tab: before,
// a chat was opened there with WhatsApp's command and its rows were read, so the tab lost its chat, only what WhatsApp
// had drawn could be read, and a WhatsApp update that changed the page broke it (owner 2026-12-08).
// Checked live on 2026-12-08: loadEarlierMsgs({ chat }) loads the history of a chat that is not open (1 → 51 messages)
// and leaves the tab's own chat as it was. Page scripts are plain strings.
const { WA_STORE, WA_READ_STATE, WA_SEEN } = require('../whatsapp')

const FIRST = 60
const STEP = 60
const MOST = 1500
// WhatsApp's loading of earlier messages is asked at most this often per chat
const EARLIER_EVERY_MS = 1500

const WA_DATA_HELPER = `
var __wd = window.__ciWaData || (window.__ciWaData = {});
function __wdChat(id) { return __wd[id] || (__wd[id] = { limit: ${FIRST}, askedAt: 0, primed: false, busy: false, busyAt: 0 }); }
// WhatsApp's own loading, one step after the other: the chat's newest part first (a chat never opened holds only its
// encryption notice), then earlier messages until the window is full. Its own «loading» flags are not trusted: on a chat
// that is not open they could stay up for good, and the history never came (live check 2026-12-08: 0 messages)
function __wdStep(p, ms) { return Promise.race([Promise.resolve(p).catch(function () {}), new Promise(function (r) { setTimeout(r, ms); })]); }
function __wdFill(chat, st) {
    if (st.busy && Date.now() - st.busyAt < 15000) return;
    if (Date.now() - st.askedAt < ${EARLIER_EVERY_MS}) return;
    var L;
    try { L = window.require('WAWebChatLoadMessages'); } catch (e) { return; }
    var ls = chat.msgs.msgLoadState || {};
    var need = chat.msgs.length < st.limit && !ls.noEarlierMsgs;
    var missing = chat.unreadCount > 0 && !__waHasLatest(chat, chat.msgs.getModelsArray());
    if (!missing) { st.misses = 0; st.nextRecent = 0; }
    var recent = !st.primed || (missing && Date.now() >= (st.nextRecent || 0));
    if (!need && !recent) return;
    st.busy = true; st.busyAt = st.askedAt = Date.now();
    var step = Promise.resolve();
    if (recent) {
        st.primed = true;
        if (missing) {
            st.misses = Math.min(5, (st.misses || 0) + 1);
            st.nextRecent = Date.now() + 1500 * Math.pow(2, st.misses - 1);
        }
        step = step.then(function () { try { return __wdStep(L.loadRecentMsgs({ chat: chat }), 2500); } catch (e) {} });
    }
    if (need) step = step.then(function () { try { return __wdStep(L.loadEarlierMsgs({ chat: chat }), 8000); } catch (e) {} });
    step.then(function () { st.busy = false; st.askedAt = Date.now(); }, function () { st.busy = false; });
}
`

/** @param {{ IMAGE_HELPER: string }} helpers */
function whatsappData({ IMAGE_HELPER }) {
    /** The conversation of one chat by its id: page script → { title, subtitle, canWrite, messages, atEnd, atStart } */
    function HISTORY(chatId) {
        return `(function () {${IMAGE_HELPER}${WA_STORE}${WA_DATA_HELPER}${WA_READ_STATE}
    var id = ${JSON.stringify(String(chatId || ''))};
    var C = __waStore();
    if (!C || !C.Chat) return null;
    var chat = C.Chat.get(id);
    if (!chat) return { error: 'nochat' };
    var st = __wdChat(id);
    if (chat.msgs) __wdFill(chat, st);
    var ls = (chat.msgs && chat.msgs.msgLoadState) || {};
    var all = chat.msgs ? chat.msgs.getModelsArray() : [];
    var group = __waGroup(chat);
    function clock(t) { var d = new Date(t * 1000); return ('0' + d.getHours()).slice(-2) + ':' + ('0' + d.getMinutes()).slice(-2); }
    function size(n) { if (!(n > 0)) return ''; if (n < 1024) return n + ' Б'; if (n < 1048576) return Math.round(n / 1024) + ' КБ'; return (n / 1048576).toFixed(1).replace('.', ',') + ' МБ'; }
    function dur(s) { s = Math.round(s || 0); return s ? Math.floor(s / 60) + ':' + ('0' + (s % 60)).slice(-2) : ''; }
    function phoneOf(vcard) { var m = /TEL[^:]*:([^\\n\\r]+)/i.exec(String(vcard || '')); return m ? m[1].trim() : ''; }
    var KIND = { chat: 'text', image: 'photo', video: 'video', ptv: 'video', ptt: 'voice', audio: 'voice', document: 'file', sticker: 'sticker', vcard: 'contact', multi_vcard: 'contact' };
    // an album message has no file of its own: its pictures are its children, each shown on its own (timeline groups them)
    var list = all.filter(function (m) { return m && m.type !== 'album'; });
    list = list.slice(Math.max(0, list.length - st.limit));
    var out = [];
    // what was left out and why (counts only): a reader that shows nothing says where its messages went
    var dropped = { noId: 0, event: 0, empty: 0 };
    // one message WhatsApp writes in a way we do not know never keeps the whole chat from showing: it is left out
    // (one voice message did that in 3.17.0: «Чат пока не открылся», Oleg)
    for (var i = 0; i < list.length; i++) { try {
        // a message is known by WhatsApp's whole key where the model gives it, else by its own short id (both are what
        // __waMsg finds it by for answers, reactions and files)
        var m = list[i], mk = m.id || {}, type = m.type;
        var id2 = String(mk._serialized || mk.id || '');
        if (!id2) { dropped.noId++; continue; }
        var at = m.t ? m.t * 1000 : 0;
        if (type === 'e2e_notification' || type === 'gp2' || type === 'call_log' || type === 'notification_template' && !m.body || type === 'protocol' || type === 'ciphertext' && !m.body) {
            if (type === 'call_log') out.push({ id: id2, kind: 'service', note: true, text: m.id.fromMe ? 'Исходящий звонок' : 'Входящий звонок', at: at });
            else if (type === 'gp2' && m.subtype) out.push({ id: id2, kind: 'service', note: true, text: __waEvent(m), at: at });
            dropped.event++;
            continue;
        }
        var kind = KIND[type] || 'text';
        var text = String(type === 'chat' ? (m.body || '') : (m.caption || ''));
        if (type === 'revoked') { kind = 'text'; text = 'Сообщение удалено'; }
        if (type === 'location' || type === 'liveLocation') { kind = 'text'; text = '📍 Геопозиция' + (m.loc ? ': ' + m.loc : ''); }
        if (type === 'poll_creation') { kind = 'text'; text = '📊 ' + String(m.pollName || 'Опрос'); }
        if (!KIND[type] && kind === 'text' && !text) text = __waLine(m);
        if (kind === 'text' && !text) { dropped.empty++; continue; }
        // pictures: the file WhatsApp already holds (its address), else the real one asked from its store in the
        // background (shown on a later read), else the little preview it keeps in the message
        var media = '';
        if (kind === 'photo' || kind === 'video' || kind === 'sticker') {
            media = __waPreview(m, id2, kind);
            if (!media && kind !== 'video') {
                var full = window.__ciWaFull || (window.__ciWaFull = {});
                if (full[id2] && full[id2] !== 1) { __ciFetchPicture('wa' + id2, full[id2]); media = __ciImg['wa' + id2] && __ciImg['wa' + id2].data || ''; }
                else if (!full[id2] && (window.__ciWaFullBusy || 0) < 3) {
                    full[id2] = 1;
                    window.__ciWaFullBusy = (window.__ciWaFullBusy || 0) + 1;
                    __waFile(m, 15000).then(function (k) { return function (blob) { window.__ciWaFullBusy--; if (blob && blob.size) window.__ciWaFull[k] = URL.createObjectURL(blob); }; }(id2));
                }
            }
            if (!media && kind !== 'sticker' && /^\\/9j\\//.test(String(m.body || ''))) media = 'data:image/jpeg;base64,' + m.body;
        }
        var fromMe = !!(m.id && m.id.fromMe);
        var quoted = m.quotedMsg;
        out.push({
            id: id2,
            out: fromMe,
            read: m.ack >= 3,
            kind: kind,
            author: !fromMe && group ? (__waName(C, m.author) || m.notifyName || '') : '',
            text: kind === 'contact' ? '' : text,
            // WhatsApp's marks (*bold* _italic_ ~strike~) stay in the text and are drawn by the timeline
            marked: '',
            fmt: 'wa',
            name: kind === 'file' ? m.filename || 'Файл' : (kind === 'contact' ? m.vcardFormattedName || 'Контакт' : ''),
            phone: kind === 'contact' ? phoneOf(m.body) : '',
            size: kind === 'file' ? size(m.size) : '',
            duration: kind === 'voice' || kind === 'video' ? dur(m.duration) : '',
            wave: kind === 'voice' ? __waWave(m.waveform) : [],
            reply: __waQuote(quoted),
            replyId: __waQuoteId(m),
            replyTitle: quoted ? (quoted.id && quoted.id.fromMe ? 'Вы' : __waName(C, quoted.author || quoted.from)) : '',
            forwarded: m.isForwarded ? 'пересланное' : '',
            round: type === 'ptv',
            media: media,
            mediaW: m.width || 0,
            mediaH: m.height || 0,
            picture: kind === 'photo' ? 'wa:' + id2 : '',
            reactions: __waReactions(C, m),
            at: at,
            time: m.t ? clock(m.t) : ''
        });
    } catch (e) { dropped.failed = (dropped.failed || 0) + 1; } }
    var canWrite = true;
    try {
        if (chat.isReadOnly) canWrite = false;
        var gm = chat.groupMetadata;
        if (gm && gm.announce && gm.participants && typeof gm.participants.iAmAdmin === 'function' && !gm.participants.iAmAdmin()) canWrite = false;
        if (chat.id && chat.id.server === 'newsletter') { var nm = chat.newsletterMetadata || {}; canWrite = nm.membershipType === 'owner' || nm.membershipType === 'admin'; }
    } catch (e) {}
    var subtitle = '';
    try {
        if (group) { var gm2 = chat.groupMetadata || {}, parts = gm2.participants; var n = Number(gm2.size) || (parts && (parts.length != null ? parts.length : (parts.getModelsArray ? parts.getModelsArray().length : 0))) || 0; if (n) subtitle = n + ' участн.'; }
        else if (chat.presence && chat.presence.isOnline) subtitle = 'в сети';
    } catch (e) {}
    var unread = __waUnread(chat);
    return {
        title: __waTitle(C, chat),
        subtitle: subtitle,
        canWrite: canWrite,
        messages: out,
        unreadCount: unread,
        readTarget: unread ? __waTarget(chat) : null,
        dropped: dropped,
        held: all.length,
        atEnd: !unread || __waHasLatest(chat, list),
        // messages or pictures on their way: Centrio reads again soon
        picturesLoading: st.busy || (window.__ciWaFullBusy || 0) > 0 || (function () { var all = window.__centrioInboxImages || {}; for (var k in all) if (all[k] && all[k].busy) return true; return false; })(),
        atStart: !!ls.noEarlierMsgs && list.length >= all.filter(function (m) { return m && m.type !== 'album'; }).length
    };
    function __waEvent(m) {
        var s = String(m.subtype || '');
        var who = __waName(C, m.author) || 'Кто-то';
        if (s === 'add' || s === 'invite') return who + ' добавил(а) участника';
        if (s === 'remove') return who + ' удалил(а) участника';
        if (s === 'leave') return who + ' вышел(а) из группы';
        if (s === 'create') return who + ' создал(а) группу';
        if (s === 'subject') return who + ' изменил(а) название группы';
        if (s === 'picture') return who + ' изменил(а) фото группы';
        if (s === 'description') return who + ' изменил(а) описание группы';
        return '';
    }
})()`
    }

    /** Earlier messages: the window grows and WhatsApp is asked for more on the next read. */
    function OLDER(chatId) {
        return `(function () {
    var st = window.__ciWaData && window.__ciWaData[${JSON.stringify(String(chatId || ''))}];
    if (!st || st.limit >= ${MOST}) return false;
    st.limit = Math.min(${MOST}, st.limit + ${STEP});
    st.askedAt = 0;
    return true;
})()`
    }

    /**
     * A text sent with WhatsApp's own sending to the chat by its id — nothing is typed into the tab. A reply goes as
     * WhatsApp's quote. 'missing' when WhatsApp's sending is not there (an update renamed it): our window then types it.
     */
    function SEND(chatId, text, { replyTo = '' } = {}) {
        return `(function () {${WA_STORE}
    var C = __waStore(), chat = C && C.Chat && C.Chat.get(${JSON.stringify(String(chatId || ''))});
    var S = null;
    try { S = window.require('WAWebSendTextMsgChatAction'); } catch (e) {}
    if (!S || typeof S.sendTextMsgToChat !== 'function') return 'missing';
    if (!chat) return false;
    var opts = {};
    var rid = ${JSON.stringify(String(replyTo || ''))};
    if (rid) {
        var all = chat.msgs ? chat.msgs.getModelsArray() : [], q = null;
        for (var i = all.length - 1; i >= 0; i--) { var k = all[i].id || {}; if (k._serialized === rid || k.id === rid) { q = all[i]; break; } }
        if (!q) return false;
        opts.quotedMsg = q;
    }
    try {
        return Promise.resolve(S.sendTextMsgToChat(chat, ${JSON.stringify(String(text || ''))}, opts)).then(function () { return true; }, function () { return false; });
    } catch (e) { return false; }
})()`
    }

    /** The chat read (WhatsApp's own «seen»), only when something in it is unread. */
    function READ(chatId, _thread, target = null) {
        return `(function () {${WA_STORE}${WA_SEEN}
    var C = __waStore(), chat = C && C.Chat && C.Chat.get(${JSON.stringify(String(chatId || ''))});
    return __waSeen(chat, ${JSON.stringify(target)});
})()`
    }

    /** Photos and videos (or any files as documents) prepared and sent by WhatsApp itself to the chat by its id. */
    function SEND_FILES(chatId, files, caption, asFile) {
        return `(function () {${WA_STORE}
    var C = __waStore(), chat = C && C.Chat && C.Chat.get(${JSON.stringify(String(chatId || ''))});
    var files = ${JSON.stringify(files)}, caption = ${JSON.stringify(String(caption || ''))}, asDoc = ${asFile ? 'true' : 'false'};
    if (!chat || !files.length) return 'failed';
    var OD, prepRaw;
    try { OD = window.require('WAWebMediaOpaqueData'); prepRaw = window.require('WAWebPrepRawMedia').prepRawMedia; } catch (e) { return 'missing'; }
    function one(f, i) {
        var bin = atob(f.data), bytes = new Uint8Array(bin.length);
        for (var k = 0; k < bin.length; k++) bytes[k] = bin.charCodeAt(k);
        var file = new File([bytes], f.name, { type: f.mime });
        var media = !asDoc && /^(image|video)\\//.test(f.mime);
        return Promise.resolve(OD.createFromData(file, f.mime)).then(function (opaque) {
            var prep = prepRaw(opaque, media ? {} : { asDocument: true });
            return Promise.resolve(prep.waitForPrep()).then(function () {
                handedOff = true;
                return prep.sendToChat({ chat: chat, options: i === 0 && caption ? { caption: caption } : {} });
            });
        });
    }
    var chain = Promise.resolve(), handedOff = false;
    files.forEach(function (f, i) { chain = chain.then(function () { return one(f, i); }); });
    // After handoff even the first rejected promise can mean a lost acknowledgement.
    return chain.then(function () { return true; }, function () { return handedOff ? 'unsure' : 'failed'; });
})()`
    }

    // which chat the tab has open (to bring it there for what still goes through its field)
    const TAB_CHAT = `(function () { try { if (!window.__ciWaReady && !document.querySelector('#pane-side, #main')) return ''; var C = window.require('WAWebCollections'); var a = C && C.Chat.getActive ? C.Chat.getActive() : null; return a && a.id ? String(a.id._serialized || '') : ''; } catch (e) { return ''; } })()`

    return { HISTORY, OLDER, SEND, READ, SEND_FILES, TAB_CHAT, PICTURE_PREFIX: 'wa:' }
}

module.exports = { whatsappData }
