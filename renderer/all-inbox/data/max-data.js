'use strict'
// «Все мессенджеры» 4.0, MAX: a chat is read and written by its id through MAX's own server, asked over the page's own
// socket (max-socket.js) — the tab keeps the chat it has, nothing is clicked, scrolled or typed in it. MAX's list in
// Centrio names a chat by its title (adapters.js reads MAX's list), so the title is turned into MAX's chat id with MAX's
// own chat list (opcode 53) and the names of the people of private chats (32). History 49, send 64, edit 67, delete 66,
// read 50, reactions 178/179, video address 83, file address 88 (opcodes as MAX's clients use them).
// Page scripts are plain ES5 strings.

const { entitiesOf } = require('../text-format')
const { MAX_SOCKET } = require('./max-socket')

const FIRST_MESSAGES = 40
const OLDER_STEP = 40
const MOST_MESSAGES = 1000
// the history is asked again at most this often when nothing new came from MAX (news make it at once)
const FRESH_MS = 15000
const LIST_FRESH_MS = 60000
const LIST_PAGES = 12
// a chat not found in the first pages: MAX's list is read further, up to this many pages
const LIST_PAGES_DEEP = 60
const MEDIA_MAX_BYTES = 100 * 1024 * 1024
const FILE_MAX_BYTES = 40 * 1024 * 1024
const REACTIONS = ['👍', '❤️', '😂', '🔥', '😮', '😢', '👏', '🙏']

