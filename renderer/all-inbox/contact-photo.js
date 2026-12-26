'use strict'
// A signed-in tab may supply a temporary or late photo. Leave initials in place until the image decodes.
function contactPhoto(container, src, fallback) {
    const pending = container.querySelector('img.contact-photo[data-replacement]')
    if (pending && pending.getAttribute('src') === src) return
    pending?.remove()
    const old = container.querySelector('img.contact-photo')
    if (old && old.getAttribute('src') === src) return
    // Only the same dialog reuses a container. Keep its decoded photo
    // until the replacement URL is ready, including during network retries.
    const retain = old && old.style.display !== 'none' && /^(?:https?:|data:image\/|blob:)/i.test(src)
    if (!retain) old?.remove()
    const text = document.createTextNode(fallback)
    for (const child of [...container.childNodes]) if (child.nodeType === 3) child.remove()
    if (!retain) container.prepend(text)
    if (!src || !/^(?:https?:|data:image\/|blob:)/i.test(src)) return
    const img = document.createElement('img')
    if (retain) img.dataset.replacement = '1'
    img.alt = ''
    img.className = 'contact-photo'
    img.decoding = 'async'
    img.referrerPolicy = 'no-referrer'
    img.style.display = 'none'
    let retried = false
    img.onload = () => {
        if (img.parentNode !== container) return
        if (retain) old.remove()
        delete img.dataset.replacement
        text.remove()
        img.style.display = ''
    }
    img.onerror = () => {
        if (retried || !/^https?:/i.test(src)) return
        retried = true
        setTimeout(() => {
            if (img.isConnected && img.parentNode === container) img.src = src
        }, 4000)
    }
    container.prepend(img)
    img.src = src
}
module.exports = { contactPhoto }
