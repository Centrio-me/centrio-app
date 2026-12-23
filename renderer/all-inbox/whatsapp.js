'use strict'
// «Все мессенджеры»: WhatsApp Web (and WhatsApp Business, the same site). Its own chat store (window.require of the page,
// WAWebCollections) has every chat with exact times, ticks, mute, pins and mentions — the page draws only ~30 of them.
// A chat is opened with WhatsApp's own command; the open conversation is read from the page, and each message's type,
// time, author and ticks come from the store by the message's id. Page scripts are plain ES5 strings.

// every chat is listed, so search finds any (3.8.3, as Telegram); only the freshest get avatars asked for
const { pageFunctions } = require('./page-functions')
const { whatsappPeer } = require('../../shared/notice-peer')
const WA_CHATS = 150
const WA_ALL_CHATS = 1500
const WA_MESSAGES = 120
// earlier messages: each scroll to the top shows this many more, up to the most (as Telegram and MAX, chat-adapters.js)
const WA_OLDER_STEP = 80
const WA_MOST_MESSAGES = 1000
// a chat holding fewer messages than this is asked for earlier ones as soon as it is open
const WA_FILL = 40
// how many of the open chat's messages are read: it grows with each scroll to the top and starts again in another chat
// (only the last 120 were ever read, so a longer history never came, Oleg 2026-12-07: «не грузят старые сообщения»)
const WA_LIMIT_HELPER = `
function __waLimit(chat) {
    var at = chat && chat.id ? chat.id._serialized : '';
    var lim = window.__ciWaLimit;
    if (!lim || lim.at !== at) lim = window.__ciWaLimit = { at: at, n: ${WA_MESSAGES} };
    return lim;
}
// WhatsApp's own loading of earlier messages (the argument is { chat }: given the chat itself it throws). Asked for at most every
// 1.5 s per chat, and never while it loads or once it says there are none.
function __waEarlier(chat) {
    var st = chat && chat.msgs && chat.msgs.msgLoadState;
    if (!st || st.noEarlierMsgs || st.isLoadingEarlierMsgs) return !!st;
    var key = chat.id ? chat.id._serialized : '', asked = window.__ciWaEarlier || (window.__ciWaEarlier = {});
    if (asked[key] && Date.now() - asked[key] < 1500) return true;
    try {
        var L = window.require('WAWebChatLoadMessages');
        if (!L || typeof L.loadEarlierMsgs !== 'function') return false;
        asked[key] = Date.now();
        Promise.resolve(L.loadEarlierMsgs({ chat: chat })).catch(function () {});
        return true;
    } catch (e) { return false; }
}
`
const WA_AVATARS_AT_ONCE = 6

// a voice message's wave as WhatsApp keeps it (a level per step, its own scale) → levels 0..31 for our player; it ran in
// the page, so it is plain ES5 and takes nothing from outside (3.15.1, Oleg: «у голосовых ровная полоса»)
function __waWave(levels) {
    var a
    try { a = levels && typeof levels.length === 'number' ? Array.prototype.slice.call(levels, 0, 200) : [] } catch (e) { a = [] }
    var top = 0
    for (var i = 0; i < a.length; i++) { var v = Number(a[i]); a[i] = v > 0 && isFinite(v) ? v : 0; if (a[i] > top) top = a[i] }
    if (!top) return []
    return a.map(function (x) { return Math.round((x / top) * 31) })
}

// The list can lag behind sendSeen in a chat that isn't open in WhatsApp's own tab.
// Only suppress a confirmed snapshot or its provably read prefix. Never change WhatsApp's models.
const WA_READ_STATE = `
var __waReads = window.__ciWaReads || (window.__ciWaReads = new WeakMap());
var __waThrough = window.__ciWaThrough || (window.__ciWaThrough = new WeakMap());
// WhatsApp can restore a stale badge on a fresh page. Persist only bounded, opaque
// equality keys in this guest partition, never message text, names or raw JIDs.
function __waStamp(value) {
    var a = 2166136261, b = 5381;
    for (var i = 0; i < value.length; i++) {
        var c = value.charCodeAt(i);
        a = Math.imul(a ^ c, 16777619);
        b = Math.imul(b, 33) ^ c;
    }
    return (a >>> 0).toString(36) + '-' + (b >>> 0).toString(36);
}
var __waBook;
function __waReceipts() {
    if (__waBook !== undefined) return __waBook;
    __waBook = null;
    try {
        var prefs = window.require('WAWebUserPrefsMeUser');
        var me = (prefs.getMaybeMePnUser && prefs.getMaybeMePnUser()) || (prefs.getMaybeMeLidUser && prefs.getMaybeMeLidUser());
        if (!me || !me._serialized || !window.localStorage) return null;
        var key = 'centrio.seen.1.' + __waStamp(me._serialized);
        var book = window.__ciWaReceipts;
        if (!book || book.key !== key) {
            var raw = window.localStorage.getItem(key), entries;
            try { entries = new Map(JSON.parse(raw || '[]').slice(-256)); } catch (e) { entries = new Map(); }
            book = window.__ciWaReceipts = { key: key, entries: entries };
        }
        __waBook = book;
    } catch (e) {}
    return __waBook;
}
function __waMessageStamp(m) {
    var key = m && m.id && (m.id._serialized || m.id.id);
    return key ? __waStamp(String(key)) : '';
}
// A chat-list update can precede the corresponding message in the local store.
function __waHasLatest(chat, list) {
    var key = chat.lastReceivedKey;
    if (!key || (!key.id && !key._serialized)) return true;
    for (var i = list.length - 1; i >= Math.max(0, list.length - 256); i--) {
        var id = list[i] && list[i].id;
        if (id && !id.fromMe && ((key.id && id.id === key.id) || (key._serialized && id._serialized === key._serialized))) return true;
    }
    return false;
}
// A stale raw badge may go from 12 to 13 after 12 were seen. Never subtract
// a guessed count: require the actual read message in a contiguous loaded tail.
function __waAfterRead(chat, last, count) {
    var boundary = __waThrough.get(chat);
    if (count < 2 || !boundary || boundary.until <= Date.now() || !chat.msgs || !chat.msgs.getModelsArray) return count;
    var list;
    try { list = chat.msgs.getModelsArray(); } catch (e) { return count; }
    if (!list || !list.length || !__waHasLatest(chat, list) || __waMessageStamp(list[list.length - 1]) !== __waMessageStamp(last)) return count;
    var incoming = 0;
    for (var i = list.length - 1; i >= Math.max(0, list.length - 256); i--) {
        var m = list[i], stamp = __waMessageStamp(m);
        if (!stamp) return count;
        if (stamp === boundary.stamp) return incoming || count;
        if (!m.id.fromMe && ++incoming >= count) return count;
    }
    return count;
}
function __waRemember(chat, last, target) {
    if (!chat.id || !chat.id._serialized) return false;
    var until = Date.now() + 7 * 86400000;
    var known = __waMessageStamp(last);
    if (target || chat.unreadCount === 0) {
        var boundary = __waThrough.get(chat);
        if (known && (!boundary || boundary.stamp !== known || target)) __waThrough.set(chat, { stamp: known, until: until });
    } else if (chat.unreadCount === -1) __waThrough.delete(chat);
    var book = __waReceipts();
    if (!book || (!target && !book.entries.size)) return false;
    var id = __waStamp(chat.id._serialized), entries = book.entries, old = entries.get(id);
    if (!old && !target) return false;
    if (chat.unreadCount > 0 && !known) return false;
    var stamp = known && chat.unreadCount > 0 ? __waStamp(target || __waTarget(chat, last)) : '';
    if (!target && stamp && old && Date.now() < old[1]) {
        if (old[2]) __waThrough.set(chat, { stamp: old[2], until: old[1] });
        if (old[0] === stamp) return true;
        // Keep the boundary across restarts without suppressing a later manual unread mark.
        if (old[2] && !old[0]) return false;
    }
    if (!old && !stamp) return false;
    entries.delete(id);
    if (target && stamp) {
        entries.set(id, [stamp, until, known]);
        if (entries.size > 256) entries.delete(entries.keys().next().value);
    } else if (stamp && old && old[2] && Date.now() < old[1]) {
        entries.set(id, ['', old[1], old[2]]);
    }
    // A single poll can retire many receipts. Write the final snapshot once.
    if (!book.pending) {
        book.pending = true;
        Promise.resolve().then(function () {
            book.pending = false;
            try { window.localStorage.setItem(book.key, JSON.stringify(Array.from(entries))); } catch (e) {}
        });
    }
    return false;
}
function __waTarget(chat, last) {
    if (last === undefined) last = chat.msgs && chat.msgs.last && chat.msgs.last();
    var id = last && last.id || {}, received = chat.lastReceivedKey || {};
    // Chat metadata (including the timestamp) can change without a new message.
    // Keep the received key as a second guard when the history trails the list.
    var lastId = id._serialized || id.id || '';
    return JSON.stringify([lastId, received._serialized || received.id || '', lastId ? 0 : chat.t, chat.unreadCount]);
}
function __waUnread(chat, last) {
    if (last === undefined) last = chat.msgs && chat.msgs.last && chat.msgs.last();
    var count = chat.unreadCount === -1 ? 1 : Math.max(0, Number(chat.unreadCount) || 0);
    var saved = __waReads.get(chat);
    if (saved && count && saved.target === __waTarget(chat, last)) return saved.done ? 0 : __waAfterRead(chat, last, count);
    if (saved) __waReads.delete(chat);
    if (__waRemember(chat, last)) return 0;
    return __waAfterRead(chat, last, count);
}
`

