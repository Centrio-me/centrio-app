// Run from the repository root with electron scripts/split-check/check.cjs.
// Use the real panels and styles. No network or personal profile is needed.
const { app, BrowserWindow } = require('electron')
const { pathToFileURL } = require('node:url')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const esbuild = require('esbuild')
const root = path.resolve(__dirname, '../..')
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'centrio-split-check-'))
app.setPath('userData', tmp)
app.disableHardwareAcceleration()
const html = fs
    .readFileSync(path.join(root, 'index.html'), 'utf8')
    .replace('<head>', '<head><base href="' + pathToFileURL(root + '/').href + '">')
    .replace('<script src="./bundle.js"></script>', '')
const fixture = path.join(tmp, 'fixture.html')
fs.writeFileSync(fixture, html)
const code = esbuild.buildSync({
    entryPoints: [path.join(__dirname, 'scene.js')],
    bundle: true,
    format: 'iife',
    platform: 'browser',
    write: false
}).outputFiles[0].text
app.whenReady()
    .then(async () => {
        const w = new BrowserWindow({
            show: false,
            width: 1350,
            height: 800,
            useContentSize: true,
            webPreferences: { backgroundThrottling: false, contextIsolation: true, nodeIntegration: false }
        })
        const web = w.webContents
        web.session.webRequest.onBeforeRequest((d, cb) => cb({ cancel: /^https?:/.test(d.url) }))
        await w.loadFile(fixture)
        const result = await web.executeJavaScript(code + '\nwindow.splitCheck')
        if (result !== true) throw new Error('Split checks did not finish')
        if (process.env.STUDIO_SHOTS) {
            const dir = process.env.STUDIO_SHOTS
            fs.mkdirSync(dir, { recursive: true })
            async function shot(name, action = '') {
                if (action) await web.executeJavaScript(action)
                await web.capturePage()
                await new Promise((resolve) => setTimeout(resolve, 300))
                fs.writeFileSync(path.join(dir, name + '.png'), (await web.capturePage()).toPNG())
            }
            await shot('duo')
            await shot('chat', 'studioFixture.openChat()')
            await shot('studio', "studioFixture.click('#studioSplit')")
            await shot('stack', "studioFixture.click('[data-st-mode=stack]');studioFixture.click('.st-heading button')")
            await shot(
                'light',
                "document.documentElement.dataset.theme='light';studioFixture.click('#studioNav button:nth-child(3)');document.getAnimations().filter(x=>x instanceof CSSTransition).forEach(x=>x.finish())"
            )
        }
        console.log('Split tools OK')
        app.exit(0)
    })
    .catch((error) => {
        console.error(error)
        app.exit(1)
    })
