'use strict'

const { progressView, applyUpdate } = require('../shared/download-progress')

// Keep the list and the brief notification next to the same button. The app
// also supports horizontal sidebars, collapsed controls and small windows.
function positionDownloadPopover(element, button) {
    if (button?.closest?.('.st-overflow-actions')) button = document.getElementById('studioTools') || button
    const rect = button?.getBoundingClientRect()
    const margin = 12
    const width = element.offsetWidth
    const height = element.offsetHeight
    const maxLeft = window.innerWidth - width - margin
    const maxTop = window.innerHeight - height - margin
    let left = margin
    let top = 48
    if (rect?.width) {
        const bar = button.closest('.activity-bar')?.getBoundingClientRect() || rect
        const horizontal = button.closest('.sidebar-top, .sidebar-bottom')
        if (horizontal) {
            left = rect.right - width
            top = bar.top < window.innerHeight / 2 ? bar.bottom + margin : bar.top - height - margin
        } else {
            left = bar.left < window.innerWidth / 2 ? bar.right + margin : bar.left - width - margin
            top = rect.bottom - height
        }
    }
    element.style.left = `${Math.max(margin, Math.min(maxLeft, left))}px`
    element.style.top = `${Math.max(46, Math.min(maxTop, top))}px`
}

const ICONS = {
    progress: 'M12 3v12m-5-5 5 5 5-5M4 16v2a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-2',
    completed: 'm5 12 4.5 4.5L19 7',
    handled: 'M13 3h8v8M21 3 10 14m-1-9H5a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-4',
    interrupted: 'M12 7v6m0 4h.01M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0'
}

function bindDownloadNotice({ ipcRenderer, tGet }) {
    const button = document.getElementById('downloadsBtn')
    const panel = document.getElementById('downloadsPanel')
    const notice = document.createElement('div')
    notice.className = 'download-notice'
    notice.hidden = true
    notice.innerHTML = `
        <span class="dl-status-icon"><svg viewBox="0 0 24 24"><path/></svg></span>
        <div class="dl-copy" role="status">
            <div class="dl-filename" dir="auto"></div>
            <div class="dl-status"></div>
        </div>
        <button class="dl-folder" type="button"><svg viewBox="0 0 24 24"><path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/></svg></button>
        <button class="dl-close" type="button"><svg viewBox="0 0 24 24"><path d="M6 6l12 12M18 6 6 18"/></svg></button>
        <div class="downloads-progress-track"><div class="downloads-progress-fill"></div></div>`
    document.body.appendChild(notice)
    const name = notice.querySelector('.dl-filename')
    const status = notice.querySelector('.dl-status')
    const icon = notice.querySelector('.dl-status-icon path')
    const folder = notice.querySelector('.dl-folder')
    const close = notice.querySelector('.dl-close')
    const track = notice.querySelector('.downloads-progress-track')
    const fill = track.firstElementChild
    let timer
    let active = new Map()
    let savedId

    function hide() {
        clearTimeout(timer)
        notice.hidden = true
    }
    function position() {
        if (!notice.hidden) positionDownloadPopover(notice, button)
    }
    function show(kind, title, caption, timeout) {
        name.textContent = title
        name.title = title
        status.textContent = caption
        status.title = caption
        notice.dataset.state = kind
        icon.setAttribute('d', ICONS[kind])
        folder.hidden = kind !== 'completed'
        folder.title = tGet('downloads.showInFolder')
        folder.setAttribute('aria-label', folder.title)
        close.title = tGet('window.close')
        close.setAttribute('aria-label', close.title)
        track.hidden = kind !== 'progress'
        notice.hidden = false
        position()
        clearTimeout(timer)
        timer = setTimeout(hide, timeout)
    }

    close.addEventListener('click', hide)
    folder.addEventListener('click', () => {
        hide()
        ipcRenderer.send('downloads:show-in-folder', savedId)
    })
    button?.addEventListener('click', hide)
    window.addEventListener('resize', position)
    document.addEventListener('visibilitychange', () => { if (document.hidden) hide() })

    ipcRenderer.on('download-toast', info => {
        if (!info?.id) return
        active = applyUpdate(active, info)
        if (panel?.style.display === 'flex' || document.body.classList.contains('startup-locked')) return hide()
        if (info.state === 'completed') {
            savedId = info.id
            show('completed', info.name, tGet('downloads.completed'), 4500)
            return
        }
        if (info.state === 'interrupted') {
            show('interrupted', info.name, tGet('downloads.failed'), 7500)
            status.title = tGet('ctx.fileFail').replace('{name}', () => info.name)
            return
        }
        if (info.state === 'handled') {
            show('handled', tGet('ctx.fileOpening').replace('{name}', () => info.name), '', 2200)
            return
        }

        // Only a new transfer may open the notice. Ticks never prolong its life,
        // resurrect a dismissed message or replace a terminal result.
        const starting = info.state === 'started'
        if (!starting && (notice.hidden || notice.dataset.state !== 'progress')) return
        const files = [...active.values()]
        const view = progressView(files, {
            one: tGet('ctx.fileLoading'),
            oneWithPercent: tGet('ctx.fileLoadingPercent'),
            many: tGet('ctx.filesLoading')
        })
        if (!view) return hide()
        const title = files.length > 1 ? tGet('downloads.title') : files[0].name
        const caption = files.length > 1 ? view.text : tGet('downloads.inProgress')
        if (starting) show('progress', title, caption, 4000)
        name.textContent = title
        name.title = title
        status.textContent = view.fraction === null ? caption : `${caption} ${Math.round(view.fraction * 100)}%`
        status.title = view.text
        track.classList.toggle('is-indeterminate', view.fraction === null)
        fill.style.width = view.fraction === null ? '' : `${view.fraction * 100}%`
    })
}

module.exports = { bindDownloadNotice, positionDownloadPopover }
