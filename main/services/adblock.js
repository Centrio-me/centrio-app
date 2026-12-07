'use strict'

const { session } = require('electron')
const { logUrl } = require('../utils/logUrl')
const store = require('./store')
const entitlement = require('./entitlement')
const adblockLists = require('./adblockLists')

let log
try { log = require('electron-log') } catch { log = console }

// BUGFIX (2026-09-11, "Adblock вообще не работает. Реклама везде" — live
// user report): the toggle → 'update-adblock-state' → updateAllSessions()
// wiring was already correct (confirmed by tracing renderer/extensions-ui.js
// → renderer.js's onExtensionToggle → this file) — the actual problem was
// this list. ~20 domains covers a sliver of the real ad ecosystem; any site
// using literally anything else (which is most of them) showed ads
// completely unfiltered, reading as "doesn't work at all". Expanded to the
// major ad/tracking networks actually seen in the wild, including the
// Russian-market ones relevant to this app's audience (Yandex/VK/Mail.ru
// ad units, RTB House, etc. — separate from their non-ad product domains,
// which must stay reachable).
const AD_PATTERNS = [
    // ── Google ads/analytics ──
    '*://*.doubleclick.net/*',
    '*://*.google-analytics.com/*',
    '*://*.googlesyndication.com/*',
    '*://*.googleadservices.com/*',
    '*://*.googletagservices.com/*',
    '*://*.googletagmanager.com/*',
    '*://*.adservice.google.com/*',
    '*://*.pagead2.googlesyndication.com/*',
    '*://*.googleads.g.doubleclick.net/*',
    '*://*.securepubads.g.doubleclick.net/*',
    '*://*.ade.googlesyndication.com/*',
    '*://*.adsense.google.com/*',
    '*://*.adsmeasurement.google.com/*',

    // ── Social ad/tracking pixels ──
    '*://*.ads-twitter.com/*',
    '*://*.analytics.twitter.com/*',
    '*://*.ads-linkedin.com/*',
    '*://*.ads-youtube.com/*',
    '*://*.ads.facebook.com/*',
    '*://*.connect.facebook.net/*',
    '*://*.facebook.com/tr/*',
    '*://*.pixel.facebook.com/*',
    '*://*.snap.licdn.com/*',
    '*://*.px.ads.linkedin.com/*',
    '*://*.analytics.tiktok.com/*',
    '*://*.ads.tiktok.com/*',

    // ── Programmatic / RTB / ad exchanges ──
    '*://*.advertising.com/*',
    '*://*.adnxs.com/*',
    '*://*.carbonads.net/*',
    '*://*.openx.net/*',
    '*://*.scorecardresearch.com/*',
    '*://*.ads.pubmatic.com/*',
    '*://*.pubmatic.com/*',
    '*://*.ad-delivery.net/*',
    '*://*.adzerk.net/*',
    '*://*.rubiconproject.com/*',
    '*://*.casalemedia.com/*',
    '*://*.contextweb.com/*',
    '*://*.indexexchange.com/*',
    '*://*.sharethrough.com/*',
    '*://*.sovrn.com/*',
    '*://*.triplelift.com/*',
    '*://*.smartadserver.com/*',
    '*://*.criteo.com/*',
    '*://*.criteo.net/*',
    '*://*.taboola.com/*',
    '*://*.outbrain.com/*',
    '*://*.adroll.com/*',
    '*://*.admixer.net/*',
    '*://*.adition.com/*',
    '*://*.adform.net/*',
    '*://*.adcolony.com/*',
    '*://*.moatads.com/*',
    '*://*.adsafeprotected.com/*',
    '*://*.rtbhouse.com/*',
    '*://*.bidswitch.net/*',
    '*://*.turn.com/*',
    '*://*.mathtag.com/*',
    '*://*.media.net/*',
    '*://*.exponential.com/*',
    '*://*.bidr.io/*',
    '*://*.yieldmo.com/*',
    '*://*.gumgum.com/*',
    '*://*.propellerads.com/*',
    '*://*.popads.net/*',
    '*://*.adsterra.com/*',
    '*://*.exoclick.com/*',
    '*://*.trafficjunky.net/*',
    '*://*.juicyads.com/*',

    // ── Video-ad servers ──
    '*://*.tremorhub.com/*',
    '*://*.spotxchange.com/*',
    '*://*.springserve.com/*',
    '*://*.innovid.com/*',

    // ── Analytics/heatmap (bundled with most ad-tech, not core site function) ──
    '*://*.hotjar.com/*',
    '*://*.mouseflow.com/*',
    '*://*.crazyegg.com/*',
    '*://*.mixpanel.com/*',
    '*://*.segment.io/*',
    '*://*.amplitude.com/*',

    // ── Yandex/VK/Mail.ru ad units (their PRODUCT domains — mail.ru, vk.com,
    //    ya.ru itself — are deliberately NOT in this list, only the
    //    dedicated ad-serving subdomains/paths are) ──
    '*://*.yandex.ru/ads/*',
    '*://*.an.yandex.ru/*',
    '*://*.mc.yandex.ru/*',
    '*://*.yandexadexchange.net/*',
    '*://*.yandex.net/an/*',
    '*://*.strm.yandex.ru/*',
    '*://*.ads.vk.com/*',
    '*://*.vk-portal.net/*',
    '*://*.top-fwz1.mail.ru/*',
    '*://*.top-fwz2.mail.ru/*',
    '*://*.ad.mail.ru/*',
    '*://*.an.yandex.net/*',
    '*://*.betweendigital.com/*',
]

