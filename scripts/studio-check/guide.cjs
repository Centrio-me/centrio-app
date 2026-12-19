'use strict'
// A local fixture; see desktop.cjs. Dispatch the final onboarding signal instead of signing up.
const { _electron } = require(process.env.PW_CORE || 'playwright-core')
const assert = require('node:assert/strict')
const http = require('node:http')
const path = require('node:path')
const fs = require('node:fs')
const os = require('node:os')

const out = path.join(os.tmpdir(), 'centrio4-check')
const server = http.createServer((_, response) => response.end('<html><title>Fixture</title></html>'))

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
            await guide.screenshot({ path: path.join(out, 'guide-' + n + '.png') })
            assert.equal(await guide.evaluate((el) => el.scrollWidth > el.clientWidth), false)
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
        await click('[data-guide-option="notes"]')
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
