'use strict'

// Electron can throw synchronously while a guest is being attached or reject
// later during navigation. A missing result is never permission to repeat a send.
async function runInTab(view, script, ms) {
    let timer
    try {
        const reply = view.executeJavaScript(script)
        const deadline = new Promise(resolve => { timer = setTimeout(resolve, ms, null) })
        return await Promise.race([reply, deadline])
    } catch {
        return null
    } finally {
        clearTimeout(timer)
    }
}

module.exports = { runInTab }