// FEATURE (2026-09-11, same "Adblock вообще не работает" report): network
// blocking alone leaves the ad SLOT behind — many sites reserve the space
// with a container div/iframe regardless of whether the ad script inside it
// loaded, so the user still sees an empty grey box (or worse, a partially
// broken ad that resolved via a domain not on the list above). This
// cosmetic layer hides common ad-container markup outright. Deliberately
// broad-but-common selectors (the same ones most basic cosmetic filter
// lists use) — not a full EasyList element-hiding parser, but real coverage
// for the overwhelming majority of ad slots without needing to ship/parse a
// third-party list.
const COSMETIC_CSS = `
    iframe[src*="doubleclick.net"], iframe[src*="googlesyndication.com"],
    iframe[src*="googleadservices.com"], iframe[id^="google_ads_iframe"],
    ins.adsbygoogle, div[id^="google_ads_iframe"],
    [id*="google_ads"], [class*="google-ad"],
    [id^="div-gpt-ad"], [class*="gpt-ad"],
    .adsbygoogle, .ad-container, .ad-wrapper, .ad-banner, .ad-slot,
    .advertisement, .advertisement-container, .banner-ad, .banner-ads,
    [class^="ad-"]:not([class*="adaptive"]):not([class*="address"]):not([class*="add"]),
    [class$="-ad"], [class*=" ad-"], [id^="ad-"], [id$="-ad"],
    [data-ad-slot], [data-ad-unit], [data-ad-client],
    iframe[src*="/ads/"], iframe[src*="adnxs.com"], iframe[src*="rubiconproject.com"],
    iframe[src*="criteo.com"], iframe[src*="taboola.com"], iframe[src*="outbrain.com"]
    { display: none !important; visibility: hidden !important; height: 0 !important; }
`

function isEnabled() {
    // AdBlock status is controlled via extensionsState.adblock, but that flag
    // alone is not trustworthy: it's the same object the renderer needs
    // write-access to for legitimate reasons (toggling any of the other
    // extensions), and main.js's store:set backstop only strips it going
    // forward — a store file hand-edited while the app is closed, or a stale
    // `true` left over from before a Pro downgrade the backstop hasn't seen
    // yet, would otherwise still flip real ad-blocking on for a free user.
    // Re-check entitlement here too, at the actual point of enforcement.
    if (!entitlement.isEffectivePro()) return false
    const state = store.get('extensionsState', {})
    return state.adblock === true
}

