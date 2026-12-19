'use strict'
// «Все мессенджеры» (3.8.3 speed check): the lists were read every 2 seconds with every avatar as a data URL —
// Telegram alone gave ~0.9 MB each time, the same pictures again and again. Now the tab sends an avatar once per
// session; after that only «@key» comes, and our side fills it from what it already has. A key we do not have (an
// answer lost on the way) is reported, and the caller starts a new session so everything comes again.

/** wraps a list page script: each data: avatar crosses once per session and per picture */
function withListMemo(listScript, session) {
    return `(function () {
        var s = ${JSON.stringify(String(session))};
        var memo = window.__ciListSent && window.__ciListSent.s === s ? window.__ciListSent : (window.__ciListSent = { s: s, k: Object.create(null) });
        var list = ${listScript};
        function compact(rows) {
            if (!Array.isArray(rows)) return rows;
            return rows.map(function(c) {
                var v = c && c.avatar;
                if (typeof v !== 'string' || v.indexOf('data:') !== 0) return c;
                var key = String(c.key);
                if (memo.k[key] === v) return Object.assign({},c,{avatar:'@'+key});
                memo.k[key] = v;
                return c;
            });
        }
        return list && typeof list.then === 'function' ? list.then(compact) : compact(list);
    })()`
}

/**
 * @param {Array<object>|null} chats a list as it came from the tab
 * @param {Map<string, string>} cache avatars already received, by chat key
 * @returns {{ chats: Array<object>|null, missing: boolean }}
 */
function resolveListAvatars(chats, cache) {
    if (!Array.isArray(chats)) return { chats, missing: false }
    let missing = false
    const out = chats.map((c) => {
        const v = c && c.avatar
        // a row read while its picture was still loading (MAX draws its list anew on every scroll, and its pictures come
        // a moment later) keeps the picture it had: most MAX chats showed letters instead of photos (owner's PC, 2026-12-07)
        if (typeof v !== 'string' || !v) {
            const had = c && c.key != null && !c.icon ? cache.get(String(c.key)) : ''
            return had ? { ...c, avatar: had } : c
        }
        if (v.startsWith('@')) {
            const have = cache.get(v.slice(1))
            if (have) return { ...c, avatar: have }
            missing = true
            return { ...c, avatar: '' }
        }
        if (v.startsWith('data:') || v.startsWith('https:')) cache.set(String(c.key), v)
        return c
    })
    return { chats: out, missing }
}

module.exports = { withListMemo, resolveListAvatars }
