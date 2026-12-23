'use strict'
const { PHOTO_HELPER } = require('./telegram-photo')
// «Все мессенджеры» (3.8): how each messenger's web page shows its chat list. Every adapter has
//   match(url)      — whether a tab is this messenger
//   LIST            — a page script that returns [{ key, title, preview, time | at, unread, muted, avatar, icon }]
//                     (or listScript({ sweep }) — the same, built per read; MAX uses it to walk its list through)
//   locate(key)     — a page script that scrolls that chat into view and returns its centre { x, y } (or null);
//                     the tab then gets a real click there (the pages ignore synthetic clicks)
// Everything runs inside the page through webview.executeJavaScript; nothing leaves the computer.
// Page scripts are plain ES5 strings: no names that a minifier could change.

const { whatsappList } = require('./whatsapp')
const { vkList } = require('./vk')
const { instagramList } = require('./instagram')
const { maxTitleOf } = require('./max-title')
const { MAX_SOCKET } = require('./data/max-socket')

const MAX_CHATS = 60
// Telegram gives its whole dialog list; the freshest ones are enough for one screen of history
// Telegram (3.8.3): every chat of the store is listed, so search finds any of them (Oleg has more than a hundred channels
// and could not find his chats); only the freshest get avatars, «в сети» and «печатает» — the rest are a name and a line
const TELEGRAM_CHATS = 150
const TELEGRAM_ALL_CHATS = 1500
// MAX: how many chats are remembered, and how its list is walked through while the tab is not on screen
const MAX_ALL_CHATS = 200
const MAX_WALK_STEPS = 25
const MAX_WALK_STEP_MS = 220
const MAX_WALK_EVERY_MS = 90 * 1000
const MAX_WALK_WAIT_TRIES = 3
const MAX_WALK_WAIT_MS = 700
// avatars asked from Telegram at the same time (the rest come on the next reads)
const TELEGRAM_AVATARS_AT_ONCE = 8
// people whose «в сети» is asked again on every read (the freshest chats)
const TELEGRAM_STATUS_PEERS = 40

// avatars are kept at twice the 48 px they are drawn at
const AVATAR_PX = 96

// A blob:/data: avatar (Telegram keeps them as blob: URLs only that page can read) becomes a small data URL,
// cached per chat in the page so it is drawn once.
const AVATAR_HELPER = `
var __ciAv = window.__centrioInboxAvatars96 || (window.__centrioInboxAvatars96 = {});
// A smooth small copy of a picture: twice the size it is shown at (sharp on scaled screens), shrunk in halves with
// the best smoothing — one big jump to a small size is what makes avatars look jagged
function __ciSmooth(src, size) {
    var w = src.naturalWidth || src.width, h = src.naturalHeight || src.height;
    if (!w || !h) return null;
    var side = Math.min(w, h), sx = (w - side) / 2, sy = (h - side) / 2;
    var cur = document.createElement('canvas'); cur.width = side; cur.height = side;
    var cx = cur.getContext('2d'); cx.imageSmoothingEnabled = true; cx.imageSmoothingQuality = 'high';
    cx.drawImage(src, sx, sy, side, side, 0, 0, side, side);
    while (cur.width / 2 >= size) {
        var half = document.createElement('canvas'); half.width = Math.round(cur.width / 2); half.height = half.width;
        var hx = half.getContext('2d'); hx.imageSmoothingEnabled = true; hx.imageSmoothingQuality = 'high';
        hx.drawImage(cur, 0, 0, half.width, half.height);
        cur = half;
    }
    var out = document.createElement('canvas'); out.width = size; out.height = size;
    var ox = out.getContext('2d'); ox.imageSmoothingEnabled = true; ox.imageSmoothingQuality = 'high';
    ox.drawImage(cur, 0, 0, size, size);
    return out;
}
function __ciAvatar(key, img) {
    if (!img) return '';
    var src = img.currentSrc || img.src || '';
    if (!src && img.tagName !== 'CANVAS') return '';
    if (src && __ciAv[key] && __ciAv[key].src === src) return __ciAv[key].data;
    try {
        // a picture drawn anew and not loaded yet (a list re-drawn on scroll gets new blob: addresses): the copy made before
        if (img.tagName !== 'CANVAS' && (!img.complete || !img.naturalWidth)) return __ciAv[key] ? __ciAv[key].data : (/^https:/i.test(src) ? src : '');
        var c = __ciSmooth(img, ${AVATAR_PX});
        if (!c) return '';
        var data = c.toDataURL('image/jpeg', 0.9);
        __ciAv[key] = { src: src, data: data };
        return data;
    } catch (e) { return /^https:/i.test(src) ? src : ''; }
}
// Emoji drawn as pictures (MAX, Telegram) become their characters, so names and texts keep them
function __ciEmojiText(root) {
    // MAX keeps the character on a wrapper around its emoji picture
    var marked = root.querySelectorAll('[data-lexical-emoji]');
    for (var m = 0; m < marked.length; m++) marked[m].replaceWith(document.createTextNode(marked[m].getAttribute('data-lexical-emoji') || ''));
    var pics = root.querySelectorAll('img[alt]');
    for (var i = 0; i < pics.length; i++) { var alt = pics[i].getAttribute('alt') || ''; if (alt && alt.length <= 16) pics[i].replaceWith(document.createTextNode(alt)); }
    return root;
}
function __ciText(el) {
    if (!el) return '';
    if (el.querySelector && el.querySelector('img[alt], [data-lexical-emoji]')) el = __ciEmojiText(el.cloneNode(true));
    return String(el.innerText || el.textContent || '').trim();
}
// Scrolls the chat into view, lets the list settle (virtual lists re-lay out after a scroll), measures again and
// checks that the point really lands on this chat — a click on the wrong chat would open someone else.
function __ciCentre(find) {
    return new Promise(function (resolve) {
        var el = find();
        if (!el) return resolve(null);
        el.scrollIntoView({ block: 'center' });
        var tries = 0;
        (function measure() {
            requestAnimationFrame(function () { requestAnimationFrame(function () { setTimeout(function () {
                el = find();
                if (!el) return resolve(null);
                var r = el.getBoundingClientRect();
                var x = r.left + r.width / 2, y = r.top + r.height / 2;
                var hit = r.width && r.height ? document.elementFromPoint(x, y) : null;
                if (hit && (hit === el || el.contains(hit))) return resolve({ x: x, y: y });
                if (++tries > 4) return resolve(null);
                el.scrollIntoView({ block: 'center' });
                measure();
            }, 120); }); });
        })();
    });
}
`