const MAX_DATA_HELPER = `
var __mxd = window.__ciMxData || (window.__ciMxData = { chats: {}, people: {}, me: '', titles: {}, listAt: 0, listBusy: null, hist: {}, asking: {} });
// MAX's news (a new message, an edit, a delete, a read, a reaction) make that chat's history be asked again at once
(function () {
    var st = window.__ciMx || (window.__ciMx = { ws: null, seq: 60000, wait: {}, news: 0, hooked: false });
    st.onNews = function (f) {
        var p = f.payload || {}, id = p.chatId != null ? p.chatId : (p.message && p.message.chatId);
        // the words of a voice or round message, when MAX sends them later (its answer said «processing»)
        if (p.transcription != null && p.messageId != null) (__mxd.words || (__mxd.words = {}))[String(p.messageId)] = { text: String(p.transcription || ''), status: p.transcriptionStatus };
        function invalidate(h) {
            h.stale = true;
            // Even two identical messages in the same minute are different receipts.
            if (f.opcode === 128) {
                h.readPending = null;
                h.readAt = null;
                if (h.receipt) h.receipt.valid = false;
                h.receipt = null;
            }
        }
        if (id != null && __mxd.hist[id]) invalidate(__mxd.hist[id]);
        else if (id == null) for (var k in __mxd.hist) invalidate(__mxd.hist[k]);
        if (f.opcode === 128 || f.opcode === 135) __mxd.listAt = 0;
        // a file uploaded by us is ready on MAX's side (its message can be sent)
        if (f.opcode === 136 && p.fileId != null) (__mxd.ready || (__mxd.ready = {}))[String(p.fileId)] = 1;
    };
})();
// every way MAX may write a person's name: the name saved for them first (as MAX's list shows it), each as «name» and as
// «first last» (MAX's list showed the full saved name where «name» held only the first one, 2026-12-08)
function __mxdNames(p) {
    var ns = (p && p.names || []).slice().sort(function (a, b) { return (b && b.type === 'CUSTOM' ? 1 : 0) - (a && a.type === 'CUSTOM' ? 1 : 0); });
    var out = [];
    ns.forEach(function (n) {
        if (!n) return;
        [[n.firstName, n.lastName].filter(Boolean).join(' '), n.name, n.firstName].forEach(function (v) { v = String(v || '').replace(/\\s+/g, ' ').trim(); if (v && out.indexOf(v) < 0) out.push(v); });
    });
    return out;
}
function __mxdName(p) { return __mxdNames(p)[0] || ''; }
function __mxdOther(c) {
    var ids = Object.keys(c.participants || {});
    for (var i = 0; i < ids.length; i++) if (ids[i] !== __mxd.me) return ids[i];
    return __mxd.me;
}
function __mxdTitlesOf(c) {
    if (c.type !== 'DIALOG') return [String(c.title || '').replace(/\\s+/g, ' ').trim()];
    var other = __mxdOther(c);
    if (other === __mxd.me) return ['Избранное'];
    return __mxdNames(__mxd.people[other]);
}
function __mxdTitleOf(c) { return __mxdTitlesOf(c)[0] || ''; }
// names of people not known yet: asked in the background, the next read has them
function __mxdPeople(ids) {
    var want = [];
    ids.forEach(function (id) { id = String(id); if (id && !__mxd.people[id] && !__mxd.asking[id]) { __mxd.asking[id] = 1; want.push(Number(id)); } });
    if (!want.length) return Promise.resolve();
    var parts = [];
    for (var i = 0; i < want.length; i += 100) parts.push(want.slice(i, i + 100));
    return Promise.all(parts.map(function (part) {
        return __mxAsk(32, { contactIds: part }, 10000).then(function (r) {
            (r && r.contacts || []).forEach(function (p) { __mxd.people[String(p.id)] = p; });
            part.forEach(function (id) { delete __mxd.asking[String(id)]; });
        });
    }));
}
// MAX's chat list, page after page, and the title of every chat as MAX's list shows it
function __mxdList(force, deep) {
    if (__mxd.listBusy) return __mxd.listBusy;
    if (!force && Date.now() - __mxd.listAt < ${LIST_FRESH_MS}) return Promise.resolve(true);
    var most = deep ? ${LIST_PAGES_DEEP} : ${LIST_PAGES};
    var got = [], pages = 0;
    function page(marker) {
        return __mxAsk(53, { marker: marker }, 10000).then(function (r) {
            if (!r || r.error) return pages > 0;
            pages++;
            (r.chats || []).forEach(function (c) { got.push(c); });
            if (r.marker && pages < most && (r.chats || []).length) return page(r.marker);
            return true;
        });
    }
    __mxd.listBusy = page(Date.now()).then(function (ok) {
        if (!ok || !got.length) return false;
        got.forEach(function (c) { __mxd.chats[String(c.id)] = c; });
        // me: the one person in every private chat
        var dialogs = got.filter(function (c) { return c.type === 'DIALOG'; }), seen = {};
        dialogs.forEach(function (c) { Object.keys(c.participants || {}).forEach(function (id) { seen[id] = (seen[id] || 0) + 1; }); });
        if (!__mxd.me) { var mine = Object.keys(seen).filter(function (id) { return seen[id] === dialogs.length; }); if (mine.length === 1 || dialogs.length > 1) __mxd.me = mine[0] || ''; }
        return __mxdPeople(dialogs.map(__mxdOther)).then(function () {
            var titles = {};
            // the newest chats first: a name two chats share goes to the one higher in MAX's list
            var ids = Object.keys(__mxd.chats).sort(function (a, b) { return (__mxd.chats[b].lastEventTime || 0) - (__mxd.chats[a].lastEventTime || 0); });
            ids.forEach(function (id) { __mxdTitlesOf(__mxd.chats[id]).forEach(function (t) { if (t && !(t in titles)) titles[t] = __mxd.chats[id].id; }); });
            __mxd.titles = titles;
            // the same names compared by letters and digits only (an emoji, «ё», a double space or a capital letter in a
            // name kept a chat from being found: «Чат пока не открылся», owner 2026-12-08)
            var norm = {};
            Object.keys(titles).forEach(function (t) { var n = __mxdNorm(t); if (n && !(n in norm)) norm[n] = titles[t]; });
            __mxd.norm = norm;
            __mxd.listAt = Date.now();
            return true;
        });
    }).then(function (v) { __mxd.listBusy = null; return v; }, function () { __mxd.listBusy = null; return false; });
    return __mxd.listBusy;
}
function __mxdNorm(t) { return String(t || '').toLowerCase().replace(/ё/g, 'е').replace(/[^\\p{L}\\p{N}]/gu, ''); }
function __mxdKnown(key) {
    if (__mxd.titles[key] != null) return __mxd.titles[key];
    var n = __mxdNorm(key);
    return n && __mxd.norm && __mxd.norm[n] != null ? __mxd.norm[n] : null;
}
// the chat the tab has open, when it is the one asked for (its id is in the tab's address): asked from MAX by its id when
// MAX's list has not given it yet
function __mxdFromTab(key) {
    var m0 = /^\\/(-?[0-9]+)$/.exec(location.pathname);
    if (!m0) return Promise.resolve(null);
    var id = m0[1], n = __mxdNorm(key);
    function fits() { var c = __mxd.chats[id]; return c && __mxdTitlesOf(c).some(function (t) { return __mxdNorm(t) === n; }) ? c.id : null; }
    if (__mxd.chats[id]) return Promise.resolve(fits());
    return __mxAsk(48, { chatIds: [__mxdI64(id)] }, 8000).then(function (r) {
        var c = r && r.chats && r.chats[0];
        if (!c) return null;
        __mxd.chats[String(c.id)] = c;
        return (c.type === 'DIALOG' ? __mxdPeople([__mxdOther(c)]) : Promise.resolve()).then(fits);
    }, function () { return null; });
}
// the chat id of a chat of Centrio's list (its title), or of a chat id itself: by MAX's list (the name as MAX writes it,
// then by letters and digits only), by the chat open in the tab, and by MAX's whole list as the last way
function __mxdChatId(key) {
    if (typeof key === 'number') return Promise.resolve(key);
    key = String(key || '');
    if (/^-?[0-9]+$/.test(key)) return Promise.resolve(Number(key));
    key = key.replace(/\\s+/g, ' ').trim();
    var known = __mxdKnown(key);
    if (known != null) return Promise.resolve(known);
    function keep(id) { if (id != null) __mxd.titles[key] = id; return id; }
    return __mxdList(Date.now() - __mxd.listAt > 10000).then(function () {
        var id = __mxdKnown(key);
        if (id != null) return id;
        return __mxdFromTab(key).then(function (fromTab) {
            if (fromTab != null) return keep(fromTab);
            if (__mxd.deepAt && Date.now() - __mxd.deepAt < 60000) return null;
            __mxd.deepAt = Date.now();
            return __mxdList(true, true).then(function () { return keep(__mxdKnown(key)); });
        });
    });
}
function __mxdKey() { var o = window.__ciPeerOverride; return o != null && o !== 0 && o !== '' ? o : ''; }
function __mxdFind(chatId, id) {
    var h = __mxd.hist[chatId], list = h && h.msgs || [];
    for (var i = 0; i < list.length; i++) if (String(list[i].id) === String(id)) return list[i];
    return null;
}
// a picture of a message, kept by the message (not by its address): MAX gives the same photo a new signed address each
// time the history is asked again (after every news of the chat, typing too), and the picture already shown was
// dropped and loaded anew — «пропал — подгрузился — пропал» (Oleg, 3.17.0). A picture that failed keeps its tries.
function __mxdPic(key, url) {
    var had = __ciImg[key];
    if (had && had.data) return had.data;
    if (had && had.busy) return '';
    if (had && url && had.src !== url) had.src = url;
    if (url) __ciFetchPicture(key, url);
    var now = __ciImg[key];
    return now && now.data || '';
}
function __mxdI64(id) { return /^-?[0-9]+$/.test(String(id)) ? (String(id).length > 15 ? { i64: String(id) } : Number(id)) : id; }
// Never mix the local chat with an id from another chat. A forward may
// be downloadable either in this conversation or at its original source.
async function __mxdAttachment(chatId, m, src, request) {
    var got = await request(chatId, m.id).catch(function () { return null; });
    if (got || src === m) return got;
    var originalChat = m.link.chatId || src.chatId;
    var originalId = m.link.messageId || src.id;
    if (!originalChat || !originalId || (String(chatId) === String(originalChat) && String(m.id) === String(originalId))) return null;
    return request(originalChat, originalId).catch(function () { return null; });
}
function __mxdData(blob, name, cap) {
    if (!blob || !blob.size || blob.size > cap) return Promise.resolve(null);
    return new Promise(function (resolve) {
        var fr = new FileReader();
        fr.onload = function () { resolve({ data: String(fr.result), mime: blob.type || '', name: name || '' }); };
        fr.onerror = function () { resolve(null); };
        fr.readAsDataURL(blob);
    });
}
`

