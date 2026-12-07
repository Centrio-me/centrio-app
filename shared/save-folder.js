'use strict'
// Where a «Сохранить как» dialog opens (Oleg, 3.15.1: «просмотрщик не запоминает папку сохранения, нужна опция
// "открывать прошлый путь"»). With the option on (the default) the dialog opens in the folder the person saved to last,
// in the reader and in the conversation alike; with it off, or when that folder is gone, in the folder of Settings →
// Downloads, else in Downloads.

// a top-level key: the renderer saves the whole 'settings' object from its own copy and would wipe a key kept inside it
const LAST_DIR_KEY = 'lastSaveDir'

/**
 * @param {{ remember?: boolean, lastDir?: string, settingsDir?: string, downloads: string, isDir: (p: string) => boolean }} o
 * @returns {string} the folder the dialog opens in
 */
function startFolder({ remember, lastDir, settingsDir, downloads, isDir }) {
    if (remember !== false && typeof lastDir === 'string' && lastDir && safeIsDir(isDir, lastDir)) return lastDir
    if (typeof settingsDir === 'string' && settingsDir && safeIsDir(isDir, settingsDir)) return settingsDir
    return downloads
}

function safeIsDir(isDir, p) {
    try { return isDir(p) === true } catch { return false }
}

/**
 * The folder to remember after a save, or '' when there is nothing to remember.
 * @param {string} filePath the file the person chose
 * @param {{ dirname: (p: string) => string }} path node's path module (win32 or posix)
 */
function folderToRemember(filePath, path) {
    if (typeof filePath !== 'string' || !filePath.trim()) return ''
    const dir = path.dirname(filePath)
    return dir && dir !== '.' ? dir : ''
}

module.exports = { LAST_DIR_KEY, startFolder, folderToRemember }
