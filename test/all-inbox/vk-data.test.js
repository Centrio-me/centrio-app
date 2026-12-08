// «Все мессенджеры» 4.0: a VK conversation is read and written by its id through VK's own API caller on the page
// (vk.js vkData), while the tab keeps the conversation it has open.
const test = require('node:test')
const assert = require('node:assert/strict')
const vm = require('node:vm')
const { chatAdapterFor } = require('../../renderer/all-inbox/chat-adapters')

const vk = chatAdapterFor('vk').data

function fakeVk({ api = true, tabPeer = 777 } = {}) {
    const calls = []
    const answers = {
        'messages.getHistory': (p) => ({ count: 2, items: [
            { id: 11, peer_id: p.peer_id, from_id: p.peer_id, out: 0, date: 1765180802, text: 'ответ' },
            { id: 10, peer_id: p.peer_id, from_id: 1, out: 1, date: 1765180801, text: 'привет' }
        ], profiles: [{ id: p.peer_id, first_name: 'Олег', last_name: 'Т', photo_100: '', online: 1 }] }),
        'messages.getConversationsById': (p) => ({ items: [{ peer: { id: Number(p.peer_ids), type: 'user' }, out_read: 10, unread_count: 1, can_write: { allowed: true } }] }),
        'messages.send': () => 99,
        'photos.getMessagesUploadServer': () => ({ upload_url: 'https://pu.vk.com/photo' }),
        'photos.saveMessagesPhoto': (p) => [{ id: 5, owner_id: 42, access_key: 'k' + p.hash }],
        'docs.getMessagesUploadServer': () => ({ upload_url: 'https://pu.vk.com/doc' }),
        'docs.save': (p) => ({ type: 'doc', doc: { id: 8, owner_id: 42, title: p.title } }),
        'messages.markAsRead': () => 1
    }
    const window = { location: { pathname: '/im/convo/' + tabPeer } }
    if (api) window.vkApi = { api: async (method, params) => { calls.push({ method, params }); return answers[method](params) } }
    window.window = window
    const document = { title: 'VK', querySelectorAll: () => [], querySelector: () => null }
    const posted = []
    const files = { atob: (b) => Buffer.from(b, 'base64').toString('binary'), Blob: class { constructor(parts, o) { this.type = o.type } }, FormData: class { append(k, v, n) { this.k = k; this.n = n } },
        fetch: async (url, o) => { posted.push([url, o.body.k]); return { ok: true, json: async () => (/photo/.test(url) ? { server: 1, photo: '[{"x":1}]', hash: 'h' } : { file: 'f1' }) } } }
    const ctx = vm.createContext({ ...window, window, document, location: window.location, Promise, Date, Math, String, Number, Array, Object, JSON, setTimeout, ...files })
    const run = async (code) => { const v = await vm.runInContext(code, ctx); return v === undefined ? v : JSON.parse(JSON.stringify(v)) }
    return { run, calls, window, posted }
}

test('vk data: a conversation is read by its id, not the one open in the tab', async () => {
    const f = fakeVk()
    const r = await f.run(vk.HISTORY('555'))
    assert.deepEqual(r.messages.map((m) => [m.id, m.text, m.out]), [['10', 'привет', true], ['11', 'ответ', false]])
    assert.equal(r.title, 'Олег Т')
    assert.equal(r.atStart, true)
    assert.ok(f.calls.every((c) => (c.params.peer_id || c.params.peer_ids) === 555))
    assert.equal(f.window.__ciPeerOverride, 0)
    assert.equal(await f.run(vk.TAB_CHAT), '777')
})

test('vk data: VK not ready is no answer, not an empty conversation', async () => {
    const f = fakeVk({ api: false })
    assert.equal(await f.run(vk.HISTORY('555')), null)
    assert.equal(await f.run(vk.SEND('555', 'x')), 'missing')
})

test('vk data: a message goes to the conversation by its id, a reply by the message id', async () => {
    const f = fakeVk()
    assert.equal(await f.run(vk.SEND('555', 'текст "в кавычках"', { replyTo: '11_p0' })), true)
    const sent = f.calls.find((c) => c.method === 'messages.send').params
    assert.equal(sent.peer_id, 555)
    assert.equal(sent.message, 'текст "в кавычках"')
    assert.equal(sent.reply_to, 11)
    assert.ok(sent.random_id > 0)
})

test('vk data: read and older go to that conversation', async () => {
    const f = fakeVk()
    await f.run(vk.HISTORY('555'))
    assert.equal(await f.run(vk.READ('555')), true)
    assert.equal(f.calls.find((c) => c.method === 'messages.markAsRead').params.peer_id, 555)
    assert.equal(await f.run(vk.OLDER('555')), true)
    assert.equal(f.window.__ciVkHists[555].count, 100)
    assert.equal(f.window.__ciVkHists[777], undefined)
})

test('vk data: photos and files go by VK\'s own uploads, then one message with all of them', async () => {
    const f = fakeVk()
    const files = [{ name: 'a.jpg', mime: 'image/jpeg', data: 'AAAA' }, { name: 'b.pdf', mime: 'application/pdf', data: 'AAAA' }]
    assert.equal(await f.run(vk.SEND_FILES('555', files, 'смотри', false, '10_0')), true)
    assert.deepEqual(f.posted, [['https://pu.vk.com/photo', 'photo'], ['https://pu.vk.com/doc', 'file']])
    const sent = f.calls.find((c) => c.method === 'messages.send').params
    assert.equal(sent.peer_id, 555)
    assert.equal(sent.message, 'смотри')
    assert.equal(sent.attachment, 'photo42_5_kh,doc42_8')
    assert.equal(sent.reply_to, 10)
})