const telegram = {
    id: 'telegram',
    match: (url) => /^https:\/\/web\.telegram\.org\//.test(url),
    // Telegram's own dialog store has every chat (the page renders only the ~20 on screen); the rendered list is
    // the fallback when the store is not there (another Telegram client, an update that renamed it).
    LIST: `(function () {${AVATAR_HELPER}
        ${PHOTO_HELPER}
        function fromDom() {
            var rows = document.querySelectorAll('.chatlist a.chatlist-chat[data-peer-id]');
            var out = [], seen = {};
            for (var i = 0; i < rows.length && out.length < ${MAX_CHATS}; i++) {
                var a = rows[i], key = a.getAttribute('data-peer-id');
                if (!key || seen[key]) continue; seen[key] = 1;
                var sub = a.querySelector('.row-subtitle, .dialog-subtitle');
                var subText = '';
                if (sub) { var clone = sub.cloneNode(true); var badges = clone.querySelectorAll('.dialog-subtitle-badge, .badge'); for (var j = 0; j < badges.length; j++) badges[j].remove(); subText = __ciText(clone); }
                var badge = a.querySelector('.dialog-subtitle-badge-unread');
                out.push({
                    key: key,
                    title: __ciText(a.querySelector('.peer-title')),
                    preview: subText,
                    time: __ciText(a.querySelector('.message-time, .row-title-right .time')),
                    unread: badge ? __ciText(badge) : 0,
                    muted: !!a.querySelector('.dialog-subtitle-badge-muted, .is-muted'),
                    avatar: __ciAvatar('tg' + key, a.querySelector('img.avatar-photo, .avatar-photo img, .avatar img, .avatar-photo canvas, canvas.avatar-photo'))
                });
            }
            return out;
        }
        var rs = window.rootScope, m = rs && rs.managers;
        if (!m || !m.dialogsStorage || !m.appChatsManager || !m.appUsersManager) return fromDom();
        var titles = window.__ciTgTitles || (window.__ciTgTitles = {});
        var peers = window.__ciTgPeers || (window.__ciTgPeers = {});
        var refresh = window.__ciTgPeerRefresh || (window.__ciTgPeerRefresh = {});
        var remaining = ${TELEGRAM_AVATARS_AT_ONCE};
        function titleOf(peerId, place) {
            if (titles[peerId]) {
                // A title often arrives while the photo is still missing. Refresh
                // a bounded batch of those peers in the background without blocking the list.
                if (peerId < 0 && place < ${TELEGRAM_CHATS} && remaining > 0 &&
                    !(peers[peerId] && peers[peerId].photo && peers[peerId].photo.photo_id) && Date.now() >= (refresh[peerId] || 0)) {
                    refresh[peerId] = Date.now() + 60000;
                    remaining--;
                    Promise.resolve().then(function () { return m.appChatsManager.getChat(-peerId); }).then(function (peer) {
                        if (peer) peers[peerId] = peer;
                    }).catch(function () {});
                }
                return Promise.resolve(titles[peerId]);
            }
            refresh[peerId] = Date.now() + 60000;
            if (peerId === rs.myId) return Promise.resolve(titles[peerId] = 'Избранное');
            var p = peerId < 0
                ? m.appChatsManager.getChat(-peerId).then(function (c) { peers[peerId] = c; return c && c.title || ''; })
                : m.appUsersManager.getUser(peerId).then(function (u) { peers[peerId] = u; return u ? [u.first_name, u.last_name].filter(Boolean).join(' ') : ''; });
            return p.then(function (t) { if (t) titles[peerId] = t; return t; }, function () { return ''; });
        }
        // Avatars of chats the page has not drawn: asked from Telegram a few at a time in the background, kept as
        // small pictures per photo, so the list fills in over a couple of reads and never waits for them
        var avatars = window.__ciTgAvatars96 || (window.__ciTgAvatars96 = {});
        var loadingAv = window.__ciTgAvLoading || (window.__ciTgAvLoading = {});
        function avatarOf(peerId) {
            var peer = peers[peerId], photo = peer && peer.photo;
            if (!photo || !photo.photo_id || !m.appAvatarsManager) return '';
            var id = String(photo.photo_id), have = avatars[peerId];
            if (have && have.id === id) return have.data;
            var nextAttempt = window.__ciTgAvatarRetry || (window.__ciTgAvatarRetry = {});
            if (!loadingAv[peerId] && !(nextAttempt[peerId] > Date.now()) && Object.keys(loadingAv).length < ${TELEGRAM_AVATARS_AT_ONCE}) {
                loadingAv[peerId] = 1;
                __ciPhotoBlob(m.appAvatarsManager, peerId, photo)
                    .then(function (blob) { return blob ? createImageBitmap(blob) : null; })
                    .then(function (bmp) {
                        if (!bmp) return;
                        var c = __ciSmooth(bmp, ${AVATAR_PX});
                        if (bmp.close) bmp.close();
                        if (c) avatars[peerId] = { id: id, data: c.toDataURL('image/jpeg', 0.9) };
                    })
                    .catch(function () {})
                    .then(function () {
                        delete loadingAv[peerId];
                        if (!avatars[peerId] || avatars[peerId].id !== id) nextAttempt[peerId] = Date.now() + 15000;
                    });
            }
            return have ? have.data : '';
        }
        function mediaLabel(media) {
            var k = media && media._ || '';
            if (/Photo/.test(k)) return 'Фото';
            if (/Document/.test(k)) {
                var attrs = media.document && media.document.attributes || [];
                for (var i = 0; i < attrs.length; i++) {
                    var a = attrs[i]._ || '';
                    if (/Audio/.test(a)) return attrs[i].pFlags && attrs[i].pFlags.voice ? 'Голосовое сообщение' : 'Аудио';
                    if (/Video/.test(a)) return attrs[i].pFlags && attrs[i].pFlags.round_message ? 'Видеосообщение' : 'Видео';
                    if (/Sticker/.test(a)) return 'Стикер';
                }
                return 'Файл';
            }
            if (/Geo|Venue/.test(k)) return 'Геопозиция';
            if (/Contact/.test(k)) return 'Контакт';
            if (/Poll/.test(k)) return 'Опрос';
            return k ? 'Вложение' : '';
        }
        // copies, so what the caller does to the rows it got (list-memo.js) does not touch the kept list
        function copies(list) { return list.map(function (c) { var o = {}; for (var k in c) o[k] = c[k]; return o; }); }
        // a tab that has not been opened yet keeps its store asleep and the call hangs: one waiting call is enough. Meanwhile
        // the last full list is given again — the ~20 rows on Telegram's screen made the list of all messengers lose
        // a thousand chats for a moment and jump (3.15.3)
        if (window.__ciTgWaiting) return window.__ciTgLast ? copies(window.__ciTgLast) : fromDom();
        window.__ciTgWaiting = true;
        // the main list and the archive
        var asked = Promise.all([m.dialogsStorage.getFolderDialogs(0), Promise.resolve(m.dialogsStorage.getFolderDialogs(1)).catch(function () { return []; })])
            .then(function (both) { return (both[0] || []).concat(both[1] || []); });
        asked.then(function () { window.__ciTgWaiting = false; }, function () { window.__ciTgWaiting = false; });
        return asked.then(function (dialogs) {
            if (!dialogs || !dialogs.length) return fromDom();
            var dom = {}, domList = fromDom();
            for (var d = 0; d < domList.length; d++) dom[domList[d].key] = domList[d];
            var now = Date.now();
            var top = dialogs.filter(function (x) { return x && x.peerId; })
                .sort(function (a, b) { return ((b.topMessage && b.topMessage.date) || 0) - ((a.topMessage && a.topMessage.date) || 0); })
                .slice(0, ${TELEGRAM_ALL_CHATS});
            // «Избранное» is always there, however old: it is where people send things to themselves
            if (!top.some(function (x) { return x.peerId === rs.myId; })) { var saved = dialogs.filter(function (x) { return x && x.peerId === rs.myId; })[0]; if (saved) top.push(saved); }
            // titles come from the page's worker; the first read waits a moment for them, later reads are cached
            var named = Promise.all(top.map(function (x, place) { return titleOf(x.peerId, place); }));
            // «в сети» changes all the time: the freshest people are asked again in the background on every read
            var statuses = window.__ciTgStatus || (window.__ciTgStatus = {});
            top.filter(function (x) { return x.peerId > 0 && x.peerId !== rs.myId; }).slice(0, ${TELEGRAM_STATUS_PEERS}).forEach(function (x) {
                m.appUsersManager.getUser(x.peerId).then(function (u) { if (u) statuses[x.peerId] = u.status || null; }, function () {});
            });
            // «печатает…» of the freshest chats, asked in the background like the statuses
            var typing = window.__ciTgTyping || (window.__ciTgTyping = {});
            var ACTIONS = { sendMessageTypingAction: 'печатает', sendMessageRecordAudioAction: 'записывает голосовое',
                sendMessageUploadAudioAction: 'отправляет голосовое', sendMessageUploadPhotoAction: 'отправляет фото',
                sendMessageRecordVideoAction: 'записывает видео', sendMessageUploadVideoAction: 'отправляет видео',
                sendMessageRecordRoundAction: 'записывает видеосообщение', sendMessageUploadDocumentAction: 'отправляет файл',
                sendMessageChooseStickerAction: 'выбирает стикер' };
            if (m.appProfileManager && typeof m.appProfileManager.getPeerTypings === 'function') {
                top.filter(function (x) { return x.peerId !== rs.myId; }).slice(0, ${TELEGRAM_STATUS_PEERS}).forEach(function (x) {
                    Promise.resolve(m.appProfileManager.getPeerTypings(x.peerId)).then(function (list) {
                        var a = list && list[0] && list[0].action;
                        typing[x.peerId] = a ? (ACTIONS[a._] || 'печатает') : '';
                    }, function () {});
                });
            }
            function kindOf(peerId) {
                if (peerId === rs.myId) return 'saved';
                var p = peers[peerId];
                if (peerId < 0) return p && p.pFlags && p.pFlags.broadcast ? 'channel' : 'group';
                return p && p.pFlags && p.pFlags.bot ? 'bot' : 'user';
            }
            function onlineOf(peerId) {
                var st = statuses[peerId] || (peers[peerId] && peers[peerId].status);
                return !!(st && st._ === 'userStatusOnline' && (!st.expires || st.expires * 1000 > Date.now()));
            }
            var wait = new Promise(function (r) { setTimeout(r, 1500); });
            return Promise.race([named, wait]).then(function () {
                var out = [];
                top.forEach(function (x, place) {
                    var key = String(x.peerId), seen = dom[key];
                    var title = titles[x.peerId] || (seen && seen.title) || '';
                    if (!title) return;
                    var msg = x.topMessage || {};
                    var text = String(msg.message || '') || mediaLabel(msg.media);
                    if (msg._ === 'messageService') text = (seen && seen.preview) || '';
                    if (text && msg.pFlags && msg.pFlags.out && x.peerId !== rs.myId) text = 'Вы: ' + text;
                    var ns = x.notify_settings || {};
                    out.push({
                        key: key,
                        title: title,
                        preview: text,
                        at: msg.date ? msg.date * 1000 : 0,
                        time: seen ? seen.time : '',
                        unread: x.unread_count || 0,
                        muted: !!(ns.mute_until && ns.mute_until * 1000 > now) || (seen ? seen.muted : false),
                        avatar: (seen && seen.avatar) || (x.peerId === rs.myId || place >= ${TELEGRAM_CHATS} ? '' : avatarOf(x.peerId)),
                        icon: x.peerId === rs.myId ? 'saved' : '',
                        kind: kindOf(x.peerId),
                        pinned: !!(x.pFlags && x.pFlags.pinned),
                        online: x.peerId > 0 && x.peerId !== rs.myId && onlineOf(x.peerId),
                        // ✓ sent, ✓✓ read by the other side (not for «Избранное»)
                        outState: msg.pFlags && msg.pFlags.out && x.peerId !== rs.myId ? (x.read_outbox_max_id >= msg.mid ? 'read' : 'sent') : '',
                        members: x.peerId < 0 && peers[x.peerId] ? peers[x.peerId].participants_count || 0 : 0,
                        draft: x.draft && x.draft._ === 'draftMessage' ? String(x.draft.message || '') : '',
                        mentions: x.unread_mentions_count || 0,
                        typing: typing[x.peerId] || ''
                    });
                });
                if (!out.length) return domList;
                window.__ciTgLast = copies(out);
                return out;
            });
        }, function () { return window.__ciTgLast ? copies(window.__ciTgLast) : fromDom(); });
    })()`,
    locate: (key) => `(function () {${AVATAR_HELPER}
        var key = ${JSON.stringify(String(key))};
        return __ciCentre(function () { return document.querySelector('.chatlist a.chatlist-chat[data-peer-id="' + key + '"]'); });
    })()`,
    // Telegram opens a chat by its id itself — no click on the list, so it cannot land on another chat
    open: (key) => `(function () {
        var id = Number(${JSON.stringify(String(key))});
        if (!id || !window.appImManager || typeof appImManager.setInnerPeer !== 'function') return false;
        try { appImManager.setInnerPeer({ peerId: id }); return true; } catch (e) { return false; }
    })()`
}

