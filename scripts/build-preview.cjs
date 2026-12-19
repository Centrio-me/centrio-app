'use strict'
// Separate per-user installer. No shared uninstaller, URL handlers, feeds or automatic updates.
const { build, Platform, Arch } = require('electron-builder')
const path = require('node:path')
const pkg = require('../package.json')
const name = 'Centrio Preview'
const version = process.env.CENTRIO_PREVIEW_VERSION || '4.0.0-preview.2'
if (!/^4\.0\.0-preview\.[1-9]\d*$/.test(version)) throw new Error('Expected a 4.0 preview version')
const config = structuredClone(pkg.build)
Object.assign(config, {
    extends: null,
    appId: 'me.centrio.preview',
    productName: name,
    executableName: name,
    protocols: [],
    publish: null,
    directories: { output: path.resolve(__dirname, '../../preview-builds', version) },
    extraMetadata: {
        name: 'centrio-preview',
        productName: name,
        version,
        centrioPreview: true,
        centrioUpdateMode: 'pinned'
    }
})
config.nsis = {
    ...config.nsis,
    shortcutName: name,
    uninstallDisplayName: name,
    include: 'build/preview.nsh',
    allowToChangeInstallationDirectory: false,
    artifactName: 'Centrio-${version}-x64.${ext}'
}
// Supplying an object merges the production arrays (including protocols and resources).
// Use a complete config file instead, independent of the production package build section.
const fs = require('node:fs')
const file = path.resolve(__dirname, '../../preview-builds/preview.json')
fs.mkdirSync(path.dirname(file), { recursive: true })
fs.writeFileSync(file, JSON.stringify(config))
build({ targets: Platform.WINDOWS.createTarget(['nsis'], Arch.x64), config: file, publish: 'never' }).catch((err) => {
    console.error(err)
    process.exitCode = 1
})