const WA_SEEN = `${WA_READ_STATE}
function __waSeen(chat, target) {
    if (!chat || !__waUnread(chat)) return false;
    var key = __waTarget(chat), pending = __waReads.get(chat);
    if ((target != null && target !== key) || (pending && Date.now() - pending.at < 10000)) return false;
    var U;
    try { U = window.require('WAWebUpdateUnreadChatAction'); } catch (e) { return false; }
    if (!U || typeof U.sendSeen !== 'function') return false;
    var receipt = { target: key, at: Date.now() };
    __waReads.set(chat, receipt);
    function finish(ok) {
        if (__waReads.get(chat) === receipt) {
            if (ok && __waTarget(chat) === key) {
                receipt.done = true;
                __waRemember(chat, chat.msgs && chat.msgs.last && chat.msgs.last(), key);
            }
            else __waReads.delete(chat);
        }
        return ok;
    }
    // Older builds take the model directly and may throw synchronously on the object argument.
    return Promise.resolve().then(function () {
        return U.sendSeen({ chat: chat, threadId: undefined });
    }).catch(function () {
        if (__waTarget(chat) !== key) return false;
        return U.sendSeen(chat, false);
    }).then(function (result) { return finish(result !== false && !(result && result.error)); }, function () { return finish(false); });
}
`

