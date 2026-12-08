// The released build is made with esbuild and minified (build.yml sets NODE_ENV=production → build-renderer.js minify).
// Page scripts that carry a function as text (fn.toString()) then carry it under a renamed name: called by its own name
// in the page it was missing, and every WhatsApp chat with a voice message failed to read — «Чат пока не открылся»
// (Oleg, 3.17.0; the development build is not minified, so it never showed there). These checks run the page scripts
// from a minified bundle, as the released app has them.
const test = require('node:test')
const assert = require('node:assert/strict')
const path = require('node:path')
const vm = require('node:vm')

let esbuild = null
try { esbuild = require('esbuild') } catch {}

function minifiedChatAdapters() {
    const r = esbuild.buildSync({
        stdin: { contents: `module.exports = require(${JSON.stringify(path.join(__dirname, '../../renderer/all-inbox/chat-adapters'))})`, resolveDir: __dirname },
        bundle: true, write: false, platform: 'browser', format: 'cjs', target: ['chrome120'], minify: true, logLevel: 'silent',
        external: ['electron', 'fs', 'path', 'https', 'http', 'child_process', 'os', 'crypto', 'stream', 'util', 'events', 'net', 'tls', 'zlib']
    })
    const module = { exports: {} }
    new Function('module', 'exports', 'require', r.outputFiles[0].text)(module, module.exports, require)
    return module.exports
}

test('minified build: a WhatsApp chat with a voice message is read, with its wave', { skip: !esbuild && 'esbuild not installed' }, async () => {
    const { chatAdapterFor, withImageMemo } = minifiedChatAdapters()
    const CHAT = '79990001122@c.us'
    const voice = { id: { _serialized: `false_${CHAT}_V1`, id: 'V1', fromMe: false }, type: 'ptt', t: 1765180800, duration: 5, waveform: [1, 50, 100, 25] }
    const text = { id: { _serialized: `false_${CHAT}_T1`, id: 'T1', fromMe: false }, type: 'chat', body: 'привет', t: 1765180801 }
    const chat = { id: { _serialized: CHAT, server: 'c.us', user: '79990001122' }, contact: { name: 'Аня' }, unreadCount: 0 }
    chat.msgs = { msgLoadState: { noEarlierMsgs: true }, getModelsArray: () => [voice, text], length: 2 }
    const C = { Chat: { get: (id) => (id === CHAT ? chat : null), getActive: () => null }, Contact: { get: () => null }, Reactions: { get: () => null } }
    const modules = { WAWebCollections: C, WAWebChatLoadMessages: { loadEarlierMsgs: async () => {}, loadRecentMsgs: async () => {} } }
    const window = { require: (n) => { if (!(n in modules)) throw new Error('no ' + n); return modules[n] } }
    window.window = window
    const ctx = vm.createContext({ ...window, window, document: { querySelector: (s) => (String(s).includes('#pane-side') ? {} : null) }, Promise, Date, Math, String, Number, Array, Object, JSON, setTimeout, URL, isFinite, Blob: class {}, fetch: async () => ({ ok: false }) })
    const r = JSON.parse(JSON.stringify(await vm.runInContext(withImageMemo(chatAdapterFor('whatsapp').data.HISTORY(CHAT), 's'), ctx)))
    assert.deepEqual(r.messages.map((m) => m.kind), ['voice', 'text'])
    assert.deepEqual(r.messages[0].wave, [0, 16, 31, 8])
})

test('minified build: the names of Telegram topics are read in the page', { skip: !esbuild && 'esbuild not installed' }, () => {
    const { TOPIC_HELPER } = minifiedChatAdapters()
    const nameEl = { childNodes: [{ nodeType: 3, nodeValue: 'Новости ' }, { nodeType: 1, getAttribute: (a) => (a === 'data-sticker-emoji' ? '🎉' : null), tagName: 'SPAN' }], contains: () => true }
    const row = { querySelector: () => nameEl, querySelectorAll: () => [] }
    const ctx = vm.createContext({ row, String })
    assert.equal(vm.runInContext(`${TOPIC_HELPER}; topicTitleOf(row) + '|' + textWithEmoji(row.querySelector('.peer-title'))`, ctx), 'Новости 🎉|Новости 🎉')
})
