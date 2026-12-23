'use strict'
const { PHOTO_HELPER } = require('../telegram-photo')
// «Все мессенджеры» 4.0, «данные вместо экрана»: the conversation of any Telegram chat is read from Telegram's own data in the
// tab (rootScope.managers, the same store Telegram's page draws from), by the chat's id. Nothing is clicked and the tab stays
// on its own chat: before, a chat was opened by a click in the tab and read from its bubbles, so choosing a chat here moved
// the tab, only what the tab had drawn could be read, and history stopped where the tab did (owner 2026-12-08: «работает криво,
// через раз»). Checked live on 2026-12-08: getHistory of a chat that is not open answers in milliseconds and leaves the tab.
//
// Page scripts are plain strings run with webview.executeJavaScript; they return what the DOM reader returned
// ({ title, subtitle, forum, canWrite, messages, atEnd }), so our window draws them the same way.

// how many of the newest messages a chat starts with, how many more each scroll to the top adds, and the most kept
const FIRST = 60
const STEP = 60
const MOST = 1500
// pictures asked from Telegram's downloader at the same time (the rest come on the next reads)
const PICTURES_AT_ONCE = 8
// a download that has not answered by then frees its place (a channel's photo stayed «Фото загружается…» for good when
// the places were all taken by downloads that never ended, 2026-12-08)
const PICTURE_GIVE_UP_MS = 20000
// the size a photo is shown at in the feed (its largest side) — the full one is asked on a click
const FEED_PICTURE_PX = 640
const AVATAR_PX = 96
// how long one file is waited for before the next is sent (a big one goes on uploading in Telegram by itself)
const FILE_WAIT_MS = 45000
const FILES_WAIT_MS = 100000

