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
            await shot('chat', 'studioFixture.openChat();studioFixture.loadPhoto()')
            const viewed = await web.executeJavaScript(`(async () => {
                const root = document.querySelector('.aic:not([hidden])')
                const photo = root.querySelector('.aic-ava .contact-photo')
                if (!photo || !photo.naturalWidth || !photo.offsetWidth) throw Error('missing header avatar')
                if (!document.querySelector('.ai-ava .contact-photo')?.naturalWidth) throw Error('missing list avatar')
                const bg = root.querySelector('.aic-bg')
                const options = [...root.querySelectorAll('.aib-swatch')]
                for (const fx of ['', 'aurora']) {
                    if (fx) document.documentElement.dataset.fx=fx
                    const seen = new Set()
                    for (const b of options) {
                        if(root.querySelector('.aib-menu').hidden) bg.click()
                        b.click()
                        if (root.dataset.bg !== b.dataset.bg || localStorage.getItem('centrio-all-inbox-bg:telegram') !== b.dataset.bg) throw Error('service selection')
                        if (localStorage.getItem('centrio-all-inbox-bg') !== null) throw Error('per-service choice changed the default')
                        seen.add(getComputedStyle(root).background)
                    }
                    if (options.length !== 19 || seen.size !== options.length) throw Error('distinct backgrounds ' + seen.size)
                }
                delete document.documentElement.dataset.fx
                root.querySelector('.aib-inherit').click()
                if (root.dataset.bg !== 'theme' || localStorage.getItem('centrio-all-inbox-bg:telegram')) throw Error('inheritance')
                root.querySelector('.aib-swatch[data-bg="aurora"]').click()
                if(!root.querySelector('.aib-menu').hidden) bg.click()
                return options.length
            })()`)
            console.log('Avatar in list and header OK, backgrounds checked twice', viewed)
            await shot('wallpaper')
            for (const id of ['theme', 'centrio', 'max', 'boreal', 'dunes', 'porcelain', 'contour']) {
                await shot(id, `document.querySelector('.aic:not([hidden]) .aib-swatch[data-bg="${id}"]').click()`)
            }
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
