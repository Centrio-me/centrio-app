/* global document, window */
// Run with CENTRIO_INBOX_READS=1. Real Centrio UI and guest scripts, two local pages.
// Both deliberately leave their list badges stale after accepting a read.
const assert = require('node:assert/strict')

function whatsapp() {
    document.body.id = 'pane-side'
    const now = Math.floor(Date.now() / 1000)
    window.reads = []
    const make = (name, count) => {
        const key = name + '@c.us'
        const rows = Array.from({ length: count }, (_, n) => ({
            type: 'chat', id: { _serialized: key + n, fromMe: false }, t: now - count + n, body: 'Сообщение ' + n
        }))
        return {
            id: { _serialized: key, server: 'c.us' }, name, t: now, unreadCount: count,
            msgs: { getModelsArray: () => rows, last: () => rows.at(-1), length: count, msgLoadState: { noEarlierMsgs: true } }
        }
    }
    const chats = [make('First', 1), make('Long', 48)]
    const Chat = { getModelsArray: () => chats, get: id => chats.find(c => c.id._serialized === id) }
    window.require = name => {
        if (name === 'WAWebCollections') return { Chat }
        if (name === 'WAWebUpdateUnreadChatAction') return { sendSeen: ({ chat }) => { window.reads.push(chat.name) } }
        throw Error('Unavailable in local test')
    }
}

function max() {
    document.body.innerHTML = '<div class="scrollListContent"><div class="item"><button class="cell">' +
        '<span class="text">Second</span><span class="text">Тест</span><span class="counter">1</span></button></div></div>'
    const now = Date.now()
    window.reads = []
    window.__ciMxData = {
        chats: { 7: { id: 7, type: 'CHAT', title: 'Second', newMessages: 1 } }, people: {}, me: '1',
        titles: { Second: 7 }, listAt: now, asking: {},
        hist: { 7: { msgs: [{ id: 5, sender: 1, time: now, type: 'USER', text: 'Тест' }], at: now, atStart: true } }
    }
    window.__ciMx = {
        seq: 60000, wait: {}, ws: { readyState: 1, send(frame) {
            const seq = frame[2] * 256 + frame[3]
            const op = frame[4] * 256 + frame[5]
            if (op === 50) window.reads.push('Second')
            window.__ciMx.wait[seq]({ payload: op === 50 ? {} : { error: 'unused' } })
        } }
    }
}

module.exports = async function check({ app, page, click }) {
    await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().find(w => w.webContents.getURL().endsWith('index.html')).focus())
    for (const [i, url, init] of [[0, 'https://web.max.ru/', max], [1, 'https://web.whatsapp.com/', whatsapp]]) {
        await page.waitForFunction(i => {
            try { return document.getElementById('webview-test-' + i).getURL().startsWith('http://127.0.0.1:') } catch { return false }
        }, i, { timeout: 5000 })
        await page.evaluate(async ({ i, url, code }) => {
            const v = document.getElementById('webview-test-' + i)
            await v.executeJavaScript(code)
            v.getURL = () => url
        }, { i, url, code: '(' + init.toString() + ')()' })
    }
    const reads = i => page.evaluate(i => document.getElementById('webview-test-' + i).executeJavaScript('window.reads'), i)
    async function waitForRead(i, name) {
        const until = Date.now() + 1300
        while (Date.now() < until) {
            if ((await reads(i)).includes(name)) return
            await new Promise(resolve => setTimeout(resolve, 40))
        }
        assert.fail(name + ' did not receive a read')
    }
    const badge = n => page.waitForFunction(n => {
        const b = document.querySelector('#allInboxBtn .ai-badge')
        return Number(b.textContent) === n && b.hidden === (n === 0)
    }, n, { timeout: 4500 })
    const row = name => '.ai-row[data-id*="::' + name + '"]'
    await click('#allInboxBtn')
    await badge(3)
    const folder = page.locator('[data-ai-folder="fqa"] .ai-rail-n')
    assert.equal(await folder.textContent({ timeout: 1500 }), '2')
    await click('[data-ai-filter="unread"]')
    await click(row('First'))
    await waitForRead(1, 'First')
    await click(row('Second'))
    await waitForRead(0, 'Second')
    await badge(1)
    assert.equal(await folder.isHidden(), true)
    assert.equal(await page.locator('.ai-row.is-unread').count(), 1)
    console.log('PASS quick switch WhatsApp to MAX, stale counters cleared')
    await click(row('Long'))
    const scroll = page.locator('.aic-scroll')
    await page.waitForFunction(() => {
        const s = document.querySelector('.aic-scroll')
        return s.scrollHeight > s.clientHeight && s.innerText.includes('Сообщение 47')
    }, null, { timeout: 3500 })
    assert.deepEqual(await reads(1), ['First'])
    await badge(1)
    const focus = on => app.evaluate(({ BrowserWindow }, focused) => {
        const main = BrowserWindow.getAllWindows().find(w => w.webContents.getURL().endsWith('index.html'))
        if (focused === 'hidden') main.webContents.send('app-hidden')
        else main.webContents.send('window-focus', focused)
    }, on)
    await focus(false)
    await scroll.evaluate(el => { el.scrollTop = el.scrollHeight })
    await page.waitForFunction(() => document.querySelector('.aic-down').hidden, null, { timeout: 2000 })
    assert.deepEqual(await reads(1), ['First'])
    await focus('hidden')
    await badge(1)
    await focus(true)
    await badge(0)
    assert.deepEqual(await reads(1), ['First', 'Long'])
    assert.deepEqual(await reads(0), ['Second'])
    assert.equal(await page.locator('.ai-unread, .ai-src-dot').count(), 0)
    assert.equal(await page.locator('[data-ai-filter="unread"] .ai-rail-n').isHidden(), true)
    console.log('PASS history and background stay unread, all chat, source, filter and folder counts updated')
}
