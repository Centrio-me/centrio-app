'use strict'
// «Все мессенджеры» (3.15.3): a messenger that is out of its account. Both WhatsApp tabs on the owner's PC asked for the
// QR code (2026-12-07), yet the list showed their old chats and unread marks from WhatsApp's store, as if all was well.
// These run inside the tab (as strings, through Function.prototype.toString): plain ES5, given the page's document.
// They answer true only on the messenger's own sign-in page; a page still loading is not «signed out».

/* eslint-disable no-var */
function telegramSignedOut(doc) {
    var selector = '.page-signQR, .page-sign, .page-authCode, .page-password, .page-signUp, .page-signImport, .auth-form, canvas.qr-canvas, .qr-description';
    var forms = doc.querySelectorAll ? doc.querySelectorAll(selector) : [doc.querySelector(selector)];
    for (var i = 0; i < forms.length; i++) {
        var form = forms[i];
        if (!form) continue;
        if (form.getClientRects && !form.getClientRects().length) continue;
        var style = doc.defaultView && doc.defaultView.getComputedStyle(form);
        if (!style || (style.visibility !== 'hidden' && style.display !== 'none' && style.opacity !== '0')) return true;
    }
    if (doc.querySelector('.chatlist, .chatlist-container, #folders-container, .sidebar-left, #column-left, #LeftColumn .chat-list')) return false;
    var text = String((doc.body && doc.body.innerText) || '').slice(0, 3000);
    return /Log in to Telegram|Sign in to Telegram|Вход в Telegram|Войти в Telegram/i.test(text);
}

function whatsappSignedOut(doc) {
    if (doc.querySelector('#pane-side, #side')) return false;
    var text = String((doc.body && doc.body.innerText) || '').slice(0, 3000);
    return /Отсканируйте, чтобы войти|Scan to log in|Log into WhatsApp|Войти по номеру телефона|Log in with phone number|Use WhatsApp on your computer|Чтобы использовать WhatsApp на компьютере/i.test(text);
}
/* eslint-enable no-var */

const script = (fn) => `(function () { try { return (${fn.toString()})(document) === true; } catch (e) { return false; } })()`

const SIGNED_OUT = {
    telegram: script(telegramSignedOut),
    whatsapp: script(whatsappSignedOut)
}

// a messenger is called signed out only when it says so twice in a row (a page between two screens says odd things once)
const SIGNED_OUT_READS = 2

/**
 * @param {number} streak how many reads in a row said «signed out» so far
 * @param {boolean|null} now what this read said (null: the tab did not answer)
 * @returns {{ streak: number, signedOut: boolean }}
 */
function nextSignedOut(streak, now) {
    if (now === null || now === undefined) return { streak, signedOut: streak >= SIGNED_OUT_READS }
    const next = now === true ? streak + 1 : 0
    return { streak: next, signedOut: next >= SIGNED_OUT_READS }
}

module.exports = { SIGNED_OUT, telegramSignedOut, whatsappSignedOut, nextSignedOut, SIGNED_OUT_READS }
