'use strict'
// The files the person sent from «Все мессенджеры» in this run of the app, by name (3.15.1, Oleg: «свой отправленный PDF:
// "скачиваю" и ничего»). MAX keeps a file sent from its page as the local file it uploaded until the page is loaded again,
// and its «Скачать» does nothing for it; the file is on this computer, so it is opened from where it was sent from.
// Only files the person chose and sent are known here, and only for this run.

const MAX_KEPT = 300

const MIME = {
    pdf: 'application/pdf', doc: 'application/msword', docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    xls: 'application/vnd.ms-excel', xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    ppt: 'application/vnd.ms-powerpoint', pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
    txt: 'text/plain', csv: 'text/csv', rtf: 'application/rtf', zip: 'application/zip', rar: 'application/vnd.rar', '7z': 'application/x-7z-compressed',
    png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp', bmp: 'image/bmp',
    mp3: 'audio/mpeg', ogg: 'audio/ogg', wav: 'audio/wav', mp4: 'video/mp4', mov: 'video/quicktime'
}

/** the type of a file by its extension, for the data address it is handed over in */
function mimeOf(name) {
    const ext = String(name || '').toLowerCase().split('.').pop()
    return MIME[ext] || 'application/octet-stream'
}

function createSentFiles(max = MAX_KEPT) {
    const byName = new Map() // name → path, the last sent of that name last
    return {
        /** files that were just handed to a messenger tab: [{ name, path }] */
        remember(files) {
            for (const f of Array.isArray(files) ? files : []) {
                if (!f || typeof f.name !== 'string' || !f.name || typeof f.path !== 'string' || !f.path) continue
                byName.delete(f.name)
                byName.set(f.name, f.path)
                while (byName.size > max) byName.delete(byName.keys().next().value)
            }
        },
        /** the path of the file sent under this name, or '' */
        find(name) { return byName.get(String(name || '')) || '' }
    }
}

module.exports = { createSentFiles, mimeOf, MAX_KEPT }
