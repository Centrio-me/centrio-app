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
