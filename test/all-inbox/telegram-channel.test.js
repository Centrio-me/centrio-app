const test = require('node:test')
const assert = require('node:assert/strict')
const vm = require('node:vm')
const { parseChannelLink, resolveChannelScript } = require('../../renderer/all-inbox/telegram-channel')

test('Telegram post links preserve their channel and post, including previews and private posts', () => {
    assert.deepEqual(parseChannelLink('https://t.me/News_room/73?single'), { username: 'News_room', post: 73 })
    assert.deepEqual(parseChannelLink('https://telegram.me/s/News_room/9'), { username: 'News_room', post: 9 })
    assert.deepEqual(parseChannelLink('https://t.me/c/3012345678/91'), { channel: 3012345678, post: 91 })
    assert.deepEqual(parseChannelLink('https://t.me/newsroom'), { username: 'newsroom', post: 0 })
    assert.deepEqual(parseChannelLink('https://web.telegram.org/k/#@newsroom'), { username: 'newsroom', post: 0 })
})

test('links for invitations, comments, bots, other sites or invalid ids keep their ordinary target', () => {
    for (const url of ['https://t.me.evil.org/name/1','https://user@t.me/name/1','https://t.me:555/name/1',
        'https://t.me/share/url?url=x', 'https://t.me/+abcdef', 'https://t.me/joinchat/invite',
        'https://t.me/name/5?comment=42', 'https://t.me/ServiceBot?start=arg', 'https://t.me/c/0/1',
        'https://t.me/name/0','https://t.me/name/3/4', 'https://t.me/c/99999999999999999/12', 'javascript:alert(1)']) {
        assert.equal(parseChannelLink(url), null, url)
    }
})

test('resolution uses only the current Telegram account, checks the channel, converts post numbers and never navigates the tab', async () => {
    const channel = { _: 'channel', id: 512, title: 'Новости', pFlags: { broadcast: true } }
    const managers = {
        appUsersManager: { resolveUsername: async name => name === 'user' ? { _: 'user', id: 123 } : channel },
        appChatsManager: { getChat: async id => id === 512 ? channel : null },
        appMessagesIdsManager: { generateMessageId: async (id, ch) => ch === 512 ? id + 100000 : 0 }
    }
    const run = async target => JSON.parse(JSON.stringify(await vm.runInNewContext(resolveChannelScript(target), { window: { rootScope: { managers } } })))
    assert.deepEqual(await run({ username: 'newsroom', post: 11 }), { peer: -512, title: 'Новости', mid: 100011 })
    assert.deepEqual(await run({ channel: 512, post: 0 }), { peer: -512, title: 'Новости', mid: 0 })
    assert.equal(await run({ channel: 900, post: 11 }), null)
    assert.equal(await run({ username: 'user', post: 0 }), false)
    channel.pFlags = { megagroup: true }
    assert.equal(await run({ channel: 512, post: 9 }), false)
})
