const test = require('node:test')
const assert = require('node:assert/strict')

test('the screenshot extension and legacy settings explain both camera actions', () => {
    for (const language of ['ru', 'en', 'fr', 'es', 'de', 'it', 'zh']) {
        const locale = require('../locales/' + language)
        for (const key of ['action', 'whole', 'messenger', 'window', 'copy', 'save', 'both', 'noTarget', 'fileSaved', 'saveFirst', 'failed', 'copied', 'saved', 'savedOnly', 'saveFailed', 'copyFailed']) {
            assert.ok(locale.extensions.screenshot[key], language + ' ' + key)
        }
        assert.ok(locale.cloud.supportAttachBatch && locale.cloud.supportSendFailed)
        for (const description of [locale.settings.extScreenshotDesc, locale.extensions.screenshot.desc]) {
            assert.match(description, /правый клик|right[ -]click|clic droit|clic derecho|rechtsklick|clic destro|右键/i, language)
        }
    }
})

test('camera actions respect the current settings and disabled extension', () => {
    const { createExtensionsUiApi } = require('../renderer/extensions-ui')
    const modes = []
    const state = { screenshot: true }
    const api = createExtensionsUiApi({ store: { get: () => state }, takeScreenshot: (mode, whole) => modes.push([mode, whole]) })
    const button = new EventTarget()
    api.bindCamera(button)
    button.dispatchEvent(new Event('click'))
    assert.equal(button.dispatchEvent(new Event('contextmenu', { cancelable: true })), false)
    state.screenshotSaveFirst = true
    state.screenshotWholeWindow = true
    button.dispatchEvent(new Event('click'))
    state.screenshot = false
    button.dispatchEvent(new Event('contextmenu'))
    assert.deepEqual(modes, [['copy', false], ['menu', false], ['both', true]])
})
