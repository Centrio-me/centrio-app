// After npm run build:renderer, set PW_CORE to playwright-core and run node scripts/studio-check/sidebar.cjs.
// STUDIO_SHOTS selects the output folder. CENTRIO_SIDEBAR_CHECK=1 enforces alignment and space for services.
/* global document, getComputedStyle, innerWidth, innerHeight, devicePixelRatio, requestAnimationFrame, CSSTransition */
'use strict'
const { _electron } = require(process.env.PW_CORE || 'playwright-core')
const http = require('node:http')
const fs = require('node:fs')
const path = require('node:path')
const os = require('node:os')
const assert = require('node:assert/strict')
const out = process.env.STUDIO_SHOTS || path.join(os.tmpdir(), 'centrio4-sidebar')
const server = http.createServer((req, res) => {
    res.setHeader('content-type', 'text/html;charset=utf-8')
    res.end(
        '<title>' +
            (req.url === '/0' ? '(9) Telegram' : 'MAX') +
            '</title><style>body{background:#15151b;color:#f6f7fa;font:500 18px system-ui;padding:20px;margin:0}</style>Чаты'
    )
})
let app

function measure() {
    const rail = document.getElementById('activityBar')
    const bounds = rail.getBoundingClientRect()
    const center = bounds.x + bounds.width / 2
    const px = (v) => Math.round(v * 10) / 10
    const list = document.getElementById('messengerList')
    const rows = []
    const selector = '.messenger-item,.folder-header,.workspace-rail-chip,button.activity-btn,.st-shelf button'
    for (const e of rail.querySelectorAll(selector)) {
        const rect = e.getBoundingClientRect()
        if (!rect.width || !rect.height || !e.checkVisibility({ visibilityProperty: true, opacityProperty: true }))
            continue
        let min = bounds.top,
            max = bounds.bottom
        for (let p = e.parentElement; p && p !== rail; p = p.parentElement) {
            if (getComputedStyle(p).overflowY !== 'visible') {
                const b = p.getBoundingClientRect()
                min = Math.max(min, b.top)
                max = Math.min(max, b.bottom)
            }
        }
        const icon =
            e.querySelector('.messenger-icon,.folder-icon-wrap,.workspace-switcher-icon,.ai-btn-glyph,svg,img') || e
        const b = icon.getBoundingClientRect()
        const id = e.id || e.closest('.folder-item')?.id || e.dataset.stMember || 'workspace-' + (e.dataset.id || 'all')
        const x = b.x + b.width / 2,
            y = b.y + b.height / 2
        const hit = e.contains(document.elementFromPoint(x, y))
        rows.push({
            id,
            messenger: e.classList.contains('messenger-item'),
            x: px(x),
            y: px(y),
            dx: px(x - center),
            top: px(rect.top),
            bottom: px(rect.bottom),
            size: px(rect.width),
            icon: px(b.width),
            visible: hit && b.top >= min - 0.5 && b.bottom <= max + 0.5,
            hit,
            clipped: rect.top < min - 0.5 || rect.bottom > max + 0.5
        })
    }
    rows.sort((a, b) => a.top - b.top)
    const shown = rows.filter((e) => e.visible)
    const services = shown.filter((e) => e.messenger)
    const controls = shown.filter((e) => !e.messenger)
    const toolbar = [...document.querySelectorAll('.titlebar button')]
        .filter((e) => e.checkVisibility({ visibilityProperty: true, opacityProperty: true }))
        .map((e) => {
            const r = e.getBoundingClientRect()
            return {
                id: e.id || e.title || e.className,
                left: px(r.left),
                right: px(r.right),
                y: px(r.top + r.height / 2)
            }
        })
        .filter((e) => e.right > e.left && e.y >= 0 && e.y < bounds.top)
        .sort((a, b) => a.left - b.left)
    const topGaps = toolbar
        .slice(1)
        .map((button, i) => ({ pair: toolbar[i].id + ' / ' + button.id, gap: px(button.left - toolbar[i].right) }))
    const gaps = shown.slice(1).map((r, i) => ({ pair: shown[i].id + ' / ' + r.id, gap: px(r.top - shown[i].bottom) }))
    return {
        viewport: [innerWidth, innerHeight],
        scale: devicePixelRatio,
        width: px(bounds.width),
        titlebarOverlaps: topGaps.filter((g) => g.gap < -0.5),
        visible: services.length,
        total: rows.filter((r) => r.messenger).length,
        serviceIds: services.map((e) => e.id),
        controls: controls.map((e) => e.id),
        offCenter: shown.filter((e) => Math.abs(e.dx) > 1).map((e) => [e.id, e.dx]),
        overlaps: gaps.filter((g) => g.gap < -0.5),
        listHeight: list.clientHeight,
        scrollHeight: list.scrollHeight,
        rows,
        gaps,
        toolbar,
        topGaps
    }
}
// Electron zoom changes the CSS viewport. Capture the full native window
// to avoid clipping the right / bottom controls in the zoomed screenshots.
async function capture(name) {
    const png = await app.evaluate(async ({ BrowserWindow }) => {
        const win = BrowserWindow.getAllWindows().find((w) => w.webContents.getURL().endsWith('index.html'))
        return (await win.webContents.capturePage()).toPNG().toString('base64')
    })
    fs.writeFileSync(path.join(out, name + '.png'), Buffer.from(png, 'base64'))
}
async function checkMenus(page, zoom) {
    const click = (selector) => page.locator(selector).click({ timeout: 3500 })
    const inside = async (selector) => {
        const el = page.locator(selector)
        await el.waitFor({ state: 'visible', timeout: 2800 })
        const ok = await el.evaluate(async (e) => {
            await Promise.allSettled(
                e
                    .getAnimations()
                    .filter((a) => a.effect.getTiming().iterations === 1)
                    .map((a) => a.finished)
            )
            const r = e.getBoundingClientRect()
            return r.x >= 0 && r.y >= 0 && r.right <= innerWidth + 1 && r.bottom <= innerHeight + 1
        })
        assert.ok(ok, selector + ' falls outside the viewport')
    }
    for (const [action, panel] of [
        ['downloadsBtn', 'downloadsPanel'],
        ['vpnBtn', 'vpnPanel'],
        ['settingsBtn', 'settingsModal']
    ]) {
        await click('#studioTools')
        await inside('#rightActivityBar')
        if (action === 'downloadsBtn') {
            await capture('tools-' + zoom * 100)
            assert.ok(
                await page.locator('#rightActivityBar').evaluate((e) => e.scrollHeight <= e.clientHeight + 1),
                'tools cropped'
            )
        }
        await click('#rightActivityBar #' + action)
        await inside(panel === 'settingsModal' ? '#settingsModal #closeSettingsBtn' : '#' + panel)
        if (action === 'settingsBtn') await click('#closeSettingsBtn')
        else await page.locator('#popupBackdrop').click({ position: { x: 8, y: 8 }, timeout: 2000 })
    }
    await click('#tqmToggleBtn')
    await inside('#tqmDropdown')
    await capture('menu-' + zoom * 100)
    await click('#tqmMute')
    await inside('#dndMenu')
    await page.keyboard.press('Escape')
    const bar = page.locator('#activityBar')
    for (const right of [false, true]) {
        await page.evaluate((right) => {
            if (right) document.querySelector('.main-container').appendChild(document.getElementById('activityBar'))
        }, right)
        await page.waitForFunction(
            (right) => document.querySelector('#activityBar').getBoundingClientRect().left > innerWidth / 2 === right,
            right,
            { timeout: 2000 }
        )
        await click('#workspaceSwitcherBtn')
        await inside('.workspace-switcher-menu:visible')
        await click('#workspaceSwitcherBtn')
        await page.locator('#messengerList').evaluate((e) => {
            e.scrollTop = 0
        })
        await click('#folder-personal .folder-header')
        await inside('#folderPanel')
        const folder = await page.locator('#folderPanel').boundingBox()
        const sidebar = await bar.boundingBox()
        assert.ok(
            right ? folder.x + folder.width <= sidebar.x : folder.x >= sidebar.x + sidebar.width,
            'folder covers rail'
        )
        await click('#folder-personal .folder-header')
    }
    await page.evaluate(() => {
        const container = document.querySelector('.main-container')
        const inbox = document.getElementById('allInboxPanel')
        container.insertBefore(
            document.getElementById('activityBar'),
            inbox?.parentElement === container ? inbox : document.querySelector('.content-area')
        )
    })
}
async function run() {
    fs.mkdirSync(out, { recursive: true })
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
    app = await _electron.launch({
        executablePath: require('electron'),
        args: [path.join(__dirname, 'sidebar-fixture.cjs')],
        env: {
            ...process.env,
            CENTRIO_SIDEBAR_QA: '1',
            CENTRIO_DESKTOP_URL: 'http://127.0.0.1:' + server.address().port
        },
        timeout: 16000
    })
    const page = await app.firstWindow({ timeout: 8000 })
    const errors = []
    page.on('pageerror', (e) => errors.push(e.message))
    await page.locator('#studioIntro .design-confirm').click({ timeout: 12000 })
    await page.locator('#folder-personal .folder-header').waitFor({ state: 'attached', timeout: 4500 })
    await page.locator('#workspaceSwitcher').waitFor({ state: 'attached', timeout: 4500 })
    await app.evaluate(({ BrowserWindow }) => {
        const win = BrowserWindow.getAllWindows().find((w) => w.webContents.getURL().endsWith('index.html'))
        for (let i = 0; i < 101; i++)
            win.webContents.send('app-notifs:item-update', {
                id: 'demo-' + i,
                title: 'MAX',
                messengerId: 'rail-1',
                isRead: false,
                body: 'Обсудим макет?',
                createdAt: new Date().toISOString()
            })
    })
    await page.waitForFunction(() => document.querySelector('#studioAlerts .st-counter')?.textContent === '99+', null, {
        timeout: 3500
    })
    // Show the same control as in a profile with a PIN without setting a PIN or touching the login flow.
    await page.evaluate(() => {
        document.getElementById('lockBtn').style.display = 'flex'
    })
    const results = []
    for (const [w, h, zoom] of [
        [1374, 865, 1],
        [1060, 680, 1],
        [900, 550, 1],
        [1374, 865, 1.25],
        [900, 550, 1.25]
    ]) {
        await app.evaluate(
            ({ BrowserWindow }, [width, height, scale]) => {
                const win = BrowserWindow.getAllWindows().find((w) => w.webContents.getURL().endsWith('index.html'))
                if (win.isMaximized()) win.unmaximize()
                win.setMinimumSize(720, 440)
                win.setContentSize(width, height)
                win.webContents.setZoomFactor(scale)
            },
            [w, h, zoom]
        )
        await page.waitForFunction(
            ([w, h, z]) => Math.abs(innerWidth * z - w) < 3 && Math.abs(innerHeight * z - h) < 3,
            [w, h, zoom],
            { timeout: 3500 }
        )
        await page.evaluate(async () => {
            await document.fonts.ready
            await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)))
            await Promise.allSettled(
                document
                    .getAnimations()
                    .filter((a) => a instanceof CSSTransition)
                    .map((a) => a.finished)
            )
        })
        const id = [w, h, zoom * 100].join('-')
        const result = await page.evaluate(measure)
        if (process.env.CENTRIO_SIDEBAR_CHECK === '1') {
            const mark = await page.locator('#folder-personal .folder-header').evaluate((header) =>
                getComputedStyle(header, '::before').display
            )
            assert.equal(mark, 'none', id + ' inactive folder shows a second selection marker')
            const active = page.locator('#messengerList > .messenger-item.active')
            assert.equal(await active.count(), 1, id + ' must have exactly one selected service')
            assert.ok(result.serviceIds.includes(await active.getAttribute('id')), id + ' selected service is offscreen')
        }
        results.push({ id, ...result })
        console.log(
            id,
            JSON.stringify(result, (key, val) =>
                ['rows', 'gaps', 'toolbar', 'topGaps'].includes(key) ? undefined : val
            )
        )
        fs.writeFileSync(path.join(out, 'sidebar.json'), JSON.stringify(results, null, 2))
        await capture(id)
        if (w === 1374 && zoom === 1.25) {
            await page.locator('#sidebar-rail-7').click({ timeout: 3000 })
            await page.locator('#sidebar-rail-7.active').waitFor({ timeout: 3000 })
        }
        if (w === 900 && process.env.CENTRIO_SIDEBAR_CHECK === '1') {
            try {
                await checkMenus(page, zoom)
            } catch (e) {
                await page.screenshot({ path: path.join(out, 'failed.png') })
                throw e
            }
        }
    }
    assert.deepEqual(errors, [])
    if (process.env.CENTRIO_SIDEBAR_CHECK === '1') {
        for (const m of results) {
            assert.equal(m.total, 8, m.id + ' missing service')
            assert.equal(m.offCenter.length, 0, m.id + ' misaligned ' + JSON.stringify(m.offCenter))
            assert.equal(m.overlaps.length, 0, m.id + ' overlapping ' + JSON.stringify(m.overlaps))
            assert.equal(
                m.titlebarOverlaps.length,
                0,
                m.id + ' titlebar collision ' + JSON.stringify(m.titlebarOverlaps)
            )
            assert.ok(
                m.viewport[1] < 450 ? m.visible >= 5 && m.serviceIds.includes('sidebar-rail-7') : m.visible === 8,
                m.id + ' only ' + m.visible + ' services'
            )
        }
    }
    console.log('Sidebar captures', out)
}
run()
    .catch((e) => {
        console.error(e.message, e.stack?.slice(0, 340))
        process.exitCode = 1
    })
    .finally(async () => {
        setTimeout(() => process.exit(process.exitCode || 0), 1800).unref()
        if (app) {
            await app.evaluate(({ app }) => app.exit(0)).catch(() => {})
            app.process().kill()
        }
        server.closeAllConnections()
        server.close()
    })
