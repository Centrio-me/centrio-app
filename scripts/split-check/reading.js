/* global document, window */
'use strict'

const { createChatView } = require('../../renderer/all-inbox/chat-view')
const { buildTimeline, signature } = require('../../renderer/all-inbox/timeline')

// Use the actual chat CSS and Electron's text layout. No accounts or network.
async function checkReading(check) {
    const host = document.createElement('div')
    Object.assign(host.style, { position: 'fixed', inset: '0 auto auto 0', width: '800px', height: '600px' })
    document.body.append(host)
    const noop = () => {}
    const view = createChatView({ host, onSend: noop, onOlder: noop, onOpenInTab: noop, onLink: noop, onClose: noop })
    const settle = () => new Promise(resolve => window.requestAnimationFrame(() => window.requestAnimationFrame(resolve)))
    const start = Date.now() - 600000
    const items = Array.from({ length: 160 }, (_, i) => ({
        id: String(i + 1), at: start + i * 1000, out: !!(i % 2),
        text: 'Тест переноса строки при изменении ширины чата. '.repeat(3 + i % 5)
    }))
    const draw = () => {
        const rows = buildTimeline(items, Date.now())
        view.update(rows, signature(rows))
    }
    try {
        view.show({ id: 'm::demo', key: 'demo', title: 'Проверка', messengerId: 'm' }, 'max')
        draw()
        for (const animation of host.getAnimations({ subtree: true })) {
            if (Number.isFinite(animation.effect?.getTiming().iterations)) animation.finish()
        }
        await settle()
        const scroll = host.querySelector('.aic-scroll')
        const row = id => host.querySelector('.aic-row[data-id="' + id + '"]')
        const offset = () => row(91).getBoundingClientRect().top - scroll.getBoundingClientRect().top
        const wheel = () => scroll.dispatchEvent(new window.WheelEvent('wheel'))
        wheel()
        scroll.scrollTop += offset() + 6
        await settle()
        const initial = offset()
        check(Math.abs(initial + 6) <= 1, 'could not position the test message')
        host.style.width = '390px'
        await settle()
        check(Math.abs(offset() - initial) <= 1, 'reading position changed on wrap')
        // A scroll event caused by the previous correction may arrive after
        // the next layout but before its ResizeObserver callback.
        host.style.width = '750px'
        scroll.dispatchEvent(new window.Event('scroll'))
        await settle()
        check(Math.abs(offset() - initial) <= 1, 'late scroll during a second resize lost the reading position')
        row(10).style.minHeight = '650px'
        await settle()
        check(Math.abs(offset() - initial) <= 1, 'late media shifted the reading position')
        items.push({ id: 'new', text: 'Новое сообщение', at: Date.now() })
        draw()
        check(Math.abs(offset() - initial) <= 1, 'arrival shifted the reading position')
        wheel()
        scroll.scrollTop = scroll.scrollHeight
        await settle()
        const bottomGap = () => scroll.scrollHeight - scroll.clientHeight - scroll.scrollTop
        check(Math.abs(bottomGap()) <= 1, 'could not position the final message: ' + bottomGap())
        host.style.height = '440px'
        await settle()
        check(Math.abs(bottomGap()) <= 1, 'lost bottom on height change: ' + bottomGap())
        view.setCanWrite(true)
        view.setMismatch(false, '')
        for (const width of [430, 312, 280, 255]) {
            host.style.width = width + 'px'
            await settle()
            check(host.querySelector('.aic-title').clientWidth >= 54, 'no room for chat title at ' + width)
            for (const selector of ['.aic-head', '.aic-line', '.aic-scroll']) {
                const el = host.querySelector(selector)
                check(el.scrollWidth <= el.clientWidth + 1, 'horizontal overflow of ' + selector + ' at ' + width)
            }
            check(Math.abs(bottomGap()) <= 1, 'lost bottom at ' + width)
        }
    } finally {
        view.hide()
        host.remove()
    }
}

module.exports = { checkReading }
