/* global window, document, MutationObserver */
'use strict'

// Exercise the real panel and chat with isolated, local webview substitutes.
const listeners = new Map()
window.electronAPI = {
    on(name, fn) { listeners.set(name, fn) }
}
const { createAllInbox } = require('../../renderer/all-inbox/all-inbox')
const tick = ms => new Promise(resolve => setTimeout(resolve, ms))
const services = [
    ['m', 'MAX', 'https://web.max.ru/'],
    ['t', 'Telegram', 'https://web.telegram.org/k/'],
    ['w', 'WhatsApp', 'https://web.whatsapp.com/']
].map(([id, name, url]) => ({ id, name, url }))
const accounts = Array.from({ length: window.accountCount || 3 }, (_, i) => {
    const m = services[i % services.length]
    return i < services.length ? m : { ...m, id: m.id + i, name: m.name + ' ' + i }
})
const state = { activeTabId: accounts[1]?.id || accounts[0].id, activeMessengers: accounts, unreadCounts: {}, detachedTabs: new Set(),
    sleepingTabs: new Set(), loginStates: {}, splitMode: false }
const stats = { opened: 0, cycles: 0, history: 0, lists: 0, stale: 0, navigation: 0, errors: 0 }
const errors = []
function failed(message) {
    stats.errors++
    if (errors.length < 5) errors.push(String(message).slice(0, 200))
}
window.addEventListener('error', e => failed(e.message))
window.addEventListener('unhandledrejection', e => failed(e.reason))
const start = Date.now()
let selected = ''
for (const m of accounts) {
    const tab = document.createElement('div')
    tab.id = 'webview-' + m.id
    tab.getURL = () => m.url
    tab.reload = tab.sendInputEvent = () => { stats.navigation++ }
    tab.executeJavaScript = async code => {
        if (code.includes('__ciListSent')) {
            stats.lists++
            return Array.from({ length: 60 }, (_, i) => ({
                key: String(100 + i) + (m.id.startsWith('w') ? '@lid' : ''), title: m.name + ' ' + i,
                at: start - i * 60000 + (i === 0 ? stats.cycles * 1000 : 0), preview: 'Test ' + i
            }))
        }
        if (!code.includes('__ciSentImages')) return false
        const n = ++stats.history
        await tick(n % 17 ? 15 : 250)
        if (n % 23 === 0) return null
        const messages = Array.from({ length: 100 }, (_, i) => ({
            id: String(i + 1), at: start - (100 - i) * 1000, out: Boolean(i % 2),
            text: m.id + ' ' + i + ' ' + 'Текст тестового сообщения. '.repeat(1 + i % 4) + (i === 99 ? stats.cycles : '')
        }))
        return { messages, title: m.name, canWrite: true, atEnd: true }
    }
    document.querySelector('.tabs-content').append(tab)
}
const inbox = createAllInbox({ state, ipcRenderer: window.electronAPI, switchTab: () => { stats.navigation++ } })
const visible = () => document.querySelector('.aic-list .aic-row .aic-text')?.textContent
const matches = () => visible()?.startsWith(selected + ' ')
const row = id => document.querySelector('.ai-row[data-id^="' + id + '::"]')
new MutationObserver(() => {
    if (selected && visible() && !matches()) stats.stale++
}).observe(document.querySelector('.aic-list'), { childList: true })

