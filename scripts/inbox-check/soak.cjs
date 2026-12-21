'use strict'
// electron scripts/inbox-check/soak.cjs <seconds> <empty output directory>
const { app, BrowserWindow } = require('electron')
const fs = require('node:fs')
const path = require('node:path')
const os = require('node:os')
const measureFrames = process.argv[2] === 'frames'
const activity = process.argv[2] === 'activity'
const accounts = Number(process.argv[4] ?? 3)
const fps = Number(process.argv[5] ?? 60)
if (!Number.isInteger(accounts) || accounts < 1 || accounts > 10 || ![60, 120, 144].includes(fps)) throw Error('Invalid account count or frame rate')
const duration = measureFrames || activity ? 60000 : Number(process.argv[2]) * 1000
if (!Number.isFinite(duration) || duration < 10000 || duration > 43200000) throw Error('Expected 10..43200 seconds')
const out = path.resolve(process.argv[3])
fs.mkdirSync(out, { recursive: true })
const log = path.join(out, 'samples.jsonl')
fs.writeFileSync(log, '', { flag: 'wx' })
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'centrio-soak-'))
app.setPath('userData', tmp)
app.commandLine.appendSwitch('enable-precise-memory-info')
const root = path.resolve(__dirname, '../..')
const now = () => new Date().toISOString()
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms))
let ending = false
function finish(status, data) {
    if (ending) return
    ending = true
    fs.writeFileSync(path.join(out, 'result.json'), JSON.stringify({ status, end: now(), ...data }, null, 2))
    app.exit(status === 'passed' ? 0 : 1)
}

app.whenReady().then(async () => {
    const win = new BrowserWindow({ show: false, width: 1200, height: 800, webPreferences: {
        backgroundThrottling: false, partition: 'local-only', contextIsolation: true, nodeIntegration: false, offscreen: measureFrames
    } })
    const web = win.webContents
    web.session.webRequest.onBeforeRequest((d, cb) => cb({ cancel: !/^(?:file|data|blob|about):/.test(d.url) }))
    web.on('render-process-gone', (_, event) => finish('crashed', { reason: event.reason }))
    const page = path.join(tmp, 'fixture.html')
    fs.writeFileSync(page, '<meta charset="utf-8"><style>body{display:flex;height:95vh}.content-area{flex:1;min-width:0}</style>' +
        '<button id="allInboxBtn"></button><aside id="allInboxPanel" class="all-inbox-panel" hidden><div class="ai-list"></div></aside>' +
        '<div id="contentArea" class="content-area"><div class="tabs-content"></div></div>')
    await win.loadFile(page)
    await web.executeJavaScript(`window.accountCount = ${accounts}`)
    await web.insertCSS(fs.readFileSync(path.join(root, 'styles-all-inbox.css'), 'utf8'))
    const code = require('esbuild').buildSync({ entryPoints: [path.join(__dirname, 'workload.js')],
        bundle: true, platform: 'browser', write: false }).outputFiles[0].text
    if (activity) {
        const timeout = setTimeout(() => finish('timeout', {}), duration)
        const metric = () => app.getAppMetrics().find(p => p.pid === web.getOSProcessId())
        await web.executeJavaScript(code + '\nwindow.beginActivity()')
        const phases = {}
        for (const phase of ['active', 'hidden', 'restored']) {
            const before = await web.executeJavaScript(`window.switchActivity('${phase}')`)
            metric()
            await sleep(4200)
            const after = await web.executeJavaScript('window.sample()')
            const stats = metric()
            phases[phase] = { history: after.history - before.history, lists: after.lists - before.lists,
                cpuPercent: Number(stats.cpu.percentCPUUsage.toFixed(2)), rendererMiB: Math.round(stats.memory.workingSetSize / 1024) }
        }
        const result = await web.executeJavaScript('window.endActivity()')
        clearTimeout(timeout)
        const { stale, navigation, errors } = result
        const issue = stale || navigation || errors || phases.hidden.history || phases.hidden.lists ||
            phases.restored.lists < accounts || !phases.restored.history || !result.draft || result.rowsAfterClose
        return finish(issue ? 'review' : 'passed', { accounts, phases, result })
    }
    if (measureFrames) {
        const timeout = setTimeout(() => finish('timeout', {}), duration)
        let paints = 0
        web.on('paint', () => { paints++ })
        web.setFrameRate(fps)
        const result = await web.executeJavaScript(code + '\nwindow.measureFrames()')
        clearTimeout(timeout)
        const { stale, navigation, errors } = result.stats
        return finish(stale || navigation || errors || !paints ? 'review' : 'passed', { accounts, fps, paints, ...result })
    }
    const fast = duration < 600000
    const started = Date.now()
    const sampleMs = fast ? 2500 : 60000
    const samples = []
    let last = started, longestGap = 0
    const deadline = setInterval(() => {
        if (Date.now() - last > sampleMs + 90000) finish('interrupted', { last, reason: 'Sleep or unresponsive renderer' })
    }, 15000)
    await web.executeJavaScript(code + '\nwindow.startLoop(' + (fast ? 80 : 4000) + ')')
    for (;;) {
        const sample = await web.executeJavaScript('window.sample()')
        const memory = app.getAppMetrics().find(p => p.pid === web.getOSProcessId())?.memory
        const elapsed = Date.now() - started
        longestGap = Math.max(longestGap, Date.now() - last)
        last = Date.now()
        const row = { time: now(), seconds: Math.floor(elapsed / 1000), ...sample,
            rendererMiB: Math.round(memory.workingSetSize / 1024) }
        fs.appendFileSync(log, JSON.stringify(row) + '\n')
        samples.push(row)
        if (elapsed >= duration) break
        await sleep(Math.min(sampleMs, duration - elapsed))
    }
    clearInterval(deadline)
    const final = samples.at(-1)
    const median = list => list.sort((a, b) => a - b)[Math.floor(list.length / 2)]
    const n = Math.max(1, Math.floor(samples.length / 5))
    const summary = {}
    for (const key of ['heapMiB', 'rendererMiB', 'elements']) {
        const values = samples.map(s => s[key])
        summary[key] = { early: median(values.slice(0, n)), late: median(values.slice(-n)), max: Math.max(...values) }
    }
    const stalled = final.cycles < duration / (fast ? 2500 : 10000)
    const issues = stalled || longestGap > sampleMs + 30000 || final.errors || final.stale || final.navigation
    const growth = summary.heapMiB.late > summary.heapMiB.early + 32 || summary.rendererMiB.late > summary.rendererMiB.early + 96
    finish(issues || growth ? 'review' : 'passed', { start: new Date(started).toISOString(), longestGap, final, summary })
}).catch(error => finish('error', { message: String(error.stack) }))
