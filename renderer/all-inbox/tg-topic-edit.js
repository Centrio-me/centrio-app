// Making and renaming a topic of a Telegram group with topics, from «Все мессенджеры» (Oleg, 3.15.1: «нельзя создать или
// переименовать тему»). The functions run in the Telegram tab (their text is put into the page script, chat-adapters.js),
// so they are plain ES5 and take what they need from the page: Telegram's own API through its managers. The newer API
// names the group as a peer (messages.*), the older one as a channel (channels.*); the other is tried when the page does
// not know the first. Exported as they are for the tests.

const { pageFunctions } = require('./page-functions')

/** a topic title as Telegram takes it: one line, at most 128 characters; '' when nothing is left */
function topicName(title) {
    return String(title == null ? '' : title).replace(/\s+/g, ' ').trim().slice(0, 128)
}

/** the id of the topic just made, from the updates Telegram answered with (the message that opens it), or 0 */
function madeTopicId(updates) {
    var list = updates && Array.isArray(updates.updates) ? updates.updates : []
    for (var i = 0; i < list.length; i++) {
        var u = list[i]
        var msg = u && u.message
        if (msg && msg.action && msg.action._ === 'messageActionTopicCreate' && msg.id) return Number(msg.id)
    }
    for (var j = 0; j < list.length; j++) if (list[j] && list[j]._ === 'updateMessageID' && list[j].id) return Number(list[j].id)
    return 0
}

/** what to tell the person about an error of Telegram: no rights, a bad name, too often, or something else */
function topicError(e) {
    var type = String((e && (e.type || e.message)) || e || '')
    if (/ADMIN|RIGHT|FORBIDDEN|PERMISSION|NOT_MODIFIED_RIGHT/i.test(type)) return 'rights'
    if (/TITLE|TOPIC_NAME|EMPTY/i.test(type)) return 'title'
    if (/FLOOD|SLOWMODE|TOO_MUCH/i.test(type)) return 'flood'
    if (/NOT_MODIFIED/i.test(type)) return 'same'
    return 'failed'
}

/**
 * The group this is about: the one chosen in «Все мессенджеры» (read by its id, window.__ciPeerOverride — it was checked to
 * have topics when it was read), else the one open in the tab
 */
function tabOrChosenChat() {
    var over = window.__ciPeerOverride
    if (over) return { peerId: over, isForum: true }
    return window.appImManager && window.appImManager.chat
}

/**
 * Runs in the Telegram tab. op: 'create' (a new topic named title) or 'rename' (topic topicId gets the name title).
 * Resolves { ok: true, id } or { ok: false, error } — never rejects.
 */
function tgTopicEdit(op, topicId, title) {
    var chat = tabOrChosenChat()
    var m = window.rootScope && window.rootScope.managers
    var name = topicName(title)
    if (!chat || !m || !m.apiManager || !(chat.isForum || chat.isForumTopic)) return Promise.resolve({ ok: false, error: 'nochat' })
    if (!name) return Promise.resolve({ ok: false, error: 'title' })
    var tid = Number(topicId) || 0
    if (op === 'rename' && !tid) return Promise.resolve({ ok: false, error: 'failed' })
    var peerId = chat.peerId
    var chatId = Math.abs(Number(peerId))
    var method = op === 'create' ? 'createForumTopic' : 'editForumTopic'
    var randomId = String(Math.floor(1e15 + Math.random() * 8e15))
    function params(where) {
        var p = op === 'create' ? { title: name, random_id: randomId } : { topic_id: tid, title: name }
        if (where.peer) p.peer = where.peer
        else p.channel = where.channel
        return p
    }
    function known(e) { return topicError(e) !== 'failed' }
    return Promise.resolve(m.appPeersManager.getInputPeerById(peerId)).then(function (peer) {
        return Promise.resolve(m.apiManager.invokeApi('messages.' + method, params({ peer: peer }))).catch(function (e) {
            // a page that does not know the newer method: the older one, with the group as a channel
            if (known(e)) throw e
            return Promise.resolve(m.appChatsManager.getChannelInput(chatId)).then(function (channel) {
                return m.apiManager.invokeApi('channels.' + method, params({ channel: channel }))
            })
        })
    }).then(function (updates) {
        // the page learns of the new topic or name at once, as when it is done in Telegram itself
        try { if (m.apiUpdatesManager && updates) m.apiUpdatesManager.processUpdateMessage(updates) } catch (e) {}
        return { ok: true, id: op === 'create' ? madeTopicId(updates) : tid }
    }).catch(function (e) {
        return { ok: false, error: topicError(e) }
    })
}

/** Runs in the Telegram tab: may the person make topics in the open group? true / false, null when it cannot be told */
function tgTopicRights() {
    var chat = tabOrChosenChat()
    var m = window.rootScope && window.rootScope.managers
    if (!chat || !m || !m.appChatsManager || !(chat.isForum || chat.isForumTopic)) return Promise.resolve(null)
    return Promise.resolve(m.appChatsManager.hasRights(Math.abs(Number(chat.peerId)), 'manage_topics'))
        .then(function (yes) { return yes === true ? true : yes === false ? false : null })
        .catch(function () { return null })
}

// what the person reads when Telegram said no
const TOPIC_ERRORS = {
    rights: 'Telegram не разрешает: нужны права на управление темами в этой группе',
    title: 'Название темы не подошло Telegram',
    flood: 'Telegram просит подождать немного и попробовать снова',
    same: 'Название не изменилось',
    nochat: 'Группа с темами больше не открыта',
    failed: 'Не получилось, Telegram не ответил. Попробуйте ещё раз'
}

// the text put into a page script: the functions above, as they are
const TOPIC_EDIT_HELPER = pageFunctions({ topicName, madeTopicId, topicError, tabOrChosenChat, tgTopicEdit, tgTopicRights })

module.exports = { topicName, madeTopicId, topicError, tabOrChosenChat, tgTopicEdit, tgTopicRights, TOPIC_ERRORS, TOPIC_EDIT_HELPER }
