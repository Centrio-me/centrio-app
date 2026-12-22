/* global document, window */
// Run with CENTRIO_INBOX_READS=1. Real Centrio UI and guest scripts, two local pages.
// Both deliberately leave their list badges stale after accepting a read.
const assert = require('node:assert/strict')
const fs = require('node:fs/promises')
const path = require('node:path')
const { MAX_SOCKET } = require(path.resolve('renderer/all-inbox/data/max-socket'))

function whatsapp() {
    document.body.id = 'pane-side'
    const now = Number(window.localStorage.getItem('fixtureLast')) || Math.floor(Date.now() / 1000)
    window.localStorage.setItem('fixtureLast', String(now))
    window.reads = []
    const make = (name, count) => {
        const key = name === 'Long' ? '123456789@c.us' : name + '@c.us'
        const rows = Array.from({ length: count }, (_, n) => ({
            type: 'chat', id: { _serialized: 'false_' + key + '_' + n, fromMe: false }, t: now - count + n, body: 'Сообщение ' + n
        }))
        return {
            id: { _serialized: key, server: 'c.us' }, name, t: now, unreadCount: count,
            msgs: { getModelsArray: () => rows, last: () => rows.at(-1), length: count, msgLoadState: { noEarlierMsgs: true } }
        }
    }
    // The disappearing conversation is present by id, but has lost its list timestamp.
    const temporary = { ...make('123456780', 1), name: 'Temporary', t: 0 }
    const chats = [make('First', 1), make('Long', 48), temporary]
    const Chat = { getModelsArray: () => chats, get: id => id === '8888888@lid' ? temporary : chats.find(c => c.id._serialized === id) }
    window.require = name => {
        if (name === 'WAWebCollections') return { Chat }
        if (name === 'WAWebUserPrefsMeUser') return { getMaybeMePnUser: () => ({ _serialized: '9999999@c.us' }) }
        if (name === 'WAWebUpdateUnreadChatAction') return { sendSeen: ({ chat }) => { window.reads.push(chat.name) } }
        throw Error('Unavailable in local test')
    }
}

function telegramVoice() {
    // The guest stays on another peer. There is deliberately no Telegram bubble to click here.
    window.appImManager = { chat: { peerId: 99 } }
    const message = { _: 'message', peerId: 42, mid: 18, id: 8, date: Math.floor(Date.now() / 1000), pFlags: {},
        media: { _: 'messageMediaDocument', document: { mime_type: 'audio/ogg', attributes: [
            { _: 'documentAttributeAudio', duration: 12, pFlags: { voice: true } }
        ] } } }
    window.rootScope = { myId: 1, managers: {
        appUsersManager: { getUser: async () => ({ first_name: 'Тест голоса' }) },
        dialogsStorage: { getDialogOnly: async () => ({ unread_count: 0 }) },
        appMessagesManager: {
            getHistory: async () => ({ history: [18], messages: [message], count: 1, isEnd: { top: true } }),
            getMessageByPeer: async (peer, id) => peer === 42 && id === 18 ? message : null,
            canSendToPeer: async () => true,
            transcribeAudio: async (m, final) => m === message && final ? { text: 'Текст голосового', pFlags: {} } : null
        }
    } }
}

