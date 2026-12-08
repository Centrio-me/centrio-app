// The unread counter of a Telegram tab is Telegram's own count of unread, not muted chats (its «All chats» folder):
// the first visible badge of the page was a chat's «1» once a chat was open, and the counter jumped 18 ↔ 1 (2026-12-08).
const test = require('node:test')
const assert = require('node:assert/strict')
const vm = require('node:vm')
const fs = require('node:fs')

const src = fs.readFileSync(require.resolve('../main/bootstrap/registerAppEvents.js'), 'utf8')
const SCRIPT = eval(src.slice(src.indexOf('const UNREAD_DETECT_SCRIPT = ') + 'const UNREAD_DETECT_SCRIPT = '.length, src.indexOf('})()`', src.indexOf('const UNREAD_DETECT_SCRIPT')) + 5))

function page({ hostname, title = '', badge = null, folder }) {
    const el = badge == null ? [] : [{ textContent: String(badge), getAttribute: () => null, getBoundingClientRect: () => ({ width: 10, height: 10 }) }]
    const window = { getComputedStyle: () => ({ display: 'block', visibility: 'visible', opacity: '1' }) }
    if (folder !== undefined) window.rootScope = { managers: { dialogsStorage: { getFolder: async () => folder } } }
    window.window = window
    return vm.createContext({ ...window, window, location: { hostname }, document: { title, querySelectorAll: () => el }, Promise, parseInt, Number, String })
}

test('Telegram: the count is Telegram\'s own unread unmuted chats, whatever badge is first on the page', async () => {
    const ctx = page({ hostname: 'web.telegram.org', badge: 1, folder: { unreadUnmutedPeerIds: new Set([1, 2, 3]) } })
    assert.equal(await vm.runInContext(SCRIPT, ctx), 3)
})

test('Telegram without its data yet: the page is read as before', async () => {
    assert.equal(await vm.runInContext(SCRIPT, page({ hostname: 'web.telegram.org', badge: 7 })), 7)
    assert.equal(await vm.runInContext(SCRIPT, page({ hostname: 'web.telegram.org', badge: 7, folder: null })), 7)
})

test('other messengers: the page title and badges as before', async () => {
    assert.equal(await vm.runInContext(SCRIPT, page({ hostname: 'web.whatsapp.com', title: '(4) WhatsApp' })), 4)
})