// what every script here shares: the store, the cache of one chat, names, pictures and the reading of one message
const DATA_HELPER = `
${PHOTO_HELPER}
var __M = window.rootScope && rootScope.managers;
var __st = window.__ciTgData || (window.__ciTgData = { chats: {}, names: {}, pics: {}, loading: 0, av: {} });
// one chat's cache; a topic of a group with topics has its own (its own window of history)
function __chat(peerId, threadId) { var k = threadId ? peerId + '_' + threadId : peerId; return __st.chats[k] || (__st.chats[k] = { limit: ${FIRST}, done: false, replies: {}, topics: {} }); }
function __two(n) { return ('0' + n).slice(-2); }
function __clock(sec) { var d = new Date(sec * 1000); return __two(d.getHours()) + ':' + __two(d.getMinutes()); }
function __size(n) { n = Number(n) || 0; if (!(n > 0)) return ''; if (n < 1024) return n + ' Б'; if (n < 1048576) return Math.round(n / 1024) + ' КБ'; return (n / 1048576).toFixed(1).replace('.', ',') + ' МБ'; }
function __dur(s) { s = Math.round(Number(s) || 0); return s ? Math.floor(s / 60) + ':' + __two(s % 60) : ''; }
function __txt(t) { return typeof t === 'string' ? t : (t && t.text) || ''; }
function __peerOf(p) {
    if (!p) return 0;
    if (p._ === 'peerUser') return Number(p.user_id);
    if (p._ === 'peerChat') return -Number(p.chat_id);
    if (p._ === 'peerChannel') return -Number(p.channel_id);
    return 0;
}
// a person's or a chat's name, from the store, kept once known (the first read waits for the names it lacks)
function __name(peerId) {
    peerId = Number(peerId) || 0;
    if (!peerId) return Promise.resolve('');
    if (__st.names[peerId] !== undefined) return Promise.resolve(__st.names[peerId]);
    var p = peerId < 0
        ? __M.appChatsManager.getChat(-peerId).then(function (c) { return c && c.title || ''; })
        : __M.appUsersManager.getUser(peerId).then(function (u) { return u ? [u.first_name, u.last_name].filter(Boolean).join(' ') : ''; });
    return Promise.resolve(p).then(function (t) { __st.names[peerId] = t || ''; return t || ''; }, function () { return ''; });
}
// the message this one answers (0: none). In a group with topics every message of a topic points at the topic's first
// message: that is where it lies, not an answer (reply_to_top_id is there only when it also answers another message)
function __answered(m) {
    var r = m && m.reply_to;
    if (!r || !r.reply_to_msg_id) return 0;
    if (r.pFlags && r.pFlags.forum_topic && !r.reply_to_top_id) return 0;
    return Number(r.reply_to_msg_id) || 0;
}
// a picture made small for the feed, kept by its key; asked a few at a time, ready on a later read
function __shrink(blob, px) {
    return createImageBitmap(blob).then(function (bmp) {
        var k = Math.min(1, px / Math.max(bmp.width, bmp.height));
        var c = document.createElement('canvas'); c.width = Math.max(1, Math.round(bmp.width * k)); c.height = Math.max(1, Math.round(bmp.height * k));
        var x = c.getContext('2d'); x.imageSmoothingEnabled = true; x.imageSmoothingQuality = 'high';
        x.drawImage(bmp, 0, 0, c.width, c.height);
        if (bmp.close) bmp.close();
        return c.toDataURL('image/jpeg', 0.86);
    });
}
function __pic(key, ask, px) {
    var have = __st.pics[key];
    if (have && (have.data || have.busy || have.tries > 2)) return have.data || '';
    if (!window.appDownloadManager || __st.loading >= ${PICTURES_AT_ONCE}) return have && have.data || '';
    have = __st.pics[key] = { data: '', busy: true, tries: (have ? have.tries : 0) + 1 };
    __st.loading++;
    var gaveUp = new Promise(function (r) { setTimeout(function () { r(null); }, ${PICTURE_GIVE_UP_MS}); });
    Promise.race([Promise.resolve().then(ask), gaveUp]).then(function (blob) {
        return blob instanceof Blob && blob.size ? __shrink(blob, px || ${FEED_PICTURE_PX}) : '';
    }).then(function (data) { have.data = data || ''; }, function () {}).then(function () { have.busy = false; __st.loading--; });
    return '';
}
// the size of a photo or a document thumb closest to the feed's size (not the tiny stripped one)
function __bestSize(sizes, px) {
    var list = (sizes || []).filter(function (s) { return s && s.w && s.h && s._ !== 'photoStrippedSize' && s._ !== 'photoPathSize'; });
    if (!list.length) return null;
    list.sort(function (a, b) { return Math.max(a.w, a.h) - Math.max(b.w, b.h); });
    for (var i = 0; i < list.length; i++) if (Math.max(list[i].w, list[i].h) >= px) return list[i];
    return list[list.length - 1];
}
function __photoPic(key, photo) {
    var size = __bestSize(photo && photo.sizes, ${FEED_PICTURE_PX});
    if (!size) return '';
    return __pic(key, function () { return appDownloadManager.downloadMedia({ media: photo, thumb: size }); });
}
function __docPic(key, doc) {
    var size = __bestSize(doc && doc.thumbs, 320);
    if (!size) return '';
    return __pic(key, function () { return appDownloadManager.downloadMedia({ media: doc, thumb: size }); });
}
// a sticker: a still picture of it (its own webp, else its thumb); animated ones show their thumb
function __stickerPic(key, doc) {
    if (doc && doc.mime_type === 'image/webp') return __pic(key, function () { return appDownloadManager.downloadMedia({ media: doc }); }, 256);
    return __docPic(key, doc);
}
function __avatar(peerId) {
    var have = __st.av[peerId];
    if (have && (have.data || have.busy || have.tries > 1)) return have.data || '';
    have = __st.av[peerId] = { data: '', busy: true, tries: (have ? have.tries : 0) + 1 };
    var get = peerId < 0 ? __M.appChatsManager.getChat(-peerId) : __M.appUsersManager.getUser(peerId);
    Promise.resolve(get).then(function (p) {
        var photo = p && p.photo;
        if (!photo || !photo.photo_id || !__M.appAvatarsManager) return '';
        return __ciPhotoBlob(__M.appAvatarsManager, peerId, photo).then(function (blob) {
            return blob ? __shrink(blob, ${AVATAR_PX}) : '';
        });
    }).then(function (d) { have.data = d || ''; }, function () {}).then(function () { have.busy = false; });
    return '';
}
// Telegram's marks of a text (entities) as ours: **bold**, __italic__, ++underline++, ~~strike~~; '' when it has none
function __marked(text, entities) {
    var MARK = { messageEntityBold: '**', messageEntityItalic: '__', messageEntityUnderline: '++', messageEntityStrike: '~~' };
    var list = (entities || []).filter(function (e) { return MARK[e._] && e.length > 0; });
    if (!list.length) return '';
    var at = {};
    list.forEach(function (e) {
        var m = MARK[e._], s = e.offset, end = e.offset + e.length;
        // marks go around the words only: spaces at the edges stay outside, as the DOM reading had them
        while (s < end && /\\s/.test(text.charAt(s))) s++;
        while (end > s && /\\s/.test(text.charAt(end - 1))) end--;
        if (end <= s) return;
        (at[s] = at[s] || { open: [], close: [] }).open.push(m);
        (at[end] = at[end] || { open: [], close: [] }).close.unshift(m);
    });
    var out = '';
    for (var i = 0; i <= text.length; i++) {
        if (at[i]) out += at[i].close.join('') + at[i].open.join('');
        if (i < text.length) out += text.charAt(i);
    }
    return out;
}
function __attr(doc, name) { var a = (doc && doc.attributes) || []; for (var i = 0; i < a.length; i++) if (a[i]._ === name) return a[i]; return null; }
// one line for a message: what a reply shows of the message it answers
function __line(m) {
    if (!m) return '';
    if (m.message) return String(m.message).split('\\n')[0];
    var md = m.media || {}, k = md._ || '';
    if (/Photo/.test(k)) return 'Фото';
    if (/Poll/.test(k)) return 'Опрос';
    if (/Geo|Venue/.test(k)) return 'Геопозиция';
    if (/Contact/.test(k)) return 'Контакт';
    var doc = md.document;
    if (doc) {
        var au = __attr(doc, 'documentAttributeAudio'), vi = __attr(doc, 'documentAttributeVideo');
        if (au) return au.pFlags && au.pFlags.voice ? 'Голосовое сообщение' : 'Аудио';
        if (vi) return vi.pFlags && vi.pFlags.round_message ? 'Видеосообщение' : 'Видео';
        if (__attr(doc, 'documentAttributeSticker')) return 'Стикер';
        var fn = __attr(doc, 'documentAttributeFilename');
        return fn ? fn.file_name : 'Файл';
    }
    return '';
}
// the words of a service message: the common events in Telegram's own wording; others by their kind
function __action(m, who) {
    var a = m.action || {}, k = a._ || '';
    var by = who || 'Кто-то';
    if (k === 'messageActionChatCreate') return by + ' создал(а) группу «' + (a.title || '') + '»';
    if (k === 'messageActionChannelCreate') return 'Канал создан';
    if (k === 'messageActionChatEditTitle') return by + ' изменил(а) название: «' + (a.title || '') + '»';
    if (k === 'messageActionChatEditPhoto') return by + ' изменил(а) фото группы';
    if (k === 'messageActionChatDeletePhoto') return by + ' удалил(а) фото группы';
    if (k === 'messageActionChatAddUser') return by + ' добавил(а) участника';
    if (k === 'messageActionChatDeleteUser') return by + ' покинул(а) группу';
    if (k === 'messageActionChatJoinedByLink' || k === 'messageActionChatJoinedByRequest') return by + ' присоединился(ась) к группе';
    if (k === 'messageActionPinMessage') return by + ' закрепил(а) сообщение';
    if (k === 'messageActionHistoryClear') return 'История очищена';
    if (k === 'messageActionPhoneCall') return (m.pFlags && m.pFlags.out ? 'Исходящий' : 'Входящий') + (a.pFlags && a.pFlags.video ? ' видеозвонок' : ' звонок') + (a.duration ? ' (' + __dur(a.duration) + ')' : '');
    if (k === 'messageActionGroupCall') return a.duration ? 'Видеочат завершён (' + __dur(a.duration) + ')' : 'Видеочат начат';
    if (k === 'messageActionTopicCreate') return 'Создана тема «' + (a.title || '') + '»';
    if (k === 'messageActionTopicEdit') return a.title ? 'Тема переименована: «' + a.title + '»' : 'Тема изменена';
    if (k === 'messageActionContactSignUp') return by + ' теперь в Telegram';
    if (k === 'messageActionScreenshotTaken') return by + ' сделал(а) снимок экрана';
    if (k === 'messageActionChatMigrateTo' || k === 'messageActionChannelMigrateFrom') return 'Группа стала супергруппой';
    if (k === 'messageActionGiftPremium' || k === 'messageActionStarGift' || k === 'messageActionGiftCode') return by + ' отправил(а) подарок';
    if (k === 'messageActionSetMessagesTTL') return a.period ? 'Включено автоудаление сообщений' : 'Автоудаление сообщений выключено';
    return '';
}
function __reactions(m) {
    var rs = (m.reactions && m.reactions.results) || [];
    return rs.map(function (r) {
        var e = r.reaction && r.reaction._ === 'reactionEmoji' ? r.reaction.emoticon : (r.reaction && r.reaction._ === 'reactionPaid' ? '⭐' : '');
        return e ? { e: String(e).slice(0, 8), n: String(r.count || 1), mine: r.chosen_order !== undefined } : null;
    }).filter(Boolean).slice(0, 8);
}
function __poll(md) {
    var p = md.poll, r = md.results || {}, res = r.results || [], pf = p.pFlags || {};
    function same(a, b) { return Array.prototype.join.call(a || [], ',') === Array.prototype.join.call(b || [], ','); }
    return {
        question: __txt(p.question),
        type: pf.quiz ? 'quiz' : (pf.public_voters ? 'public' : 'anon'),
        multiple: !!pf.multiple_choice, closed: !!pf.closed,
        voted: res.some(function (x) { return x.pFlags && x.pFlags.chosen; }),
        total: r.total_voters || 0,
        options: (p.answers || []).map(function (a) {
            var v = res.filter(function (x) { return same(x.option, a.option); })[0];
            return { text: __txt(a.text), votes: v ? v.voters || 0 : 0, chosen: !!(v && v.pFlags && v.pFlags.chosen), correct: !!(v && v.pFlags && v.pFlags.correct) };
        })
    };
}
`

