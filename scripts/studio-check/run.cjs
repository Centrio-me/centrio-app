/* global document, window, innerWidth, getComputedStyle */
'use strict'
const { _electron } = require(process.env.PW_CORE || 'playwright-core')
const http = require('node:http'),
    fs = require('node:fs'),
    path = require('node:path'),
    os = require('node:os')
const { strict: assert } = require('node:assert')
const server = http.createServer((req, res) => {
    res.setHeader('content-type', 'text/html;charset=utf-8')
    if (
        process.env.CENTRIO_DOCUMENTS === '1' &&
        (req.url.startsWith('/sheet.xlsx') || req.url.includes('dialog=slider'))
    ) {
        res.end(`<meta charset="utf-8"><title>Отчёт.xlsx</title>
            <style>body{margin:0;color:#242c33;background:#f5f7fa;font:14px system-ui}header{background:#207555;color:white;padding:13px 22px}
            section{padding:10px 22px;background:#fff}table{border-collapse:collapse;min-width:100%;background:#fff;text-align:left}
            th,td{border:1px solid #e1e4eb;padding:7px 12px}th{background:#f0f3f5;color:#56626a;text-align:center;font-weight:500}
            td:focus{outline:2px solid #207555}</style>
            <header>Отчёт.xlsx</header><section>Тестовая таблица · Лист 3</section>
            <table><tr><th></th>${'ABCDEFGH'
                .split('')
                .map((l) => '<th>' + l + '</th>')
                .join('')}</tr>
            ${Array.from({ length: 26 }, (_, i) => '<tr><th>' + (i + 1) + '</th>' + '<td contenteditable></td>'.repeat(8) + '</tr>').join('')}</table>
            <script>document.oncontextmenu = e => e.preventDefault()</script>`)
        return
    }
    const title = ['Telegram', 'WhatsApp', 'VK'][+req.url.slice(1)] || 'Test'
    res.end(
        '<title>' +
            title +
            '</title><style>body{background:#242431;color:white;font:16px sans-serif;display:grid;place-items:center;height:90%}button{padding:20px;position:fixed;left:50%;top:50%;transform:translate(-50%,-50%)}</style><button onclick="this.textContent=\'Clicked\'">' +
            title +
            '</button><input id="draft" placeholder="Draft">'
    )
})
let app, page
const wait = (ms) => new Promise((r) => setTimeout(r, ms))
const out = path.join(os.tmpdir(), 'centrio4-check')
const shot = async (n) => {
    await wait(320)
    await page.screenshot({ path: path.join(out, 'qa-' + n + '.png'), timeout: 2200 })
}
async function nativeShot(name) {
    const data = await app.evaluate(async ({ BrowserWindow }) => {
        const win = BrowserWindow.getAllWindows().find((w) => w.webContents.getURL().endsWith('index.html'))
        const img = await win.webContents.capturePage()
        return img.resize({ width: 980 }).toPNG().toString('base64')
    })
    fs.writeFileSync(path.join(out, 'qa-' + name + '.png'), Buffer.from(data, 'base64'))
}
const ui = async () =>
    await page.evaluate(() => ({
        selected: document.querySelector('#studioNav button[aria-pressed=true]')?.title,
        panes: [...document.querySelectorAll('.split-tool-bar')].map((b) => b.dataset.stMember || b.innerText),
        visible: [...document.querySelectorAll('webview')]
            .filter((e) => e.clientWidth && getComputedStyle(e).opacity !== '0')
            .map((e) => e.id),
        pop: document.querySelector('#studioPopup:not([hidden])')?.textContent.slice(0, 84),
        top: document.elementFromPoint(innerWidth / 2, 120)?.className
    }))
