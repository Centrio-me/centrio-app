const path = require('node:path')
const { execFile } = require('node:child_process')
const { nativeImage, nativeTheme } = require('electron')
const { PATHS } = require('../config/constants')

const WM_SETTINGCHANGE = 0x001A
const PERSONALIZE = 'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Themes\\Personalize'

function loadIcon(...parts) {
    const icon = nativeImage.createFromPath(path.join(PATHS.ASSETS_DIR, 'tray', ...parts))
    return icon.isEmpty() ? nativeImage.createFromPath(PATHS.TRAY_ICON) : icon
}

function initialTrayIcon() {
    if (process.platform === 'darwin') {
        const image = loadIcon('CentrioTemplate.png')
        image.setTemplateImage(true)
        return image
    }
    return nativeImage.createFromPath(PATHS.TRAY_ICON)
}

function panelIconFolder(output) {
    const match = /SystemUsesLightTheme\s+REG_DWORD\s+0x0*([01])\s*$/im.exec(output)
    if (!match) return null
    return match[1] === '1' ? 'light-panel' : 'dark-panel'
}

// Windows lets the taskbar and app windows use opposite themes. Electron's
// 'updated' alone can miss changes to just the shell in Custom mode.
function watchTrayIcon(tray, win) {
    if (process.platform !== 'win32') return
    const reg = path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'reg.exe')
    const icons = {
        'dark-panel': loadIcon('dark-panel', 'CentrioTray.png'),
        'light-panel': loadIcon('light-panel', 'CentrioTray.png'),
        fallback: initialTrayIcon()
    }
    let timer
    let generation = 0
    let current = 'fallback'

    function update() {
        clearTimeout(timer)
        const request = ++generation
        timer = setTimeout(() => {
            execFile(reg, ['query', PERSONALIZE, '/v', 'SystemUsesLightTheme'],
                { windowsHide: true, timeout: 2500 }, (error, output) => {
                    if (request !== generation || tray.isDestroyed()) return
                    const next = (!error && panelIconFolder(output)) || 'fallback'
                    if (next === current) return
                    tray.setImage(icons[next])
                    current = next
                })
        }, 120)
    }

    win.hookWindowMessage(WM_SETTINGCHANGE, update)
    nativeTheme.on('updated', update)
    win.once('closed', () => {
        generation++
        clearTimeout(timer)
        nativeTheme.off('updated', update)
    })
    update()
}

module.exports = { initialTrayIcon, watchTrayIcon }
