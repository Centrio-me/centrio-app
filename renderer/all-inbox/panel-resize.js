'use strict'
const { resizeFrame } = require('../resize-frame')

// Keep the pre-4.0 width for the standalone list. A split has its own preferred
// width. Temporary constraints from resizing a window never overwrite either.
const WIDTH_KEY = 'centrio-all-inbox-width-2'
const SPLIT_KEY = 'centrio-all-inbox-split-width'
const RAIL_KEY = 'centrio-all-inbox-folder-width'
const DEFAULT_W = 412
const MIN_W = 352
const MAX_W = 712
const CHAT_LIST_MIN = 210
const CHAT_MIN = 340

function preferred(value, fallback) {
    const n = Number(value)
    return value == null || value === '' || !Number.isFinite(n) ? fallback : Math.round(n)
}
const clamp = (n, min, max) => Math.max(min, Math.min(n, max))

function clampWidth(value, windowWidth) {
    return clamp(preferred(value, DEFAULT_W), MIN_W, Math.min(MAX_W, Math.floor(windowWidth / 2)))
}

function inboxWidths({ width, split, studio, left, alone, listWidth, railWidth }) {
    const base = !split ? DEFAULT_W : studio ? clamp(Math.round(width * .32), 265, 348) : clamp(Math.round(width * .4), 310, 394)
    const min = !split ? MIN_W : studio ? 265 : 310
    const max = !split ? clampWidth(MAX_W, width) : Math.max(min, Math.min(MAX_W, Math.floor(width * .6), width - CHAT_MIN))
    const maxList = alone ? width : max
    const minRail = studio ? 50 : 64
    const maxRail = Math.max(minRail, Math.min(196, maxList - CHAT_LIST_MIN))
    const wanted = clamp(preferred(listWidth, base), min, max)
    const rail = left ? clamp(preferred(railWidth, studio && wanted <= 370 ? 50 : 72), minRail, maxRail) : 0
    const minList = Math.max(min, rail + CHAT_LIST_MIN)
    const list = alone ? width : Math.max(wanted, minList)
    return { list, minList, maxList, rail, minRail, maxRail }
}

function read(key) { try { return localStorage.getItem(key) } catch { return null } }
function save(key, w) {
    try {
        if (w == null) localStorage.removeItem(key)
        else localStorage.setItem(key, String(w))
    } catch { /* The current session still keeps the size. */ }
}

function makeEdge(parent, label, name, change, reversed = () => false) {
    const edge = document.createElement('div')
    edge.className = 'ai-resize ' + name
    edge.setAttribute('role', 'separator')
    edge.setAttribute('aria-orientation', 'vertical')
    edge.setAttribute('aria-label', label)
    edge.title = label + '. Потяните для изменения ширины. Двойной щелчок вернёт исходный размер.'
    edge.tabIndex = 0
    parent.append(edge)
    const value = () => Number(edge.getAttribute('aria-valuenow'))
    const sign = () => reversed() ? -1 : 1
    edge.addEventListener('pointerdown', (e) => {
        if (e.button !== 0 || !e.isPrimary || document.body.classList.contains('ai-resizing')) return
        e.preventDefault()
        const start = value()
        const direction = sign()
        edge.setPointerCapture(e.pointerId)
        document.body.classList.add('ai-resizing')
        edge.classList.add('is-dragging')
        let moved = false
        const drag = resizeFrame(next => {
            if (next !== value()) change(next, false)
        })
        const move = (ev) => {
            if (ev.pointerId !== e.pointerId || (!moved && ev.clientX === e.clientX)) return
            moved = true
            drag.queue(start + (ev.clientX - e.clientX) * direction)
        }
        const up = (ev) => {
            if (ev.pointerId != null && ev.pointerId !== e.pointerId) return
            edge.removeEventListener('pointermove', move)
            edge.removeEventListener('pointerup', up)
            edge.removeEventListener('pointercancel', up)
            edge.removeEventListener('lostpointercapture', up)
            window.removeEventListener('blur', up)
            drag.flush()
            document.body.classList.remove('ai-resizing')
            edge.classList.remove('is-dragging')
            if (moved) change(value(), true)
        }
        edge.addEventListener('pointermove', move)
        edge.addEventListener('pointerup', up)
        edge.addEventListener('pointercancel', up)
        edge.addEventListener('lostpointercapture', up)
        window.addEventListener('blur', up)
    })
    edge.addEventListener('dblclick', () => change(null, true))
    edge.addEventListener('keydown', (e) => {
        if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight' && e.key !== 'Home') return
        e.preventDefault()
        e.stopPropagation()
        change(e.key === 'Home' ? null : value() + (e.key === 'ArrowRight' ? 20 : -20) * sign(), true)
    })
    return edge
}

