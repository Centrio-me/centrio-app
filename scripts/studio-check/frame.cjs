/* global document, devicePixelRatio, innerWidth */
'use strict'
const { strict: assert } = require('node:assert')
const { execFileSync } = require('node:child_process')
const path = require('node:path')
async function hitChecks(app, page) {
    const w = await app.evaluate(({ BrowserWindow }) => {
        const win = BrowserWindow.getAllWindows().find((w) => w.webContents.getURL().endsWith('index.html'))
        return { handle: win.getNativeWindowHandle().readUInt32LE(), pid: process.pid }
    })
    const points = await page.evaluate(() => {
        const buttons = [
            ...document.querySelectorAll('#studioNav button,#studioSplit,#studioAlerts,#studioSidebar,#studioWindow,#tqmToggleBtn,#minimizeBtn,#maximizeBtn,#closeBtn')
        ]
        return buttons
            .filter((el) => el.offsetWidth)
            .map((b) => {
                const rect = b.getBoundingClientRect()
                const x = rect.x + rect.width / 2,
                    y = rect.y + rect.height / 2
                return {
                    x: Math.round(x * devicePixelRatio),
                    y: Math.round(y * devicePixelRatio),
                    name: b.title || b.className,
                    dom: b.contains(document.elementFromPoint(x, y))
                }
            })
    })
    if (process.platform !== 'win32') return
    const hits = execFileSync(
        'powershell.exe',
        ['-NoProfile', '-NonInteractive', '-File', path.join(__dirname, 'window-hits.ps1')],
        { input: JSON.stringify({ ...w, points }), encoding: 'utf8', timeout: 15000, windowsHide: true }
    )
        .trim()
        .split(/\s+/)
        .map(Number)
    console.log(
        'Windows hit test',
        points.map((p, i) => [p.name, p.dom, hits[i]])
    )
    assert.ok(points.length >= 11)
    for (const [i, p] of points.entries()) {
        assert.ok(p.dom, p.name + ' is covered')
        assert.equal(hits[i], 1, p.name + ' must be HTCLIENT')
    }
}
module.exports = async ({ app, page, click, openAppearance, nativeShot, work, dash, chats, wait, ui }) => {
    await hitChecks(app, page)
    // The player shortcut stays mounted while idle. Detach lives in the left group.
    assert.deepEqual(await page.locator('.st-top > button:visible').evaluateAll(nodes => nodes.map(n => n.id)),
        ['studioSplit', 'studioAlerts'])
    assert.ok(await page.locator('#studioWindow').isVisible())
    await click('#tqmToggleBtn')
    for (const id of ['tqmBack', 'tqmForward', 'tqmReload', 'tqmMute']) {
        assert.ok(await page.locator('#tqmDropdown #' + id).isVisible(), id + ' is missing')
    }
    await click('#tqmMute')
    assert.ok(await page.locator('#dndMenu.show').isVisible())
    assert.equal(await page.locator('#tqmDropdown.show').count(), 0)
    await page.keyboard.press('Escape')
    await click(work)
    if (process.platform === 'win32') {
        for (const full of [true, false]) {
            await app.evaluate(({ BrowserWindow }) => {
                const win = BrowserWindow.getAllWindows().find((w) => w.webContents.getURL().endsWith('index.html'))
                const wc = win.webContents
                wc.sendInputEvent({ type: 'keyDown', keyCode: 'F11' })
                wc.sendInputEvent({ type: 'keyUp', keyCode: 'F11' })
            })
            await wait(410)
            const state = await app.evaluate(({ BrowserWindow }) =>
                BrowserWindow.getAllWindows()
                    .find((w) => w.webContents.getURL().endsWith('index.html'))
                    .isFullScreen()
            )
            assert.equal(state, full, 'fullscreen keyboard shortcut')
            if (full) await hitChecks(app, page)
        }
    }
    await openAppearance()
    await wait(420)
    const grips = '.split-handle:visible'
    await nativeShot('cover')
    assert.equal(await page.locator(grips).count(), 0, 'split grip over settings')
    await click('#closeSettingsBtn')
    await click('#statusMemory')
    await wait(400)
    assert.equal(await page.locator(grips).count(), 0, 'split grip over task manager')
    await click('.tm-x')
    await click('#studioSplit')
    assert.equal(await page.locator(grips).count(), 0, 'split grip over menu')
    await click('.st-heading button')
    await click('.st-shelf button:last-child')
    await nativeShot('nearby')
    const box = await page.locator('.st-shelf button:last-child').boundingBox()
    const menu = await page.locator('#rightActivityBar').boundingBox()
    assert.ok(menu.width < 90 && Math.abs(menu.x - box.x) < 100, JSON.stringify({ box, menu }))
    await click('#appNotifBtn')
    await click('.st-alert-close')
    assert.ok(await page.locator(grips).count())
    await click(dash)
    assert.equal((await ui()).panes.length, 4)
    await click(chats)
    assert.equal((await ui()).panes.length, 0)
    await click(work)
    assert.equal((await ui()).panes.length, 2)
    await click('.st-shelf button:last-child')
    await click('#mediaPlayerBtn')
    const mp = await page.locator('.media-player-popup.show').boundingBox()
    assert.ok(
        mp && mp.x >= 0 && mp.y >= 0 && mp.x + mp.width <= (await page.evaluate(() => innerWidth)),
        JSON.stringify(mp)
    )
    await click('#studioSidebar')
    await wait(370)
    assert.equal(await page.locator('#studioSidebar').getAttribute('aria-expanded'), 'true')
    await click('#studioSidebar')
    await wait(370)
    assert.ok(await page.locator(grips).count(), 'grip after media')
    await click('#studioTools')
    await page.evaluate(() => document.getElementById('settingsBtn').click())
    await page.locator('#settingsModal.show').waitFor({ timeout: 2000 })
    assert.equal(await page.locator('#rightActivityBar').isVisible(), false, 'toolbar above settings')
    await click('#closeSettingsBtn')
    await openAppearance()
    await click('.theme-item[data-theme=aurora]')
    await click('#closeSettingsBtn')
    await wait(400)
    await hitChecks(app, page)
    for (const [width, zoom] of [
        [1250, 1],
        [1100, 1.25],
        [1100, 1.5]
    ]) {
        await app.evaluate(
            ({ BrowserWindow }, [width, zoom]) => {
                const win = BrowserWindow.getAllWindows().find((w) => w.webContents.getURL().endsWith('index.html'))
                win.setSize(width, 760)
                win.webContents.setZoomFactor(zoom)
            },
            [width, zoom]
        )
        await wait(430)
        console.log('Width and zoom', width, zoom)
        await nativeShot('scale-' + zoom)
        await hitChecks(app, page)
        await click(dash)
        assert.equal((await ui()).panes.length, 4)
        await click(chats)
        assert.equal((await ui()).panes.length, 0)
        await click(work)
        assert.equal((await ui()).panes.length, 2)
        await click('#settingsBtn')
        await wait(320)
        await click('#closeSettingsBtn')
    }
    await app.evaluate(({ BrowserWindow }) => {
        const win = BrowserWindow.getAllWindows().find((w) => w.webContents.getURL().endsWith('index.html'))
        win.webContents.setZoomFactor(1)
        win.setSize(1380, 900)
    })
    await wait(350)
    await click(chats)
    await openAppearance()
    await click('#studioChoice button:nth-of-type(2)')
    await click('#closeSettingsBtn')
    assert.ok(await page.locator('.titlebar-right #tqmReload').isVisible())
    assert.equal(await page.locator('#studioNav').isVisible(), false)
    await click('#splitBtn')
    await click('#splitLayoutPicker [data-layout="2x2"]')
    assert.ok(await page.locator(grips).count(), 'grip after layout')
    assert.equal(await page.locator('#popupBackdrop.show').count(), 0)
    await click('.split-zone-placeholder')
    await click('#splitZonePicker [data-tool=notes]')
    assert.equal(await page.locator('#popupBackdrop.show').count(), 0)
    assert.ok(await page.locator(grips).count(), 'grip after choosing a tool')
    await click('#splitBtn')
    await click('#splitExitBtn')
    assert.equal(await page.locator('#popupBackdrop.show').count(), 0)
    console.log('PASS frame')
}
