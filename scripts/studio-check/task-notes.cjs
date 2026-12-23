// Offline integration test for personal tasks and notes in a disposable profile.
'use strict'
const { app, BrowserWindow } = require('electron')
if (app.isPackaged) throw Error('Development only')
const path = require('node:path')
const fs = require('node:fs')
const os = require('node:os')
const { pathToFileURL } = require('node:url')
const root = path.resolve(__dirname, '../..')
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'centrio-note-links-qa-'))
app.setPath('userData', tmp)
app.setPath('sessionData', tmp)
app.disableHardwareAcceleration()
const shots = process.env.NOTE_SHOTS
if (shots) fs.mkdirSync(shots, { recursive: true })

async function setup() {
    const { bindNotesUi } = require('./renderer/notes-bind')
    const { createNotesWindow } = require('./renderer/notes-window')
    const { bindTodosUi } = require('./renderer/todos-bind')
    const { setCurrentLanguage, tGet, applyI18n } = require('./renderer/i18n')
    document.getElementById('startupSplash')?.remove()
    document.documentElement.dataset.studio = '4'
    document.documentElement.dataset.theme = 'dock'
    const q = s => document.querySelector(s)
    const check = (v, what) => { if (!v) throw Error(what) }
    const wait = () => new Promise(resolve => setTimeout(resolve, 70))
    const input = (id, value) => {
        q(id).value = value
        q(id).dispatchEvent(new Event('input', { bubbles: true }))
    }
    const click = s => {
        check(q(s)?.getClientRects().length, 'Hidden: ' + s)
        q(s).scrollIntoView({block:'nearest'})
        const box = q(s).getBoundingClientRect()
        const actual = document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2)
        check(q(s).contains(actual), 'Obstructed ' + s + ' by ' + actual?.className)
        q(s).click()
    }
    setCurrentLanguage('ru')
    applyI18n()
    const data = { 'cloud.user': {id:'demo'} }
    const store = { get: (k,d) => structuredClone(data[k] ?? d), set: (k,v) => { data[k] = structuredClone(v) } }
    const notes = [{ id:'n1', type:'NOTE', title:'Бюджет', body:'**Годовой** отчёт', folderId:'1' },
        { id:'n2', type:'NOTE', title:'Бюджет', body:'Смета ~~старая~~' }]
    const authorizedInvoke = async () => ({ success:true, data:{ notes, folders:[{id:'1', name:'Работа'}] } })
    let api
    const panel = createNotesWindow({ tGet, authorizedInvoke, getNotesApi: () => api })
    api = bindNotesUi({ store, tGet, authorizedInvoke, openRightPanel: () => panel.open(), onNotesChange: rows => panel.notesChanged(rows) })
    const tasks = bindTodosUi({ store, tGet, getNotesApi: () => api })
    const task = tasks.addTask({text:'Отправить смету'})
    tasks.openTask(task.id)
    input('#taskDetailNotes', 'В пятницу')
    click('#taskLinkNote')
    await wait()
    input('#taskNoteSearch', 'отчет')
    check(document.querySelectorAll('#taskNoteResults button').length === 1, 'Search results')
    click('#taskNoteResults button')
    click('#taskDetailSaveBtn')
    const saved = tasks.getItems()[0]
    check(saved.notes === 'В пятницу' && saved.linkedNoteIds.join() === 'n1', 'Task save')
    tasks.openTask(task.id)
    await wait()
    check(q('#taskLinkedNotes button').textContent === 'Бюджет', 'Link missing')
    check(q('.task-detail-body').scrollWidth <= q('.task-detail-body').clientWidth, 'Horizontal overflow')
    window.openLinked = async () => {
        click('#taskLinkedNotes button')
        await wait()
        check(q('#notesEditBody').value === '**Годовой** отчёт', 'Wrong note')
        input('#notesSearchInput','старая')
        check(document.querySelectorAll('.note-card').length === 1 && q('.note-card').dataset.id === 'n2', 'Filtering')
        panel.close()
        tasks.openTask(task.id)
        await wait()
        click('#taskLinkedNotes button:last-child')
        click('#taskDetailSaveBtn')
        check(!tasks.getItems()[0].linkedNoteIds && tasks.getItems()[0].notes === 'В пятницу', 'Unlink')
    }
}
app.whenReady()
    .then(async () => {
        const fixture = path.join(tmp, 'index.html')
        fs.writeFileSync(
            fixture,
            fs
                .readFileSync(path.join(root, 'index.html'), 'utf8')
                .replace('<head>', '<head><base href="' + pathToFileURL(root + '/').href + '">')
                .replace('<script src="./bundle.js"></script>', '')
        )
        const code = require('esbuild').buildSync({
            stdin: { contents: 'window.qa = (' + setup.toString() + ')().catch(e => { console.error(e.stack); throw e })', resolveDir: root },
            bundle: true,
            format: 'iife',
            platform: 'browser',
            write: false
        }).outputFiles[0].text
        const win = new BrowserWindow({
            show: false,
            width: 1440,
            height: 900,
            frame: false,
            useContentSize: true,
            webPreferences: { offscreen: true, backgroundThrottling: false, contextIsolation: true, nodeIntegration: false }
        })
        const web = win.webContents
        web.session.webRequest.onBeforeRequest((d, cb) => cb({ cancel: /^https?:/.test(d.url) }))
        await win.loadFile(fixture)
        await web.insertCSS('*,*::before,*::after{transition:none!important;animation-duration:0s!important}')
        web.on('console-message', (_event, d) => { if (d.level === 'error') console.error(d.message) })
        await web.executeJavaScript(code + ';window.qa')

        if (shots) {
            web.invalidate()
            await new Promise(resolve => setTimeout(resolve, 360))
            const rect = await web.executeJavaScript('document.querySelector(".task-detail-modal").getBoundingClientRect().toJSON()')
            const clip = Object.fromEntries(['x','y','width','height'].map(k => [k,Math.round(rect[k])]))
            fs.writeFileSync(path.join(shots,'task-note.png'), (await web.capturePage(clip)).toPNG())
        }
        await web.executeJavaScript('window.openLinked()')
        console.log('PASS linked note search, save, reopen, exact navigation, unlink and task description')
        app.exit(0)
    }).catch(error => {
        console.error(error)
        app.exit(1)
    })