function describe(edge, value, min, max) {
    for (const [key, n] of [['aria-valuenow', value], ['aria-valuemin', min], ['aria-valuemax', max]]) {
        if (edge.getAttribute(key) !== String(n)) edge.setAttribute(key, String(n))
    }
}

function attachPanelResize({ panel, contentOf }) {
    const rail = panel.querySelector('.ai-rail')
    const root = document.documentElement
    let pane = null
    const widths = { [WIDTH_KEY]: read(WIDTH_KEY), [SPLIT_KEY]: read(SPLIT_KEY), [RAIL_KEY]: read(RAIL_KEY) }
    const listKey = () => pane ? SPLIT_KEY : WIDTH_KEY
    function reversed() {
        const content = contentOf()
        return !pane && content && !(panel.compareDocumentPosition(content) & Node.DOCUMENT_POSITION_FOLLOWING)
    }
    function change(key, value, commit) {
        widths[key] = value
        const size = apply()
        if (commit) {
            widths[key] = value == null ? null : key === RAIL_KEY ? size.rail : size.list
            save(key, widths[key])
        }
    }
    const edge = makeEdge(panel, 'Ширина списка чатов', 'ai-list-resize', (v, commit) => change(listKey(), v, commit), reversed)
    const folderEdge = rail && makeEdge(rail, 'Ширина папок', 'ai-folder-resize', (v, commit) => change(RAIL_KEY, v, commit))

    function apply() {
        const left = rail?.dataset.position === 'left'
        const width = pane ? pane.clientWidth : window.innerWidth
        const alone = !!pane && (width < 720 || !pane.querySelector('.split-tool-body > .aic:not([hidden])'))
        const size = inboxWidths({ width, split: !!pane, alone, studio: root.hasAttribute('data-studio'),
            left, listWidth: widths[listKey()], railWidth: widths[RAIL_KEY] })
        if (alone) pane.style.removeProperty('--ai-split-width')
        else if (pane) pane.style.setProperty('--ai-split-width', size.list + 'px')
        else panel.style.width = size.list + 'px'
        edge.classList.toggle('is-left', !!reversed())
        describe(edge, size.list, size.minList, size.maxList)
        if (rail) {
            rail.style.setProperty('--ai-rail-width', size.rail + 'px')
            rail.classList.toggle('ai-rail-wide', size.rail >= 104)
            if (left) describe(folderEdge, size.rail, size.minRail, size.maxRail)
        }
        return size
    }
    const sizeObserver = new ResizeObserver(apply)
    // The panel is an output of apply(). Only the host constrains its size.
    const modeObserver = new MutationObserver(apply)
    modeObserver.observe(root, { attributes: true, attributeFilter: ['data-studio'] })
    if (rail) modeObserver.observe(rail, { attributes: true, attributeFilter: ['data-position'] })
    window.addEventListener('resize', () => { if (!pane) apply() })
    const chatObserver = new MutationObserver(apply)
    function setSplitHost(host) {
        chatObserver.disconnect()
        if (pane) {
            sizeObserver.unobserve(pane)
            pane.style.removeProperty('--ai-split-width')
        }
        pane = host?.closest('.split-tool') || null
        if (pane) {
            sizeObserver.observe(pane)
            const chat = host.querySelector('.aic')
            if (chat) chatObserver.observe(chat, { attributes: true, attributeFilter: ['hidden'] })
        }
        apply()
    }
    apply()
    return { placeEdge: apply, setSplitHost }
}

module.exports = { clampWidth, inboxWidths, attachPanelResize, MIN_W, MAX_W, DEFAULT_W }