// the name of a MAX row, shared by reading the list and finding a chat to open (max-title.js)
const MAX_TITLE_HELPER = `var __ciMaxTitle = (${maxTitleOf.toString()});`
// The unread count of a row of MAX's list. MAX draws it in a round counter (class `counter`, inside `indicator`) — the row's own
// texts do not hold it any more, and every chat looked read in «Все мессенджеры» (Oleg, 3.9.1-beta.2: 18, 1 and 19 in the web
// version, none here). The old place (a text of class text--20) is still read first, in the loop of the list.
const MAX_UNREAD_HELPER = `
function __mxUnread(row, text) {
    var counter = row.querySelector('.indicator .counter, .counter');
    var raw = String(counter ? text(counter) : '').replace(/\\s+/g, '');
    return /^[0-9]+[+KkКк]?$/.test(raw) ? raw : 0;
}
`

const max = {
    id: 'max',
    match: (url) => /^https:\/\/web\.max\.ru\//.test(url),
    STOP_SWEEP: `(function () { if (typeof window.__ciMaxWalking === 'function') window.__ciMaxWalking(); })()`,
    STOP_LOCATE: `(function () { window.__ciMaxLocate = null; })()`,
    // MAX draws only the chats on screen and keeps no list anywhere else: the rows are remembered as they are seen,
    // and while the tab is not on screen its list is walked through now and then (scrolled down a screen at a time, then
    // back to where it was), so every chat gets on the list. New messages lift a chat to the top, where it is seen at once.
    listScript: ({ sweep }) => `(function () {${AVATAR_HELPER}${MAX_TITLE_HELPER}${MAX_UNREAD_HELPER}${MAX_SOCKET}
        // 4.0: MAX's socket is looked for from the first reading of its list, so a chat opens at once from its data
        if (!window.__ciMx || !window.__ciMx.ws) __mxSock(true);
        function readCells() {
            var cells = document.querySelectorAll('.scrollListContent > div.item button.cell');
            var out = [], seen = {};
            for (var i = 0; i < cells.length; i++) {
                var c = cells[i];
                var leaves = [], all = c.querySelectorAll('.text, .time');
                // the innermost texts: a text may hold an icon (a photo, a file, a channel's mark) beside its words
                for (var j = 0; j < all.length; j++) if (!all[j].querySelector('.text, .time')) leaves.push(all[j]);
                var named = __ciMaxTitle(c, __ciText), title = named.title, time = '', unread = 0, preview = [];
                for (var k = 0; k < leaves.length; k++) {
                    var el = leaves[k], text = __ciText(el), cls = String(el.className);
                    if (!text || (named.el && (named.el === el || named.el.contains(el) || el.contains(named.el)))) continue;
                    if (/(^|\\s)time(\\s|$)/.test(cls)) { time = text; continue; }
                    if (/text--20/.test(cls) && /^\\d+$/.test(text)) { unread = text; continue; }
                    preview.push(text);
                }
                var counted = __mxUnread(c, __ciText);
                if (counted) unread = counted;
                if (!title || seen[title]) continue; seen[title] = 1;
                // in a group MAX writes «Автор: слова» in one text with the author in a span of its own: the words were not
                // counted (they sit in the text that holds the author), so the group looked private and its line held only the name
                var authorEl = c.querySelector('.author');
                if (authorEl && authorEl.parentElement && preview.length <= 1) { var line = __ciText(authorEl.parentElement); if (line) preview = [line]; }
                out.push({ key: title, title: title, preview: preview.join(': '), time: time, unread: unread, kind: c.querySelector('.title use[href*="megaphone"], .title use[href*="channel"]') ? 'channel' : (preview.length > 1 || authorEl ? 'group' : 'user'), avatar: __ciAvatar('max' + title, c.querySelector('img.avatarImage')) });
            }
            return out;
        }
        var cache = window.__ciMaxChats || (window.__ciMaxChats = {});
        // A virtual row may keep showing the old badge long after MAX acknowledged our read.
        // Preserve the receipt only while the same row is being redrawn.
        function remember(rows) {
            var t = Date.now();
            rows.forEach(function (row) {
                var entry = cache[row.key], prev = entry && entry.row;
                if (!prev || prev.unread !== row.unread || prev.time !== row.time || prev.preview !== row.preview) {
                    entry = cache[row.key] = {};
                }
                entry.row = row;
                entry.at = t;
            });
        }
        function snapshot() {
            return Object.keys(cache).map(function (k) {
                var entry = cache[k];
                return entry.receipt && entry.receipt.valid ? Object.assign({}, entry.row, { unread: 0 }) : entry.row;
            });
        }
        function listBox() { var cell = document.querySelector('.scrollListContent > div.item button.cell'); return cell && cell.closest('.scrollListScrollable'); }
        function walk() {
            var box = listBox();
            if (!box || !box.clientHeight) return;
            var start = box.scrollTop, steps = 0, waited = 0, height = box.scrollHeight, began = Date.now(), seenNow = {};
            var last = start;
            function stop() {
                if (window.__ciMaxWalking !== stop) return;
                window.__ciMaxWalking = false;
                window.__ciMaxWalkedAt = Date.now();
                if (box.scrollTop === last) box.scrollTop = start;
            }
            window.__ciMaxWalking = stop;
            (function step() {
                if (window.__ciMaxWalking !== stop) return;
                if (!box.clientHeight || box.scrollTop !== last || box.isConnected === false) return stop();
                var rows = readCells();
                remember(rows);
                for (var r = 0; r < rows.length; r++) seenNow[rows[r].key] = 1;
                var end = box.scrollTop + box.clientHeight >= box.scrollHeight - 4;
                // at the bottom MAX fetches the next older chats: wait for them a moment before calling it the end
                if (end && box.scrollHeight === height && waited < ${MAX_WALK_WAIT_TRIES}) { waited++; setTimeout(step, ${MAX_WALK_WAIT_MS}); return; }
                if (box.scrollHeight !== height) { height = box.scrollHeight; waited = 0; end = false; }
                // the chats met on THIS walk are counted: counted from the whole kept list, a walk stopped at its first
                // step once 200 chats were kept, and the unread marks below the first screen never changed again (3.8.3)
                if (end || ++steps > ${MAX_WALK_STEPS} || Object.keys(seenNow).length >= ${MAX_ALL_CHATS}) {
                    // A scan started partway down cannot tell whether chats above it were deleted.
                    if (end && start === 0) for (var k in cache) if (cache[k].at < began) delete cache[k];
                    return stop();
                }
                box.scrollTop += Math.max(200, box.clientHeight * 0.9);
                last = box.scrollTop;
                setTimeout(step, ${MAX_WALK_STEP_MS});
            })();
        }
        // the tab shows one of MAX's folders («Работа», «Личные»…): its list holds only the chats of that folder, and the chats of
        // the others fell out of ours (Oleg, 2026-11-18). «Все» is chosen first, and the next read sees every chat — but only
        // while the person is not looking at MAX: a folder they chose themselves is not switched under their eyes (3.15.3)
        var folderAll = document.querySelector('.foldersViewport button.button');
        if (${sweep ? 0 : 1} && typeof window.__ciMaxWalking === 'function') window.__ciMaxWalking();
        if (${sweep ? 1 : 0} && folderAll && !/button--active/.test(folderAll.className)) {
            folderAll.click();
            return snapshot();
        }
        remember(readCells());
        if (${sweep ? 1 : 0} && !window.__ciMaxWalking && Date.now() - (window.__ciMaxWalkedAt || 0) > ${MAX_WALK_EVERY_MS}) walk();
        return snapshot();
    })()`,
    locate: (key) => `(function () {${AVATAR_HELPER}${MAX_TITLE_HELPER}
        if (typeof window.__ciMaxWalking === 'function') window.__ciMaxWalking();
        var lookup = window.__ciMaxLocate = {};
        var key = ${JSON.stringify(String(key))};
        function find() {
            if (window.__ciMaxLocate !== lookup) return null;
            var cells = document.querySelectorAll('.scrollListContent > div.item button.cell');
            for (var i = 0; i < cells.length; i++) { if (__ciMaxTitle(cells[i], __ciText).title === key) return cells[i]; }
            return null;
        }
        function shown(el) { var r = el && el.getBoundingClientRect(); return !!r && r.width > 0 && r.height > 0 && r.right > 0 && r.left < innerWidth; }
        function listShown() { return shown(document.querySelector('.scrollListContent > div.item button.cell')); }
        // a narrow tab: MAX shows either its list or the open chat; the open chat is left first (MAX's own address of the list)
        function toList(then) {
            if (listShown()) return then();
            var a = document.createElement('a'); a.href = '/'; a.style.display = 'none';
            document.body.appendChild(a); a.click(); a.remove();
            var tries = 0;
            (function wait() { if (window.__ciMaxLocate !== lookup || listShown() || ++tries > 20) return then(); setTimeout(wait, 100); })();
        }
        // MAX keeps only the visible part of its list on the page: scroll down to the chat when it is further away
        return new Promise(function (resolve) { toList(function () {
            var box = document.querySelector('.scrollListScrollable');
            var steps = 0;
            (function look() {
                if (window.__ciMaxLocate !== lookup || !listShown()) return resolve(null);
                if (find() || !box || steps > 40) return resolve(__ciCentre(find));
                if (steps === 0) box.scrollTop = 0; else box.scrollTop += Math.max(200, box.clientHeight * 0.8);
                steps++;
                setTimeout(look, 140);
            })();
        }); });
    })()`,
    // a chat MAX has opened once is opened again by its address, like MAX's own links do
    PATH: `(function () { var p = location.pathname; return p.charAt(0) === '/' && /^-?[0-9]+$/.test(p.slice(1)) ? p : ''; })()`,
    navigate: (path) => `(function () {
        var path = ${JSON.stringify(String(path))};
        if (path.charAt(0) !== '/' || !/^-?[0-9]+$/.test(path.slice(1))) return false;
        var a = document.createElement('a'); a.href = path; a.style.display = 'none';
        document.body.appendChild(a); a.click(); a.remove();
        return true;
    })()`
}

const ADAPTERS = [telegram, max, whatsappList({ AVATAR_HELPER }), vkList(), instagramList()]

/** @param {string} url @returns {object|null} */
function adapterFor(url) {
    return ADAPTERS.find((a) => a.match(String(url || ''))) || null
}

module.exports = { adapterFor, ADAPTERS, MAX_CHATS, AVATAR_HELPER, MAX_UNREAD_HELPER }
