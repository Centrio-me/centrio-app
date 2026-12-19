'use strict'

// Use the same thresholds for the two lists. A stale measurement is not a live health signal.
function pingQuality(ms, stale = false) {
    if (!Number.isSafeInteger(ms) || ms < 0) return 'missing'
    if (stale) return 'stale'
    return ms < 100 ? 'good' : ms < 250 ? 'ok' : 'bad'
}

module.exports = { pingQuality }