function telegramPosts() {
    const channel = { _: 'channel', id: 512, title: 'Канал с цитатой', pFlags: { broadcast: true } }
    const source = { _: 'channel', id: 513, title: 'Источник', pFlags: { broadcast: true } }
    const m = window.rootScope.managers
    m.appChatsManager = { getChat: async id => [channel, source].find(c => c.id === id) }
    m.appUsersManager.resolveUsername = async name => name === 'newsroom' ? channel : null
    m.appMessagesIdsManager = { generateMessageId: async id => 10000 + id }
    m.appMessagesManager.canSendToPeer = async id => id === 42
    window.testNewest = 60
    m.appMessagesManager.getHistory = async o => {
        const origin = o.peerId === 42
        const count = origin ? window.testNewest : 60
        const messages = Array.from({ length: count }, (_, i) => {
            const mid = origin ? i + 1 : 10001 + i
            const entry = { _: 'message', fromId: o.peerId, mid, date: 1765180800 + i, pFlags: {}, message: 'Сообщение ' + mid }
            if (origin && (mid === 23 || mid === 63)) entry.message = 'https://t.me/newsroom/35'
            if (origin && mid === 62) entry.message = 'https://t.me/newsroom/999'
            if (o.peerId === -512 && mid === 10035) {
                entry.message = 'Цитата из другого канала'
                entry.fwd_from = { from_id: { _: 'peerChannel', channel_id: 513 }, channel_post: 11 }
            }
            return entry
        })
        if (origin && count > 100) {
            const end = o.offsetId ? Math.min(count, o.offsetId + o.backLimit) : count
            const part = messages.slice(Math.max(0, end - o.limit), end)
            if (o.offsetId) window.testReturnAnchor = o.offsetId
            return { history: part.map(x => x.mid), messages: part, count, isEnd: { top: end <= o.limit, bottom: end === count } }
        }
        if (!origin && !o.offsetId) return { history: [], count: 0 }
        return { history: messages.map(x => x.mid), messages, count, isEnd: { top: true, bottom: origin } }
    }
}

function max(decode) {
    document.body.innerHTML = '<div class="scrollListContent"><div class="item"><button class="cell">' +
        '<span class="text">Second</span><span class="text">Тест</span><span class="counter">1</span></button></div></div>'
    const now = Date.now()
    window.reads = []
    window.__ciMxData = {
        chats: { 7: { id: 7, type: 'CHAT', title: 'Second', newMessages: 1 } },
        people: { 2: { names: [{ name: 'Тестировщик' }] } }, me: '1',
        titles: { Second: 7 }, listAt: now, asking: {},
        hist: { 7: { msgs: [
            { id: 4, sender: 1, time: now - 1000, type: 'USER', text: 'Мой текст' },
            { id: 5, sender: 2, time: now, type: 'USER', text: 'Входящий текст' }
        ], at: now, atStart: true } }
    }
    window.testReplies = []
    window.testVideos = []
    window.__ciMx = {
        seq: 60000, wait: {}, ws: { readyState: 1, send(frame) {
            const seq = frame[2] * 256 + frame[3]
            const op = frame[4] * 256 + frame[5]
            if (op === 50) window.reads.push('Second')
            if (op === 88 && window.allowDownload) {
                const { chatId, messageId, fileId } = decode(frame).payload
                if (chatId === 7 && messageId === 14 && fileId === 777)
                    return window.__ciMx.wait[seq]({ payload: { url: 'https://test.invalid/plan' } })
            }
            if (op === 83) {
                const { videoId } = decode(frame).payload
                window.testVideos.push(videoId)
                return window.__ciMx.wait[seq]({ payload: videoId === 32
                    ? { MP4_360: 'https://test.invalid/expired', dynamicUrl: 'https://test.invalid/32' } : { error: 'unavailable' } })
            }
            if (op === 64) {
                const { chatId, message } = decode(frame).payload
                window.testReplies.push([chatId, message.link?.type, message.link?.messageId])
                return window.__ciMx.wait[seq]({ payload: window.testReplies.length === 1 ? { error: 'offline' } : {} })
            }
            window.__ciMx.wait[seq]({ payload: op === 50 ? {} : { error: 'unused' } })
        } }
    }
}

