/* global document */
'use strict'
const assert = require('node:assert/strict')

// Real Electron guests, local fixture only. In particular a preview shares
// cookies with its source tab but must never reload that tab.
module.exports = async function checkDocuments({ app, page, click, wait, shot, work, pick, change }) {
    const source = page.locator('#webview-test-0')
    const tab = page.locator('#webview-test-1')
    const script = (view, code) => view.evaluate((v, js) => v.executeJavaScript(js), code)
    const stamp = (view) => script(view, 'performance.timeOrigin')
    const send = async (view, key) => {
        const id = await view.evaluate((v) => v.getWebContentsId())
        await app.evaluate(
            ({ webContents }, [guestId, code]) => {
                const guest = webContents.fromId(guestId)
                guest.focus()
                for (const type of ['keyDown', 'keyUp']) {
                    guest.sendInputEvent({ type, keyCode: code, modifiers: code === 'R' ? ['control'] : [] })
                }
            },
            [id, key]
        )
    }
    const sourceStamp = await stamp(source)
    await script(source, "document.getElementById('draft').value='keep this message'")
    const checkChat = async () => {
        assert.equal(await stamp(source), sourceStamp, 'chat was reloaded instead of the document')
        assert.equal(await script(source, "document.getElementById('draft').value"), 'keep this message')
    }
    async function reload(view, trigger, name) {
        const before = await stamp(view)
        const url = await script(view, 'location.href')
        await trigger()
        for (let n = 0; n < 45; n++) {
            await wait(100)
            const loaded = await script(view, "document.readyState==='complete' && performance.timeOrigin").catch(
                () => 0
            )
            if (loaded && loaded !== before) {
                assert.equal(await script(view, 'location.href'), url, name)
                await checkChat()
                console.log('PASS', name)
                return
            }
        }
        throw Error('Document did not reload via ' + name)
    }

    await click('#sidebar-test-1')
    assert.equal(await page.locator('#titlebarActiveTab').getAttribute('role'), 'button')
    await tab.evaluate((v) => v.loadURL(new URL('/sheet.xlsx#sheet3', v.getURL()).href))
    await script(tab, 'document.oncontextmenu = e => e.preventDefault(); true')
    await page.locator('#titlebarActiveTab').click({ button: 'right', timeout: 3500 })
    await shot('document-tab')
    await reload(tab, () => click('#studioPopup [data-page-action=reload]'), 'single tab header')
    await reload(tab, () => send(tab, 'F5'), 'F5 in tab')
    await click('#allInboxBtn')
    await click('#titlebarActiveTab')
    await reload(tab, () => click('#studioPopup [data-page-action=reload]'), 'tab beside all chats')
    await click('#allInboxBtn')
    await click('#tqmToggleBtn')
    await click('#menuSettings')
    await click('.settings-nav-item[data-section="appearance"]')
    await page.locator('#settingShowTabs').evaluate((box) => box.click())
    await click('#closeSettingsBtn')
    await page.locator('#tab-test-1').click({ button: 'right', timeout: 3500 })
    await reload(tab, () => click('#ctxReload'), 'visible tab strip')
    assert.equal(await page.locator('#popupBackdrop.show').count(), 0, 'tab menu must release the document')
    await tab.click({ timeout: 2600 })

    // Open a preview as Yandex Disk does. The original guest returns to its list.
    await click('#sidebar-test-0')
    const nextWindow = app.waitForEvent('window', { timeout: 7500 })
    await script(source, "history.pushState(null,'','?dialog=slider&file=report');true")
    const win = await nextWindow
    await win.waitForSelector('webview', { timeout: 6500 })
    const doc = win.locator('webview')
    await win.waitForFunction(
        () => {
            const v = document.querySelector('webview')
            try {
                return !v.isLoading() && v.getURL().includes('dialog=slider')
            } catch {
                return false
            }
        },
        null,
        { timeout: 6000 }
    )
    await doc.evaluate((v) =>
        v.executeJavaScript(
            "document.oncontextmenu = e => e.preventDefault(); history.pushState(null,'','#page2');true",
            true
        )
    )
    await wait(350)
    assert.equal(app.windows().filter((w) => w.url().endsWith('detachedWindow.html')).length, 1)
    assert.equal(await script(doc, 'location.hash'), '#page2')
    assert.ok(await win.locator('#dockBtn').isHidden())
    assert.ok(await doc.evaluate((v) => v.canGoBack()))
    await win.locator('#backBtn').click({ timeout: 3000 })
    await win.locator('#forwardBtn:enabled').waitFor({ timeout: 3000 })
    assert.equal(await script(doc, 'location.hash'), '')
    await win.locator('#forwardBtn').click({ timeout: 3000 })
    await wait(200)
    assert.equal(await script(doc, 'location.hash'), '#page2')
    await reload(doc, () => win.locator('#reloadBtn').click(), 'file window reload button')
    await reload(doc, () => send(doc, 'R'), 'Ctrl+R in file window')
    await reload(doc, () => send(doc, 'F5'), 'F5 in file window')
    const handle = await app.browserWindow(win)
    await handle.evaluate((w) => w.setSize(380, 520))
    await wait(300)
    assert.ok(await win.locator('#backBtn').isHidden())
    assert.ok(await win.locator('#reloadBtn').isVisible())
    assert.ok(await win.locator('.bar').evaluate((bar) => bar.scrollWidth <= bar.clientWidth))
    await handle.dispose()
    // Intercept the native menu in the isolated test process to invoke its
    // actual Reload item without sending OS clicks to the user's desktop.
    await app.evaluate(({ Menu }) => {
        const popup = Menu.prototype.popup
        Menu.prototype.popup = function (options) {
            if (!options?.window?.webContents.getURL().endsWith('detachedWindow.html')) return popup.call(this, options)
            Menu.prototype.popup = popup
            const reloadItem = this.items.find((item) => item.label === 'Обновить')
            reloadItem?.click()
        }
    })
    await reload(doc, () => win.locator('#name').click({ button: 'right', timeout: 3000 }), 'file title context menu')
    await win.locator('#closeBtn').click()
    await page.bringToFront()
    await checkChat()

    await click(work)
    await click(change('inbox'))
    await click(pick('test-0'))
    await click(change('notes'))
    await click(pick('test-1'))
    await wait(270)
    await reload(tab, () => send(tab, 'R'), 'Ctrl+R in secondary pane')
    await reload(tab, () => send(tab, 'F5'), 'F5 in secondary pane')
    await checkChat()
    console.log('PASS document navigation')
}
