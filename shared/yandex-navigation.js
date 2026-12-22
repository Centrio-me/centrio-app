// Only these HTTPS origins represent the same Telemost service.
const telemost = new Set(['https://telemost.yandex.ru', 'https://telemost.360.yandex.ru'])

function notificationTarget(configured, url) {
    try {
        const app = new URL(configured)
        const target = new URL(url)
        if (!['https:', 'http:'].includes(target.protocol) || target.username || target.password) return null
        if (target.origin === app.origin || (telemost.has(app.origin) && telemost.has(target.origin))) return target.href
    } catch {}
    return null
}

module.exports = { notificationTarget }