/**
 * The conversation of one chat by its id: page script → { title, subtitle, forum, canWrite, messages, atEnd, atStart }.
 * threadId: one topic of a group with topics (only its messages, as Telegram shows a topic); none: the whole chat.
 */
function HISTORY(peerId, threadId = 0, anchor = 0) {
    const pid = Number(peerId) || 0
    const tid = Number(threadId) || 0
    return `(function () {${DATA_HELPER}
    var peerId = ${pid}, threadId = ${tid};
    if (!__M || !peerId) return null;
    var me = Number(rootScope.myId) || 0;
    var c = __chat(peerId, threadId);
    var isUser = peerId > 0;
    var peerP = isUser ? __M.appUsersManager.getUser(peerId) : __M.appChatsManager.getChat(-peerId);
    var focusMid = ${Number(anchor) || 0};
    var options = { peerId: peerId, limit: c.limit };
    if (threadId) options.threadId = threadId;
    if (focusMid) { options.offsetId = focusMid; options.backLimit = Math.floor(c.limit / 2); }
    var atEnd = !focusMid;
    var histP = Promise.resolve(__M.appMessagesManager.getHistory(options));
    var dialogP = Promise.resolve(__M.dialogsStorage.getDialogOnly(peerId)).catch(function () { return null; });
    var writeP = Promise.resolve(__M.appMessagesManager.canSendToPeer(peerId)).catch(function () { return true; });
    return Promise.all([peerP, histP, dialogP, writeP]).then(function (got) {
        var peer = got[0] || {}, h = got[1] || {}, dialog = got[2] || {}, canWrite = got[3] !== false;
        if (!Array.isArray(h.history)) return null;
        if (focusMid) atEnd = !!(h.isEnd && (h.isEnd.bottom || h.isEnd.both));
        var mids = Array.from(new Set(h.history)).sort(function (a, b) { return a - b; });
        c.done = !!(h.isEnd && (h.isEnd.top || h.isEnd.both)) || mids.length < c.limit && h.count !== undefined && mids.length >= h.count;
        var known = {};
        (h.messages || []).forEach(function (m) { if (m && m.mid) known[m.mid] = m; });
        return Promise.all(mids.map(function (mid) { return known[mid] || Promise.resolve(__M.appMessagesManager.getMessageByPeer(peerId, mid)).catch(function () { return null; }); }))
            .then(function (msgs) {
                msgs = msgs.filter(function (m) { return m && (m._ === 'message' || m._ === 'messageService'); });
                // the names of authors, forwarders and the people of service messages are read before the messages are made
                var who = {};
                msgs.forEach(function (m) {
                    var f = m.fromId || __peerOf(m.from_id) || (m.pFlags && m.pFlags.out ? me : peerId);
                    who[f] = 1;
                    if (m.fwd_from && m.fwd_from.from_id) who[__peerOf(m.fwd_from.from_id)] = 1;
                    if (m.reply_to && m.reply_to.reply_to_peer_id) who[__peerOf(m.reply_to.reply_to_peer_id)] = 1;
                });
                // the messages answered: those not loaded are asked once, shown on a later read
                msgs.forEach(function (m) {
                    var rid = __answered(m);
                    if (rid && !m.reply_to.reply_to_peer_id && c.replies[rid] === undefined) {
                        c.replies[rid] = null;
                        Promise.resolve(__M.appMessagesManager.getMessageByPeer(peerId, rid)).then(function (x) {
                            return x && x._ === 'message' ? x : Promise.resolve(__M.appMessagesManager.reloadMessages(peerId, [rid])).then(function (r) { return Array.isArray(r) ? r[0] : r; });
                        }).then(function (x) {
                            if (!x) return;
                            var f = x.fromId || __peerOf(x.from_id) || peerId;
                            return __name(f).then(function (n) { c.replies[rid] = { title: n, line: __line(x) }; });
                        }).catch(function () {});
                    }
                });
                var known2 = {};
                msgs.forEach(function (m) { known2[m.mid] = m; });
                return Promise.all(Object.keys(who).map(function (p) { return __name(p); })).then(function () {
                    return build(msgs, known2, peer, dialog, canWrite);
                });
            });
    }).catch(function (e) { return { error: String(e && e.message || e).slice(0, 200) }; });

    function build(msgs, byMid, peer, dialog, canWrite) {
        var broadcast = !isUser && !!(peer.pFlags && peer.pFlags.broadcast);
        var group = !isUser && !broadcast;
        var forum = !!(peer.pFlags && peer.pFlags.forum);
        var readOut = Number(dialog.read_outbox_max_id) || 0;
        var out = [];
        // albums: the photos of one grouped_id become one message with a grid, as Telegram draws it
        var albums = {};
        msgs.forEach(function (m) { if (m.grouped_id) (albums[m.grouped_id] = albums[m.grouped_id] || []).push(m); });
        var lastGroupKey = '', groupN = 0;
        // the newest photos are asked for first: they are what the person sees on opening
        for (var pw = msgs.length - 1, warmed = 0; pw >= 0 && warmed < ${PICTURES_AT_ONCE}; pw--) {
            var pm = msgs[pw].media;
            if (pm && pm._ === 'messageMediaPhoto' && pm.photo) { __photoPic('tgd:' + peerId + ':' + msgs[pw].mid, pm.photo); warmed++; }
        }
        // one message Telegram writes in a way we do not know never keeps the whole chat from showing: it is left out
        for (var i = 0; i < msgs.length; i++) { try {
            var m = msgs[i];
            var at = (m.date || 0) * 1000;
            var fromId = m.fromId || __peerOf(m.from_id) || (m.pFlags && m.pFlags.out ? me : peerId);
            if (m._ === 'messageService') {
                var said = __action(m, __st.names[fromId]);
                if (said) out.push({ id: 's' + m.mid, kind: 'service', note: true, text: said.slice(0, 300), at: at });
                continue;
            }
            var album = m.grouped_id ? albums[m.grouped_id] : null;
            if (album && album.length > 1 && album[album.length - 1] !== m) continue;
            var isOut = !!(m.pFlags && m.pFlags.out);
            var md = m.media || {}, mk = md._ || '';
            var doc = md.document, photo = md.photo;
            var kind = 'text', name = '', size = '', duration = '', wave = null, round = false, media = '', mediaW = 0, mediaH = 0, picture = '', poll = null, phone = '', webpage = null;
            var key = 'tgd:' + peerId + ':' + m.mid;
            if (mk === 'messageMediaPhoto' && photo) {
                kind = 'photo';
                var ps = __bestSize(photo.sizes, ${FEED_PICTURE_PX});
                if (ps) { mediaW = ps.w; mediaH = ps.h; }
                media = __photoPic(key, photo);
                picture = key;
            } else if (mk === 'messageMediaDocument' && doc) {
                var au = __attr(doc, 'documentAttributeAudio'), vi = __attr(doc, 'documentAttributeVideo'), st = __attr(doc, 'documentAttributeSticker'), fn = __attr(doc, 'documentAttributeFilename');
                if (st || doc.sticker) {
                    kind = 'sticker';
                    media = __stickerPic(key, doc);
                } else if (au && au.pFlags && au.pFlags.voice) {
                    kind = 'voice'; duration = __dur(au.duration);
                    wave = au.waveform ? Array.prototype.slice.call(au.waveform, 0, 200) : null;
                } else if (vi && !(fn && /\\.(mp4|mov|webm|mkv|avi)$/i.test(fn.file_name || '') && !doc.thumbs)) {
                    kind = 'video'; duration = __dur(vi.duration); round = !!(vi.pFlags && vi.pFlags.round_message);
                    mediaW = vi.w || 0; mediaH = vi.h || 0;
                    media = __docPic(key, doc);
                } else if (au) {
                    kind = 'voice'; duration = __dur(au.duration); name = [au.performer, au.title].filter(Boolean).join(' — ') || (fn && fn.file_name) || '';
                } else {
                    kind = 'file'; name = fn ? fn.file_name : 'Файл'; size = __size(doc.size);
                    media = __docPic(key, doc);
                }
            } else if (mk === 'messageMediaPoll') {
                kind = 'poll'; poll = __poll(md);
            } else if (mk === 'messageMediaContact') {
                kind = 'contact'; name = [md.first_name, md.last_name].filter(Boolean).join(' ') || 'Контакт'; phone = md.phone_number || '';
            } else if (mk === 'messageMediaGeo' || mk === 'messageMediaGeoLive' || mk === 'messageMediaVenue') {
                kind = 'text';
            } else if (mk === 'messageMediaWebPage' && md.webpage && md.webpage._ === 'webPage') {
                var wp = md.webpage;
                webpage = { url: wp.url || '', site: wp.site_name || '', title: wp.title || '', text: String(wp.description || '').slice(0, 300), image: wp.photo ? __photoPic(key + 'w', wp.photo) : '' };
            }
            var text = String(m.message || '');
            if (!text && (mk === 'messageMediaGeo' || mk === 'messageMediaGeoLive')) text = '📍 Геопозиция';
            if (!text && mk === 'messageMediaVenue') text = '📍 ' + (md.title || 'Место');
            // an album: a simple grid of its photos (two side by side, then rows of two or three)
            var grid = null;
            if (album && album.length > 1) {
                var n = album.length, rows = [];
                if (n <= 3) rows.push(album.slice(0, n === 3 ? 1 : n), n === 3 ? album.slice(1) : []);
                else { for (var a = 0; a < n; a += (n % 3 === 1 && a === 0 ? 2 : 3)) rows.push(album.slice(a, a + (n % 3 === 1 && a === 0 ? 2 : 3))); }
                rows = rows.filter(function (r) { return r.length; });
                grid = [];
                rows.forEach(function (row, ri) {
                    row.forEach(function (x, ci) {
                        var xk = 'tgd:' + peerId + ':' + x.mid;
                        // a document is a video only when it says so: a photo sent as a file (full size, no compression) is a document
                        // too, and showed a play button that threw the person out to the web version
                        var xdoc = x.media && x.media.document;
                        var isVideo = !!(xdoc && (__attr(xdoc, 'documentAttributeVideo') || /^video\\//i.test(xdoc.mime_type || '')));
                        grid.push({ key: 'm' + x.mid, src: xdoc ? __docPic(xk, xdoc) : (x.media && x.media.photo ? __photoPic(xk, x.media.photo) : ''),
                            picture: isVideo ? '' : xk, x: ci / row.length, y: ri / rows.length, w: 1 / row.length, h: 1 / rows.length, ratio: 1,
                            video: isVideo, duration: isVideo ? __dur((__attr(x.media.document, 'documentAttributeVideo') || {}).duration) : '', mid: String(x.mid) });
                    });
                });
                // the words of an album are on whichever of its messages carries them
                for (var w = 0; w < album.length && !text; w++) if (album[w].message) { text = album[w].message; m = { mid: m.mid, entities: album[w].entities, reactions: m.reactions, pFlags: m.pFlags, reply_to: m.reply_to, fwd_from: m.fwd_from, date: m.date }; }
                kind = 'photo';
            }
            var rid = __answered(m);
            var other = m.reply_to && m.reply_to.reply_to_peer_id;
            var replied = rid && !other ? (byMid[rid] ? { title: __st.names[byMid[rid].fromId || __peerOf(byMid[rid].from_id) || peerId] || '', line: __line(byMid[rid]) } : c.replies[rid]) : null;
            if (rid && other && other._ === 'peerChannel') replied = { title: __st.names[__peerOf(other)], line: m.reply_to.quote_text || 'Открыть публикацию' };
            var fwd = m.fwd_from ? (m.fwd_from.from_name || __st.names[__peerOf(m.fwd_from.from_id)] || 'Скрытый пользователь') : '';
            // a group of messages from one person, as Telegram groups them
            var gk = group ? String(fromId) : (isOut ? 'out' : 'in');
            if (gk !== lastGroupKey) { groupN++; lastGroupKey = gk; }
            out.push({
                id: String(m.mid),
                at: at,
                out: isOut,
                read: isOut && m.mid <= readOut,
                kind: kind,
                author: group && !isOut ? (__st.names[fromId] || '') : '',
                avatar: group && !isOut ? __avatar(fromId) : '',
                avatarKey: group && !isOut ? 'a' + fromId : '',
                avatarText: '',
                group: group ? 'u' + fromId + '_' + groupN : '',
                forwarded: fwd,
                forwardUrl: m.fwd_from && m.fwd_from.from_id && m.fwd_from.from_id._ === 'peerChannel' && m.fwd_from.channel_post
                    ? 'https://t.me/c/' + m.fwd_from.from_id.channel_id + '/' + m.fwd_from.channel_post : '',
                replyUrl: rid && other && other._ === 'peerChannel' ? 'https://t.me/c/' + other.channel_id + '/' + rid : '',
                channelLinks: (m.entities || []).filter(function(e) { return e._ === 'messageEntityTextUrl'; })
                    .map(function(e) { return { offset: e.offset, length: e.length, url: e.url }; }),
                reply: replied ? String(replied.line || '').slice(0, 140) : '',
                replyId: replied && !m.reply_to.reply_to_peer_id ? String(rid) : '',
                replyTitle: replied ? String(replied.title || '').slice(0, 80) : '',
                text: text,
                marked: __marked(text, m.entities),
                name: name, phone: phone, size: size, duration: duration,
                waveBytes: wave,
                poll: poll,
                round: round,
                media: grid ? '' : media,
                mediaW: grid ? 0 : mediaW, mediaH: grid ? 0 : mediaH,
                album: grid,
                picture: grid ? '' : picture,
                reactions: __reactions(m),
                webpage: webpage,
                time: __clock(m.date || 0)
            });
        } catch (e) { __st.skipped = (__st.skipped || 0) + 1; } }
        // The last visible row can represent several messages in an album.
        // Never use a later dialog snapshot as the upper bound of a receipt.
        var readTarget = 0;
        out.forEach(function (item) {
            readTarget = Math.max(readTarget, Number(item.id.replace(/^s/, '')) || 0);
            if (item.album) item.album.forEach(function (part) { readTarget = Math.max(readTarget, Number(part.mid) || 0); });
        });
        return {
            readTarget: atEnd && readTarget || null,
            title: peerId === me ? 'Избранное' : (__st.names[peerId] || (isUser ? [peer.first_name, peer.last_name].filter(Boolean).join(' ') : peer.title) || ''),
            subtitle: subtitleOf(peer, broadcast),
            forum: forum,
            canWrite: canWrite,
            messages: out,
            atEnd: atEnd,
            atStart: !!c.done,
            // pictures still coming: Centrio reads again soon instead of at its slower pace while the window is not in front
            picturesLoading: __st.loading > 0
        };
    }
    function plural(n, one, few, many) { var a = n % 10, b = n % 100; return n + ' ' + (a === 1 && b !== 11 ? one : a >= 2 && a <= 4 && (b < 10 || b >= 20) ? few : many); }
    function subtitleOf(peer, broadcast) {
        if (peerId === me) return '';
        if (isUser) {
            if (peer.pFlags && peer.pFlags.bot) return 'бот';
            var s = peer.status || {};
            if (s._ === 'userStatusOnline') return 'в сети';
            if (s._ === 'userStatusOffline' && s.was_online) {
                var d = new Date(s.was_online * 1000), now = new Date();
                var same = d.toDateString() === now.toDateString();
                return 'был(а) ' + (same ? 'в ' + __clock(s.was_online) : d.getDate() + '.' + __two(d.getMonth() + 1) + ' в ' + __clock(s.was_online));
            }
            if (s._ === 'userStatusRecently') return 'был(а) недавно';
            if (s._ === 'userStatusLastWeek') return 'был(а) на этой неделе';
            if (s._ === 'userStatusLastMonth') return 'был(а) в этом месяце';
            return '';
        }
        var n = Number(peer.participants_count) || 0;
        if (!n) return broadcast ? 'канал' : 'группа';
        return broadcast ? plural(n, 'подписчик', 'подписчика', 'подписчиков') : plural(n, 'участник', 'участника', 'участников');
    }
})()`
}