// the conversation as Centrio draws it, from MAX's messages
const BUILD = `
function __mxdClock(ms) { var d = new Date(ms); return ('0' + d.getHours()).slice(-2) + ':' + ('0' + d.getMinutes()).slice(-2); }
function __mxdDur(v) {
    // MAX reports milliseconds even for short clips. Older rows may already contain seconds.
    v = Number(v) || 0;
    if (v >= 1000) v /= 1000;
    v = Math.round(v);
    return v > 0 ? Math.floor(v / 60) + ':' + ('0' + (v % 60)).slice(-2) : '';
}
function __mxdSize(n) { if (!(n > 0)) return ''; if (n < 1024) return n + ' Б'; if (n < 1048576) return Math.round(n / 1024) + ' КБ'; return (n / 1048576).toFixed(1).replace('.', ',') + ' МБ'; }
function __mxdMarked(text, els) {
    var MARK = { STRONG: '**', EMPHASIZED: '__', UNDERLINE: '++', STRIKETHROUGH: '~~' };
    var list = (els || []).filter(function (e) { return e && MARK[e.type] && e.length > 0; });
    if (!list.length) return '';
    var at = {};
    list.forEach(function (e) {
        var m = MARK[e.type], s = Number(e.from) || 0, end = s + e.length;
        while (s < end && /\\s/.test(text.charAt(s))) s++;
        while (end > s && /\\s/.test(text.charAt(end - 1))) end--;
        if (end <= s) return;
        (at[s] = at[s] || { open: [], close: [] }).open.push(m);
        (at[end] = at[end] || { open: [], close: [] }).close.unshift(m);
    });
    var out = '';
    for (var i = 0; i <= text.length; i++) { if (at[i]) out += at[i].close.join('') + at[i].open.join(''); if (i < text.length) out += text.charAt(i); }
    return out;
}
function __mxdWave(w) {
    if (!w) return null;
    var a = [];
    if (typeof w === 'string') { try { var s = atob(w); for (var i = 0; i < s.length; i++) a.push(s.charCodeAt(i)); } catch (e) { return null; } }
    else if (w.length != null) a = Array.prototype.slice.call(w);
    else return null;
    var top = Math.max.apply(null, a.concat([1]));
    return a.slice(0, 200).map(function (v) { return Math.round(v * 31 / top); });
}
function __mxdLine(m) {
    if (!m) return '';
    if (m.text) return String(m.text);
    var a = (m.attaches || [])[0], t = a && a._type;
    return ({ PHOTO: 'Фото', VIDEO: 'Видео', AUDIO: 'Голосовое сообщение', FILE: a && a.name ? '📄 ' + a.name : 'Файл', STICKER: 'Стикер', CONTACT: 'Контакт', POLL: 'Опрос', SHARE: 'Ссылка', CALL: 'Звонок' })[t] || '';
}
function __mxdControl(a, who) {
    var ev = String(a.event || '').toLowerCase();
    var said = ({ 'new': 'создал(а) чат', add: 'добавил(а) участника', remove: 'удалил(а) участника', leave: 'вышел(а) из чата', title: 'изменил(а) название', icon: 'изменил(а) фото чата', joinbylink: 'присоединился(-ась) по ссылке', pin: 'закрепил(а) сообщение', system: '' })[ev];
    if (said === undefined) said = 'событие в чате';
    if (ev === 'title' && a.title) said = 'изменил(а) название на «' + a.title + '»';
    return said ? (who ? who + ' ' : '') + said : '';
}
function __mxdBuild(chatId, h) {
    var chat = __mxd.chats[String(chatId)] || {}, type = chat.type || 'DIALOG';
    var group = type === 'CHAT', channel = type === 'CHANNEL';
    var other = type === 'DIALOG' ? __mxdOther(chat) : '';
    var msgs = (h.msgs || []).slice().sort(function (a, b) { return (a.time || 0) - (b.time || 0); });
    var unknown = [];
    function who(id) { var p = __mxd.people[String(id)]; if (!p && id != null) unknown.push(id); return p; }
    function nameOf(id) { return __mxdName(who(id)); }
    // what the other side has read, in a private chat: MAX keeps it as the time of the last read in participants
    var readTill = other && chat.participants ? Number(chat.participants[other]) || 0 : 0;
    var out = [], lastGroupKey = '', groupN = 0;
    // one message MAX writes in a way we do not know never keeps the whole chat from showing: it is left out
    for (var i = 0; i < msgs.length; i++) { try {
        var m = msgs[i];
        if (m.status === 'REMOVED') continue;
        var isOut = __mxd.me ? String(m.sender) === __mxd.me : (type === 'DIALOG' && String(m.sender) !== other);
        if (channel) isOut = false;
        var fwd = m.link && m.link.type === 'FORWARD' && m.link.message ? m.link : null;
        var src = fwd ? fwd.message : m;
        var atts = src.attaches || [];
        var control = atts.filter(function (a) { return a._type === 'CONTROL'; })[0];
        if (control) {
            var note = __mxdControl(control, nameOf(m.sender));
            if (note) out.push({ id: 's' + m.id, kind: 'service', note: true, text: note.slice(0, 300), at: m.time || 0 });
            continue;
        }
        var text = String(src.text || '');
        var visual = atts.filter(function (a) { return (a._type === 'PHOTO' && a.baseUrl) || a._type === 'VIDEO'; });
        var first = visual[0] || atts.filter(function (a) { return a._type !== 'PHOTO'; })[0];
        var kind = 'text', media = '', mediaW = 0, mediaH = 0, name = '', size = '', duration = '', wave = null, round = false, phone = '', webpage = null, picture = '', poll = null, grid = null;
        if (visual.length === 1 && first._type === 'PHOTO') {
            kind = 'photo'; mediaW = first.width || 0; mediaH = first.height || 0;
            media = __mxdPic('mx:' + m.id, first.baseUrl);
            picture = 'mx:' + m.id;
        } else if (visual.length > 1) {
            kind = 'photo';
            var rows = [];
            for (var a0 = 0; a0 < visual.length;) {
                var left = visual.length - a0;
                var cols = left === 4 ? 2 : Math.min(left, 3);
                rows.push(visual.slice(a0, a0 + cols));
                a0 += cols;
            }
            grid = [];
            rows.forEach(function (row, ri) {
                row.forEach(function (p, ci) {
                    var video = p._type === 'VIDEO';
                    var vid = video ? String(p.videoId || p.id || '') : '';
                    var pk = 'mx:' + m.id + ':' + (video ? 'v' + vid : p.photoId);
                    grid.push({ key: pk, src: __mxdPic(pk, video ? p.thumbnail : p.baseUrl), picture: video ? '' : pk,
                        x: ci / row.length, y: ri / rows.length, w: 1 / row.length, h: 1 / rows.length, ratio: 1,
                        video: video, duration: video ? __mxdDur(p.duration) : '', mid: String(m.id), videoId: vid });
                });
            });
        } else if (first) {
            var t = first._type;
            if (t === 'VIDEO') {
                kind = 'video'; mediaW = first.width || 0; mediaH = first.height || 0; duration = __mxdDur(first.duration);
                round = first.videoType === 1 || (first.width && first.width === first.height && first.videoType != null && first.videoType !== 0);
                if (first.thumbnail) media = __mxdPic('mx:' + m.id, first.thumbnail);
            } else if (t === 'AUDIO') { kind = 'voice'; duration = __mxdDur(first.duration); wave = __mxdWave(first.wave); }
            else if (t === 'FILE') { kind = 'file'; name = first.name || 'Файл'; size = __mxdSize(first.size); }
            else if (t === 'STICKER') { kind = 'sticker'; if (first.url) media = __mxdPic('mx:' + m.id, first.url); }
            else if (t === 'CONTACT') { kind = 'contact'; name = first.name || [first.firstName, first.lastName].filter(Boolean).join(' ') || 'Контакт'; phone = first.phone ? String(first.phone) : ''; }
            else if (t === 'SHARE') { webpage = { url: first.url || '', site: '', title: first.title || '', text: String(first.description || '').slice(0, 300), image: '' }; if (!text) text = first.url || ''; }
            else if (t === 'POLL') { kind = 'text'; text = text || ('📊 ' + String(first.title || first.question || 'Опрос')); }
            else if (t === 'CALL') { kind = 'text'; text = text || (first.callType === 'VIDEO' ? '📹 Видеозвонок' : '📞 Звонок'); }
            else if (!text) text = 'Вложение';
        }
        if (kind === 'text' && !text && !webpage) continue;
        var reply = m.link && m.link.type === 'REPLY' && m.link.message ? m.link.message : null;
        var ri = m.reactionInfo, reactions = [];
        if (ri && ri.counters) reactions = ri.counters.map(function (c) { return c && c.reaction ? { e: String(c.reaction).slice(0, 8), n: String(c.count || 1), mine: ri.yourReaction === c.reaction } : null; }).filter(Boolean).slice(0, 8);
        var gk = group ? String(m.sender) : (isOut ? 'out' : 'in');
        if (gk !== lastGroupKey) { groupN++; lastGroupKey = gk; }
        var author = group && !isOut ? who(m.sender) : null;
        var avatar = '';
        if (author && author.baseUrl) avatar = __mxdPic('mxa:' + m.sender, author.baseUrl);
        out.push({
            id: String(m.id),
            at: m.time || 0,
            out: isOut,
            read: isOut && readTill >= (m.time || 0),
            kind: kind,
            author: group && !isOut ? __mxdName(author) : '',
            avatar: avatar,
            avatarKey: group && !isOut ? 'mxa' + m.sender : '',
            avatarText: '',
            group: group ? 'u' + m.sender + '_' + groupN : '',
            forwarded: fwd ? (fwd.chatName || nameOf(fwd.message.sender) || 'пересланное') : '',
            maxForward: !!(fwd && (fwd.chatId || src.chatId) && (fwd.messageId || src.id)),
            videoId: kind === 'video' ? String(first.videoId || first.id || '') : '',
            reply: reply ? __mxdLine(reply).slice(0, 140) : '',
            replyId: reply ? String(m.link.messageId || reply.id || '') : '',
            replyTitle: reply ? nameOf(reply.sender).slice(0, 80) : '',
            text: text,
            marked: __mxdMarked(text, src.elements),
            edited: m.status === 'EDITED',
            name: name, phone: phone, size: size, duration: duration,
            wave: wave,
            poll: poll,
            round: round,
            media: grid ? '' : media,
            mediaW: grid ? 0 : mediaW, mediaH: grid ? 0 : mediaH,
            album: grid,
            picture: grid ? '' : picture,
            reactions: reactions,
            webpage: webpage,
            time: __mxdClock(m.time || 0)
        });
    } catch (e) { __mxd.skipped = (__mxd.skipped || 0) + 1; } }
    if (unknown.length) __mxdPeople(unknown);
    var subtitle = '';
    if (group && chat.participantsCount) subtitle = chat.participantsCount + ' участников';
    else if (channel) subtitle = 'канал';
    return {
        title: __mxdTitleOf(chat),
        subtitle: subtitle,
        canWrite: !channel || String(chat.owner) === __mxd.me,
        messages: out,
        readTarget: h.anchor ? null : msgs.length ? String(chatId) + ':' + msgs[msgs.length - 1].id : '',
        readConfirmed: !!(msgs.length && !h.stale && h.readAt != null && h.readAt === msgs[msgs.length - 1].id && !(chat.newMessages > 0)),
        atEnd: !h.anchor,
        picturesLoading: (function () { var all = window.__centrioInboxImages || {}; for (var k in all) if (all[k] && all[k].busy) return true; return false; })(),
        atStart: !!h.atStart
    };
}
`

