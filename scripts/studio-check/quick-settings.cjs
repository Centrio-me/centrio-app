'use strict'
/* global document, window */

// Run with the isolated profile from desktop.cjs and a local-only messenger.
const { _electron } = require(process.env.PW_CORE || 'playwright-core')
const assert = require('node:assert/strict')
const path = require('node:path')
const server = require('node:http').createServer((_, res) => res.end('Fixture'))

async function main() {
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
    const app = await _electron.launch({
        executablePath: require('electron'),
        args: [path.join(__dirname, 'desktop.cjs')],
        env: {
            ...process.env,
            CENTRIO_DESKTOP_FIXTURE: '1',
            CENTRIO_QA_SINGLE: '1',
            CENTRIO_DESKTOP_URL: 'http://127.0.0.1:' + server.address().port
        },
        timeout: 15000
    })
    try {
        await app.evaluate(({ app }) => {
            app.testStartupWrites = []
            app.getLoginItemSettings = () => ({ openAtLogin: true })
            app.setLoginItemSettings = ({ openAtLogin }) => app.testStartupWrites.push(openAtLogin)
        })
        const page = await app.firstWindow({ timeout: 12000 })
        const errors = []
        page.on('pageerror', (error) => errors.push(error.message))
        page.setDefaultTimeout(7500)
        await page.locator('#studioIntro[open] .design-confirm').click({ timeout: 15000 })

        // All clicks in a single renderer task, before the startup query can return.
        await page.evaluate(() => {
            for (const selector of [
                '#settingsBtn',
                '#settingShowTabs',
                '#settingPdfViewer',
                '#settingAskDownload',
                '#settingRememberSaveDir',
                '.theme-item[data-theme=light]',
                '.density-item[data-density=compact]',
                '.accent-item[data-color="#0078d4"]',
                '#closeSettingsBtn',
                '#settingsBtn'
            ])
                document.querySelector(selector).click()
        })
        await page.locator('#settingAutoLaunch:enabled').waitFor({ state: 'attached' })
        assert.equal(await page.locator('#settingAutoLaunch').isChecked(), true)
        assert.equal(await page.locator('#settingShowTabs').isChecked(), false)
        assert.equal(await page.locator('#settingPdfViewer').isChecked(), false)
        const persisted = await page.evaluate(() => window.electronAPI.storeGet('settings'))
        assert.equal(persisted.showTabs, false)
        assert.equal(persisted.pdfViewer, false)
        assert.equal(persisted.askDownload, false)
        assert.equal(persisted.rememberSaveDir, false)
        assert.equal(persisted.theme, 'light')
        assert.equal(persisted.density, 'compact')
        assert.equal(persisted.accentColor, '#0078d4')
        assert.deepEqual(await app.evaluate(({ app }) => app.testStartupWrites), [])

        // A real user change reaches just the mock once, even on quick close.
        await page.evaluate(() => {
            document.querySelector('#settingAutoLaunch').click()
            document.querySelector('#closeSettingsBtn').click()
        })
        await page.locator('#settingAutoLaunch:enabled').waitFor({ state: 'attached' })
        assert.deepEqual(await app.evaluate(({ app }) => app.testStartupWrites), [false])
        assert.deepEqual(errors, [])
        console.log('Immediate settings, reopen, persisted values and isolated startup IPC OK')
    } finally {
        await app.evaluate(({ app }) => app.exit(0)).catch(() => {})
        app.process().kill()
    }
}

main()
    .catch((error) => {
        console.error(error)
        process.exitCode = 1
    })
    .finally(() => server.close())