/** Earlier messages: the chat's window grows; the next read asks Telegram for them (from its store or its server). */
function OLDER(peerId, threadId = 0) {
    const pid = Number(peerId) || 0
    const tid = Number(threadId) || 0
    return `(function () {
    var st = window.__ciTgData; var c = st && st.chats[${tid ? `'${pid}_${tid}'` : pid}];
    if (!c || c.done) return false;
    c.limit = Math.min(${MOST}, c.limit + ${STEP});
    return true;
})()`
}

/**
 * A text sent through Telegram's own sending (the same the page's field uses), to the chat by its id: nothing is typed into
 * the tab. Marks of our field arrive as Telegram's entities; a reply goes with the id of the message answered.
 */
function SEND(peerId, text, { replyTo = 0, threadId = 0, entities = [] } = {}) {
    const pid = Number(peerId) || 0
    return `(function () {
    var M = window.rootScope && rootScope.managers;
    if (!M || !M.appMessagesManager) return 'missing';
    if (!${pid}) return false;
    // the words go as they are (noMarkdown: a «*» typed is a «*»); our marks come as Telegram's own entities
    var o = { peerId: ${pid}, text: ${JSON.stringify(String(text || ''))}, noMarkdown: true };
    var ents = ${JSON.stringify(Array.isArray(entities) ? entities : [])}; if (ents.length) o.entities = ents;
    var r = Number(${JSON.stringify(String(replyTo || '').replace(/[^0-9]/g, ''))}); if (r) o.replyToMsgId = r;
    var t = Number(${JSON.stringify(String(threadId || '').replace(/[^0-9]/g, ''))}); if (t) o.threadId = t;
    return Promise.resolve(M.appMessagesManager.sendText(o)).then(function () { return true; }, function () { return false; });
})()`
}

