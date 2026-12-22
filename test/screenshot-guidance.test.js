const test = require('node:test')
const assert = require('node:assert/strict')

test('the screenshot extension and legacy settings never direct users to a nonexistent context menu', () => {
    for (const language of ['ru', 'en', 'fr', 'es', 'de', 'it', 'zh']) {
        const locale = require('../locales/' + language)
        for (const key of ['action', 'failed', 'copied', 'saved', 'savedOnly', 'saveFailed', 'copyFailed']) {
            assert.ok(locale.extensions.screenshot[key], language + ' ' + key)
        }
        assert.ok(locale.cloud.supportAttachBatch && locale.cloud.supportSendFailed)
        for (const description of [locale.settings.extScreenshotDesc, locale.extensions.screenshot.desc]) {
            assert.doesNotMatch(description, /правый клик|right[ -]click|clic droit|clic derecho|rechtsklick|clic destro|右键/i, language)
        }
    }
})
