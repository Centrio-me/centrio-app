'use strict'
// Runs in the Telegram tab, which owns its blob URLs. Releases a stalled download slot after 12 s.
const PHOTO_HELPER = `
function __ciPhotoBlob(manager, peerId, photo) {
    var timer;
    var timeout = new Promise(function (resolve) {
        timer = setTimeout(function () { resolve(null); }, 12000);
    });
    async function read() {
        var value = await manager.loadAvatar(peerId, photo, 'photo_small');
        for (var depth = 0; depth < 3 && value && typeof value === 'object'; depth++) {
            if (typeof Blob !== 'undefined' && value instanceof Blob) return value;
            value = await (value.url || value.loadPromise || value.promise || value.blob);
        }
        if (typeof value !== 'string' || !/^(?:blob:|data:image[/]|https:)/i.test(value)) return null;
        var response = await fetch(value);
        return response.ok === false ? null : response.blob();
    }
    return Promise.race([read(), timeout]).finally(function () { clearTimeout(timer); });
}
`
module.exports = { PHOTO_HELPER }