/**
 * Photos and files sent through Telegram's own sending of files (sendFile, the same the page's attach button uses), to the
 * chat by its id: nothing goes through the tab. A photo goes as a photo, anything else (or everything, «как файл») as a
 * file; the words go with the first one, as an answer when one is given. Nothing went: 'failed' (Centrio may try the tab's
 * way); some went: 'unsure' (not sent again — they would come twice).
 */
function SEND_FILES(peerId, files, caption, asFile, replyTo, threadId = 0) {
    const formatted = require('../text-format').entitiesOf(String(caption || ''))
    const pid = Number(peerId) || 0
    const tid = Number(threadId) || 0
    return `(function () {
    var M = window.rootScope && rootScope.managers;
    if (!M || !M.appMessagesManager || typeof M.appMessagesManager.sendFile !== 'function') return 'missing';
    var files = ${JSON.stringify(files || [])}, caption = ${JSON.stringify(formatted.text)}, asDoc = ${asFile ? 'true' : 'false'};
    var reply = Number(${JSON.stringify(String(replyTo || '').replace(/[^0-9]/g, ''))});
    if (!${pid} || !files.length) return 'failed';
    function fileOf(f) { var bin = atob(f.data), bytes = new Uint8Array(bin.length); for (var k = 0; k < bin.length; k++) bytes[k] = bin.charCodeAt(k); return new File([bytes], f.name || 'file', { type: f.mime || 'application/octet-stream' }); }
    function size(file) { return createImageBitmap(file).then(function (b) { var d = { w: b.width, h: b.height }; if (b.close) b.close(); return d; }, function () { return null; }); }
    function sleep(ms) { return new Promise(function (r) { setTimeout(r, ms); }); }
    // sendFile answers at once, before the upload: each file is waited for until Telegram says it went (message_sent) or
    // failed (message_error), so the files come in their order and a failure is known (live 2026-12-08: the caption's photo
    // came last, the second send overtook the first, and «sent» was said before anything went)
    // all of it stays within Centrio's wait for the answer (2 min): past the last moment the rest is sent without waiting
    var R = window.rootScope, went = {}, broke = {}, last = Date.now() + ${FILES_WAIT_MS};
    function onSent(e) { if (e && e.tempId != null) went[e.tempId] = 1; }
    function onError(e) { if (e && e.tempId != null) broke[e.tempId] = 1; }
    var listening = typeof R.addEventListener === 'function';
    if (listening) { R.addEventListener('message_sent', onSent); R.addEventListener('message_error', onError); }
    function stop() { if (listening && typeof R.removeEventListener === 'function') { R.removeEventListener('message_sent', onSent); R.removeEventListener('message_error', onError); } }
    // true: went; false: Telegram said no; null: still uploading after a long while (Telegram goes on by itself)
    function settled(mid) {
        if (!listening || mid == null) return sleep(1500).then(function () { return true; });
        var until = Math.min(Date.now() + ${FILE_WAIT_MS}, last);
        return (function loop() { return went[mid] ? true : broke[mid] ? false : Date.now() > until ? null : sleep(250).then(loop); })();
    }
    function one(f, i, asPhoto) {
        var file = fileOf(f), photo = asPhoto && /^image\\/(jpeg|png|webp)$/.test(file.type);
        return (photo ? size(file) : Promise.resolve(null)).then(function (d) {
            var o = { peerId: ${pid}, file: file, isMedia: !!(photo && d) };
            if (photo && d) { o.width = d.w; o.height = d.h; o.objectURL = URL.createObjectURL(file); }
            if (i === 0 && caption) {
                o.caption = caption;
                var entities = ${JSON.stringify(formatted.entities)};
                if (entities.length) o.entities = entities;
            }
            if (i === 0 && reply) o.replyToMsgId = reply;
            if (${tid}) o.threadId = ${tid};
            return Promise.resolve(M.appMessagesManager.sendFile(o)).then(function (r) { return settled(r && r.message ? r.message.mid : null); }).then(function (ok) {
                // a photo Telegram does not take as a photo (its sizes) goes again as a file, as Telegram's own page does
                if (ok === false && o.isMedia) return one(f, i, false);
                if (ok === false) throw new Error('send');
                return ok;
            });
        });
    }
    var chain = Promise.resolve(), sent = 0, unconfirmed = false;
    files.forEach(function (f, i) { chain = chain.then(function () {
        return one(f, i, !asDoc).then(function (ok) { if (ok === null) unconfirmed = true; sent++; });
    }); });
    return chain.then(function () { stop(); return unconfirmed ? 'unsure' : true; }, function () { stop(); return sent ? 'unsure' : 'failed'; });
})()`
}

