const test = require('node:test')
const assert = require('node:assert/strict')
const vm = require('node:vm')
const fs = require('node:fs')
const { waNoticeSource } = require('../shared/notice-peer')

// Run the actual guest script with browser events, without starting Electron or accessing an account.
function guest() {
    const source = fs.readFileSync(require.resolve('../main/bootstrap/registerAppEvents'), 'utf8')
    const body = source.slice(source.indexOf('const NOTIF_PATCH_SCRIPT ='), source.indexOf('const NOTIF_DRAIN_SCRIPT ='))
    const script = vm.runInNewContext(body + '\nNOTIF_PATCH_SCRIPT', { waNoticeSource })
    const window = { Notification: class {}, focus() {} }
    vm.runInNewContext(script, { window, Event, EventTarget, setTimeout, clearTimeout })
    return window
}

test('a notification without a click listener must fall back to its chat link', async () => {
    const page = guest()
    const url = 'https://telemost.360.yandex.ru/chat/12'
    new page.Notification('Встреча', { data: { url } })
    await new Promise(resolve => setImmediate(resolve))
    const [notice] = page.__centrioPendingNotifs
    assert.equal(notice.url, url)
    assert.equal(page.__centrioOpenNotif(notice.nid), false)
})

test('only a real click handler consumes the notification, including once and removed listeners', () => {
    const page = guest()
    const notice = new page.Notification('Телемост')
    const opened = []
    const listener = { handleEvent(event) { opened.push(event.target) } }
    notice.addEventListener('click', listener, { once: true })
    assert.equal(page.__centrioOpenNotif('n1'), true)
    assert.deepEqual(opened, [notice])
    assert.equal(page.__centrioOpenNotif('n1'), false)
    notice.addEventListener('click', listener)
    notice.removeEventListener('click', listener)
    assert.equal(page.__centrioOpenNotif('n1'), false)
    notice.onclick = function (event) { opened.push(event.target) }
    assert.equal(page.__centrioOpenNotif('n1'), true)
    assert.deepEqual(opened, [notice, notice])
})

test('Telemost links accept its two official origins only, with no cross-service redirects', () => {
    const { notificationTarget } = require('../shared/yandex-navigation')
    const app = 'https://telemost.yandex.ru'
    const chat = 'https://telemost.360.yandex.ru/chat/12'
    assert.equal(notificationTarget(app, chat), chat)
    assert.equal(notificationTarget(chat, app + '/chat/13'), app + '/chat/13')
    for (const other of ['https://mail.yandex.ru', 'https://telemost.360.yandex.ru.example.org', 'https://telemost.yandex.ru:444', 'http://telemost.yandex.ru', 'https://user@telemost.yandex.ru', 'javascript:void(0)']) {
        assert.equal(notificationTarget(app, other), null)
    }
    assert.equal(notificationTarget('https://web.telegram.org', 'https://web.telegram.org/k/#12'), 'https://web.telegram.org/k/#12')
})

test('Telemost push retains a specific chat action URL when the guest has no click listener', async () => {
    const page = guest()
    new page.Notification('Группа', { data: { chatUrl: '/chat/123' } })
    await new Promise(resolve => setImmediate(resolve))
    assert.equal(page.__centrioPendingNotifs[0].url, '/chat/123')
})

test('Telemost opens a unique visible chat in its page and rejects ambiguous or external links', () => {
    const { telemostChatScript } = require('../shared/yandex-navigation')
    const clicks = []
    const link = (href, title) => ({ href, innerText: title, getAttribute: () => null, getClientRects: () => [1], click: () => clicks.push(href) })
    const origin = 'https://telemost.yandex.ru'
    const links = [link(origin + '/chat/12', 'Планёрка'), link(origin + '/chat/22', 'Планёрка'),
        link('https://outside.invalid/chat/12', 'Собрание')]
    const open = (title, url = '', site = origin) => vm.runInNewContext(telemostChatScript(origin, title, url),
        { document: { querySelectorAll: () => links }, URL, location: { origin: site } })
    assert.equal(open('Планёрка'), false)
    assert.equal(open('Собрание'), false)
    assert.equal(open('Планёрка', origin + '/chat/12', 'https://outside.invalid'), false)
    assert.equal(open('Планёрка', origin + '/chat/22'), true)
    assert.deepEqual(clicks, [origin + '/chat/22'])
    links.pop()
    links.pop()
    assert.equal(open('Планёрка'), true)
    assert.equal(open('Планёрка', origin + '/chat/999'), false)
    assert.equal(telemostChatScript('https://web.whatsapp.com/', 'Планёрка'), '')
})