async function until(test) {
    const deadline = Date.now() + 5000
    while (!test()) {
        if (Date.now() > deadline) throw Error('Timed out waiting for ' + selected)
        await tick(25)
    }
}
async function cycle() {
    if (stats.cycles % 20 === 0) {
        selected = ''
        inbox.setOpen(false)
        inbox.setOpen(true)
        await until(() => accounts.every(m => row(m.id)))
        stats.opened++
    }
    selected = accounts[stats.cycles % accounts.length].id
    row(selected).click()
    await until(matches)
    const panel = document.getElementById('allInboxPanel')
    panel.style.width = (310 + (stats.cycles % 5) * 50) + 'px'
    const scroll = document.querySelector('.aic-scroll')
    scroll.dispatchEvent(new window.WheelEvent('wheel'))
    scroll.scrollTop = scroll.scrollHeight * (stats.cycles % 2 ? .4 : 1)
    state.unreadCounts[selected] = (state.unreadCounts[selected] || 0) + 1
    document.dispatchEvent(new CustomEvent('unread-count-changed', { detail: { messengerId: selected } }))
    stats.cycles++
}
window.sample = () => ({ ...stats, errorsLogged: errors, elements: document.getElementsByTagName('*').length,
    heapMiB: Math.round(performance.memory.usedJSHeapSize / 1048576 * 10) / 10 })
window.startLoop = async interval => {
    await cycle()
    async function next() {
        try { await cycle() } catch (e) { failed(e) }
        window.setTimeout(next, interval)
    }
    window.setTimeout(next, interval)
    return window.sample()
}

window.beginActivity = async () => {
    await cycle()
    await tick(450)
    const draft = document.querySelector('.aic-input')
    draft.value = 'local draft'
    draft.dispatchEvent(new Event('input'))
}
window.switchActivity = phase => {
    const before = window.sample()
    if (phase === 'hidden') listeners.get('app-hidden')()
    if (phase === 'restored') {
        listeners.get('system-resume')()
        listeners.get('window-focus')(true)
        window.dispatchEvent(new Event('online'))
        listeners.get('vpn-proxy-changed')({ messengerIds: [selected] })
    }
    for (let i = 0; i < 100; i++) document.dispatchEvent(new CustomEvent('inbox-message', { detail: { messengerId: selected } }))
    return before
}
window.endActivity = () => {
    const draft = document.querySelector('.aic-input').value === 'local draft'
    inbox.setOpen(false)
    return { ...window.sample(), draft, rowsAfterClose: document.querySelectorAll('.aic-list .aic-row').length }
}

// Report actual frame intervals separately from the time spent by JS and
// layout. Offscreen numbers are comparable across runs on the same machine.
window.measureFrames = async () => {
    await cycle()
    const scroll = document.querySelector('.aic-scroll')
    const panel = document.getElementById('allInboxPanel')
    const frame = () => new Promise(resolve => window.requestAnimationFrame(resolve))
    const round = value => Math.round(value * 10) / 10
    const summary = samples => {
        const sorted = samples.slice().sort((a, b) => a - b)
        return { count: samples.length, median: round(sorted[Math.floor(.5 * sorted.length)]),
            p95: round(sorted[Math.floor(.95 * sorted.length)]), max: round(sorted.at(-1)),
            above34ms: sorted.filter(ms => ms > 34).length }
    }
    const phases = {}
    for (const phase of ['resize', 'scroll', 'arrivals']) {
        const intervals = [], cost = []
        const height = scroll.scrollHeight
        let last = await frame()
        for (let i = 0; i < 140; i++) {
            const startAt = performance.now()
            const x = Math.sin(i / 16)
            if (phase === 'resize') panel.style.width = Math.round(440 + 110 * x) + 'px'
            if (phase === 'scroll') {
                scroll.dispatchEvent(new window.WheelEvent('wheel'))
                scroll.scrollTop = (.5 + .32 * x) * height
            }
            if (phase === 'arrivals' && i % 12 === 0) {
                stats.cycles++
                state.unreadCounts[selected]++
                document.dispatchEvent(new CustomEvent('unread-count-changed', { detail: { messengerId: selected } }))
            }
            void scroll.clientWidth
            const spent = performance.now() - startAt
            const next = await frame()
            if (i >= 20) { intervals.push(next - last); cost.push(spent) }
            last = next
        }
        phases[phase] = { frameMs: summary(intervals), synchronousMs: summary(cost) }
    }
    return { phases, stats: window.sample() }
}