async function addVideoFixture() {
    // Generate a tiny local clip. The second tile is playable and the first simulates an expired video.
    const canvas = document.createElement('canvas')
    canvas.width = canvas.height = 48
    const stream = canvas.captureStream(10)
    const recorder = new window.MediaRecorder(stream, { mimeType: 'video/webm' })
    const clip = new Promise(resolve => { recorder.ondataavailable = e => resolve(e.data) })
    recorder.start()
    for (let i = 0; i < 6; i++) {
        canvas.getContext('2d').fillRect(0, 0, 8 * (i + 1), 48)
        stream.getVideoTracks()[0].requestFrame()
        await new Promise(resolve => setTimeout(resolve, 120))
    }
    recorder.stop()
    const blob = await clip
    stream.getTracks().forEach(track => track.stop())
    if (blob.size < 100) throw Error('Empty test video')
    let attempts = 0
    window.fetch = async url => {
        if (url === 'https://test.invalid/plan') return new window.Response('PK-test-bytes', {
            headers: { 'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet; charset=binary' }
        })
        if (url !== 'https://test.invalid/32') return new window.Response('', { status: 404 })
        if (++attempts === 1) return new window.Response(blob)
        return new window.Response('broken video', { headers: { 'Content-Type': 'video/mp4' } })
    }
    window.__ciMxData.hist[7].msgs[0].link = { type: 'FORWARD', message: { id: 8, text: 'Тест видео',
        attaches: [31, 32].map(videoId => ({ _type: 'VIDEO', duration: 13, videoId })) } }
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
        }, { i, url, code: init === max
            ? '(function () {' + MAX_SOCKET + ';(' + init.toString() + ')(__mxFrame)})()'
            : '(' + init.toString() + ')()' })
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
    const row = name => '.ai-row[data-id*="::' + (name === 'Long' ? '123456789' : name) + '"]'
    const destinations = page.locator('#folderSelectMenu.show, #folderPickMenu.show')
    for (const id of ['test-0', 'test-1']) {
        const menu = async () => {
            await page.locator('#sidebar-' + id).click({ button: 'right', timeout: 3500 })
            await click('#ctxNotifOpen')
        }
        await menu()
        const option = destinations.locator('.context-item', { hasText: 'Во «Всех мессенджерах»' })
        assert.ok(await destinations.locator('.is-checked').innerText({ timeout: 2000 }).then(s => s.includes('В основном окне')))
        await option.click({ timeout: 3000 })
        await menu()
        assert.ok(await option.evaluate(el => el.classList.contains('is-checked')))
        await option.click({ timeout: 3000 })
    }
    console.log('PASS per-account inbox notification choice via the messenger menu, default unchanged')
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
    assert.equal(await page.locator('.aic-unread-bar').count(), 0, 'MAX divider still claims a read message is unread')
    console.log('PASS quick switch WhatsApp to MAX, stale counters cleared')
    await click(row('Long'))
    const scroll = page.locator('.aic-scroll')
    await page.waitForFunction(() => {
        const s = document.querySelector('.aic-scroll')
        return s.scrollHeight > s.clientHeight && s.innerText.includes('Сообщение 47')
    }, null, { timeout: 3500 })
    assert.deepEqual(await reads(1), ['First'])
    await badge(1)
    assert.equal(await page.locator('.aic-unread-bar').count(), 1)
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
    assert.equal(await page.locator('.aic-unread-bar').count(), 0)
    assert.deepEqual(await reads(0), ['Second'])
    assert.equal(await page.locator('.ai-unread, .ai-src-dot').count(), 0)
    assert.equal(await page.locator('[data-ai-filter="unread"] .ai-rail-n').isHidden(), true)
    console.log('PASS history and background stay unread, all chat, source, filter and folder counts updated')

    await click('[data-ai-filter="all"]')
    // Reopen from the old list snapshot before a slow account refresh can replace it.
    const reopen = async (messengerId, key, title, unread, service) => {
        await click(row(title))
        await page.evaluate(([messengerId, key, title, unread, service]) => {
            window.__centrioAllInbox.openChatView({ messengerId, key, id: messengerId + '::' + key, title, unread }, service)
        }, [messengerId, key, title, unread, service])
        await page.waitForFunction(title => document.querySelector('.aic-title').textContent === title &&
            document.querySelector('.aic-scroll .aic-row'), title, { timeout: 4000 })
        assert.equal(await page.locator('.aic-unread-bar').count(), 0, service + ' reopened at an already acknowledged message')
        assert.ok(await scroll.evaluate(el => el.scrollHeight - el.scrollTop - el.clientHeight < 4))
    }
    await reopen('test-0', 'Second', 'Second', 1, 'max')
    await page.evaluate(async code => {
        const view = document.getElementById('webview-test-1')
        await new Promise((resolve, reject) => {
            const guard = setTimeout(() => reject(Error('Local WhatsApp fixture did not reload')), 4500)
            view.addEventListener('dom-ready', () => { clearTimeout(guard); resolve() }, { once: true })
            view.reload()
        })
        await view.executeJavaScript(code)
    }, '(' + whatsapp.toString() + ')()')
    await reopen('test-1', '123456789@c.us', 'Long', 48, 'whatsapp')
    assert.deepEqual(await reads(1), [])
    console.log('PASS WhatsApp guest reload and old list snapshots do not restore acknowledged badges')
    await click(row('Second'))
    await page.evaluate(async () => {
        await document.getElementById('webview-test-1').executeJavaScript(`(() => {
            const store = window.require('WAWebCollections').Chat
            for (const id of ['123456789@c.us', 'First@c.us']) {
                const c = store.get(id)
                c.msgs.getModelsArray().push({ type: 'chat', id: { _serialized: 'false_' + id + '_new', fromMe: false }, t: c.t + 1, body: 'Новое' })
                c.t++
                c.unreadCount = 13
                if (id === 'First@c.us') c.muteExpiration = -1
            }
        })()`)
        await window.__centrioAllInbox.refresh('test-1')
    })
    await page.locator(row('Long') + ' .ai-unread').filter({ hasText: /^1$/ }).waitFor({ timeout: 5000 })
    await page.locator(row('First') + '.is-muted .ai-unread').waitFor({ timeout: 3500 })
    await badge(1)
    assert.ok(await folder.isHidden())
    console.log('PASS muted chat shows its row count without notifying the folder')
    await focus(false)
    await page.evaluate(() => window.__centrioAllInbox.openChatView({
        messengerId: 'test-1', key: '123456789@c.us', id: 'test-1::123456789@c.us', title: 'Long', unread: 13
    }, 'whatsapp'))
    await page.locator('.aic-unread-bar').waitFor({ timeout: 4500 })
    assert.equal(await page.locator('.aic-unread-bar').evaluate(el => el.nextElementSibling?.dataset.id), 'false_123456789@c.us_new')
    const gap = await scroll.evaluate(async el => {
        await new Promise(resolve => window.requestAnimationFrame(() => window.requestAnimationFrame(resolve)))
        return el.scrollHeight - el.scrollTop - el.clientHeight
    })
    assert.ok(gap < 4, 'Last message displaced by ' + gap + ' px after layout')
    assert.ok(await page.locator('.aic-down-n').isHidden())
    console.log('PASS a stale 13 opens on the one new message, with no phantom down badge')
    await focus(true)
    await page.evaluate(async code => {
        await document.getElementById('webview-test-2').executeJavaScript(code)
        window.__centrioAllInbox.openChatView({ messengerId: 'test-2', key: '42', id: 'test-2::42', title: 'Тест голоса' }, 'telegram')
    }, '(' + telegramVoice.toString() + ')()')
    await page.locator('.aic-voice-tr').click({ timeout: 5000 })
    await page.locator('.aic-voice-words').filter({ hasText: 'Текст голосового' }).waitFor({ timeout: 4500 })
    assert.equal(await page.evaluate(() => document.getElementById('webview-test-2').executeJavaScript('window.appImManager.chat.peerId')), 99)
    console.log('PASS Telegram voice transcript comes from the requested chat and the tab stays where it was')
    await page.evaluate(async code => {
        await document.getElementById('webview-test-2').executeJavaScript(code)
        window.__centrioAllInbox.openChatView({ messengerId: 'test-2', key: '42', id: 'test-2::42', title: 'Чат для возврата' }, 'telegram')
    }, '(' + telegramPosts.toString() + ')()')
    const sourceLink = page.locator('.aic-row[data-id="23"] .aic-link')
    await sourceLink.waitFor({ timeout: 5000 })
    const sourceDraft = page.locator('.aic textarea:visible').first()
    await sourceDraft.fill('Черновик для возврата')
    await sourceLink.evaluate(el => el.scrollIntoView({ block: 'center' }))
    const position = loc => loc.evaluate(el => el.getBoundingClientRect().top - el.closest('.aic-scroll').getBoundingClientRect().top)
    const originalOffset = await position(sourceLink)
    const windows = app.windows().length
    await sourceLink.click({ timeout: 3500 })
    const forward = page.locator('.aic-row[data-id="10035"] button.aic-fwd')
    await forward.waitFor({ timeout: 4200 })
    const forwardOffset = await position(forward)
    assert.ok(forwardOffset > 0 && forwardOffset < 640)
    await forward.click({ timeout: 3000 })
    await page.locator('.aic-title').filter({ hasText: 'Источник' }).waitFor({ timeout: 3500 })
    assert.ok(await position(page.locator('.aic-row[data-id="10011"]')) > 0)
    await page.evaluate(() => document.getElementById('webview-test-2').executeJavaScript('window.testNewest += 4'))
    await page.locator('.aic-back').click({ timeout: 3000 })
    await forward.waitFor({ timeout: 3500 })
    assert.ok(Math.abs((await position(forward)) - forwardOffset) < 3)
    await page.keyboard.press('Escape')
    await sourceLink.waitFor({ timeout: 3500 })
    await page.locator('.aic-row[data-id="64"]').waitFor({ timeout: 4500 })
    assert.ok(Math.abs((await position(sourceLink)) - originalOffset) < 3)
    assert.equal(await sourceDraft.inputValue(), 'Черновик для возврата')
    assert.ok(await page.locator('.aic-back').isHidden())
    const tailLink = page.locator('.aic-row[data-id="63"] .aic-link')
    await tailLink.evaluate(el => el.closest('.aic-scroll').scrollTop = 100000)
    const tailOffset = await position(tailLink)
    await tailLink.click({ timeout: 3500 })
    await forward.waitFor({ timeout: 3500 })
    await page.evaluate(() => document.getElementById('webview-test-2').executeJavaScript('window.testNewest += 4'))
    await page.locator('.aic-back').click({ timeout: 3000 })
    await page.locator('.aic-row[data-id="68"]').waitFor({ timeout: 4500 })
    assert.ok(Math.abs((await position(tailLink)) - tailOffset) < 3, 'return to the former bottom must keep its position')
    await page.locator('.aic-row[data-id="62"] .aic-link').click({ timeout: 3000 })
    await page.getByText('Публикация удалена или недоступна', { exact: true }).waitFor({ timeout: 3000 })
    assert.ok(await page.locator('.aic-back').isHidden())
    assert.equal(await sourceDraft.inputValue(), 'Черновик для возврата')
    await tailLink.click({ timeout: 3500 })
    await forward.waitFor({ timeout: 3500 })
    await page.evaluate(() => document.getElementById('webview-test-2').executeJavaScript('window.testNewest += 120'))
    await page.locator('.aic-back').click({ timeout: 3000 })
    await page.locator('.aic-row[data-id="70"]').waitFor({ timeout: 4500 })
    assert.ok(await page.evaluate(() => document.getElementById('webview-test-2').executeJavaScript('window.testReturnAnchor > 0')))
    assert.ok(Math.abs((await position(tailLink)) - tailOffset) < 3, 'keep the position even after more than a page of new posts')
    assert.equal(app.windows().length, windows)
    assert.equal(await page.evaluate(() => document.getElementById('webview-test-2').executeJavaScript('window.appImManager.chat.peerId')), 99)
    console.log('PASS Telegram link and forwarded post, nested Back and Escape, same message position and draft after new posts')
    await click('#allInboxBtn')
    const notify = (channel, payload) => app.evaluate(({ BrowserWindow }, [event, data]) => {
        const win = BrowserWindow.getAllWindows().find(w => w.webContents.getURL().endsWith('index.html'))
        win.webContents.send(event, data)
    }, [channel, payload])
    const targetVisible = id => page.waitForFunction(id => {
        const row = Array.from(document.querySelectorAll('.aic-row')).find(el => el.dataset.id === id)
        const panel = document.querySelector('.aic-scroll')
        if (!row || !panel || !row.offsetHeight) return false
        const b = row.getBoundingClientRect(), p = panel.getBoundingClientRect()
        return b.top >= p.top && b.bottom <= p.bottom
    }, id, { timeout: 5000 })
    await notify('notification-clicked-id', { messengerId: 'test-1', title: 'WhatsApp', peer: '8888888@lid' })
    await page.waitForFunction(() => document.querySelector('.aic-title')?.textContent === 'Temporary', null, { timeout: 5000 })
    await targetVisible('false_123456780@c.us_0')
    console.log('PASS a WhatsApp notice opens the exact chat missing from the list by alternate id')
    await notify('notification-clicked-id', { messengerId: 'test-1', title: 'WhatsApp', messageId: 'false_123456789@c.us_12', body: 'Скрытый текст' })
    await targetVisible('false_123456789@c.us_12')
    assert.ok(await page.evaluate(() => window.__centrioAllInbox.isOpen()))
    assert.ok(await scroll.evaluate(el => el.scrollTop > 0 && el.scrollTop + el.clientHeight < el.scrollHeight))
    const bell = { id: 'local-inbox-qa', messengerId: 'test-1', title: 'WhatsApp: Long', body: 'Сообщение 39', createdAt: new Date().toISOString() }
    await notify('app-notifs:item-update', bell)
    await click('#studioAlerts')
    await click('#appNotifList .app-notif-item[data-id="local-inbox-qa"]')
    await targetVisible('false_123456789@c.us_39')
    console.log('PASS popup to the exact message and bell to another message in the same conversation')
    const root = await app.evaluate(({ app }) => app.getPath('userData'))
    const filename = 'Смета для чата.png'
    const savePath = path.join(root, filename)
    await page.locator('.aic:not([hidden]) .aic-title').screenshot({ path: savePath, timeout: 3000 })
    await notify('downloads:item-update', { id: 'plain-file', filename, savePath, state: 'completed', startTime: Date.now() })
    const plain = page.locator('.aic:not([hidden])')
    await require('./download-drop.cjs')({ page, pane: plain, input: plain.locator('.aic-input:not([aria-hidden="true"])'), click, filename,
        removeFile: () => fs.unlink(savePath) })
    await click('#allInboxBtn')
    await click('#studioNav button:nth-child(2)')
    await click('.split-tool[data-tool="notes"] .split-tool-change')
    await click('#studioPopup [data-member="test-2"]')
    await click(row('Second'))
    const pane = page.locator('.split-tool[data-tool="inbox"] .aic')
    const input = pane.locator('.aic-input:not([aria-hidden="true"])')
    await input.fill('Неотправленный черновик', { timeout: 3500 })
    const original = await pane.elementHandle()
    await notify('notification-clicked-id', { messengerId: 'test-0', title: 'Second', body: 'Входящий текст' })
    await page.waitForFunction(() => document.querySelector('.aic-row.is-in .aic-bubble')?.getAnimations().length, null, { timeout: 3500 })
    assert.equal(await input.inputValue(), 'Неотправленный черновик')
    assert.ok(await original.isVisible())
    console.log('PASS an inbox notification preserves the open split and MAX draft')
    await notify('notification-clicked-id', { messengerId: 'test-2', title: 'Встреча' })
    await page.waitForFunction(() => document.activeElement?.id === 'webview-test-2', null, { timeout: 3500 })
    assert.ok(await original.isVisible())
    assert.equal(await input.inputValue(), 'Неотправленный черновик')
    console.log('PASS notification focuses the other web pane without replacing inbox or draft')
    await notify('notification-clicked-id', { messengerId: 'test-removed', title: 'Встреча' })
    await notify('notification-clicked-id', { messengerId: 'test-2', title: 'Встреча' })
    await page.waitForTimeout(200)
    assert.ok(await original.isVisible(), 'A stale notification must not tear down the split')
    assert.equal(await input.inputValue(), 'Неотправленный черновик')
    console.log('PASS an outdated notification cannot replace the inbox or close the split')
    await notify('notification-clicked-id', { messengerId: 'test-1', title: 'Невозможно сопоставить' })
    await page.locator('.team-notice').filter({ hasText: 'чат WhatsApp' }).waitFor({ timeout: 5000 })
    assert.ok(await original.isVisible())
    assert.equal(await input.inputValue(), 'Неотправленный черновик')
    console.log('PASS unknown WhatsApp notification preserves split, chat and unsent draft')
    const replace = async (before, after) => {
        await click('.st-webbar[data-st-member="' + before + '"] button:first-child')
        await click('#studioPopup [data-member="' + after + '"]')
        await page.locator('.st-webbar[data-st-member="' + after + '"]').waitFor({ timeout: 3000 })
        assert.ok(await original.isVisible(), 'Changing the other pane closed the conversation')
        assert.equal(await pane.locator('.aic-title').textContent(), 'Second')
        assert.equal(await input.inputValue(), 'Неотправленный черновик')
    }
    await replace('test-2', 'test-1')
    console.log('PASS replacing a web panel keeps the open MAX conversation and draft')
    for (const text of ['Входящий текст', 'Мой текст']) {
        await pane.locator('.aic-text').filter({ hasText: text }).click({ button: 'right', timeout: 2500 })
        const reply = pane.getByRole('menuitem', { name: 'Ответить', exact: true })
        assert.ok(await reply.isVisible(), 'No reply for ' + text)
        await reply.click()
        assert.equal(await pane.locator('.aic-replying-text').textContent(), text)
        if (text === 'Входящий текст') await replace('test-1', 'test-2')
        assert.equal(await pane.locator('.aic-replying-text').textContent(), text)
        if (text === 'Входящий текст') await pane.locator('.aic-replying-x').click()
    }
    assert.equal(await pane.locator('.aic-answer').count(), 2)
    console.log('PASS replies to incoming and own MAX messages, quote retained across panel changes')
    // The guest is the loopback stub above. Reject one delivery, then accept the retry.
    const submit = async () => {
        await pane.locator('.aic-send').click({ timeout: 2000 })
        await pane.locator('.aic-compose:not(.is-sending)').waitFor({ timeout: 4000 })
    }
    await submit()
    assert.equal(await input.inputValue(), 'Неотправленный черновик')
    assert.ok(await pane.locator('.aic-replying').isVisible())
    await submit()
    assert.equal(await input.inputValue(), '')
    assert.ok(await pane.locator('.aic-replying').isHidden())
    // Double-click the bubble outside the words. Double-clicking a word selects it for copying.
    const incoming = pane.locator('.aic-row.is-in').filter({ hasText: 'Входящий текст' })
    await incoming.locator('.aic-bubble').dblclick({ position: { x: 7, y: 19 } })
    assert.ok(await pane.locator('.aic-replying').isVisible())
    assert.equal(await pane.locator('.aic-replying-text').textContent(), 'Входящий текст')
    await pane.locator('.aic-replying-x').click()
    await incoming.hover()
    await incoming.locator('.aic-answer').click({ timeout: 2000 })
    assert.ok(await pane.locator('.aic-replying').isVisible())
    await input.fill('Локальная проверка')
    await submit()
    const links = await page.evaluate(() => document.getElementById('webview-test-0').executeJavaScript('window.testReplies'))
    assert.deepEqual(links, [[7, 'REPLY', 4], [7, 'REPLY', 4], [7, 'REPLY', 5]])
    console.log('PASS quoted message IDs, double click, arrow, draft and reply restored after failure')
    const guest = code => page.evaluate(code => document.getElementById('webview-test-0').executeJavaScript(code), code)
    await guest('(' + addVideoFixture.toString() + ')()')
    const clips = pane.locator('.aic-album-item')
    await clips.nth(1).waitFor({ timeout: 8000 })
    assert.equal(await clips.count(), 2)
    await clips.nth(1).click({ position: { x: 8, y: 8 } })
    const video = pane.locator('.aic-lightbox:not([hidden]) video')
    await video.waitFor({ timeout: 5500 })
    assert.equal(await video.evaluate(v => new Promise(resolve => {
        const check = () => resolve(v.error?.message || v.videoWidth)
        if (v.error || v.readyState >= 2) return check()
        v.addEventListener('loadeddata', check, { once: true })
        v.addEventListener('error', check, { once: true })
        setTimeout(check, 5000)
    })), 48)
    await pane.locator('.aic-lb-close').click()
    await clips.first().locator('.aic-album-play').click()
    await pane.locator('.aic-toast').filter({ hasText: 'Видео не загрузилось' }).waitFor({ timeout: 5000 })
    await clips.nth(1).locator('.aic-album-play').click()
    await pane.locator('.aic-toast').filter({ hasText: 'Не удалось воспроизвести' }).waitFor({ timeout: 5000 })
    assert.ok(await pane.locator('.aic-lightbox').isHidden())
    assert.deepEqual(await guest('window.testVideos'), [32, 31, 32])
    assert.ok(await original.isVisible())
    console.log('PASS forwarded MAX album plays the selected clip, expired and corrupt clips stay in the split')
    await guest("window.__ciMxData.hist[7].msgs.push({id: 14, sender: 2, time: Date.now(), type: 'USER', attaches: [{_type: 'FILE', name:'Plan.xlsx', fileId: 777}]})")
    await input.fill('Не потерять черновик')
    await pane.locator('.aic-card.kind-file').click({ timeout: 6000 })
    await pane.locator('.aic-toast').filter({ hasText: 'скачать' }).waitFor({ timeout: 3500 })
    assert.ok(await original.isVisible())
    assert.equal(await pane.locator('.aic-title').textContent(), 'Second')
    assert.equal(await input.inputValue(), 'Не потерять черновик')
    await guest('window.allowDownload = true')
    await pane.locator('.aic-card.kind-file').click({ timeout: 3500 })
    await pane.locator('.aic-toast').filter({ hasText: 'Файл сохранён' }).waitFor({ timeout: 5000 })
    assert.equal(await fs.readFile(path.join(root, 'test-downloads', 'Plan.xlsx'), 'utf8'), 'PK-test-bytes')
    assert.ok(await original.isVisible())
    assert.equal(await input.inputValue(), 'Не потерять черновик')
    console.log('PASS MAX spreadsheet failure and retry preserve the draft and split, correct file bytes written')
    await require('./download-drop.cjs')({ page, pane, input, click, filename: 'Plan.xlsx', guestId: 'webview-test-2' })
    await input.fill('Сохранить после смены сети', { timeout: 3500 })
    await page.evaluate(() => window.dispatchEvent(new Event('offline')))
    await notify('app-hidden')
    await notify('system-resume')
    await notify('window-focus', true)
    await page.evaluate(() => window.dispatchEvent(new Event('online')))
    await notify('vpn-proxy-changed', { messengerIds: ['test-0'] })
    await page.waitForTimeout(600)
    assert.ok(await original.isVisible())
    assert.equal(await input.inputValue(), 'Сохранить после смены сети')
    assert.ok(await pane.locator('.aic-row').count() > 0)
    console.log('PASS split history and draft survive simulated tray, wake, network and VPN events')
    await click('#studioNav button:nth-child(2)')
    await click('#studioPopup [data-st-mode="trio"]')
    await page.keyboard.press('Escape')
    const notes = page.locator('.split-tool[data-tool="notes"]')
    await notes.waitFor({ timeout: 3500 })
    const chatUrl = await page.evaluate(async () => {
        const view = document.getElementById('webview-test-2')
        await view.executeJavaScript('void (window.__centrioOpenNotif = () => false)')
        return new URL('#chat/12', view.getURL()).href
    })
    await notify('notification-clicked-id', { messengerId: 'test-2', title: 'Телемост', nid: 'n1', url: chatUrl })
    await page.waitForFunction(() => document.activeElement?.id === 'webview-test-2', null, { timeout: 3500 })
    await page.waitForFunction(url => document.getElementById('webview-test-2').getURL() === url, chatUrl, { timeout: 3500 })
    assert.ok(await original.isVisible())
    assert.ok(await notes.isVisible())
    assert.equal(await input.inputValue(), 'Сохранить после смены сети')
    console.log('PASS three panes with inbox, notes and meeting, notification opens the exact chat link and retains draft')
    await click('.split-tool[data-tool="inbox"] .split-tool-change')
    await click('#studioPopup [data-member="test-1"]')
    assert.ok(!await original.isVisible(), 'Replacing the inbox itself should close the conversation')
    console.log('PASS replacing the inbox still closes it')
}