/**
 * The topics of a group with topics, from Telegram's own list of them (the one its topics panel draws), by the group's id:
 * [{ id, title, unread }], newest first as Telegram orders them; null when it cannot be read. The tab is not touched.
 */
function TOPICS(peerId) {
    const pid = Number(peerId) || 0
    return `(function () {
    var M = window.rootScope && rootScope.managers;
    if (!M || !M.dialogsStorage || !${pid}) return null;
    return Promise.resolve(M.dialogsStorage.getDialogs({ filterId: ${pid}, limit: 100 })).then(function (r) {
        var list = r && Array.isArray(r.dialogs) ? r.dialogs : null;
        if (!list) return null;
        return list.filter(function (t) { return t && t._ === 'forumTopic' && t.id && !(t.pFlags && t.pFlags.hidden); }).map(function (t) {
            return { id: String(t.id), title: String(t.title || '').slice(0, 60), unread: Number(t.unread_count) || 0 };
        });
    }).catch(function () { return null; });
})()`
}

/** The chat is read up to its newest message (what the page does when its chat is looked at). */
function READ(peerId, threadId = 0, target = null) {
    const pid = Number(peerId) || 0
    const tid = Number(threadId) || 0
    return `(function () {
    var M = window.rootScope && rootScope.managers;
    if (!M || !${pid}) return false;
    // a topic is read on its own (its unread count is its own), as Telegram does when the topic is looked at
    var dp = ${tid} ? M.dialogsStorage.getForumTopic(${pid}, ${tid}) : M.dialogsStorage.getDialogOnly(${pid});
    return Promise.resolve(dp).then(function (d) {
        if (!d || !(d.unread_count > 0) || !d.top_message) return false;
        var shown = ${JSON.stringify(target)};
        if (shown !== null && Number(d.top_message) !== shown) return false;
        var o = { peerId: ${pid}, maxId: d.top_message }; if (${tid}) o.threadId = ${tid};
        return Promise.resolve(M.appMessagesManager.readHistory(o)).then(function () { return true; });
    }).catch(function () { return false; });
})()`
}

