// Run electron scripts/studio-check/profile.cjs. PROFILE_SHOTS is an optional screenshot folder.
'use strict'
const { app, BrowserWindow } = require('electron')
if (app.isPackaged) throw Error('Development only')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const { pathToFileURL } = require('node:url')
const root = path.resolve(__dirname, '../..')
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'centrio-profile-qa-'))
app.setPath('userData', tmp)
app.setPath('sessionData', tmp)
app.disableHardwareAcceleration()
app.on('window-all-closed', () => {})
const shots = process.env.PROFILE_SHOTS
if (shots) fs.mkdirSync(shots, { recursive: true })

function setup() {
    const { createCloudUiApi } = require('./renderer/cloud-ui')
    const { showCabinetTab, bindCabinetTabs } = require('./renderer/cloud-tabs')
    const { applyI18n, setCurrentLanguage, tGet } = require('./renderer/i18n')
    document.getElementById('startupSplash')?.remove()
    document.querySelector('.app-logo').src = 'assets/logo.png'
    document.documentElement.dataset.studio = '4'
    setCurrentLanguage('ru')
    applyI18n()
    bindCabinetTabs()
    const expiry = new Date(Date.now() + 36 * 3600000).toISOString()
    const orgSummary = {
        orgId: 'demo',
        orgName: 'Команда дизайна',
        orgRole: 'MEMBER',
        orgProSeat: true,
        orgSeatLimit: 15,
        orgSeatsUsed: 5,
        orgDaysLeft: 2,
        orgUltraUntil: expiry,
        orgSeatsExpiresAt: expiry
    }
    const profiles = {
        pro: { plan: 'PRO', proUltra: { status: 'active', expiresAt: expiry } },
        team: { plan: 'FREE', orgSummary },
        owner: { plan: 'TEAM', orgSummary: { ...orgSummary, orgRole: 'OWNER' } },
        free: { plan: 'FREE' }
    }
    let user
    const api = createCloudUiApi({
        tGet,
        cloudStore: { getUser: () => user, isLoggedIn: () => true },
        getUserInitial: () => 'А',
        getAutoRenewStatus: async () => ({ autoRenew: false, hasMethod: true, expiresAt: expiry }),
        getLocalStats: () => ({
            messengers: user.plan === 'FREE' ? 3 : 12,
            folders: 3,
            lastSyncAt: new Date().toISOString()
        }),
        getCloudStats: async () => ({
            today: { appTime: 14200 },
            week: { appTime: 182500 },
            streak: 135,
            total: { msgSent: 10960, msgReceived: 2016 },
            chart: ['Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб', 'Вс'].map((label, i) => ({
                label,
                minutes: [65, 160, 40, 205, 127, 280, 130][i]
            })),
            services: [
                { name: 'Telegram', minutes: 218 },
                { name: 'WhatsApp', minutes: 90 },
                { name: 'VK', minutes: 32 }
            ]
        })
    })
    window.checkProfile = async (plan, tab, theme) => {
        document.documentElement.dataset.theme = theme
        user = {
            id: 'fixture',
            name: 'Александра',
            email: 'demo@example.test',
            planExpiresAt: expiry,
            ...profiles[plan]
        }
        api.openCloudProfile()
        showCabinetTab(tab)
        await document.fonts.ready
        await new Promise((resolve) => setTimeout(resolve, 16))
        const q = (s) => document.querySelector(s)
        const area = q('#cpScrollArea')
        const rail = q('.lk-rail')
        const section = q('[data-lk-panel]:not([hidden])')
        if (section?.dataset.lkPanel !== tab || !area.offsetHeight) throw Error('Profile tab failed')
        const close = q('#closeCloudModalBtn')
        const bounds = close.getBoundingClientRect()
        const hit = document.elementFromPoint(bounds.left + bounds.width / 2, bounds.top + bounds.height / 2)
        if (!close.contains(hit))
            throw Error('Profile close blocked at ' + innerWidth + ' by ' + hit?.outerHTML.slice(0, 120))
        if (plan !== 'free' && section.querySelectorAll('.cp-service-item-compact').length !== 3)
            throw Error('Missing services')
        if (plan !== 'free') {
            const chart = section.querySelector('.cp-chart-svg')?.getBoundingClientRect()
            if (!chart?.width || chart.height < 75) throw Error('Chart collapsed at ' + innerWidth)
        }
        const overflow = Math.max(
            area.scrollHeight - area.clientHeight,
            area.scrollWidth - area.clientWidth,
            rail.scrollHeight - rail.clientHeight,
            rail.scrollWidth - rail.clientWidth
        )
        const out = [
            ...section.querySelectorAll('.lk-stat-val,button,.lk-card-title,.lk-today,.cp-service-time')
        ].filter((el) => el.offsetWidth && el.scrollWidth - el.clientWidth > 1)
        return { overflow, out: out.map((el) => el.textContent), w: innerWidth, h: innerHeight }
    }
}

app.whenReady()
    .then(async () => {
        const html = fs
            .readFileSync(path.join(root, 'index.html'), 'utf8')
            .replace('<head>', '<head><base href="' + pathToFileURL(root + '/').href + '">')
            .replace('<script src="./bundle.js"></script>', '')
        const fixture = path.join(tmp, 'index.html')
        fs.writeFileSync(fixture, html)
        const code = require('esbuild').buildSync({
            stdin: { contents: '(' + setup.toString() + ')()', resolveDir: root },
            bundle: true,
            format: 'iife',
            platform: 'browser',
            write: false
        }).outputFiles[0].text
        const failed = []
        for (const [width, height] of [
            [1440, 900],
            [1366, 768],
            [1100, 720],
            [1024, 640],
            [900, 600],
            [800, 600]
        ]) {
            const win = new BrowserWindow({
                show: false,
                width,
                height,
                frame: false,
                useContentSize: true,
                webPreferences: { backgroundThrottling: false, contextIsolation: true, nodeIntegration: false }
            })
            const web = win.webContents
            web.session.webRequest.onBeforeRequest((d, cb) => cb({ cancel: /^https?:/.test(d.url) }))
            await win.loadFile(fixture)
            await web.insertCSS('*,*::before,*::after{transition:none!important;animation-duration:0s!important}')
            await web.executeJavaScript(code)
            for (const [plan, tab] of [
                ['pro', 'overview'],
                ['pro', 'activity'],
                ['free', 'overview'],
                ['team', 'overview'],
                ['owner', 'overview']
            ]) {
                const theme = width === 1100 ? 'light' : width === 900 ? 'dock' : 'embedded'
                const result = await web.executeJavaScript(`window.checkProfile('${plan}','${tab}','${theme}')`)
                if (Math.abs(result.w - width) > 1 || Math.abs(result.h - height) > 1)
                    throw Error('Wrong viewport ' + JSON.stringify(result))
                if (result.overflow > 1 || result.out.length)
                    failed.push([width, plan, tab, result.overflow, result.out])
                if (shots && [1440, 1100, 800].includes(width)) {
                    await web.capturePage()
                    await new Promise((resolve) => setTimeout(resolve, 120))
                    const image = await web.capturePage()
                    fs.writeFileSync(
                        path.join(shots, `${width}-${plan}-${tab}.png`),
                        image.resize({ width: Math.min(width, 1000) }).toPNG()
                    )
                }
            }
            win.destroy()
        }
        if (failed.length) {
            console.log('Overflow', JSON.stringify(failed))
            throw Error('Unexpected statistics overflow')
        }
        console.log('Profile OK')
        app.exit(0)
    })
    .catch((e) => {
        console.error(e)
        app.exit(1)
    })
