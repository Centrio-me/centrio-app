'use strict'
// Functions of ours that run inside a messenger's page go there as text (fn.toString()). The released app is built
// minified (build.yml: NODE_ENV=production → build-renderer.js minify), and the minifier renames the functions and every
// call between them: by their own names they were missing in the page — every WhatsApp chat with a voice message failed
// to read and ended at «Чат пока не открылся» (Oleg, 3.17.0), Telegram's topic names and topic editing failed the same
// way. The development build is not minified, so it never showed there.
// Here the functions are put into a scope of their own, where they keep calling each other by whatever names the build
// gave them, and are handed out under the names the page scripts call them by.

/** @param {Record<string, Function>} fns page name → function @returns {string} page script text (ES5) */
function pageFunctions(fns) {
    const names = Object.keys(fns)
    const list = names.map((n) => fns[n])
    const box = `__ciFns_${names.join('_')}`
    return `
var ${box} = (function () {
${list.map((f) => f.toString()).join('\n')}
return [${list.map((f) => f.name).join(', ')}];
})();
${names.map((n, i) => `var ${n} = ${box}[${i}];`).join('\n')}
`
}

module.exports = { pageFunctions }