// A messenger page plays its own "tuk-tuk" for every message (Telegram Web: notification.mp3), and Centrio plays the
// sound the user chose: two sounds for one message. While Centrio's own notification sound is on, the page's
// notification sound files are simply not loaded, so the page stays silent and only Centrio's sound is heard.
// Voice messages, calls and media are never touched: only files named like a notification sound.
// Sites that name the file differently (found by reading what their pages load):
//   MAX Web: the new-message sound is /_app/immutable/assets/msg.<hash>.mp3; the call_*.mp3 files are calls and stay.
const SITE_SOUNDS = [
    { pattern: '*://web.max.ru/*/assets/msg.*.mp3*', re: /^https?:\/\/web\.max\.ru\/(?:[^?#]*\/)?assets\/msg\.[\w-]+\.mp3(?:[?#]|$)/i }
]
// WhatsApp Web names its sound files by hash, so which one is the new-message sound is not known yet: their file names are
// noted in the log (the name and the time only) until it is read from a real message, then it joins SITE_SOUNDS above.
const SOUND_LOG_PATTERNS = ['mp3', 'ogg', 'm4a', 'aac', 'wav', 'opus'].map((ext) => `*://*.whatsapp.net/*.${ext}*`)
const SOUND_LOG_RE = /^https?:\/\/[^/]*\.whatsapp\.net\/.*\.(?:mp3|ogg|m4a|aac|wav|opus)(?:[?#]|$)/i
const OWN_SOUND_PATTERNS = [
    ...['mp3', 'ogg', 'wav', 'm4a', 'aac'].flatMap((ext) => [`*://*/*notification*.${ext}*`, `*://*/*notify*.${ext}*`]),
    ...SITE_SOUNDS.map((site) => site.pattern),
    ...SOUND_LOG_PATTERNS
]
const GENERIC_OWN_SOUND_RE = /\/[^/?#]*(notification|notify)[^/?#]*\.(mp3|ogg|wav|m4a|aac)([?#]|$)/i
const OWN_SOUND_RE = { test: (url) => GENERIC_OWN_SOUND_RE.test(url) || SITE_SOUNDS.some((site) => site.re.test(url)) }

function ownSoundIsSilenced(url) {
    if (!OWN_SOUND_RE.test(String(url || ''))) return false
    try { return (store.get('settings', {}) || {}).notifSound !== false } catch { return false }
}

// A match pattern of Chrome («*://*.example.com/*») as a regular expression, for the case when every request reaches the listener
function patternToRegex(pattern) {
    const m = /^(\*|https?|wss?|ftp):\/\/([^/]*)(\/.*)$/.exec(pattern)
    if (!m) return null
    const esc = (t) => t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
    const scheme = m[1] === '*' ? '(?:https?|wss?)' : esc(m[1])
    const host = m[2] === '*' ? '[^/]*' : (m[2].startsWith('*.') ? `(?:[^/]*\\.)?${esc(m[2].slice(2))}` : esc(m[2]))
    const rest = esc(m[3]).replace(/\\\*/g, '.*')
    return new RegExp(`^${scheme}://${host}${rest}$`, 'i')
}
const AD_REGEXES = AD_PATTERNS.map(patternToRegex).filter(Boolean)
const matchesBuiltInAdRules = (url) => AD_REGEXES.some((re) => re.test(url))

function applyToSession(sess) {
    if (!sess || !sess.webRequest) return

    // One listener per session (Electron allows only one for this event), so ads and own sounds share it.
    // With the public filter lists on, every request has to be seen (the lists name far more domains than the patterns can).
    const lists = isEnabled() && adblockLists.status().enabled
    const patterns = lists ? ['<all_urls>'] : (isEnabled() ? [...AD_PATTERNS, ...OWN_SOUND_PATTERNS] : OWN_SOUND_PATTERNS)
    sess.webRequest.onBeforeRequest({ urls: patterns }, (details, callback) => {
        if (ownSoundIsSilenced(details.url)) {
            log.info(`[notif-sound] page's own sound not loaded: ${details.url.split('?')[0]}`)
            callback({ cancel: true })
            return
        }
        if (SOUND_LOG_RE.test(details.url)) {
            log.info(`[page-sound] ${details.url.split('?')[0].split('/').slice(-3).join('/')} (${details.resourceType})`)
            callback({})
            return
        }
        if (isEnabled() && !OWN_SOUND_RE.test(details.url)) {
            if (matchesBuiltInAdRules(details.url)) {
                log.info(`[adblock] Blocking: ${logUrl(details.url)}`)
                callback({ cancel: true })
                return
            }
            if (lists && adblockLists.shouldBlock(details)) {
                log.info(`[adblock] Blocking (lists): ${details.url.split('?')[0]}`)
                callback({ cancel: true })
                return
            }
        }
        callback({})
    })
}

function updateAllSessions() {
    const { session: electronSession } = require('electron')

    // Default session
    applyToSession(electronSession.defaultSession)

    // All messenger sessions
    const messengers = store.get('messengers', [])
    for (const m of messengers) {
        try {
            const sess = electronSession.fromPartition(`persist:${m.id}`)
            applyToSession(sess)
        } catch(e) {}
    }
}

module.exports = {
    isEnabled,
    applyToSession,
    updateAllSessions,
    COSMETIC_CSS
}
