'use strict'

// Keep the most recent pointer sample. A drag can end before the next paint,
// so the caller flushes before persisting a size and cancels on teardown.
function resizeFrame(apply, request = requestAnimationFrame, cancelRequest = cancelAnimationFrame) {
    let frame = null, latest
    function run() {
        const value = latest
        frame = null
        latest = undefined
        apply(value)
    }
    return {
        queue(value) {
            latest = value
            if (frame === null) frame = request(run)
        },
        flush() {
            if (frame === null) return
            cancelRequest(frame)
            run()
        },
        cancel() {
            if (frame !== null) cancelRequest(frame)
            frame = null
            latest = undefined
        }
    }
}

module.exports = { resizeFrame }
