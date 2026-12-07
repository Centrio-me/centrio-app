const test = require('node:test')
const assert = require('node:assert/strict')
const vm = require('node:vm')
const T = require('../../renderer/all-inbox/tg-topic-edit')
const { chatAdapterFor } = require('../../renderer/all-inbox/chat-adapters')

const tg = chatAdapterFor('telegram')
const parses = (code) => { new vm.Script(code); return true }

// a Telegram tab with a group with topics: its managers answer as the page would, and remember what was asked
function page({ fail = {}, rights = true } = {}) {
    const asked = []
    const processed = []
    global.window = {
        appImManager: { chat: { peerId: -777, isForum: true } },
        rootScope: {
            managers: {
                appPeersManager: { getInputPeerById: async (id) => ({ _: 'inputPeerChannel', id }) },
                appChatsManager: {
                    getChannelInput: async (id) => ({ _: 'inputChannel', id }),
                    hasRights: async (id, right) => { asked.push(['rights', id, right]); return rights }
                },
                apiManager: {
                    invokeApi: async (method, params) => {
                        asked.push([method, params])
                        if (fail[method]) throw fail[method]
                        return { _: 'updates', updates: [{ _: 'updateMessageID', id: 501 }, { _: 'updateNewChannelMessage', message: { id: 501, action: { _: 'messageActionTopicCreate' } } }] }
                    }
                },
                apiUpdatesManager: { processUpdateMessage: (u) => processed.push(u) }
            }
        }
    }
    return { asked, processed }
}

test.afterEach(() => { delete global.window })

test('a topic name is one line of at most 128 characters', () => {
    assert.equal(T.topicName('  Работа\n  и   дом  '), 'Работа и дом')
    assert.equal(T.topicName('x'.repeat(200)).length, 128)
    assert.equal(T.topicName(null), '')
})

test('the new topic id comes from the message that opens it', () => {
    assert.equal(T.madeTopicId({ updates: [{ _: 'updateNewChannelMessage', message: { id: 42, action: { _: 'messageActionTopicCreate' } } }] }), 42)
    assert.equal(T.madeTopicId({ updates: [{ _: 'updateMessageID', id: 9 }] }), 9)
    assert.equal(T.madeTopicId(null), 0)
})

test('Telegram errors become words for the person', () => {
    assert.equal(T.topicError({ type: 'CHAT_ADMIN_REQUIRED' }), 'rights')
    assert.equal(T.topicError({ type: 'TOPIC_TITLE_EMPTY' }), 'title')
    assert.equal(T.topicError({ type: 'FLOOD_WAIT_30' }), 'flood')
    assert.equal(T.topicError({ type: 'TOPIC_NOT_MODIFIED' }), 'same')
    assert.equal(T.topicError(new Error('boom')), 'failed')
    for (const k of ['rights', 'title', 'flood', 'same', 'nochat', 'failed']) assert.ok(T.TOPIC_ERRORS[k])
})

test('a new topic is made in the open group and its id is given back', async () => {
    const { asked, processed } = page()
    const res = await T.tgTopicEdit('create', '', '  Новости ')
    assert.deepEqual(res, { ok: true, id: 501 })
    assert.equal(asked[0][0], 'messages.createForumTopic')
    assert.equal(asked[0][1].title, 'Новости')
    assert.deepEqual(asked[0][1].peer, { _: 'inputPeerChannel', id: -777 })
    assert.match(asked[0][1].random_id, /^\d{16}$/)
    assert.equal(processed.length, 1)
})

test('a page that does not know the newer method uses the older one with the group as a channel', async () => {
    const { asked } = page({ fail: { 'messages.editForumTopic': new Error('Method not found') } })
    const res = await T.tgTopicEdit('rename', '12', 'Склад')
    assert.deepEqual(res, { ok: true, id: 12 })
    assert.deepEqual(asked.map((a) => a[0]), ['messages.editForumTopic', 'channels.editForumTopic'])
    assert.deepEqual(asked[1][1], { topic_id: 12, title: 'Склад', channel: { _: 'inputChannel', id: 777 } })
})

test('no rights is said, and the older method is not tried for it', async () => {
    const { asked } = page({ fail: { 'messages.createForumTopic': { type: 'CHAT_ADMIN_REQUIRED' } } })
    assert.deepEqual(await T.tgTopicEdit('create', '', 'A'), { ok: false, error: 'rights' })
    assert.equal(asked.length, 1)
})

test('nothing is asked without a name, a topic or a group with topics', async () => {
    const { asked } = page()
    assert.deepEqual(await T.tgTopicEdit('create', '', '   '), { ok: false, error: 'title' })
    assert.deepEqual(await T.tgTopicEdit('rename', '', 'A'), { ok: false, error: 'failed' })
    global.window.appImManager.chat.isForum = false
    assert.deepEqual(await T.tgTopicEdit('create', '', 'A'), { ok: false, error: 'nochat' })
    assert.equal(asked.length, 0)
})

test('the right to manage topics is asked of the page', async () => {
    const { asked } = page({ rights: false })
    assert.equal(await T.tgTopicRights(), false)
    assert.deepEqual(asked[0], ['rights', 777, 'manage_topics'])
    page({ rights: true })
    assert.equal(await T.tgTopicRights(), true)
    global.window = {} // a page with no open chat
    assert.equal(await T.tgTopicRights(), null)
})

test('the page scripts are valid JavaScript and take the topic by its digits only', () => {
    assert.equal(parses(tg.TOPIC_RIGHTS), true)
    assert.equal(parses(tg.TOPIC_EDIT('create', '', 'Новая')), true)
    const hostile = tg.TOPIC_EDIT('rename', '1);alert(1);//', '"); alert(2); ("`${x}`')
    assert.equal(parses(hostile), true)
    assert.ok(hostile.includes('tgTopicEdit("rename", "11", '))
    assert.ok(!/\balert\(1\)/.test(hostile))
})

test('the page script runs the same functions the tests check', async () => {
    const { asked } = page()
    const res = await vm.runInNewContext(tg.TOPIC_EDIT('create', '', 'Из скрипта'), { window: global.window, Promise, String, Number, Math, Array })
    assert.equal(res.ok, true)
    assert.equal(asked[0][1].title, 'Из скрипта')
})