/** A photo of the feed at its largest size (a click on it), by the key the feed gave it: 'tgd:<peer>:<mid>'. */
function FULL_PICTURE(key) {
    const [, peer, mid] = String(key).split(':')
    return `(function () {
    var M = window.rootScope && rootScope.managers;
    var peerId = Number(${JSON.stringify(String(peer || ''))}), mid = Number(${JSON.stringify(String(mid || ''))});
    if (!M || !peerId || !mid || !window.appDownloadManager) return '';
    return Promise.resolve(M.appMessagesManager.getMessageByPeer(peerId, mid)).then(function (m) {
        var imageDoc = m && m.media && m.media.document && /^image\\//i.test(m.media.document.mime_type || '') ? m.media.document : null;
        if (imageDoc) return appDownloadManager.downloadMedia({ media: imageDoc });
        var photo = m && m.media && (m.media.photo || (m.media.webpage && m.media.webpage.photo));
        var best = photo && (photo.sizes || []).filter(function (s) { return s.w; }).sort(function (a, b) { return b.w - a.w; })[0];
        return best ? appDownloadManager.downloadMedia({ media: photo, thumb: best }) : null;
    }).then(function (blob) {
        if (!(blob instanceof Blob)) return '';
        return new Promise(function (resolve) { var fr = new FileReader(); fr.onload = function () { resolve(String(fr.result)); }; fr.onerror = function () { resolve(''); }; fr.readAsDataURL(blob); });
    }).catch(function () { return ''; });
})()`
}

// which chat the tab has open (to bring it there for what still goes through its field)
const TAB_CHAT = 'window.appImManager && appImManager.chat ? String(appImManager.chat.peerId) : ""'

module.exports = { HISTORY, OLDER, SEND, SEND_FILES, TOPICS, READ, FULL_PICTURE, TAB_CHAT, DATA_HELPER, FIRST, STEP, MOST }
