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

// Run inside the selected pane only. Prefer the actual chat address, then
// a single exact label on a visible chat link when a push carried no URL.
function telemostChatScript(configured, title, rawUrl = '') {
    try { if (!telemost.has(new URL(configured).origin)) return '' } catch { return '' }
    const target = rawUrl && notificationTarget(configured, rawUrl)
    if (rawUrl && !target) return ''
    const label = String(title || '').trim().slice(0, 500)
    if (!label && !target) return ''
    return `(function () {
        var hosts = ${JSON.stringify([...telemost])};
        if (!hosts.includes(location.origin)) return false;
        var title = ${JSON.stringify(label)}, target = ${JSON.stringify(target)};
        var found = new Map();
        for (var link of document.querySelectorAll('a[href]')) {
            if (!link.getClientRects().length || link.target === '_blank' || link.hasAttribute?.('download')) continue;
            var url;
            try { url = new URL(link.href); } catch (e) { continue; }
            if (!hosts.includes(url.origin) || url.username || url.password || !/[/#]chats?[/][^/]+/.test(url.pathname + url.hash)) continue;
            if (target ? url.href !== target : ![link.innerText, link.getAttribute('title'), link.getAttribute('aria-label')]
                .some(function (value) { return value && value.trim() === title; })) continue;
            found.set(url.href, link);
        }
        if (found.size !== 1) return false;
        found.values().next().value.click();
        return true;
    })()`
}

module.exports = { notificationTarget, telemostChatScript }
