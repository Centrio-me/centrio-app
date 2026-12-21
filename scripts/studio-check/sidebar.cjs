// Set PW_CORE to playwright-core and run node scripts/studio-check/sidebar.cjs.
// CENTRIO_SIDEBAR_SOURCE=1 uses a temporary renderer from source. Otherwise the app bundle must exist.
// CENTRIO_SIDEBAR_LONG_FOLDER=1 runs the long inline folder regression with real local messenger rows.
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
            left: px(rect.left),
            right: px(rect.right),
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
    const gaps = shown.slice(1).map((r, i) => {
        const prev = shown[i]
        // Expanded tools share a row. Check separation on both axes.
        return { pair: prev.id + ' / ' + r.id, gap: px(Math.max(r.top - prev.bottom, r.left - prev.right, prev.left - r.right)) }
    })
    return {
        viewport: [innerWidth, innerHeight],
        density: document.documentElement.dataset.density,
        pitch: parseFloat(getComputedStyle(rail).getPropertyValue('--rail-pitch')),
        logo: services[0]?.icon,
        overflow: [...document.querySelectorAll('.st-overflow-actions > button')].map(e => e.id),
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
async function setDensity(page, density) {
    // Exercise the real save/apply path, including the root mutation that invalidates the rail.
    await page.locator('#settingsBtn').evaluate(button => button.click())
    await page.locator('#settingsModal.show').waitFor({ timeout: 3500 })
    await page.locator('.settings-nav-item[data-section="appearance"]').evaluate(button => button.click())
    await page.locator('.density-item[data-density="' + density + '"]').evaluate(button => button.click())
    await page.waitForFunction(value => document.documentElement.dataset.density === value, density, { timeout: 3500 })
    await page.locator('#closeSettingsBtn').evaluate(button => button.click())
    await page.locator('#settingsModal').waitFor({ state: 'hidden', timeout: 3500 })
    await settle(page)
}
async function settle(page) {
    await page.evaluate(async () => {
        await document.fonts.ready
        await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)))
        await Promise.allSettled(
            document.getAnimations()
                .filter(a => a instanceof CSSTransition || a.effect?.target?.closest?.('#activityBar') && Number.isFinite(a.effect.getTiming().iterations))
                .map(a => a.finished)
        )
    })
}
async function checkExpanded(page, id) {
    const toggle = async () => {
        await page.locator('#studioSidebar').evaluate(button => button.click())
        await settle(page)
    }
    await toggle()
    await page.locator('#activityBar.sidebar-expanded').waitFor({ timeout: 2400 })
    const result = await page.evaluate(measure)
    await capture(id + '-expanded')
    fs.writeFileSync(path.join(out, id + '-expanded.json'), JSON.stringify(result, null, 2))
    if (process.env.CENTRIO_SIDEBAR_CHECK === '1') {
        assertControls(result, id + '-expanded')
        assert.ok(result.visible >= (result.density === 'comfortable' ? 7 : 8), id + ' expanded list cropped')
        const folder = result.rows.find(r => r.id === 'folder-personal')
        const service = result.rows.find(r => r.messenger)
        assert.ok(Math.abs(folder.x - service.x) <= 1, id + ' expanded folder misaligned')
    }
    await toggle()
}
function assertControls(result, id) {
    assert.equal(result.overlaps.length, 0, id + ' overlapping ' + JSON.stringify(result.overlaps))
    const services = result.rows.filter(r => r.visible && r.messenger)
    for (let i = 1; i < services.length; i++) {
        assert.ok(Math.abs(services[i].top - services[i - 1].top - result.pitch) <= 1, id + ' inconsistent service gap')
    }
    for (const button of ['cloudBtn', 'settingsBtn', 'downloadsBtn', 'vpnBtn', 'lockBtn']) {
        assert.equal(Number(result.controls.includes(button)) + Number(result.overflow.includes(button)), 1,
            id + ' missing or duplicated ' + button)
    }
    assert.ok(result.controls.includes('studioTools') && result.controls.includes('addMessengerBtn'), id + ' missing tools')
}
async function checkLongFolder(page) {
    const folder = page.locator('#folder-personal')
    const members = folder.locator('.folder-children > .messenger-item')
    const header = folder.locator('.folder-header')
    // Dispatch the same clicks as a keyboard shortcut would, without Playwright scrolling the target into view.
    async function click(item) {
        await item.evaluate(node => node.click())
        await settle(page)
    }
    async function checkVisible(item, name) {
        const [top, bottom, viewport] = await item.evaluate(node => {
            const rect = node.getBoundingClientRect()
            const list = document.getElementById('messengerList').getBoundingClientRect()
            return [rect.top - list.top, rect.bottom - list.top, list.height]
        })
        await capture('folder-' + name)
        assert.ok(top >= -0.5 && bottom <= viewport + 0.5 && bottom > top,
            name + ' outside list ' + JSON.stringify({top, bottom, viewport}))
    }
    await click(page.locator('#studioSidebar'))
    await click(header)
    assert.ok(await folder.evaluate(el => el.offsetHeight > document.getElementById('messengerList').clientHeight),
        'folder needs to exceed viewport height')
    for (const [member, name] of [[members.first(), 'first'], [members.last(), 'last'], [members.first(), 'return']]) {
        await click(member)
        assert.ok(await member.evaluate(el => el.classList.contains('active')), name + ' was not selected')
        await checkVisible(member, name)
    }
    await click(members.last())
    await click(header)
    await checkVisible(header, 'closed')
    await click(header)
    await checkVisible(members.last(), 'reopened')
    await click(page.locator('#studioSidebar'))
    await checkVisible(header, 'narrow')
    console.log('Long inline folder OK', out)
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
    try {
        await page.locator('#studioIntro .design-confirm').click({ timeout: 16000 })
    } catch (e) {
        await page.screenshot({path: path.join(out, 'failed-intro.png')})
        if (errors.length) throw Error(errors.join('\n'), { cause: e })
        throw e
    }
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
    if (process.env.CENTRIO_ADAPTIVE_QA === '1') {
        await require('./adaptive.cjs')({ app, page, out, measure })
        assert.deepEqual(errors, [])
        return
    }
    const results = []
    const longFolder = process.env.CENTRIO_SIDEBAR_LONG_FOLDER === '1'
    for (const [w, h, zoom] of longFolder ? [[900, 550, 1]] : [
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
        if (longFolder) {
            await checkLongFolder(page)
            assert.deepEqual(errors, [])
            return
        }
        const sizes = {}
        for (const density of ['compact', 'comfortable', 'normal']) {
            await setDensity(page, density)
            const id = [w, h, zoom * 100].join('-') + (density === 'normal' ? '' : '-' + density)
            const result = sizes[density] = await page.evaluate(measure)
            results.push({ id, ...result })
            console.log(id, JSON.stringify(result, (key, val) =>
                ['rows', 'gaps', 'toolbar', 'topGaps'].includes(key) ? undefined : val
            ))
            fs.writeFileSync(path.join(out, 'sidebar.json'), JSON.stringify(results, null, 2))
            await capture(id)
            if (zoom === 1 && (w === 1374 || w === 900)) await checkExpanded(page, id)
            if (process.env.CENTRIO_SIDEBAR_CHECK === '1') {
                const mark = await page.locator('#folder-personal .folder-header').evaluate((header) =>
                    getComputedStyle(header, '::before').display
                )
                assert.equal(mark, 'none', id + ' inactive folder shows a second selection marker')
                const active = page.locator('#messengerList > .messenger-item.active')
                assert.equal(await active.count(), 1, id + ' must have exactly one selected service')
                assert.ok(result.serviceIds.includes(await active.getAttribute('id')), id + ' selected service is offscreen')
            }
        }
        if (process.env.CENTRIO_SIDEBAR_CHECK === '1') {
            for (const k of ['width', 'pitch', 'logo']) {
                assert.ok(sizes.compact[k] < sizes.normal[k] && sizes.normal[k] < sizes.comfortable[k], 'density ' + k)
            }
        }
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
            assertControls(m, m.id)
            assert.equal(m.total, 8, m.id + ' missing service')
            assert.equal(m.offCenter.length, 0, m.id + ' misaligned ' + JSON.stringify(m.offCenter))
            assert.equal(
                m.titlebarOverlaps.length,
                0,
                m.id + ' titlebar collision ' + JSON.stringify(m.titlebarOverlaps)
            )
            assert.ok(
                m.viewport[1] < 450 ? m.visible >= 5 && m.serviceIds.includes('sidebar-rail-7')
                    : m.viewport[1] < 600 && m.density === 'comfortable' ? m.visible >= 7 : m.visible === 8,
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
