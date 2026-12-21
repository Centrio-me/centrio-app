'use strict'
const { app, BrowserWindow } = require('electron')
if (app.isPackaged) throw Error('Development only')
const path = require('node:path')
const fs = require('node:fs')
const os = require('node:os')
const { pathToFileURL } = require('node:url')
const assert = require('node:assert/strict')
const root = path.resolve(__dirname, '../..')
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'centrio-start-test-'))
app.setPath('userData', tmp)
app.setPath('sessionData', tmp)
app.on('window-all-closed', () => {})
app.commandLine.appendSwitch('host-resolver-rules', 'MAP * ~NOTFOUND')
app.whenReady()
    .then(async () => {
        const fixture = path.join(tmp, 'splash.html')
        const html = fs
            .readFileSync(path.join(root, 'index.html'), 'utf8')
            .replace('<head>', '<head><base href="' + pathToFileURL(root + '/').href + '">')
            .replace('<script src="./bundle.js"></script>', '')
        fs.writeFileSync(fixture, html)
        const win = new BrowserWindow({
            width: 1280,
            height: 800,
            show: false,
            frame: false,
            webPreferences: { backgroundThrottling: false }
        })
        const web = win.webContents
        await win.loadFile(fixture)
        const setup = require('esbuild').buildSync({
            stdin: {
                contents: `
        const {setCurrentLanguage, tGet} = require('./renderer/i18n')
        const {startSplashFacts,stopSplashFacts} = require('./renderer/splash-facts')
        window.testLaunch = function(lang) {
            setCurrentLanguage(lang)
            const el = (id)=> document.getElementById(id)
            el('startupVersion').textContent=${JSON.stringify(require('../../package.json').version.replace(/^(\d+\.\d+)\.\d+(?:-beta\.(\d+(?:\.\d+)?))?$/, (_, v, n) => (n ? v + ' BETA ' + n : v)))}
            el('startupSubtitle').textContent=tGet('startup.subtitle')
            el('startupStageText').textContent=tGet('startup.data.label')
            el('startupHintText').textContent=tGet('startup.data.hint')
            el('startupProgressText').textContent='72%'
            el('startupProgressFill').style.width='72%'
            startSplashFacts({tGet})
            stopSplashFacts()
            return document.fonts.ready.then(()=>true)
        }
    `,
                resolveDir: root
            },
            bundle: true,
            write: false,
            platform: 'browser',
            external: ['electron']
        }).outputFiles[0].text
        await web.executeJavaScript(setup)
        const services = await web.executeJavaScript(
            "[...document.querySelectorAll('.sp-services img')].map(img => img.getAttribute('src'))"
        )
        assert.equal(services.length, 4)
        assert.ok(
            await web.executeJavaScript(`(async () => {
            const logo = document.querySelector('.sp-studio img.startup-logo')
            await logo.decode()
            if (getComputedStyle(logo).animationName !== 'none') return false
            return logo.naturalWidth >= 960 && document.querySelectorAll('.sp-studio :is(img, image)').length === 1
        })()`)
        )
        for (const name of ['max', 'whatsapp', 'telegram', 'vk']) {
            const icon = 'assets/logomessenger/' + name + '.png'
            assert.ok(services.includes(icon) && fs.existsSync(path.join(root, icon)), name)
        }
        assert.equal(await web.executeJavaScript("document.querySelector('.sp-services img').alt"), 'MAX')
        const shots = process.env.STUDIO_SHOTS
        if (shots) fs.mkdirSync(shots, { recursive: true })
        for (const [w, h, lang, theme] of [
            [1280, 800, 'ru'],
            [1440, 960, 'ru', 'embedded'],
            [1440, 960, 'ru', 'dock'],
            [1440, 960, 'ru', 'light'],
            [800, 600, 'ru'],
            [560, 540, 'de'],
            [740, 440, 'en'],
            [1280, 720, 'zh'],
            [1024, 680, 'fr'],
            [920, 580, 'es'],
            [820, 512, 'it']
        ]) {
            win.setSize(w, h)
            await web.executeJavaScript(
                'document.documentElement.dataset.theme = ' + JSON.stringify(theme || 'embedded')
            )
            await web.executeJavaScript('window.testLaunch(' + JSON.stringify(lang) + ')')
            const dark = await web.executeJavaScript(
                "getComputedStyle(document.getElementById('startupSplash')).backgroundColor.match(/[0-9]+/g).every(n => Number(n) < 60)"
            )
            assert.ok(dark, 'splash stays dark even in light mode')
            await new Promise((resolve) => setTimeout(resolve, w === 1280 && h === 800 ? 1450 : 160))
            const ok = await web.executeJavaScript(`(() => {
            const nodes=[...document.querySelectorAll('#startupSplash .sp-word,#startupVersion,#startupSubtitle,#startupStageText,#startupProgressText,#startupSplash .sp-progress,#startupSplash .sp-studio img,.sp-services')]
            return nodes.every(n=>{const r=n.getBoundingClientRect();return r.left>=0 && r.top>=0 && r.bottom<=innerHeight+1 && r.right<=innerWidth+1 && n.scrollWidth<=n.clientWidth+1}) && document.querySelector('#startupSubtitle').innerText.length>4
        })()`)
            const word = await web.executeJavaScript(
                "({ height:document.querySelector('.sp-word').offsetHeight, viewport:innerHeight })"
            )
            web.invalidate()
            await web.executeJavaScript('new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(()=>r(true))))')
            await web.capturePage()
            await new Promise((resolve) => setTimeout(resolve, 140))
            if (shots)
                fs.writeFileSync(
                    path.join(shots, 'splash-' + w + '-' + (theme || lang) + '.png'),
                    (await web.capturePage()).toPNG()
                )
            assert.ok(word.height >= 40 && word.height < word.viewport * 0.19, JSON.stringify({ w, h, lang, word }))
            assert.ok(ok, [w, h, lang].join(' '))
        }
        await web.executeJavaScript("document.querySelector('#startupSplash').classList.add('hidden')")
        // Hidden windows may paint at 1 fps. Await the actual end of the fade
        // and reject any animation that would survive behind the workspace.
        const end = await web.executeJavaScript(`(async () => {
            const splash = document.querySelector('#startupSplash')
            const running = () => splash.getAnimations({subtree:true})
            await Promise.race([
                Promise.allSettled(running().map(a=>a.finished)),
                new Promise(resolve=>setTimeout(resolve,3000))
            ])
            return [getComputedStyle(splash).visibility, ...running().map(a => a.animationName || a.transitionProperty)]
        })()`)
        assert.deepEqual(end, ['hidden'])
        win.destroy()
        console.log('Splash OK in 11 cases across 7 languages and 3 themes')
    })
    .catch((e) => {
        console.error(e)
        process.exitCode = 1
    })
    .finally(() => app.exit(process.exitCode || 0))