// the part shared by the list and the conversation: the store and how a message reads in one line
const WA_STORE = `
// WhatsApp's modules are asked for only once WhatsApp has drawn its chat list: asked while it was still starting, they were
// set up out of WhatsApp's own order and the page never finished loading while «Все мессенджеры» was open (Oleg, 3.16.1,
// 2026-12-08: «вацап веб не хотел грузиться пока не закрыл окно все мессенджеры»)
// Once seen, the page stays ready (a narrow window may show only the open chat, #main, without the list).
function __waReady() {
    if (window.__ciWaReady) return true;
    return (window.__ciWaReady = !!document.querySelector('#pane-side, #main'));
}
function __waStore() {
    if (!__waReady()) return null;
    try { return typeof window.require === 'function' ? window.require('WAWebCollections') : null; } catch (e) { return null; }
}
// the chat a script works on: the one our window reads by its id (4.0, «данные вместо экрана»), else the tab's open one
function __waChatNow(C) {
    if (!C || !C.Chat) return null;
    if (window.__ciPeerOverride) { try { return C.Chat.get(String(window.__ciPeerOverride)) || null; } catch (e) { return null; } }
    return C.Chat.getActive ? C.Chat.getActive() : null;
}
function __waName(C, wid) {
    if (!wid) return '';
    var c = C.Contact.get(wid);
    return c ? (c.name || c.verifiedName || c.pushname || c.formattedName || '') : '';
}
// a message of the open chat by the id our window has (the row's data-id, or WhatsApp's own short id)
function __waMsg(C, id) {
    var chat = __waChatNow(C);
    if (!chat || !chat.msgs) return null;
    var all = chat.msgs.getModelsArray();
    for (var i = all.length - 1; i >= 0; i--) {
        var m = all[i], k = m.id || {};
        if (k._serialized === id || k.id === id || (k.id && String(id).indexOf(k.id) >= 0)) return m;
    }
    return null;
}
// Store just the resized preview, never a permanent object URL for the full file.
function __waPreview(m, id, kind) {
    var md = m.mediaData, key = 'wa' + id, hit = __ciImg[key];
    if (!md || m.isViewOnce || m.isViewOnceV2) return '';
    var file = md.renderableUrl || md.staticUrl;
    if (hit && hit.data) {
        // The small static image may already be cached when the user opens the original.
        if (!hit.busy && kind === 'photo' && !hit.src.startsWith('local:')) {
            var held = md.mediaBlob;
            if (held && typeof Blob !== 'undefined') {
                var blob = held instanceof Blob ? held : held._blob;
                if (blob instanceof Blob && blob.size) __ciFetchPicture(key, 'local:held', blob);
            }
            if (__ciImg[key] === hit && md.renderableUrl && hit.src === md.staticUrl && file !== hit.src && /^(blob:|https:)/.test(file)) {
                __ciFetchPicture(key, file);
            }
            if (__ciImg[key] !== hit) __ciImg[key].data = hit.data;
        }
        return hit.data;
    }
    if (hit && hit.busy) return '';
    if (file && /^(blob:|https:)/.test(file) && (!hit || hit.src !== file || hit.tries < 3)) {
        __ciFetchPicture(key, file);
        return '';
    }
    if (kind === 'video' || (window.__ciWaFullBusy || 0) >= 3) return '';
    var pending = window.__ciWaPreviews || (window.__ciWaPreviews = new WeakMap());
    var old = pending.get(m);
    if (old && (old.busy || (old.retry > Date.now() && old.blob === !!md.mediaBlob))) return '';
    var job = { busy: true, blob: !!md.mediaBlob, tries: (old ? old.tries : 0) + 1 };
    pending.set(m, job);
    window.__ciWaFullBusy = (window.__ciWaFullBusy || 0) + 1;
    var timer;
    var timeout = new Promise(function (resolve) { timer = setTimeout(function () { resolve(null); }, 20000); });
    Promise.race([Promise.resolve().then(function () { return __waFile(m, 15000); }), timeout]).then(function (blob) {
        if (blob && blob.size) __ciFetchPicture(key, 'local:' + job.tries, blob);
    }).catch(function () {}).finally(function () {
        clearTimeout(timer);
        window.__ciWaFullBusy--;
        job.busy = false;
        job.retry = Date.now() + Math.min(120000, 2500 * Math.pow(2, job.tries));
    });
    return '';
}
// Ask the phone for expired files (NEED_POKE) before downloading. Resolves to a Blob or null.
function __waFile(m, waitMs) {
    if (!m || !m.mediaData) return Promise.resolve(null);
    var md = m.mediaData;
    var type = String(m.mimetype || '').split(';')[0].trim();
    function asBlob(x) { return x instanceof Blob ? x : (x ? new Blob([x], { type: type }) : null); }
    // the file WhatsApp already holds: its own blob (voice messages have no address, they waited for one in vain and
    // only turned, Oleg 2026-11-13), or the address it draws from
    function held() {
        var ob = md.mediaBlob;
        try {
            if (ob instanceof Blob) return Promise.resolve(ob);
            if (ob && ob._blob instanceof Blob) return Promise.resolve(ob._blob);
            if (ob && typeof ob.forceToBlob === 'function') return Promise.resolve(ob.forceToBlob()).then(asBlob).catch(function () { return null; });
        } catch (e) {}
        var url = md.renderableUrl || md.staticUrl || (ob && typeof ob.url === 'function' ? ob.url() : '');
        if (!url) return null;
        return fetch(url).then(function (r) { return r.ok ? r.blob() : null; }).catch(function () { return null; });
    }
    // downloaded and decrypted the way WhatsApp itself does, straight from its server
    function fetched() {
        try {
            var DM = window.require('WAWebDownloadManager').downloadManager;
            var quiet = new Proxy({}, { get: function () { return function () {}; } });
            return Promise.resolve(DM.downloadAndMaybeDecrypt({ directPath: m.directPath, encFilehash: m.encFilehash, filehash: m.filehash,
                // the file type is given: WhatsApp's newer download manager checks the decrypted file against it and refused
                // every voice message and picture as «application/octet-stream» without it (Oleg, 2026-11-17)
                mediaKey: m.mediaKey, mediaKeyTimestamp: m.mediaKeyTimestamp, type: m.type, mimetype: m.mimetype, signal: new AbortController().signal, downloadQpl: quiet, qpl: quiet }))
                .then(asBlob).catch(function () { return null; });
        } catch (e) { return Promise.resolve(null); }
    }
    return Promise.resolve(held()).then(function (b) {
        if (b && b.size) return b;
        return fetched().then(function (f) {
            if (f && f.size) return f;
            // gone from WhatsApp's server: the phone is asked to send it again — what WhatsApp itself does on a click
            try { if (md.mediaStage === 'NEED_POKE' && typeof m.resumeRemoteUpload === 'function') Promise.resolve(m.resumeRemoteUpload()).catch(function () {}); } catch (e) {}
            try { if (typeof m.downloadMedia === 'function') Promise.resolve(m.downloadMedia({ downloadEvenIfExpensive: true, rmrReason: 1, isUserInitiated: true })).catch(function () {}); } catch (e) {}
            var until = Date.now() + (waitMs || 20000);
            return new Promise(function (resolve) {
                (function wait() {
                    var h = md.mediaStage === 'RESOLVED' ? held() : null;
                    if (h) { Promise.resolve(h).then(function (x) { if (x && x.size) resolve(x); else if (Date.now() > until) resolve(null); else setTimeout(wait, 600); }); return; }
                    if (Date.now() > until) { resolve(null); return; }
                    setTimeout(wait, 400);
                })();
            });
        });
    });
}
${pageFunctions({ __waWave })}// the reactions of a message from WhatsApp's own store: emoji, how many, yours (3.8.3)
function __waReactions(C, m) {
    try {
        var agg = C.Reactions && (C.Reactions.get(m.id._serialized) || C.Reactions.get(m.id));
        if (!agg || !agg.reactions) return [];
        return agg.reactions.getModelsArray().map(function (g) {
            var n = g.senders ? (g.senders.length || (g.senders.getModelsArray ? g.senders.getModelsArray().length : 0)) : 0;
            return g.aggregateEmoji ? { e: String(g.aggregateEmoji).slice(0, 8), n: String(n || 1), mine: !!g.hasReactionByMe } : null;
        }).filter(Boolean).slice(0, 8);
    } catch (e) { return []; }
}
// A chat with someone not in the contacts can have no name of its own yet (often one known only by a hidden id): it was left
// out of the list, so «Все мессенджеры» missed chats WhatsApp shows (3.16.1). The name they gave themselves, then the
// number, as WhatsApp does.
function __waTitle(C, chat) {
    var c = chat.contact;
    var named = (c && (c.name || c.verifiedName)) || chat.formattedTitle || chat.name || (c && (c.pushname || c.formattedName)) || '';
    if (named) return named;
    var id = chat.id || {};
    return id.server === 'c.us' && /^[0-9]{5,}$/.test(String(id.user || '')) ? '+' + id.user : '';
}
function __waGroup(chat) { return !!(chat && (chat.isGroup || (chat.id && chat.id.server === 'g.us'))); }
function __waLine(m) {
    if (!m) return '';
    var t = m.type, body = String(m.caption || m.body || '');
    if (t === 'chat') return body;
    if (t === 'image') return body && m.caption ? '🖼 ' + m.caption : 'Фото';
    if (t === 'video') return m.caption ? '🎬 ' + m.caption : 'Видео';
    if (t === 'ptt') return 'Голосовое сообщение';
    if (t === 'audio') return 'Аудио';
    if (t === 'document') return '📄 ' + (m.filename || 'Файл');
    if (t === 'sticker') return 'Стикер';
    if (t === 'vcard' || t === 'multi_vcard') return '👤 ' + (m.vcardFormattedName || 'Контакт');
    if (t === 'location' || t === 'liveLocation') return '📍 Геопозиция';
    if (t === 'revoked') return 'Сообщение удалено';
    if (t === 'poll_creation') return '📊 Опрос';
    if (t === 'call_log') return 'Звонок';
    return m.caption || (t === 'interactive' || t === 'notification_template' || t === 'template' ? body.split('\\n')[0] : '');
}
// A quoted attachment can have a base64 thumbnail in body, even when its type is missing.
function __waQuoteId(m) {
    if (!m || !m.quotedMsg) return '';
    var id = m.quotedMsg.id;
    var key = m.quotedStanzaID || m.quotedStanzaId || (id && (id._serialized || id.id)) || (typeof id === 'string' ? id : '');
    return typeof key === 'string' && /^[a-zA-Z0-9_@.:-]{1,160}$/.test(key) ? key : '';
}
function __waQuote(m) {
    if (!m) return '';
    var caption = String(m.caption || '');
    if (caption.trim()) return caption.slice(0, 140);
    if (m.type === 'image') return 'Фото';
    if (m.type === 'video' || m.type === 'ptv') return 'Видео';
    if (!m.type || m.type === 'unknown') {
        var body = String(m.body || '');
        if (String(m.mimetype || '').startsWith('image/') || body.startsWith('/9j/') || body.startsWith('iVBORw0KGgo') || body.startsWith('data:image/')) return 'Фото';
        return body.slice(0, 140);
    }
    return String(__waLine(m) || 'Сообщение').slice(0, 140);
}
`