function maxData({ IMAGE_HELPER }) {
    const COMMON = `${MAX_SOCKET}${IMAGE_HELPER}${MAX_DATA_HELPER}`
    // a script for one chat: `key` is the chat as Centrio's list names it; `body` runs with chatId (MAX's id) known
    const forChat = (key, body) => `(function () {${COMMON}
        var key = ${JSON.stringify(String(key))};
        return __mxdChatId(key).then(function (chatId) {
            // a chat MAX's list does not know by this name: Centrio's window reads it from the tab the old way
            if (chatId == null) return __mxd.listAt ? { fallback: true, messages: null } : null;
            ${body}
        });
    })()`
    // a script for a message of the chat being read (its id comes through window.__ciPeerOverride, as for every message
    // action of Centrio's window)
    const forMessage = (body) => `(function () {${COMMON}
        var key = __mxdKey();
        if (key === '') return null;
        return __mxdChatId(key).then(function (chatId) {
            if (chatId == null) return null;
            ${body}
        });
    })()`

    return {
        // SEND and SEND_FILES carry the original id directly, without a click in MAX's tab.
        repliesById: true,
        // Resolve only the forward actually present in this conversation. MAX's
        // message IDs must survive the round trip without Number conversion.
        SOURCE: (key, id) => forChat(key, `
            var row = __mxdFind(chatId, ${JSON.stringify(String(id))});
            var link = row && row.link, src = link && link.message;
            if (!src || link.type !== 'FORWARD') return null;
            var peer = String(link.chatId || src.chatId || ''), mid = String(link.messageId || src.id || '');
            if (!/^-?[0-9]{1,15}$/.test(peer) || !/^-?[0-9]{1,20}$/.test(mid)) return null;
            function describe(c) {
                if (!c || String(c.id) !== peer || c.type !== 'CHANNEL') return null;
                __mxd.chats[peer] = c;
                return { peer: peer, mid: mid, title: __mxdTitleOf(c) || 'Канал', time: Number(src.time) || 0 };
            }
            if (__mxd.chats[peer]) return describe(__mxd.chats[peer]);
            return __mxAsk(48, { chatIds: [__mxdI64(peer)] }, 8000).then(function (r) {
                return describe(r && !r.error && r.chats && r.chats[0]);
            });`),
        HISTORY: (key, _thread, anchor = 0) => forChat(key, `${BUILD}
            var anchor = ${Number.isSafeInteger(anchor) && anchor > 0 ? anchor : 0};
            var previous = __mxd.hist[chatId];
            if (previous && (previous.anchor || 0) !== anchor) delete __mxd.hist[chatId];
            var h = __mxd.hist[chatId] || (__mxd.hist[chatId] = { anchor: anchor, limit: ${FIRST_MESSAGES}, msgs: null, at: 0, stale: true, busy: false, busyAt: 0, atStart: false });
            if (!__mxd.listAt) __mxdList(false);
            if (h.msgs && !h.stale && Date.now() - h.at < ${FRESH_MS}) return __mxdBuild(chatId, h);
            if (h.busy && Date.now() - h.busyAt < 12000) return h.msgs ? __mxdBuild(chatId, h) : null;
            h.busy = true; h.busyAt = Date.now(); h.stale = false;
            return __mxAsk(49, { chatId: __mxdI64(chatId), from: anchor ? anchor + 1 : Date.now() + 60000, forward: anchor ? 20 : 0, backward: h.limit, getMessages: true }, 10000).then(function (r) {
                h.busy = false;
                if (!r || r.error || !Array.isArray(r.messages)) { h.stale = true; return h.msgs ? __mxdBuild(chatId, h) : null; }
                // A cached empty result cannot serve as its own confirmation.
                // Ask MAX again before dropping the last nonempty history.
                if (!r.messages.length && h.msgs && h.msgs.length && !h.emptySeen) {
                    h.emptySeen = true; h.stale = true;
                    return __mxdBuild(chatId, h);
                }
                h.emptySeen = false;
                h.msgs = r.messages;
                h.at = Date.now();
                h.atStart = (anchor ? h.msgs.filter(function (m) { return m.time <= anchor; }).length : h.msgs.length) < h.limit;
                return __mxdBuild(chatId, h);
            });`),
        OLDER: (key) => forChat(key, `
            var h = __mxd.hist[chatId];
            if (!h || h.atStart || h.limit >= ${MOST_MESSAGES}) return false;
            h.limit += ${OLDER_STEP}; h.stale = true;
            return true;`),
        // MAX's own «read» up to the newest message, when the chat has something unread
        READ: (key, _thread, target = null) => forChat(key, `
            var c = __mxd.chats[String(chatId)], h = __mxd.hist[chatId];
            function newest() {
                return h && h.msgs && h.msgs.length ? h.msgs.reduce(function (a, b) { return (b.time || 0) >= (a.time || 0) ? b : a; }) : null;
            }
            var last = newest(), target = ${JSON.stringify(target)};
            if (!last || h.anchor || h.stale || h.readPending || (target != null && target !== String(chatId) + ':' + last.id)) return false;
            if (h.readAt === last.id && !(c && c.newMessages > 0)) return false;
            var entry = window.__ciMaxChats && window.__ciMaxChats[key];
            var pending = h.readPending = {};
            return __mxAsk(50, { type: 'READ_MESSAGE', chatId: __mxdI64(chatId), messageId: __mxdI64(last.id), mark: Date.now() }, 8000).then(function (r) {
                if (h.readPending !== pending) return false;
                h.readPending = null;
                var now = newest();
                if (!r || r.error || !now || now.id !== last.id) return false;
                h.readAt = last.id;
                if (c) c.newMessages = 0;
                if (entry && entry.row && entry.row.unread && window.__ciMaxChats[key] === entry) {
                    // A tiny shared token, so history never retains a discarded row and its avatar.
                    h.receipt = entry.receipt = { valid: true };
                }
                return true;
            });`),
        // the message goes to the chat by its id; Telegram-style marks come as MAX's elements
        SEND: (key, text, opts = {}) => forChat(key, `
            var ENT = { messageEntityBold: 'STRONG', messageEntityItalic: 'EMPHASIZED', messageEntityUnderline: 'UNDERLINE', messageEntityStrike: 'STRIKETHROUGH' };
            var ents = ${JSON.stringify(opts.entities || [])};
            var elements = ents.filter(function (e) { return ENT[e._]; }).map(function (e) { return { type: ENT[e._], from: e.offset, length: e.length }; });
            var cid = Math.max(Date.now(), (window.__ciMxCid || 0) + 1); window.__ciMxCid = cid;
            var message = { text: ${JSON.stringify(String(text || ''))}, cid: cid, elements: elements, attaches: [] };
            var reply = ${JSON.stringify(String(opts.replyTo || ''))};
            if (reply) message.link = { type: 'REPLY', messageId: __mxdI64(reply) };
            if (!window.__ciMx || !window.__ciMx.ws) { __mxSock(); return 'missing'; }
            return __mxAsk(64, { chatId: __mxdI64(chatId), message: message, notify: true }, 12000).then(function (r) {
                var h = __mxd.hist[chatId]; if (h) h.stale = true;
                return r == null ? 'unsure' : !r.error;
            });`),
        // photos and files sent by MAX's own uploads (80 photo, 87 file, as its clients do): nothing is typed or dropped into
        // the tab. Photos side by side go as one message; a file always goes as a message of its own — MAX refuses a message
        // with two files, or a file and a photo («proto.payload», checked live 2026-12-08). The words and the answer go with
        // the first. Everything is uploaded before anything is sent, so a failed upload sends nothing ('failed': Centrio may
        // try the tab's way); once one message went, a later failure says 'unsure' and nothing is sent again
        SEND_FILES: (key, files, caption, asFile, replyTo) => forChat(key, `
            var files = ${JSON.stringify(files || [])}, formatted = ${JSON.stringify(entitiesOf(String(caption || '')))}, asDoc = ${asFile ? 'true' : 'false'};
            var reply = ${JSON.stringify(String(replyTo || ''))};
            if (!window.__ciMx || !window.__ciMx.ws) { __mxSock(); return 'missing'; }
            if (!files.length) return 'failed';
            var ready = __mxd.ready || (__mxd.ready = {});
            function blobOf(f) { var bin = atob(f.data), bytes = new Uint8Array(bin.length); for (var k = 0; k < bin.length; k++) bytes[k] = bin.charCodeAt(k); return new Blob([bytes], { type: f.mime || 'application/octet-stream' }); }
            function sleep(ms) { return new Promise(function (r) { setTimeout(r, ms); }); }
            function photo(f) {
                return __mxAsk(80, { count: 1, profile: false }, 10000).then(function (r) {
                    if (!r || r.error || !r.url) throw new Error('photo url');
                    var fd = new FormData(); fd.append('file', blobOf(f), f.name || 'photo.jpg');
                    return fetch(r.url, { method: 'POST', body: fd }).then(function (res) { if (!res.ok) throw new Error('photo upload ' + res.status); return res.json(); }).then(function (j) {
                        var ph = j && j.photos || {}, ids = Object.keys(ph), q = /[?&](?:photos|photoIds)=([^&]+)/.exec(r.url);
                        var id = q ? decodeURIComponent(q[1]) : ids[0], got = ph[id] || (ids.length === 1 ? ph[ids[0]] : null);
                        if (!got || !got.token) throw new Error('photo token');
                        return { _type: 'PHOTO', photoToken: got.token };
                    });
                });
            }
            // two asks for a file's address one right after the other: MAX answered the second with nothing (live 2026-12-08)
            function fileUrl(n) {
                return __mxAsk(87, { count: 1 }, 10000).then(function (r) {
                    var info = r && r.info && r.info[0];
                    if (info && info.url && info.fileId != null) return info;
                    if (n < 4) return sleep(1500 * (n + 1)).then(function () { return fileUrl(n + 1); });
                    throw new Error('file url');
                });
            }
            function file(f) {
                return fileUrl(0).then(function (info) {
                    var b = blobOf(f);
                    return fetch(info.url, { method: 'POST', headers: { 'Content-Disposition': 'attachment; filename=' + encodeURIComponent(f.name || 'file'), 'Content-Range': '0-' + (b.size - 1) + '/' + b.size }, body: b }).then(function (res) {
                        if (!res.ok) throw new Error('file upload ' + res.status);
                        // MAX says when the file is ready (136); the message is sent anyway after a while, and asked again while
                        // MAX answers that it is not ready
                        var until = Date.now() + 20000;
                        return (function wait() { return ready[String(info.fileId)] || Date.now() > until ? null : sleep(500).then(wait); })();
                    }).then(function () { return { _type: 'FILE', fileId: __mxdI64(info.fileId) }; });
                });
            }
            var attaches = [], chain = Promise.resolve();
            files.forEach(function (f) { chain = chain.then(function () { return (!asDoc && /^image\\/(jpeg|png|gif|webp|bmp)$/.test(f.mime) ? photo(f) : file(f)).then(function (a) { attaches.push(a); }); }); });
            return chain.then(function () {
                // photos in a row share a message (up to 10, as an album); each file is a message of its own
                var groups = [];
                attaches.forEach(function (a) {
                    var last = groups[groups.length - 1];
                    if (a._type === 'PHOTO' && last && last[0]._type === 'PHOTO' && last.length < 10) last.push(a);
                    else groups.push([a]);
                });
                function sendOne(list, first) {
                    var cid = Math.max(Date.now(), (window.__ciMxCid || 0) + 1); window.__ciMxCid = cid;
                    var kinds = { messageEntityBold: 'STRONG', messageEntityItalic: 'EMPHASIZED', messageEntityUnderline: 'UNDERLINE', messageEntityStrike: 'STRIKETHROUGH' };
                    var marks = formatted.entities.map(function (e) { return { type: kinds[e._], from: e.offset, length: e.length }; });
                    var message = { text: first ? formatted.text : '', cid: cid, elements: first ? marks : [], attaches: list };
                    if (first && reply) message.link = { type: 'REPLY', messageId: __mxdI64(reply) };
                    function send(n) {
                        return __mxAsk(64, { chatId: __mxdI64(chatId), message: message, notify: true }, 20000).then(function (r) {
                            if (r && r.error && /not.ready/i.test(r.error) && n < 15) return sleep(2000).then(function () { return send(n + 1); });
                            if (r === null) return 'unsure';
                            if (r && r.error) { window.__ciMxErr = { at: Date.now(), e: 'send: ' + String(r.error).slice(0, 100) }; return 'failed'; }
                            return true;
                        });
                    }
                    return send(0);
                }
                var sent = 0;
                function next(i) {
                    if (i >= groups.length) return true;
                    return sendOne(groups[i], i === 0).then(function (r) {
                        if (r !== true) return sent ? 'unsure' : r;
                        sent++;
                        return next(i + 1);
                    });
                }
                return next(0).then(function (r) { var h = __mxd.hist[chatId]; if (h) h.stale = true; return r; });
            }, function (e) { window.__ciMxErr = { at: Date.now(), e: String(e && e.message || e).slice(0, 120) }; return 'failed'; });`),
        TAB_CHAT: `(function () {${MAX_SOCKET}${MAX_DATA_HELPER}
            var m0 = /^\\/(-?[0-9]+)$/.exec(location.pathname);
            if (!m0) return '';
            var id = Number(m0[1]), c = __mxd.chats[String(id)];
            // the name Centrio's list gives this chat, if it is one of the ways MAX writes it
            var titles = c ? __mxdTitlesOf(c) : [], want = window.__ciPeerOverride;
            return want && titles.indexOf(String(want)) >= 0 ? String(want) : (titles[0] || '');
        })()`,
        // message actions of the chat being read, by MAX's message id
        actions: {
            EDIT: (id, text, entities) => forMessage(`
                var m = __mxdFind(chatId, ${JSON.stringify(String(id))});
                // a message with a photo or a file keeps it: such an edit is left to MAX itself
                if (!m || (m.attaches || []).some(function (a) { return !a || a._type !== 'SHARE'; })) return false;
                var ENT = { messageEntityBold: 'STRONG', messageEntityItalic: 'EMPHASIZED', messageEntityUnderline: 'UNDERLINE', messageEntityStrike: 'STRIKETHROUGH' };
                var elements = ${JSON.stringify(entities || [])}.filter(function (e) { return ENT[e._]; }).map(function (e) { return { type: ENT[e._], from: e.offset, length: e.length }; });
                return __mxAsk(67, { chatId: __mxdI64(chatId), messageId: __mxdI64(m.id), text: ${JSON.stringify(String(text || ''))}, elements: elements, attachments: [] }, 10000).then(function (r) {
                    var h = __mxd.hist[chatId]; if (h) h.stale = true;
                    return !!(r && !r.error);
                });`),
            DELETE: (id, forAll) => forMessage(`
                var m = __mxdFind(chatId, ${JSON.stringify(String(id))});
                if (!m) return false;
                return __mxAsk(66, { chatId: __mxdI64(chatId), messageIds: [__mxdI64(m.id)], forMe: ${forAll ? 'false' : 'true'} }, 10000).then(function (r) {
                    var h = __mxd.hist[chatId]; if (h) h.stale = true;
                    return !!(r && !r.error);
                });`),
            // a reaction: the same one again takes it away, as in MAX
            REACT: (id, emoji) => forMessage(`
                var m = __mxdFind(chatId, ${JSON.stringify(String(id))});
                if (!m) return false;
                var e = ${JSON.stringify(String(emoji || ''))};
                var mine = m.reactionInfo && m.reactionInfo.yourReaction === e;
                var ask = mine ? __mxAsk(179, { chatId: __mxdI64(chatId), messageId: __mxdI64(m.id) }, 10000) : __mxAsk(178, { chatId: __mxdI64(chatId), messageId: __mxdI64(m.id), reaction: { reactionType: 'EMOJI', id: e } }, 10000);
                return ask.then(function (r) {
                    var h = __mxd.hist[chatId]; if (h) h.stale = true;
                    return !!(r && !r.error);
                });`),
            REACTIONS: REACTIONS,
            // the words of a voice or round message, as MAX's own «Aa» asks for them (its client asks again every 2 s, up
            // to 5 times, while MAX says it is still working; 3 = the media is not ready yet). Opcode 202, as MAX's clients use it.
            TRANSCRIBE: (id) => forMessage(`
                var m = __mxdFind(chatId, ${JSON.stringify(String(id))});
                if (!m) return null;
                var src = m.link && m.link.type === 'FORWARD' && m.link.message ? m.link.message : m;
                var a = (src.attaches || []).filter(function (x) { return x._type === 'AUDIO' || x._type === 'VIDEO'; })[0];
                var mediaId = a && (a.audioId || a.videoId || a.id);
                if (!mediaId) return null;
                var mid = String(src.id || m.id), words = __mxd.words || (__mxd.words = {});
                function ask(n) {
                    var heard = words[mid];
                    if (heard && heard.status === 1) return Promise.resolve(heard.text || null);
                    if (heard && heard.status === 2) return Promise.resolve(null);
                    return __mxAsk(202, { chatId: __mxdI64(chatId), messageId: __mxdI64(mid), mediaId: __mxdI64(mediaId) }, 10000).then(function (r) {
                        if (r && r.transcription) return String(r.transcription).slice(0, 4000);
                        if (!r || r.error || r.transcriptionStatus === 2 || n >= 7) return (words[mid] && words[mid].text) || null;
                        return new Promise(function (res) { setTimeout(res, 2000); }).then(function () { return ask(n + 1); });
                    });
                }
                return ask(0);`),
            // a voice message or a video: its file, from MAX's own address of it
            MEDIA: (id, videoId) => forMessage(`
                var m = __mxdFind(chatId, ${JSON.stringify(String(id))});
                if (!m) return null;
                var src = m.link && m.link.type === 'FORWARD' && m.link.message ? m.link.message : m;
                var selected = ${JSON.stringify(String(videoId || ''))};
                var files = (src.attaches || []).filter(function (x) {
                    if (selected) return x._type === 'VIDEO' && String(x.videoId || x.id) === selected;
                    return x._type === 'AUDIO' || x._type === 'VIDEO';
                });
                if (files.length !== 1) return null;
                var a = files[0];
                async function load(url) {
                    if (!/^https:/i.test(url)) return null;
                    var res = await fetch(url, { credentials: 'omit' });
                    if (!res.ok || (res.headers && Number(res.headers.get('content-length')) > ${MEDIA_MAX_BYTES})) return null;
                    var blob = await res.blob();
                    if (a._type === 'VIDEO') {
                        // Codecs in the HTTP header are not part of the media type accepted by the player.
                        var mime = blob.type.split(';')[0].trim();
                        // Expired links can return a 200 error document labelled video/mp4.
                        // Keep trying the other encodings or the forwarded post's source.
                        var prefix = (await blob.slice(0, 96).text()).trimStart();
                        if (/^(?:<!doctype|<html|<[?]xml|<error|[{}]"|#EXTM3U)/i.test(prefix)) return null;
                        if (!/^video[/][a-z0-9.+_-]+$/i.test(mime)) {
                            if (await blob.slice(4, 8).text() !== 'ftyp') return null;
                            mime = 'video/mp4';
                        }
                        if (mime !== blob.type) blob = blob.slice(0, blob.size, mime);
                    }
                    return __mxdData(blob, '', ${MEDIA_MAX_BYTES});
                }
                if (a._type === 'AUDIO') return load(a.url).catch(function () { return null; });
                async function video(chat, message) {
                    var request = { chatId: __mxdI64(chat), messageId: __mxdI64(message), videoId: __mxdI64(a.videoId || a.id) };
                    if (typeof a.token === 'string' && a.token) request.token = a.token;
                    var r = await __mxAsk(83, request, 10000);
                    if (!r || r.error) return null;
                    if (r.urls && typeof r.urls === 'object') r = Object.assign({}, r.urls, r);
                    var keys = Object.keys(r).filter(function (k) { return /^MP4_[0-9]+$/i.test(k); });
                    keys.sort(function (a, b) { return Number(b.slice(4)) - Number(a.slice(4)); });
                    var urls = new Set(keys.concat('url', 'dynamicUrl').map(function (k) { return r[k]; }));
                    for (var url of urls) {
                        if (typeof url !== 'string') continue;
                        var data = await load(url).catch(function () { return null; });
                        if (data) return data;
                    }
                    return null;
                }
                return __mxdAttachment(chatId, m, src, video);`),
            FILE: (id) => forMessage(`
                var m = __mxdFind(chatId, ${JSON.stringify(String(id))});
                if (!m) return null;
                var src = m.link && m.link.type === 'FORWARD' && m.link.message ? m.link.message : m;
                var a = (src.attaches || []).filter(function (x) { return x._type === 'FILE'; })[0];
                if (!a || !a.fileId || Number(a.size) > ${FILE_MAX_BYTES}) return null;
                return __mxdAttachment(chatId, m, src, async function (chat, message) {
                    var r = await __mxAsk(88, { chatId: __mxdI64(chat), messageId: __mxdI64(message), fileId: __mxdI64(a.fileId) }, 10000);
                    var url = r && typeof r.url === 'string' ? r.url : '';
                    if (!/^https:/i.test(url)) return null;
                    var res = await fetch(url, { credentials: 'omit' });
                    if (!res.ok || (res.headers && Number(res.headers.get('content-length')) > ${FILE_MAX_BYTES})) return null;
                    var blob = await res.blob();
                    var mime = blob.type.split(';')[0].trim();
                    if (!mime || mime !== blob.type) blob = blob.slice(0, blob.size, mime || 'application/octet-stream');
                    return __mxdData(blob, a.name || '', ${FILE_MAX_BYTES});
                });`)
        }
    }
}

module.exports = { maxData, MAX_DATA_HELPER }
