'use strict'

// Read-only page snapshots. A tab may disappear during executeJavaScript or
// keep the promise pending across sleep. Give a stalled read one spare slot,
// with a hard bound even when a guest never answers. Do not retry commands.
function watchGuestPoll(contents, { script, interval, accept, onTitle = false, onDocument, immediate = true }) {
    let pending = new Set()
    let current = null
    let stopped = false
    let timer = null
    const poll = async () => {
        if (stopped || contents.isDestroyed() || pending.size >= 2) return
        const now = Date.now()
        if (current && now - current.started < interval * 2) return
        const job = { started: now }
        current = job
        pending.add(job)
        try {
            const value = await contents.executeJavaScript(script)
            if (job === current && !stopped && !contents.isDestroyed()) accept(value)
        } catch { /* the next document or fallback poll can retry the read */ }
        finally {
            pending.delete(job)
            if (current === job) current = null
        }
    }
    const queue = () => {
        if (timer !== null || stopped) return
        timer = setTimeout(() => { timer = null; poll() }, 250)
    }
    const reset = () => {
        clearTimeout(timer)
        timer = null
        current = null
        pending.clear()
    }
    const ready = () => { reset(); onDocument?.(); poll() }
    const fallback = setInterval(poll, interval)
    if (onTitle) contents.on('page-title-updated', queue)
    contents.on('dom-ready', ready)
    contents.on('render-process-gone', reset)
    contents.once('destroyed', () => {
        stopped = true
        reset()
        clearInterval(fallback)
        if (onTitle) contents.removeListener('page-title-updated', queue)
        contents.removeListener('dom-ready', ready)
        contents.removeListener('render-process-gone', reset)
    })
    if (immediate) poll()
}

module.exports = { watchGuestPoll }
