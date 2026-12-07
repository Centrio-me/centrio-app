'use strict'
// On the first launch of a new version a messenger page can hang on its own loading screen: 3.16.0 moved to a newer
// Chromium, and on Oleg's computer WhatsApp never got past it until Centrio was restarted (live report, 2026-12-07:
// В«Р’РѕС‚СЃР°Рї РІРѕРѕР±С‰Рµ РЅРµ Р·Р°РіСЂСѓР¶Р°РµС‚СЃСЏ вЂ¦ РїРѕСЃР»Рµ РІС‚РѕСЂРѕРіРѕ РѕС‚РєСЂС‹С‚РёСЏ Р·Р°СЂР°Р±РѕС‚Р°Р»В»). On that launch only, a WhatsApp or Telegram
// tab that shows neither its chats nor its sign-in page a while after it started loading is reloaded, once.
// Every launch also writes how long such a tab took to get ready, so the next report has a time to look at.

const STUCK_MS = 60 * 1000
const VERSION_KEY = 'lastLaunchedVersion'

/** The messengers whose pages say for sure whether they are ready (see detectLoginStateInPage). */
function watchedMessenger(url) {
    let host
    try { host = new URL(String(url || '')).hostname.toLowerCase() } catch { return null }
    if (host === 'web.whatsapp.com') return 'WhatsApp'
    if (host === 'web.telegram.org') return 'Telegram'
    return null
}

/**
 * Whether this launch is the first one of the running version, remembered for the next launch.
 * A store that never saw a version (Centrio up to 3.16.0 did not keep it) counts as a change.
 */
function noteLaunchVersion(store, version) {
    if (!version) return { changed: false, previous: null }
    let previous = null
    try { previous = store.get(VERSION_KEY, null) } catch {}
    if (previous !== version) { try { store.set(VERSION_KEY, version) } catch {} }
    return { changed: previous !== version, previous }
}

/**
 * What to do when the wait is over.
 * @param {{ firstLaunchOfVersion: boolean, settled: boolean, reloaded: boolean, destroyed: boolean }} tab
 * @returns {'reload'|'leave'}
 */
function stuckVerdict(tab) {
    if (!tab || tab.destroyed || tab.settled || tab.reloaded || !tab.firstLaunchOfVersion) return 'leave'
    return 'reload'
}

/**
 * Watches one messenger page from its first load.
 * @param {Electron.WebContents} contents
 * @param {{ url: string, launch: () => { changed: boolean, previous: string|null, version: string }, log: object, stuckMs?: number }} options
 * @returns {{ onLoginState: (value: string) => void }} feed it every sign-in reading of the page ('in' | 'out' | 'unknown')
 */
function watchFirstLoad(contents, { url, launch, log, stuckMs = STUCK_MS }) {
    const name = watchedMessenger(url)
    if (!name) return { onLoginState() {} }
    const tab = { settled: false, reloaded: false, startedAt: 0, timer: null }

    const check = () => {
        tab.timer = null
        const info = launch()
        const verdict = stuckVerdict({ firstLaunchOfVersion: info.changed, settled: tab.settled, reloaded: tab.reloaded, destroyed: contents.isDestroyed() })
        if (tab.settled || contents.isDestroyed()) return
        if (verdict !== 'reload') {
            log.warn(`[stuck-tab] ${name}: neither chats nor the sign-in page ${Math.round(stuckMs / 1000)}s after it started loading - left as it is`)
            return
        }
        tab.reloaded = true
        log.warn(`[stuck-tab] ${name}: neither chats nor the sign-in page ${Math.round(stuckMs / 1000)}s after it started loading on the first launch of ${info.version} (was ${info.previous || 'unknown'}) - reloading once`)
        tab.startedAt = Date.now()
        try { contents.reload() } catch {}
    }

    contents.once('did-start-loading', () => {
        tab.startedAt = Date.now()
        tab.timer = setTimeout(check, stuckMs)
    })
    contents.once('destroyed', () => { clearTimeout(tab.timer) })

    return {
        onLoginState(value) {
            if (tab.settled || (value !== 'in' && value !== 'out')) return
            tab.settled = true
            clearTimeout(tab.timer)
            const seconds = tab.startedAt ? Math.round((Date.now() - tab.startedAt) / 1000) : '?'
            log.info(`[stuck-tab] ${name}: ${value === 'in' ? 'chats' : 'sign-in page'} shown ${seconds}s after ${tab.reloaded ? 'the reload' : 'it started loading'}`)
        },
    }
}

module.exports = { watchedMessenger, noteLaunchVersion, stuckVerdict, watchFirstLoad, STUCK_MS, VERSION_KEY }
