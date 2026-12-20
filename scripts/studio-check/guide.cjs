'use strict'
/* global document, innerHeight */
// A local fixture; see desktop.cjs. Dispatch the final onboarding signal instead of signing up.
const { _electron } = require(process.env.PW_CORE || 'playwright-core')
const assert = require('node:assert/strict')
const http = require('node:http')
const path = require('node:path')
const fs = require('node:fs')
const os = require('node:os')

const out = path.join(os.tmpdir(), 'centrio4-check')
const server = http.createServer((_, response) => response.end('<html><title>Fixture</title></html>'))

// BrowserWindow captures the actual scaled pixels. CDP clips its screenshots
// in unscaled coordinates, which cuts off the right side at higher zoom.
async function capture(app, control) {
    const rect = await control.boundingBox()
    return app.evaluate(async ({ BrowserWindow }, rect) => {
        const win = BrowserWindow.getAllWindows().find((w) => w.webContents.getURL().endsWith('index.html'))
        const clip = Object.fromEntries(
            Object.entries(rect).map(([k, v]) => [k, Math.round(v * win.webContents.getZoomFactor())])
        )
        const img = await win.webContents.capturePage(clip)
        return img.toPNG().toString('base64')
    }, rect)
}

// Measure the painted thumb, including Chromium's rounding at fractional zoom.
async function checkSwitch(app, control, checked) {
    assert.equal(await control.isChecked(), checked)
    await control.scrollIntoViewIfNeeded()
    await control.page().waitForTimeout(210)
    const png = await capture(app, control)
    const gaps = await app.evaluate(({ nativeImage }, data) => {
        const img = nativeImage.createFromBuffer(Buffer.from(data, 'base64'))
        const { width, height } = img.getSize()
        const pixels = img.toBitmap()
        const white = (x, y) => {
            const i = (y * width + x) * 4
            return pixels[i] > 232 && pixels[i + 1] > 232 && pixels[i + 2] > 232
        }
        // The middle row excludes the rounded corners and the light background.
        const xs = Array.from({ length: width - 2 }, (_, i) => i + 1).filter((x) => white(x, Math.floor(height / 2)))
        const center = Math.round((xs.at(0) + xs.at(-1)) / 2)
        const ys = Array.from({ length: height }, (_, i) => i).filter((y) => white(center, y))
        return [xs[0], width - xs.at(-1) - 1, ys[0], height - ys.at(-1) - 1]
    }, png)
    const [left, right, top, bottom] = gaps
    const edge = checked ? right : left
    assert.ok(checked ? left > right : left < right, 'switch direction ' + gaps)
    assert.ok(
        Math.min(top, bottom, edge) >= 2 && Math.max(top, bottom, edge) - Math.min(top, bottom, edge) <= 1,
        'asymmetric thumb insets [left, right, top, bottom] ' + gaps
    )
}