/** @param {{ AVATAR_HELPER: string }} helpers */
function whatsappList({ AVATAR_HELPER }) {
    const list = (peers) => `(function () {${AVATAR_HELPER}${WA_STORE}${WA_READ_STATE}
            // pictures of the rows on screen, by their title (the store rarely has the small avatars loaded)
            var seen = window.__ciWaAv || (window.__ciWaAv = {});
            var rows = document.querySelectorAll('#pane-side [role=listitem], #pane-side [role=row]');
            for (var i = 0; i < rows.length; i++) {
                var t = rows[i].querySelector('span[title]');
                var img = rows[i].querySelector('img');
                if (t && img) { var a = __ciAvatar('wa' + t.getAttribute('title'), img); if (a) seen[t.getAttribute('title')] = a; }
            }
            var C = __waStore();
            if (!C || !C.Chat) return [];
            var now = Date.now(), me = '';
            var loading = window.__ciWaAvLoading || (window.__ciWaAvLoading = {});
            // the chat with oneself is there even before anything was written in it (WhatsApp keeps no time for it)
            var meLid = '', mePn = '';
            try { var mu = window.require('WAWebUserPrefsMeUser'); var l = mu.getMaybeMeLidUser && mu.getMaybeMeLidUser(); var p = mu.getMaybeMePnUser && mu.getMaybeMePnUser(); meLid = l ? l._serialized : ''; mePn = p ? p._serialized : ''; } catch (e) {}
            var isMe = function (c) { var id = c.id && c.id._serialized || ''; return !!id && (id === meLid || id === mePn); };
            var chats = C.Chat.getModelsArray().filter(function (c) {
                var id = c.id && c.id._serialized || '';
                return (c.t || isMe(c)) && id !== 'status@broadcast' && id.indexOf('@broadcast') < 0;
            }).sort(function (a, b) { return (b.t || 0) - (a.t || 0); }).slice(0, ${WA_ALL_CHATS});
            // A disappearing chat can lose its timestamp and drop out of the list.
            // Only a notification may add its exact, still-existing model to this snapshot.
            var requested = new Map();
            ${JSON.stringify(peers)}.forEach(function (peer) {
                var match;
                try { match = C.Chat.get(peer); } catch (e) {}
                if (!match && /@(lid|c[.]us)$/.test(peer)) {
                    // An expired chat has no timestamp and Chat.get may only index its LID.
                    // Only accept one explicit, opposite-address contact mapping.
                    var candidates = C.Chat.getModelsArray().filter(function (c) {
                        var id = c.id && c.id._serialized, contact = c.contact;
                        if (!id || !contact) return false;
                        var alt = /@lid$/.test(id) ? contact.phoneNumber : /@c[.]us$/.test(id) ? contact.lid : null;
                        var addr = typeof alt === 'string' ? alt : alt && alt._serialized;
                        return !!addr && addr.replace(/@s[.]whatsapp[.]net$/, '@c.us') === peer;
                    });
                    if (candidates.length === 1) match = candidates[0];
                }
                if (!match || !match.id || !match.id._serialized) return;
                requested.set(match.id._serialized, peer);
                if (!chats.some(function (c) { return c.id && c.id._serialized === match.id._serialized; })) chats.push(match);
            });
            var out = [];
            chats.forEach(function (c, place) {
                var title = __waTitle(C, c);
                if (!title && requested.has(c.id._serialized)) title = 'WhatsApp';
                if (!title) return;
                var last = c.msgs && c.msgs.last ? c.msgs.last() : null;
                var line = __waLine(last);
                if (line && last && last.id && last.id.fromMe && __waGroup(c)) line = 'Вы: ' + line;
                else if (line && last && __waGroup(c) && last.author) { var who = __waName(C, last.author); if (who) line = who.split(' ')[0] + ': ' + line; }
                // the small avatar: from the store when it has one (asked a few at a time), else the one on the page
                var pic = C.ProfilePicThumb && C.ProfilePicThumb.get(c.id);
                var avatar = (pic && (pic.img || pic.imgFull)) || seen[title] || '';
                if (!avatar && place < ${WA_CHATS} && C.ProfilePicThumb && !loading[c.id._serialized] && Object.keys(loading).length < ${WA_AVATARS_AT_ONCE}) {
                    loading[c.id._serialized] = 1;
                    Promise.resolve(C.ProfilePicThumb.find(c.id)).catch(function () {}).then(function () { setTimeout(function () { delete loading[c.id._serialized]; }, 60000); });
                }
                var ack = last && last.id && last.id.fromMe ? last.ack : -1;
                var server = c.id.server || String(c.id._serialized || '').split('@')[1] || '';
                var unread = __waUnread(c, last);
                // A notification can use the phone number while the chat list uses the private LID (or vice versa).
                var aliases = [], received = c.lastReceivedKey || {};
                var incoming = last && last.id && !last.id.fromMe ? last.id : {};
                if (!__waGroup(c) && (server === 'lid' || server === 'c.us')) {
                    var contact = c.contact || {};
                    var other = server === 'lid' ? contact.phoneNumber : contact.lid;
                    // Private chats can carry the other address on the message key even without a contact.
                    // Never treat group senders or participants as the destination.
                    [other, requested.get(c.id._serialized), received.remote, received.remoteJid, incoming.remote, incoming.remoteJid].forEach(function (value) {
                        var alt = typeof value === 'string' ? value : value && (value._serialized || (value.user + '@' + value.server));
                        if (typeof alt !== 'string') return;
                        if (value === other && /^[0-9]{5,20}$/.test(alt)) alt += server === 'lid' ? '@c.us' : '@lid';
                        alt = alt.replace(/@s[.]whatsapp[.]net$/, '@c.us');
                        if ((server === 'lid' ? /^[0-9]{1,20}@c[.]us$/ : /^[0-9]{1,20}@lid$/).test(alt) && aliases.indexOf(alt) < 0) aliases.push(alt);
                    });
                    if (aliases.length > 1) aliases = [];
                }
                out.push({
                    key: c.id._serialized,
                    aliases: aliases,
                    receivedId: received.id || incoming.id || '',
                    title: title,
                    preview: line,
                    at: (c.t || 0) * 1000,
                    unread: unread,
                    muted: !!(c.muteExpiration && (c.muteExpiration === -1 || c.muteExpiration * 1000 > now)),
                    pinned: !!c.pin,
                    mentions: unread ? c.unreadMentionCount || 0 : 0,
                    kind: __waGroup(c) ? 'group' : (server === 'newsletter' ? 'channel' : 'user'),
                    outState: ack >= 3 ? 'read' : (ack >= 1 ? 'sent' : ''),
                    avatar: typeof avatar === 'string' && /^(https:|data:image)/.test(avatar) ? avatar : ''
                });
            });
            return out;
        })()`
    const LIST = list([])
    return {
        id: 'whatsapp',
        match: (url) => /^https:\/\/web\.whatsapp\.com\//.test(url),
        LIST,
        listScript: ({ notice }) => {
            if (!notice || notice.kind === 'count') return LIST
            const peers = [...new Set([notice.peer, notice.messageId].map(whatsappPeer).filter(Boolean))]
            return peers.length ? list(peers) : LIST
        },
        // WhatsApp opens a chat by its id with its own command: nothing is clicked, it cannot land on another chat
        open: (key) => `(function () {${WA_STORE}
            var C = __waStore();
            if (!C) return false;
            try {
                var chat = C.Chat.get(${JSON.stringify(String(key))});
                if (!chat) return false;
                window.require('WAWebCmd').Cmd.openChatBottom({ chat: chat });
                return true;
            } catch (e) { return false; }
        })()`,
        locate: (key) => `(function () {${AVATAR_HELPER}
            var key = ${JSON.stringify(String(key))};
            return __ciCentre(function () {
                var rows = document.querySelectorAll('#pane-side [role=listitem], #pane-side [role=row]');
                for (var i = 0; i < rows.length; i++) { var t = rows[i].querySelector('span[title]'); if (t && t.getAttribute('title') === key) return rows[i]; }
                return null;
            });
        })()`
    }
}

