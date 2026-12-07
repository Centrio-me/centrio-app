'use strict'
// «Все мессенджеры»: is a file of a conversation a plain picture (a photo sent «as a file», a screenshot)? Such a file is
// shown in our photo viewer, not in the PDF reader as a page of a PDF (3.15.1, Oleg). Only plain picture types: an SVG
// can carry scripts, a HEIC the window cannot draw.

const BY_EXT = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', webp: 'image/webp', gif: 'image/gif', bmp: 'image/bmp' }
const DATA_MIME = /^data:(image\/(?:png|jpeg|webp|gif|bmp))[;,]/i

/**
 * @param {string} name the file's name
 * @param {string} data the file as a data: address
 * @returns {string} the picture's type ('image/png'…), or '' when it is not a plain picture
 */
function pictureFileMime(name, data) {
    if (typeof data !== 'string' || !data.startsWith('data:')) return ''
    const declared = DATA_MIME.exec(data)
    if (declared) return declared[1].toLowerCase()
    // the messenger gave no type of its own (application/octet-stream): the name decides
    if (!/^data:(application\/octet-stream|binary\/octet-stream)?[;,]/i.test(data)) return ''
    const ext = /\.([a-z0-9]{2,5})$/i.exec(String(name || '').trim())
    return (ext && BY_EXT[ext[1].toLowerCase()]) || ''
}

module.exports = { pictureFileMime }