async function click(q) {
    console.log('click', q)
    await page.locator(q).first().click({ timeout: 2200 })
    await wait(140)
}
async function openAppearance() {
    await click('#tqmToggleBtn')
    await click('#menuSettings')
    await click('.settings-nav-item[data-section="appearance"]')
}
async function openBellNotification(messengerId) {
    await app.evaluate(({ BrowserWindow }, id) => {
        const main = BrowserWindow.getAllWindows().find((w) => w.webContents.getURL().endsWith('index.html'))
        main.webContents.send('app-notifs:item-update', {
            id: 'local-split-' + id,
            messengerId: id,
            title: 'Команда',
            body: 'Статус проекта',
            isRead: false,
            createdAt: new Date().toISOString()
        })
    }, messengerId)
    await click('#studioAlerts')
    await click('#appNotifList .app-notif-item[data-id="local-split-' + messengerId + '"]')
}
const work = '#studioNav button:nth-child(2)',
    dash = '#studioNav button:nth-child(3)',
    chats = '#studioNav button:first-child'
const change = (k) => '.split-tool[data-tool="' + k + '"] .split-tool-change'
const pick = (id) => '#studioPopup [data-member="' + id + '"]'
const errors = []
async function guest(index) {
    const id = 'webview-test-' + index
    const p = await page.locator('#' + id).evaluate((view) => {
        const rect = view.getBoundingClientRect(),
            x = rect.x + rect.width / 2,
            y = rect.y + rect.height / 2
        return { x, y, target: document.elementFromPoint(x, y)?.id }
    })
    assert.equal(p.target, id, 'overlay intercepted guest at ' + JSON.stringify(p))
    await page.mouse.click(p.x, p.y)
    await wait(140)
    const content = await app.evaluate(async ({ webContents }, n) => {
        const view = webContents
            .getAllWebContents()
            .find((w) => w.getType() === 'webview' && w.getURL().endsWith('/' + n))
        return view?.executeJavaScript(
            "(()=>{ const b=document.querySelector('button');const text=b.innerText;b.innerText=document.title;return text })()"
        )
    }, index)
    assert.equal(content, 'Clicked', 'guest ' + index + ' did not receive mouse event')
}
async function checkPageNavigation() {
    const header = '.st-webbar[data-st-member="test-0"]'
    const bar = page.locator(header)
    const menu = '#studioPopup.st-page-menu'
    const action = (name) => ' [data-page-action="' + name + '"]'
    const view = (n, script) =>
        page.locator('#webview-test-' + n).evaluate((v, code) => v.executeJavaScript(code), script)
    // A site may consume right clicks itself. Only the header belongs to Centrio.
    await view(0, "document.oncontextmenu = e => e.preventDefault(); location.hash = 'sheet'")
    await view(2, "document.getElementById('draft').value = 'unsaved'")
    await guest(2)
    await page.waitForSelector(header + action('back') + ':enabled', { state: 'attached', timeout: 3500 })
    assert.ok(await bar.locator(action('forward')).isDisabled())
    await bar.locator('button').first().click({ button: 'right' })
    assert.equal(await page.locator(menu + ' [data-page-action]').count(), 3)
    await shot('page-menu')
    await click(menu + action('back'))
    await page.waitForSelector(header + action('forward') + ':enabled', { state: 'attached', timeout: 3500 })
    assert.equal(await view(0, 'location.hash'), '')
    await click(header + ' .st-expand')
    await wait(240)
    await click(header + action('forward'))
    assert.equal(await view(0, 'location.hash'), '#sheet')
    await click(header + ' .st-expand')
    await wait(240)
    const oldWidth = await bar.evaluate((el) => {
        const original = el.style.width
        el.style.width = '245px'
        return original
    })
    await wait(220)
    assert.equal(await bar.locator(action('back')).isVisible(), false)
    assert.ok(await bar.evaluate((el) => el.scrollWidth <= el.clientWidth + 1))
    await click(header + ' .st-page-more')
    await page.keyboard.press('Escape')
    assert.ok(await bar.locator('.st-page-more').evaluate((b) => document.activeElement === b))
    await click(header + ' .st-page-more')
    await view(0, "document.getElementById('draft').value = 'before reload'")
    await click(menu + action('reload'))
    await page.waitForFunction(() => !document.getElementById('webview-test-0').isLoading(), null, { timeout: 3500 })
    assert.equal(await view(0, "document.getElementById('draft').value"), '')
    assert.equal(await view(2, "document.getElementById('draft').value"), 'unsaved')
    await bar.evaluate((el, width) => {
        el.style.width = width
    }, oldWidth)
    await view(0, 'history.replaceState(null, "", location.pathname)')
    await wait(240)
    console.log('PASS page navigation, including zoom, context menu, narrow layout and isolated reload')
}
async function run() {
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
    fs.mkdirSync(out, { recursive: true })
    app = await _electron.launch({
        executablePath: require('electron'),
        args: [path.join(__dirname, 'desktop.cjs')],
        env: {
            ...process.env,
            CENTRIO_DESKTOP_FIXTURE: '1',
            CENTRIO_DESKTOP_URL: 'http://127.0.0.1:' + server.address().port
        },
        timeout: 12000
    })
    app.process().stderr.on('data', (d) => {
        if (/(Exception|Error: |Uncaught|TypeError|ReferenceError)/.test(d.toString()))
            console.log(d.toString().slice(-270))
    })
    page = await app.firstWindow({ timeout: 6500 })
    page.on('pageerror', (e) => {
        errors.push(e.message)
        console.log('PAGE', e.stack.slice(0, 450))
    })
    page.on('console', (m) => {
        if (m.type() === 'error') console.log(m.text().slice(0, 145))
    })
    await page.waitForSelector('#studioNav', { timeout: 8500 })
    await wait(850)
    const single = process.env.CENTRIO_QA_SINGLE === '1'
    if (single) {
        await click('#studioIntro .design-card:nth-of-type(2)')
        await click('#studioIntro .design-confirm')
        assert.equal(await page.locator('html[data-studio]').count(), 0)
        await click('#settingsBtn')
        await click('.settings-nav-item[data-section="appearance"]')
        await click('#studioChoice .design-card:first-of-type')
        await click('#closeSettingsBtn')
        await click(work)
        await click('#studioPopup > button')
        assert.equal((await ui()).panes.length, 2)
        await click(change('notes'))
        await click(pick('test-0'))
        await guest(0)
        await click('.st-webbar .st-expand')
        await wait(340)
        await guest(0)
        await click(work)
        await wait(340)
        await guest(0)
        await click(dash)
        assert.equal((await ui()).panes.length, 4)
        await click(chats)
        await click(work)
        await guest(0)
        assert.equal(errors.length, 0)
        console.log('PASS single messenger with opt-in, tabs and classic start')
        return
    }
    await shot('intro')
    await click('#studioIntro .design-confirm')
    if (process.env.CENTRIO_INBOX_READS === '1') {
        await require('./inbox-reads.cjs')({ app, page, click })
        assert.deepEqual(errors, [])
        return
    }
    if (process.env.CENTRIO_DOCUMENTS === '1') {
        await require('./documents.cjs')({ app, page, click, wait, shot, work, pick, change })
        assert.deepEqual(errors, [])
        return
    }
    if (process.env.CENTRIO_SAVED_LAYOUTS === '1') {
        // A shortcut bypasses the Studio picker. The same guest survives the
        // change, but its expanded state must not hide the rest of the preset.
        await click(work)
        await click(change('inbox'))
        await click(pick('test-0'))
        await click(change('notes'))
        await click(pick('test-1'))
        await click('.st-webbar[data-st-member="test-0"] .st-expand')
        await wait(260)
        assert.equal(await page.locator('html.st-zoom').count(), 1)
        await page.evaluate(() =>
            document.dispatchEvent(new CustomEvent('centrio-shortcut', { detail: { action: 'splitPreset', index: 0 } }))
        )
        await wait(340)
        assert.equal(await page.locator('.st-page-only').count(), 2)
        assert.equal(await page.locator('html.st-zoom,.st-max').count(), 0, 'old preset must restore both panes')
        await guest(0)
        await guest(1)
        await click(chats)
        for (const [label, count] of [
            ['Two', 2],
            ['Three', 3]
        ]) {
            await click('#studioNav button:last-child')
            await click('#studioPopup .st-line button:has-text("' + label + '")')
            await wait(340)
            const bars = page.locator('.st-page-only')
            assert.equal(await bars.count(), count)
            await bars.last().click({ button: 'right' })
            assert.ok(await page.locator('#studioPopup [data-page-action=reload]').isEnabled())
            await shot('saved-' + count)
            await page.evaluate(() => window.dispatchEvent(new Event('resize')))
            assert.ok(await page.locator('#studioPopup').isHidden())
            for (let n = 0; n < count; n++) await guest(n)
            await click(chats)
            assert.equal(await page.locator('.st-page-only,.st-web').count(), 0)
        }
        assert.deepEqual(errors, [])
        console.log('PASS saved layouts')
        return
    }
    if (process.env.CENTRIO_FRAME === '1') {
        await require('./frame.cjs')({ app, page, click, openAppearance, nativeShot, work, dash, chats, wait, ui })
        assert.deepEqual(errors, [])
        return
    }
    if (process.env.CENTRIO_PANELS === '1') {
        await app.evaluate(({ BrowserWindow }) => {
            const main = BrowserWindow.getAllWindows().find((w) => w.webContents.getURL().endsWith('index.html'))
            for (const [i, title] of ['Команда', 'Дизайн продукта'].entries()) {
                main.webContents.send('app-notifs:item-update', {
                    id: 'local-demo-' + i,
                    title,
                    messengerId: 'test-0',
                    isRead: false,
                    body: i ? 'Готовы новые макеты. Посмотрим вместе?' : 'Созвон перенесли на 11:00.',
                    createdAt: new Date(Date.now() - 60000 * (6 + i)).toISOString()
                })
            }
        })
        await page.waitForFunction(
            () => document.querySelector('#studioAlerts .st-counter')?.textContent === '2',
            null,
            { timeout: 3000 }
        )
        await click('#studioAlerts')
        assert.ok(await page.locator('#appNotifPanel.active').count())
        await wait(320)
        await guest(0)
        await nativeShot('alerts')
        await page.locator('#appNotifSearchInput').fill('макеты')
        await wait(400)
        assert.equal(await page.locator('#appNotifList .app-notif-item').count(), 1)
        await page.locator('#appNotifSearchInput').fill('')
        await wait(400)
        await click('#appNotifMarkAllRead')
        assert.equal(await page.locator('#studioAlerts .st-counter').textContent(), '')
        await click('.st-alert-close')
        await click('#statusUnread')
        assert.ok(await page.locator('#appNotifPanel.active').count())
        await click('#studioAlerts')
        await click('#statusMemory')
        await wait(800)
        await nativeShot('manager')
        await click('.tm-x')
        await click('.st-shelf button:last-child')
        await click('#todosBtn')
        await wait(320)
        await guest(0)
        await click('.st-shelf button:last-child')
        await click('#todosBtn')
        await wait(320)
        await guest(0)
        await click('#tqmToggleBtn')
        await nativeShot('menu')
        await click('#tqmToggleBtn')
        await click('.st-shelf button:last-child')
        await nativeShot('tools')
        await click('#appNotifBtn')
        await click('.st-alert-close')
        await click('#allInboxBtn')
        await wait(360)
        await nativeShot('inbox')
        await click('#allInboxBtn')
        await click('#tqmToggleBtn')
        await click('#menuSettings')
        await click('.settings-nav-item[data-section="allInbox"]')
        const backgrounds = page.locator('.aib-settings')
        const activeWallpaper = () => backgrounds.locator('.aib-swatch.is-on').getAttribute('data-bg')
        await click('.aib-settings [data-bg="boreal"]')
        await click('.aib-settings [data-service="max"]')
        await click('.aib-settings [data-bg="max"]')
        await click('.aib-settings [data-service="telegram"]')
        assert.equal(await activeWallpaper(), 'boreal')
        await click('#closeSettingsBtn')
        await click('#tqmToggleBtn')
        await click('#menuSettings')
        await click('.settings-nav-item[data-section="allInbox"]')
        await click('.aib-settings [data-service="max"]')
        assert.equal(await activeWallpaper(), 'max')
        await click('.aib-settings .aib-inherit')
        assert.equal(await activeWallpaper(), 'boreal')
        assert.equal(errors.length, 0)
        console.log('PASS panels')
        return
    }
    console.log(await ui())
    await shot('start')
    await click(work)
    assert.equal((await ui()).panes.length, 2)
    await shot('work')
    await click(dash)
    assert.equal((await ui()).panes.length, 4)
    await click(work)
    assert.equal((await ui()).panes.length, 2)
    await click(change('notes'))
    console.log(await ui())
    await click(pick('test-1'))
    console.log(await ui())
    await shot('two')
    const details = () =>
        app.evaluate(async ({ webContents }) =>
            Promise.all(
                webContents
                    .getAllWebContents()
                    .filter((w) => w.getType() === 'webview')
                    .map(async (v) => [
                        v.getTitle(),
                        await v.executeJavaScript('[document.body.innerText,innerWidth,innerHeight]')
                    ])
            )
        )
    console.log('guests', await details())
    await guest(1)
    await click('.st-webbar .st-detach')
    await wait(600)
    console.log(
        'detached',
        app.windows().map((w) => w.url().split('/').pop()),
        await ui()
    )
    assert.ok(app.windows().some((w) => w.url().endsWith('detachedWindow.html')))
    await shot('detached')
    await click('.st-webbar .st-detach')
    await wait(550)
    assert.deepEqual((await ui()).visible, ['webview-test-1'])
    await guest(1)
    await click('.st-webbar .st-expand')
    console.log(await ui())
    await shot('zoom')
    console.log('zoom view', await details())
    await click('.st-webbar .st-expand')
    await click('.st-webbar button:first-child')
    await click(pick('test-2'))
    console.log(await ui())
    await guest(2)
    await click(change('inbox'))
    await click(pick('test-0'))
    await wait(520)
    await nativeShot('native')
    await shot('pair')
    console.log('pair', await ui())
    await guest(0)
    await guest(2)
    await checkPageNavigation()
    const handle = page.locator('.split-handle:visible').first()
    const box = await handle.boundingBox()
    assert.ok(box)
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2)
    await page.mouse.down()
    await page.mouse.move(box.x - 130, box.y + box.height / 2, { steps: 10 })
    await page.evaluate(() => window.dispatchEvent(new Event('blur')))
    await page.mouse.up()
    await wait(340)
    assert.equal(await page.locator('.split-handle.dragging').count(), 0)
    await guest(0)
    await guest(2)
    await click('#sidebar-test-0')
    await click('#sidebar-test-2')
    assert.equal((await ui()).visible.length, 2)
    await click('[data-st-member="test-0"] .st-expand')
    await wait(250)
    assert.ok(await page.locator('html.st-zoom').count())
    await click('#sidebar-test-2')
    await wait(250)
    assert.equal(await page.locator('html.st-zoom').count(), 0)
    await guest(2)
    await click('[data-st-member="test-0"] .st-expand')
    await openBellNotification('test-0')
    assert.equal(await page.locator('html.st-zoom').count(), 1)
    await openBellNotification('test-2')
    await page.waitForSelector('html.st-zoom', { state: 'detached', timeout: 1800 })
    assert.equal((await ui()).visible.length, 2)
    await guest(2)
    await click(chats)
    assert.equal((await ui()).panes.length, 0)
    await click('#studioNav button:nth-child(2)')
    await openAppearance()
    await shot('settings')
    await page.evaluate(() => {
        window.__centrioMorningSummary.showNow()
    })
    const summary = page.locator('.ai-bubble.shown:not(.leaving)')
    await summary.waitFor({ state: 'attached', timeout: 2500 })
    assert.equal(await summary.isVisible(), false, 'summary covers settings')
    for (const theme of ['dock', 'light', 'adaptive', 'aurora', 'daytime', 'embedded']) {
        await click('.theme-item[data-theme=' + theme + ']')
        await wait(340)
        assert.equal(
            await page.evaluate(() => document.documentElement.dataset.fx || document.documentElement.dataset.theme),
            theme
        )
        await click('#closeSettingsBtn')
        await shot('theme-' + theme)
        await openAppearance()
    }
    await click('#studioChoice button:nth-of-type(2)')
    await shot('classic-settings')
    assert.equal(await page.locator('html[data-studio]').count(), 0)
    assert.equal(await summary.isVisible(), false, 'summary covers classic settings')
    await click('#studioChoice button:nth-of-type(1)')
    await click('#closeSettingsBtn')
    await summary.waitFor({ state: 'visible', timeout: 2500 })
    await summary.locator('.ai-bubble-x').click({ timeout: 2500 })
    await openAppearance()
    await click('.settings-nav-item[data-section="assistant"]')
    await click('#morningSummaryGroup .vsc-btn-secondary')
    await page.locator('#settingsModal').waitFor({ state: 'hidden', timeout: 2500 })
    await summary.waitFor({ state: 'visible', timeout: 2500 })
    await summary.locator('.ai-bubble-x').click({ timeout: 2500 })
    assert.ok(await page.locator('html[data-studio]').count())
    await app.evaluate(({ BrowserWindow }) =>
        BrowserWindow.getAllWindows()
            .find((w) => w.webContents.getURL().endsWith('index.html'))
            .setSize(990, 720)
    )
    await wait(400)
    await click(dash)
    await shot('compact')
    assert.equal((await ui()).panes.length, 4)
    await click(chats)
    assert.equal((await ui()).panes.length, 0)
    await click(work)
    assert.equal((await ui()).visible.length, 2)
    await click('.st-webbar[data-st-member="test-2"] .st-detach')
    await wait(560)
    await guest(0)
    const detached = await app.browserWindow(app.windows().find((w) => w.url().endsWith('detachedWindow.html')))
    await detached.evaluate((win) => win.minimize())
    await wait(350)
    assert.equal(await detached.evaluate((win) => win.isMinimized()), true)
    await openBellNotification('test-2')
    await wait(350)
    assert.equal(await detached.evaluate((win) => win.isVisible() && !win.isMinimized()), true)
    await detached.dispose()
    await page.bringToFront()
    await click('.st-webbar[data-st-member="test-2"] .st-detach')
    await wait(700)
    await guest(0)
    await guest(2)
    await page.reload({ waitUntil: 'domcontentloaded' })
    // Startup work and the splash fade vary with machine load. Still exercise
    // the actual pointer targets below, after the workspace has been revealed.
    await page.locator('#startupSplash.hidden').waitFor({ state: 'attached', timeout: 8500 })
    await page.locator('#startupSplash').waitFor({ state: 'hidden', timeout: 2500 })
    console.log('after reload', await ui())
    assert.equal(await page.locator('#studioIntro').count(), 0)
    assert.equal((await ui()).visible.length, 2)
    await guest(0)
    await guest(2)
    assert.equal(errors.length, 0)
    console.log('PASS desktop')
}
const alarm = setTimeout(() => {
    console.error('timeout')
    app?.process().kill()
    process.exit(1)
}, 90000)
run()
    .catch(async (e) => {
        console.error(String(e).slice(0, 1000))
        process.exitCode = 1
        await shot('failure').catch(() => {})
    })
    .finally(async () => {
        server.close()
        if (app) {
            await app.evaluate(({ app }) => app.exit(0)).catch(() => {})
            app.process().kill()
        }
        clearTimeout(alarm)
        setTimeout(() => process.exit(process.exitCode || 0), 300)
    })