async function run(classic) {
    const app = await _electron.launch({
        executablePath: require('electron'),
        args: [path.join(__dirname, 'desktop.cjs')],
        env: {
            ...process.env,
            CENTRIO_DESKTOP_FIXTURE: '1',
            CENTRIO_QA_SINGLE: '1',
            CENTRIO_DESKTOP_URL: 'http://127.0.0.1:' + server.address().port
        },
        timeout: 14000
    })
    let page
    try {
        page = await app.firstWindow({ timeout: 9500 })
        page.setDefaultTimeout(4800)
        const errors = []
        page.on('pageerror', (e) => errors.push(e.message))
        const guide = page.locator('#studioGuide[open]')
        const click = (sel) => page.locator(sel).first().click()
        const shot = async (n) => {
            await page.waitForTimeout(300)
            fs.writeFileSync(path.join(out, 'guide-' + n + '.png'), Buffer.from(await capture(app, guide), 'base64'))
            const layout = await guide.evaluate((el) => {
                const content = el.querySelector('.sg-content')
                const next = el.querySelector('.sg-next').getBoundingClientRect()
                return {
                    overflow: el.scrollWidth > el.clientWidth || content.scrollWidth > content.clientWidth,
                    footer: next.bottom <= innerHeight && next.top >= content.getBoundingClientRect().bottom
                }
            })
            assert.deepEqual(layout, { overflow: false, footer: true }, n)
        }

        await page.waitForSelector('#studioIntro[open]', { timeout: 14000 })
        await page.evaluate(() => document.dispatchEvent(new CustomEvent('centrio-setup-ready')))
        assert.equal(await guide.count(), 0)
        if (classic) await click('#studioIntro .design-card:nth-of-type(2)')
        await click('#studioIntro .design-confirm')
        await guide.waitFor()
        assert.equal(await page.locator('#studioIntro').count(), 0)
        assert.equal(await page.locator('html[data-studio]').count(), classic ? 0 : 1)
        if (!classic) await shot('tools')
        const notes = page.locator('[data-guide-option="notes"]')
        await checkSwitch(app, notes, true)
        await notes.focus()
        await page.keyboard.press('Space')
        await checkSwitch(app, notes, false)
        await click('.sg-next')
        await click('[data-guide-option="showTabs"]')
        await click('[data-guide-option="split"]')
        await shot(classic ? 'classic' : 'panes')
        assert.equal(await page.locator('.sg-mini-pane').count(), 2)
        await click('.sg-back')
        assert.equal(await page.locator('[data-guide-option="notes"]').isChecked(), false)
        await click('.sg-next')
        await click('.sg-next')
        await click('.sg-mode:last-child')
        await shot(classic ? 'classic-lesson' : 'lesson')
        assert.equal(await page.locator('.sg-mini-pane').count(), 4)
        await click('.sg-next')
        await guide.waitFor({ state: 'detached' })
        assert.ok(await page.locator('#notesBtn.rb-user-hidden').count())
        assert.ok(await page.locator('.titlebar.tabs-hidden').count())
        await click('#settingsBtn')
        await click('.settings-nav-item[data-section="appearance"]')
        await click('#studioGuideReplay')
        await guide.waitFor()
        assert.equal(await page.locator('[data-guide-option="notes"]').isChecked(), false)
        await click('[data-guide-option="notes"]')
        await click('.sg-skip')
        assert.ok(await page.locator('#notesBtn.rb-user-hidden').count())
        await click('#studioGuideReplay')
        await click('.sg-next')
        assert.equal(await page.locator('[data-guide-option="split"]').isChecked(), true)
        await click('.sg-next')
        await click('.sg-learn')
        await shot(classic ? 'classic-extensions' : 'extensions')
        assert.ok(await page.locator('.sg-learn input').isChecked())
        await click('.sg-next')
        await page.waitForSelector('#section-extensions.active')
        await click('.settings-nav-item[data-section="appearance"]')
        await click('.theme-item[data-theme="light"]')
        await click('#studioGuideReplay')
        await shot(classic ? 'classic-light' : 'light')
        await page.keyboard.press('Escape')
        await guide.waitFor({ state: 'detached' })
        await page.waitForSelector('#section-appearance.active')
        await click('.settings-nav-item[data-section="general"]')
        await Promise.all([
            page.waitForEvent('domcontentloaded', { timeout: 8500 }),
            page.locator('#settingLanguage').selectOption('en')
        ])
        await page.waitForSelector('#studioGuideReplay', { state: 'attached', timeout: 8500 })
        assert.equal(await page.locator('#studioIntro,#studioGuide').count(), 0)
        await click('#settingsBtn')
        await click('.settings-nav-item[data-section="appearance"]')
        await click('#studioGuideReplay')
        assert.equal(await page.locator('#studioGuideTitle').textContent(), 'What do you use most?')
        await shot(classic ? 'classic-en' : 'en')
        if (!classic) {
            for (const [width, height, zoom] of [
                [1100, 720, 1.25],
                [820, 720, 1.5],
                [720, 860, 2]
            ]) {
                await app.evaluate(
                    ({ BrowserWindow }, [width, height, zoom]) => {
                        const win = BrowserWindow.getAllWindows().find((w) =>
                            w.webContents.getURL().endsWith('index.html')
                        )
                        win.setMinimumSize(300, 300)
                        win.setContentSize(width, height)
                        win.webContents.setZoomFactor(zoom)
                    },
                    [width, height, zoom]
                )
                await shot('light-' + zoom)
                await checkSwitch(app, notes, false)
                await checkSwitch(app, page.locator('[data-guide-option="todos"]'), true)
                await click('.sg-next')
                await shot('panes-' + zoom)
                await click('.sg-next')
                await click('.sg-mode:last-child')
                await shot('lesson-' + zoom)
                await click('.sg-back')
                await click('.sg-back')
            }
        }
        assert.deepEqual(errors, [])
        console.log('Guide OK', classic ? 'classic' : '4.0')
    } catch (e) {
        if (page) await page.screenshot({ path: path.join(out, 'guide-failure.png') }).catch(() => {})
        throw e
    } finally {
        await app.evaluate(({ app }) => app.exit(0)).catch(() => {})
        app.process().kill()
    }
}
async function main() {
    fs.mkdirSync(out, { recursive: true })
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
    try {
        await run(false)
        await run(true)
    } finally {
        server.close()
    }
}
main()
    .catch((e) => {
        console.error(e)
        process.exitCode = 1
    })
    .finally(() => setTimeout(() => process.exit(process.exitCode || 0), 300))
