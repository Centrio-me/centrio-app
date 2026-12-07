'use strict'
// The folder a «Сохранить как» dialog opens in, and remembering the one chosen (see shared/save-folder.js).
const path = require('path')
const fs = require('fs')
const { app } = require('electron')
const store = require('./store')
const { LAST_DIR_KEY, startFolder, folderToRemember } = require('../../shared/save-folder')

function dialogFolder() {
    return startFolder({
        remember: store.get('settings.rememberSaveDir', true),
        lastDir: store.get(LAST_DIR_KEY, ''),
        settingsDir: store.get('settings.downloadDir', ''),
        downloads: app.getPath('downloads'),
        isDir: (p) => fs.statSync(p).isDirectory()
    })
}

/** after a save the person made through a dialog */
function rememberFolder(filePath) {
    const dir = folderToRemember(filePath, path)
    if (dir) store.set(LAST_DIR_KEY, dir)
}

module.exports = { dialogFolder, rememberFolder }
