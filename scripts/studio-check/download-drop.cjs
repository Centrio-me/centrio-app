/* global document, window */
'use strict'
const assert = require('node:assert/strict')

// Use only files and messenger tabs from the loopback fixture. Never click Send.
module.exports = async function checkDownloadDrop({ page, pane, input, click, filename, guestId, removeFile }) {
    const chip = pane.locator('.aic-chip').filter({ hasText: filename })
    const draft = await input.inputValue()
    async function drag() {
        if (!(await page.locator('#downloadsBtn').isVisible())) await click('#studioTools')
        await click('#downloadsBtn')
        const row = page.locator('#downloadsList .downloads-item').filter({ hasText: filename }).first()
        await row.waitFor({ timeout: 3000 })
        const source = removeFile ? row.locator('img.downloads-thumb') : row
        await source.hover({ timeout: 2500 })
        const rect = await pane.boundingBox()
        await page.mouse.down()
        await page.mouse.move(rect.x + rect.width * 0.6, rect.y + rect.height * 0.65, { steps: 12 })
        await pane.locator('.aic-drop').waitFor({ state: 'visible', timeout: 1800 })
        assert.ok(await page.locator('#popupBackdrop').isHidden())
    }
    await drag()
    await page.keyboard.press('Escape')
    await page.mouse.up()
    assert.ok(await pane.isVisible())
    assert.ok(await pane.locator('.aic-drop').isHidden())
    assert.equal(await chip.count(), 0)
    await drag()
    await page.mouse.up()
    await chip.waitFor({ timeout: 3000 })
    if (removeFile) assert.ok(await chip.locator('img').isVisible())
    await drag()
    await page.mouse.up()
    await pane.locator('.aic-toast').filter({ hasText: 'уже прикреплён' }).waitFor({ timeout: 2500 })
    assert.equal(await chip.count(), 1)
    assert.equal(await input.inputValue(), draft)
    assert.equal(await page.locator('.downloads-drag-ghost, .downloads-drag-target, .downloads-drag-surface').count(), 0)
    await chip.locator('.aic-chip-x').click({ timeout: 2000 })
    assert.equal(await chip.count(), 0)
    console.log('PASS Downloads to inbox, Escape, preview, duplicate, draft and removal', filename)
    if (removeFile) {
        await drag()
        await page.evaluate(() => window.dispatchEvent(new Event('blur')))
        await page.mouse.up()
        assert.ok(await pane.locator('.aic-drop').isHidden())
        assert.equal(await page.locator('.downloads-drag-surface').count(), 0)
        await drag()
        await removeFile()
        await page.mouse.up()
        await pane.locator('.aic-toast').filter({ hasText: 'Не удалось прикрепить' }).waitFor({ timeout: 3000 })
        assert.equal(await chip.count(), 0)
        assert.equal(await input.inputValue(), draft)
        console.log('PASS image thumbnail, window blur and deleted file')
    }
    if (!guestId) return
    // Intercept delivery in the host before a normal webview sees it.
    const guest = page.locator('#' + guestId)
    await guest.evaluate(el => {
        const send = el.send.bind(el)
        el.send = (name, data) => {
            if (name !== 'centrio-drop-file') return send(name, data)
            el.dataset.testDrop = data.filename
            el.send = send
        }
    })
    await drag()
    const rect = await guest.boundingBox()
    await page.mouse.move(rect.x + rect.width / 2, rect.y + rect.height / 2, { steps: 10 })
    assert.ok(await pane.locator('.aic-drop').isHidden())
    await page.mouse.up()
    await page.waitForFunction(([id, name]) => document.getElementById(id).dataset.testDrop === name, [guestId, filename], { timeout: 3000 })
    assert.equal(await chip.count(), 0)
    assert.equal(await input.inputValue(), draft)
    console.log('PASS Downloads to adjacent webview without attaching in the inbox')
}
