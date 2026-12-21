'use strict'
// «Все мессенджеры»: while the conversation scrolls, the day of the messages at the top floats under the header,
// like in Telegram, and fades away a moment after the scrolling stops.

const HIDE_AFTER_MS = 1300
const TOP_GAP_PX = 10
const USER_MS = 1500

// Day dividers may stick to the top. Their following messages stay in order.
function dayAt(days, top) {
    let lo = 0, hi = days.length
    while (lo < hi) {
        const mid = Math.floor((lo + hi) / 2)
        const day = days[mid]
        if ((day.nextElementSibling || day).getBoundingClientRect().top <= top) lo = mid + 1
        else hi = mid
    }
    return lo ? days[lo - 1].textContent : ''
}

/** @param {{ root: HTMLElement, scroll: HTMLElement, list: HTMLElement }} deps */
function createFloatingDay({ root, scroll, list }) {
    const pill = document.createElement('div')
    pill.className = 'aic-float-day'
    pill.setAttribute('aria-hidden', 'true')
    const label = document.createElement('span')
    pill.append(label)
    root.append(pill)
    let timer = null
    // only the person's own scrolling shows it: not the jump to the newest message when a chat opens
    let userAt = 0
    for (const type of ['wheel', 'pointerdown', 'keydown', 'touchstart']) scroll.addEventListener(type, () => { userAt = Date.now() }, { passive: true })

    const days = list.getElementsByClassName('aic-day')
    function onScroll() {
        if (Date.now() - userAt > USER_MS) return
        const text = dayAt(days, scroll.getBoundingClientRect().top + TOP_GAP_PX)
        // at the very top the real divider is on screen: no second copy over it
        if (!text || scroll.scrollTop < TOP_GAP_PX) { pill.classList.remove('is-on'); return }
        if (label.textContent !== text) label.textContent = text
        pill.classList.add('is-on')
        clearTimeout(timer)
        timer = setTimeout(() => pill.classList.remove('is-on'), HIDE_AFTER_MS)
    }

    scroll.addEventListener('scroll', onScroll, { passive: true })
    return { reset() { clearTimeout(timer); pill.classList.remove('is-on') } }
}

module.exports = { createFloatingDay, dayAt }