/** @param {{ AVATAR_HELPER: string, IMAGE_HELPER: string }} helpers */
function whatsappChat({ AVATAR_HELPER, IMAGE_HELPER }) {
    return {
        CHAT: `(function () {${AVATAR_HELPER}${IMAGE_HELPER}${WA_STORE}${WA_LIMIT_HELPER}
            var main = document.querySelector('#main');
            if (!main) return { title: '', subtitle: '', messages: [], none: true };
            var C = __waStore();
            var active = __waChatNow(C);
            // a chat opened from here often comes with only its last message or two: WhatsApp loads earlier ones when its own list is
            // scrolled, which nobody does in a tab behind our window (Oleg, 2026-12-07: «открываются, но не грузят старые сообщения»)
            if (active && active.msgs && active.msgs.length < ${WA_FILL}) __waEarlier(active);
            var byId = {};
            if (active && active.msgs) active.msgs.getModelsArray().forEach(function (m) { if (m.id) byId[m.id.id] = m; });
            var head = main.querySelector('header');
            var lines = head ? String(head.innerText || '').split('\\n').map(function (s) { return s.trim(); }).filter(Boolean) : [];
            var title = active ? __waTitle(C, active) : (lines[0] || '');
            // «в сети», «был(а) …», «печатает…», the members — not WhatsApp's own hint to click the header
            var subtitle = lines.slice(1).filter(function (s) { return !/нажмите|click here|добавить в список/i.test(s); })[0] || '';
            function clock(t) { var d = new Date(t * 1000); return ('0' + d.getHours()).slice(-2) + ':' + ('0' + d.getMinutes()).slice(-2); }
            function size(n) { if (!(n > 0)) return ''; if (n < 1024) return n + ' Б'; if (n < 1048576) return Math.round(n / 1024) + ' КБ'; return (n / 1048576).toFixed(1).replace('.', ',') + ' МБ'; }
            function dur(s) { s = Math.round(s || 0); return s ? Math.floor(s / 60) + ':' + ('0' + (s % 60)).slice(-2) : ''; }
            function phoneOf(vcard) { var m = /TEL[^:]*:([^\\n\\r]+)/i.exec(String(vcard || '')); return m ? m[1].trim() : ''; }
            var KIND = { chat: 'text', image: 'photo', video: 'video', ptv: 'video', ptt: 'voice', audio: 'voice', document: 'file', sticker: 'sticker', vcard: 'contact', multi_vcard: 'contact' };
            var rows = main.querySelectorAll('[role=row]');
            var out = [];
            // pictures sent together are one «album» message in WhatsApp's store, with no file of its own: the pictures are its
            // children, and each is taken on its own (Oleg, 2026-11-17: «картинки в вацапе не работают»)
            var entries = [];
            for (var r0 = Math.max(0, rows.length - __waLimit(active).n); r0 < rows.length; r0++) {
                var rw = rows[r0], rid = rw.querySelector('[data-id]'), aid = rid && rid.getAttribute('data-id'), am = aid && byId[aid];
                if (am && am.type === 'album' && active && active.msgs) {
                    var kids = active.msgs.getModelsArray().filter(function (k) { return k.type !== 'album' && k.parentMsgKey && k.parentMsgKey.id === aid; });
                    if (kids.length) { kids.forEach(function (k) { entries.push({ row: rw, idEl: rid, id: k.id.id, m: k, kid: true }); }); continue; }
                }
                entries.push({ row: rw, idEl: rid });
            }
            for (var i = 0; i < entries.length; i++) {
                var row = entries[i].row;
                var idEl = entries[i].idEl;
                if (!idEl) {
                    // a day or an event of the chat
                    var note = __ciText(row);
                    if (note && note.length < 120) out.push({ id: 's' + i + note, kind: 'service', text: note, note: !/^(сегодня|вчера|\\d{1,2}[.\\/]\\d{1,2}[.\\/]\\d{2,4}|понедельник|вторник|среда|четверг|пятница|суббота|воскресенье|\\d{1,2} [а-я]+)$/i.test(note) });
                    continue;
                }
                var id = entries[i].id || idEl.getAttribute('data-id');
                var m = entries[i].m || byId[id];
                var type = m ? m.type : '';
                if (type === 'e2e_notification' || type === 'gp2' || type === 'notification_template' && !m.body || type === 'call_log') {
                    var ev = type === 'call_log' ? (m.id.fromMe ? 'Исходящий звонок' : 'Входящий звонок') : __ciText(row);
                    if (ev) out.push({ id: id, kind: 'service', text: ev.slice(0, 200), note: true });
                    continue;
                }
                var kind = KIND[type] || (row.querySelector('img[src^="blob:"]') ? 'photo' : 'text');
                var textEl = row.querySelector('span.selectable-text');
                var text = textEl ? __ciText(textEl) : (m && type === 'chat' ? String(m.body || '') : '');
                // the caption of an album belongs to its last picture
                if (entries[i].kid && entries[i + 1] && entries[i + 1].row === row) { textEl = null; text = ''; }
                if (type === 'revoked') { kind = 'text'; text = 'Сообщение удалено'; }
                if (type === 'location' || type === 'liveLocation') { kind = 'text'; text = '📍 Геопозиция' + (m.loc ? ': ' + m.loc : ''); }
                // a photo or video WhatsApp has not downloaded yet (its tab is not on screen, so it waits) shows only a
                // blurred little preview, and a click opened that (owner, 2026-11-12): WhatsApp is asked once to download it,
                // as if the person had scrolled to it — the next read has the real picture (3.8.3)
                if (m && (kind === 'photo' || kind === 'video' || kind === 'sticker') && typeof m.downloadMedia === 'function') {
                    var md = m.mediaData, asked = window.__ciWaAsked || (window.__ciWaAsked = {});
                    if (md && md.mediaStage && md.mediaStage !== 'RESOLVED' && md.mediaStage !== 'FETCHING' && !asked[id]) {
                        asked[id] = 1;
                        // gone from WhatsApp's server: the phone is asked to send it again, as WhatsApp does on a click
                        try { if (md.mediaStage === 'NEED_POKE' && typeof m.resumeRemoteUpload === 'function') Promise.resolve(m.resumeRemoteUpload()).catch(function () {}); } catch (e) {}
                        try { Promise.resolve(m.downloadMedia({ downloadEvenIfExpensive: true, rmrReason: 1, isUserInitiated: true })).catch(function () {}); } catch (e) {}
                    }
                }
                var pic = null, blurred = null;
                if ((kind === 'photo' || kind === 'video' || kind === 'sticker') && !entries[i].kid) {
                    var imgs = row.querySelectorAll('img');
                    for (var k = 0; k < imgs.length; k++) {
                        var im = imgs[k];
                        if (!(im.naturalWidth > 40) || /avatar|emoji/i.test(im.className)) continue;
                        // a photo WhatsApp has not downloaded yet is drawn as its little preview (a data: picture under a blur):
                        // that is not the photo — the real one is taken from the store below, the preview only if nothing else
                        // comes (3.15.1, Oleg: «в вацапе нет превью, картинки размыты»)
                        if (kind === 'photo' && /^data:/.test(String(im.src || ''))) { if (!blurred) blurred = im; continue; }
                        pic = im; break;
                    }
                }
                // no picture on the page (WhatsApp draws older ones only when scrolled to): the downloaded file from its
                // store, or else the little preview it keeps — an old photo it no longer has shows just that (3.8.3)
                var stored = '';
                if (!pic && m && (kind === 'photo' || kind === 'video' || kind === 'sticker')) {
                    stored = __waPreview(m, id, kind);
                    if (!stored && blurred) pic = blurred;
                    else if (!stored && kind !== 'sticker' && /^\\/9j\\//.test(String(m.body || ''))) stored = 'data:image/jpeg;base64,' + m.body;
                }
                if (!pic && !stored && blurred) pic = blurred;
                if (kind === 'text' && !text) continue;
                var fromMe = m ? !!m.id.fromMe : !!row.querySelector('[data-icon="tail-out"], [aria-label="Вы:"]');
                var quoted = m && m.quotedMsg;
                out.push({
                    id: id,
                    out: fromMe,
                    read: m ? m.ack >= 3 : !!row.querySelector('[aria-label*="Прочитано"]'),
                    kind: kind,
                    author: !fromMe && __waGroup(active) && m ? __waName(C, m.author) || m.notifyName || '' : '',
                    text: kind === 'contact' ? '' : text,
                    // formatting: drawn as tags on the page, or kept as marks in the stored text (*bold* _italic_ ~strike~,
                    // read in timeline.js) when the page has not drawn the message
                    marked: textEl ? __ciMarked(textEl, '') : '',
                    fmt: textEl ? '' : 'wa',
                    name: kind === 'file' ? (m && m.filename) || 'Файл' : (kind === 'contact' ? (m && m.vcardFormattedName) || 'Контакт' : ''),
                    phone: kind === 'contact' && m ? phoneOf(m.body) : '',
                    size: kind === 'file' && m ? size(m.size) : '',
                    duration: kind === 'voice' && m ? dur(m.duration) : '',
                    // the voice message's own wave, as WhatsApp keeps it (a level per step): it was a flat line (3.15.1, Oleg)
                    wave: kind === 'voice' && m ? __waWave(m.waveform) : [],
                    reply: __waQuote(quoted),
                    replyId: __waQuoteId(m),
                    replyTitle: quoted ? (quoted.id && quoted.id.fromMe ? 'Вы' : __waName(C, quoted.author || quoted.from)) : '',
                    forwarded: m && m.isForwarded ? 'пересланное' : '',
                    // a video note (the round one) is drawn round
                    round: type === 'ptv',
                    // the preview under its own key: the real photo, when it comes, is not taken for it
                    media: pic ? __ciPicture((pic === blurred ? 'wab' : 'wa') + id, pic) : stored,
                    mediaW: m && m.width || (pic ? pic.naturalWidth : 0),
                    mediaH: m && m.height || (pic ? pic.naturalHeight : 0),
                    // the full picture comes from WhatsApp's store on a click (FULL_PICTURE), whether or not the page drew it
                    picture: m && kind === 'photo' ? 'wa:' + id : (pic && kind === 'photo' ? 'wa' + id : ''),
                    reactions: m ? __waReactions(C, m) : [],
                    at: m && m.t ? m.t * 1000 : 0,
                    time: m && m.t ? clock(m.t) : ''
                });
            }
            return {
                title: title,
                subtitle: subtitle.slice(0, 80),
                canWrite: !!__ciVisible(main, 'footer [contenteditable="true"]'),
                messages: out
            };
        })()`,
        // the card of the chat (3.9.1, Oleg: «у чатов нет возможности открыть окошко с информацией о чате (Макс, ВА)»): read from
        // the page's own store, nothing is opened in the tab
        INFO: `(function () {${WA_STORE}
            var C = __waStore();
            var a = __waChatNow(C);
            if (!a) return null;
            var server = a.id && a.id.server, title = __waTitle(C, a);
            if (server === 'g.us' || a.isGroup) {
                var gm = a.groupMetadata || {}, parts = gm.participants;
                var n = Number(gm.size) || (parts && (parts.length != null ? parts.length : (parts.getModelsArray ? parts.getModelsArray().length : 0))) || 0;
                return { kind: 'group', title: String(title || ''), username: '', phone: '', about: String(gm.desc || gm.displayedDesc || ''), members: n };
            }
            if (server === 'newsletter' || a.isNewsletter) {
                var nl = a.newsletterMetadata || {};
                return { kind: 'channel', title: String(title || ''), username: '', phone: '', about: String(nl.description || ''), members: Number(nl.subscribersCount || nl.subscribers_count || 0) || 0 };
            }
            var ct = a.contact || {}, wid = a.id || {};
            var phone = (ct.phoneNumber && ct.phoneNumber.user) || (server === 'c.us' ? wid.user : '') || '';
            return { kind: 'user', title: String(title || ''), username: '', phone: String(phone), about: '', members: 0 };
        })()`,
        COMPOSER: `(function () {
            var el = document.querySelector('#main footer [contenteditable="true"]');
            if (!el) return null;
            var r = el.getBoundingClientRect();
            if (!r.width || !r.height) return null;
            el.focus();
            return { x: r.left + Math.min(40, r.width / 2), y: r.top + r.height / 2 };
        })()`,
        // a file dropped on the conversation opens WhatsApp's own preview with a caption field and its send button
        DROP: `(function () {
            var main = document.querySelector('#main');
            if (!main) return null;
            var r = main.getBoundingClientRect();
            return r.width && r.height ? { x: r.left + r.width / 2, y: r.top + r.height / 2 } : null;
        })()`,
        MEDIA_POPUP: `(function () {
            function visible(el) { var r = el && el.getBoundingClientRect(); return r && r.width && r.height ? r : null; }
            var sends = document.querySelectorAll('[data-icon="send"], [data-icon="wds-ic-send-filled"], [aria-label="Отправить"], [aria-label="Send"]');
            var send = null;
            for (var i = 0; i < sends.length; i++) { if (!sends[i].closest('#main footer') && visible(sends[i])) { send = sends[i]; break; } }
            if (!send) return null;
            var caps = document.querySelectorAll('[contenteditable="true"]');
            var cap = null;
            for (var j = 0; j < caps.length; j++) { if (!caps[j].closest('#main footer') && !caps[j].closest('#side') && visible(caps[j])) { cap = caps[j]; break; } }
            function centre(el) { var r = el.getBoundingClientRect(); return { x: r.left + Math.min(40, r.width / 2), y: r.top + r.height / 2 }; }
            var s = send.getBoundingClientRect();
            return { caption: cap ? centre(cap) : null, send: { x: s.left + s.width / 2, y: s.top + s.height / 2 } };
        })()`,
        // ── reactions, editing, deleting, a file as a document (3.8.3) — through WhatsApp's own actions ──────────
        // the reaction picker of WhatsApp
        REACTIONS: ['👍', '❤️', '😂', '😮', '😢', '🙏'],
        // a voice message or a video, played in our window (it went to the web page)
        MEDIA: (id) => `(function () {${WA_STORE}
            var C = __waStore(), m = __waMsg(C, ${JSON.stringify(String(id))});
            // a file WhatsApp has deleted from its server cannot come from anywhere (checked 2026-11-23: stage ERROR_MISSING, and
            // NEED_POKE ones too after the phone was asked): said at once, not after a turning wheel and a jump to the tab
            if (m && m.mediaData && m.mediaData.mediaStage === 'ERROR_MISSING') return Promise.resolve({ gone: 'missing' });
            return __waFile(m, 30000).then(function (blob) {
                if (!blob && m && m.mediaData && m.mediaData.mediaStage === 'NEED_POKE') return { gone: 'phone' };
                if (!blob || blob.size > ${100 * 1024 * 1024}) return null;
                // «audio/ogg; codecs=opus» — the space in it is not part of a data URL type
                var type = String((m && m.mimetype) || blob.type || '').split(';')[0].trim() || (m && m.type === 'video' ? 'video/mp4' : 'audio/ogg');
                var b = new Blob([blob], { type: type });
                return new Promise(function (resolve) {
                    var r = new FileReader();
                    r.onload = function () { resolve({ data: String(r.result || '') }); };
                    r.onerror = function () { resolve(null); };
                    r.readAsDataURL(b);
                });
            });
        })()`,
        // a document of a message, from the store (asked from the phone if the server no longer has it), with its name (3.8.7)
        FILE: (id) => `(function () {${WA_STORE}
            var C = __waStore(), m = __waMsg(C, ${JSON.stringify(String(id))});
            if (!m || m.type !== 'document') return null;
            return __waFile(m, 60000).then(function (blob) {
                if (!blob || !blob.size || blob.size > ${40 * 1024 * 1024}) return null;
                var type = String(m.mimetype || blob.type || '').split(';')[0].trim() || 'application/octet-stream';
                var b = new Blob([blob], { type: type });
                return new Promise(function (resolve) {
                    var r = new FileReader();
                    r.onload = function () { resolve({ data: String(r.result || ''), mime: type, name: String(m.filename || '') }); };
                    r.onerror = function () { resolve(null); };
                    r.readAsDataURL(b);
                });
            }).catch(function () { return null; });
        })()`,
        // a photo at full size for the viewer, from the store (the page holds only a preview or nothing)
        FULL_PICTURE: (id) => `(function () {${WA_STORE}
            var C = __waStore(), m = __waMsg(C, ${JSON.stringify(String(id))});
            return __waFile(m, 20000).then(function (blob) { return blob ? createImageBitmap(blob) : null; }).then(function (bmp) {
                if (!bmp) return '';
                var k = Math.min(1, 1600 / Math.max(bmp.width, bmp.height));
                var c = document.createElement('canvas'); c.width = Math.round(bmp.width * k); c.height = Math.round(bmp.height * k);
                c.getContext('2d').drawImage(bmp, 0, 0, c.width, c.height);
                return c.toDataURL('image/jpeg', 0.9);
            }).catch(function () { return ''; });
        })()`,
        // the same reaction again takes it off (WhatsApp keeps one reaction per person)
        REACT: (id, emoji) => `(function () {${WA_STORE}
            var C = __waStore(), m = __waMsg(C, ${JSON.stringify(String(id))}), emoji = ${JSON.stringify(String(emoji))};
            if (!m) return false;
            var mine = '';
            try { var agg = C.Reactions.get(m.id._serialized) || C.Reactions.get(m.id); mine = agg && agg.reactionByMe ? agg.reactionByMe.reactionText || '' : ''; } catch (e) {}
            return Promise.resolve(window.require('WAWebSendReactionMsgAction').sendReactionToMsg(m, mine === emoji ? '' : emoji))
                .then(function () { return true; }, function () { return false; });
        })()`,
        // answer a message (3.8.3): WhatsApp's own quote of the chat, set before the text is typed into its field
        REPLY: (id) => `(function () {${WA_STORE}
            var C = __waStore(), m = __waMsg(C, ${JSON.stringify(String(id))});
            var chat = __waChatNow(C);
            if (!m || !chat) return false;
            try { chat.composeQuotedMsg = m; return true; } catch (e) { return false; }
        })()`,
        // WhatsApp lets an own message be edited for 15 minutes
        EDIT_WINDOW_MS: 15 * 60 * 1000,
        EDIT: (id, text) => `(function () {${WA_STORE}
            var C = __waStore(), m = __waMsg(C, ${JSON.stringify(String(id))});
            if (!m || !m.id || !m.id.fromMe) return false;
            return Promise.resolve(window.require('WAWebSendMessageEditAction').sendMessageEdit(m, ${JSON.stringify(String(text))}, { mentionedJidList: [], groupMentions: [] }))
                .then(function () { return true; }, function () { return false; });
        })()`,
        // «у всех» revokes it (WhatsApp leaves «Вы удалили это сообщение»), otherwise it goes from this chat only
        DELETE: (id, forAll) => `(function () {${WA_STORE}
            var C = __waStore(), m = __waMsg(C, ${JSON.stringify(String(id))});
            var chat = __waChatNow(C);
            if (!m || !chat) return false;
            try {
                var done = ${forAll ? 'true' : 'false'}
                    ? window.require('WAWebRevokeMsgAction').sendRevoke({ type: 'message', data: m }, 'Sender', true)
                    : window.require('WAWebCmd').Cmd.sendDeleteMsgs(chat, { list: [m], type: 'message' }, true);
                return Promise.resolve(done).then(function () { return true; }, function () { return false; });
            } catch (e) { return false; }
        })()`,
        // «Файл»: WhatsApp has no drop zone for documents — the files (read by the main process) are prepared as
        // documents by WhatsApp itself and sent to the open chat; the text is the caption of the first
        SEND_DOCUMENTS: (files, caption) => `(function () {${WA_STORE}
            var C = __waStore(), chat = __waChatNow(C);
            var files = ${JSON.stringify(files)}, caption = ${JSON.stringify(String(caption || ''))};
            if (!chat || !files.length) return false;
            var OD = window.require('WAWebMediaOpaqueData'), prepRaw = window.require('WAWebPrepRawMedia').prepRawMedia;
            function one(f, i) {
                var bin = atob(f.data), bytes = new Uint8Array(bin.length);
                for (var k = 0; k < bin.length; k++) bytes[k] = bin.charCodeAt(k);
                var file = new File([bytes], f.name, { type: f.mime });
                return Promise.resolve(OD.createFromData(file, f.mime)).then(function (opaque) {
                    var prep = prepRaw(opaque, { asDocument: true });
                    return Promise.resolve(prep.waitForPrep()).then(function () {
                        return prep.sendToChat({ chat: chat, options: i === 0 && caption ? { caption: caption } : {} });
                    });
                });
            }
            var chain = Promise.resolve();
            files.forEach(function (f, i) { chain = chain.then(function () { return one(f, i); }); });
            return chain.then(function () { return true; }, function () { return false; });
        })()`,
        // the open chat read, through WhatsApp's own «seen» (only when something in it is unread)
        READ: `(function () {${WA_STORE}${WA_SEEN}
            return __waSeen(__waChatNow(__waStore()));
        })()`,
        // more of what the page holds is read first; once all of it is, WhatsApp loads earlier messages with its own command
        // (the page's scroll to the top did not always load them in a tab hidden behind our window), the scroll as a fallback
        OLDER: `(function () {${WA_STORE}${WA_LIMIT_HELPER}
            var first = document.querySelector('#main [role=row]');
            if (!first) return false;
            var C = __waStore();
            var chat = __waChatNow(C);
            var lim = __waLimit(chat);
            var held = document.querySelectorAll('#main [role=row]').length;
            if (lim.n >= ${WA_MOST_MESSAGES}) return true;
            lim.n = Math.min(${WA_MOST_MESSAGES}, lim.n + ${WA_OLDER_STEP});
            // the page already holds enough to show more
            if (held >= lim.n) return true;
            if (__waEarlier(chat)) return true;
            first.scrollIntoView({ block: 'start' });
            return true;
        })()`
    }
}

module.exports = { whatsappList, whatsappChat, __waWave, WA_STORE, WA_READ_STATE, WA_SEEN }
