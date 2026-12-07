'use strict'
// «Все мессенджеры»: a round video message plays in its own circle in the chat, like in Telegram and MAX, not in a window
// over the chat (owner 2026-12-07: «чтобы кружочек прям работал в чате, как в других чатах»). A ring around it shows how
// much has played, the time left counts down, a click pauses and goes on, at the end the circle is its picture again.
// The chat is drawn anew with every read: the one playing element is carried over into the new circle of the same message.

/** «0:07»: what is left of the video, whole seconds up */
function timeLeft(current, duration) {
    const left = Math.max(0, Math.ceil((Number(duration) || 0) - (Number(current) || 0)))
    return `${Math.floor(left / 60)}:${String(left % 60).padStart(2, '0')}`
}

/** 0..100: the part played, for the ring */
function playedPart(current, duration) {
    const d = Number(duration)
    if (!(d > 0) || !isFinite(d)) return 0
    return Math.max(0, Math.min(100, (Number(current) || 0) / d * 100))
}

const ICON_PLAY = '<svg viewBox="0 0 24 24" width="26" height="26" fill="currentColor"><path d="M8 5.5v13a1 1 0 0 0 1.5.86l10.4-6.5a1 1 0 0 0 0-1.72L9.5 4.64A1 1 0 0 0 8 5.5z"/></svg>'

/**
 * @param {{ revoke: (url: string) => void, onStart?: () => void, onFrame?: (id: string, picture: string) => void }} opts
 *   revoke: frees the video's address when it is done; onFrame: the sharp first frame of a message's video (MAX's own
 *   preview is a small blurred one, owner 2026-12-07: «размазан»), for its circle from now on
 */
function createRoundPlayer({ revoke, onStart = () => {}, onFrame = () => {} }) {
    let cur = null // { id, holder, box, video, url }

    const holderIn = (list, id) => list.querySelector(`.aic-row[data-id="${CSS.escape(id)}"] .aic-photo.is-round`)

    function paint() {
        if (!cur) return
        const v = cur.video
        cur.arc.setAttribute('stroke-dasharray', `${playedPart(v.currentTime, v.duration).toFixed(2)} 100`)
        cur.time.textContent = timeLeft(v.currentTime, v.duration)
        cur.holder.classList.toggle('is-paused', v.paused && !v.ended)
    }

    function stop() {
        if (!cur) return
        const c = cur
        cur = null
        try { c.video.pause() } catch { /* already gone */ }
        c.box.remove()
        c.holder.classList.remove('is-playing', 'is-paused')
        // the circle shows the sharp frame now, not the blurred preview it was drawn with
        const pic = c.frame && c.holder.querySelector('img')
        if (pic) pic.src = c.frame
        c.video.removeAttribute('src')
        try { c.video.load() } catch { /* nothing to free */ }
        revoke(c.url)
    }

    function hold(holder) {
        if (cur.holder !== holder) cur.holder.classList.remove('is-playing', 'is-paused')
        cur.holder = holder
        holder.classList.add('is-playing')
        if (cur.box.parentNode !== holder) holder.append(cur.box)
        paint()
    }

    return {
        /** the message whose circle plays now, '' when none */
        id: () => (cur ? cur.id : ''),
        /** a click on the circle that plays: pause or go on */
        toggle() {
            if (!cur) return
            if (cur.video.paused) cur.video.play().catch(() => {})
            else cur.video.pause()
            paint()
        },
        /** plays the video of the message `id` at the address `url` in its circle */
        start(id, holder, url) {
            stop()
            onStart()
            const box = document.createElement('div')
            box.className = 'aic-round-live'
            const video = document.createElement('video')
            video.playsInline = true
            video.preload = 'auto'
            video.src = url
            const ring = document.createElementNS('http://www.w3.org/2000/svg', 'svg')
            ring.setAttribute('viewBox', '0 0 100 100')
            ring.setAttribute('class', 'aic-round-ring')
            const arc = document.createElementNS('http://www.w3.org/2000/svg', 'circle')
            for (const [k, v] of [['cx', 50], ['cy', 50], ['r', 48.5], ['pathLength', 100], ['stroke-dasharray', '0 100']]) arc.setAttribute(k, String(v))
            ring.append(arc)
            const time = document.createElement('span')
            time.className = 'aic-round-left'
            const paused = document.createElement('span')
            paused.className = 'aic-round-paused'
            paused.innerHTML = ICON_PLAY
            box.append(video, ring, time, paused)
            cur = { id, holder, box, video, url, arc, time }
            for (const ev of ['timeupdate', 'play', 'pause', 'loadedmetadata']) video.addEventListener(ev, paint)
            // its first frame, sharp, taken once the video can show it
            video.addEventListener('loadeddata', () => {
                if (!cur || cur.video !== video || !video.videoWidth) return
                try {
                    const c = document.createElement('canvas')
                    const side = Math.min(video.videoWidth, video.videoHeight)
                    c.width = c.height = Math.min(480, side)
                    c.getContext('2d').drawImage(video, (video.videoWidth - side) / 2, (video.videoHeight - side) / 2, side, side, 0, 0, c.width, c.height)
                    cur.frame = c.toDataURL('image/jpeg', 0.86)
                    onFrame(id, cur.frame)
                } catch { /* no frame: the preview stays */ }
            }, { once: true })
            video.addEventListener('ended', () => { if (cur && cur.video === video) stop() })
            video.addEventListener('error', () => { if (cur && cur.video === video) stop() })
            hold(holder)
            video.play().catch(() => paint())
        },
        /** after the chat was drawn anew: the playing element moves into the new circle of its message, or stops */
        reattach(list) {
            if (!cur) return
            const holder = holderIn(list, cur.id)
            if (!holder) { stop(); return }
            hold(holder)
        },
        holderIn,
        stop
    }
}

module.exports = { createRoundPlayer, timeLeft, playedPart }
