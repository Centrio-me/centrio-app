'use strict'

const test = require('node:test')
const assert = require('node:assert/strict')
const { bindNotesUi } = require('../renderer/notes-bind')

const pause = () => new Promise(resolve=>setImmediate(resolve))
const note = {id:'n1',title:'original',body:'body',type:'NOTE',updatedAt:'2026-01-03T00:00:00.000Z'}
const ok = patch => ({ success:true, data:{note:{...note,...patch}} })
const list = (...notes) => ({ success:true, data:{notes} })
const failure = { success:false, status:503 }

class Element {
    set textContent(value) { this.innerHTML = value }
    get textContent() { return this.innerHTML }
    constructor() {
        this.classList={contains:()=>true,toggle(){},add(){},remove(){}}
        this.style={}
        this.handlers={}
        this.dataset={}
        this.parentNode=this
        this.childNodes=[]
        this.children=[]
    }
    querySelector(){return null}
    querySelectorAll(){return []}
    append(){} appendChild(){} before(){} after(){} insertBefore(){} replaceChildren(){} setAttribute(){} focus(){} removeAttribute(){} getAttribute(){return null}
    addEventListener(name,fn){this.handlers[name]=fn}
}

function fixture(t) {
    const all={}
    const get=id=>all[id]??=new Element()
    const original={document:global.document,window:global.window,requestAnimationFrame:global.requestAnimationFrame}
    global.document=Object.assign(new Element(),{getElementById:get,createElement:()=>new Element(),body:new Element()})
    global.window=Object.assign(new Element(),{showConfirmModal:async()=>true})
    global.requestAnimationFrame=fn=>fn()
    t.after(()=>Object.assign(global,original))
    const source={ owner:'a', list:()=>list(note), update:()=>failure, writes:[] }
    const api=bindNotesUi({
        store:{get:(k,d)=>k==='cloud.user'?{id:source.owner}:d},
        tGet:k=>k,
        onAccountChange:()=>{source.changes=(source.changes||0)+1},
        authorizedInvoke:async (method,id,patch)=>{
            if(method==='api-notes-list')return source.list()
            if(method==='api-notes-update'){
                source.writes.push([source.owner,id,patch])
                return source.update(id,patch)
            }
            if(method==='api-notes-delete')return {success:true}
            throw Error(method)
        }
    })
    const click=(button,id)=>get(button).handlers.click({target:{closest:()=>({dataset:{id}})},stopPropagation(){}})
    const edit=(element,value)=>{
        get(element).value=value
        get(element).handlers.input()
    }
    const open=(id='n1')=>click('notesList',id)
    const save=()=>click('notesSaveBtn')
    return {get,source,api,edit,open,save,click}
}

test('503 after Work → Chats keeps the draft on reload and Save retries its exact fields',async t=>{
    const {get,source,api,edit,open,save}=fixture(t)
    await api.reload()
    open()
    edit('notesEditTitle','my draft')
    edit('notesEditBody','my words')
    api.finishSplitEdit()
    await pause()
    get('notesPanel').classList.contains=()=>false
    global.document.body.classList.contains=()=>false
    api.invalidate()
    source.list=()=>failure
    await api.reload()
    assert.equal(api.getNotes()[0].body,'my words')
    source.list=()=>list(note)
    await api.reload()
    assert.equal(api.getNotes()[0].title,'my draft')
    assert.match(get('notesList').innerHTML,/notes.unsavedIndicator/)
    open()
    assert.equal(get('notesEditBody').value,'my words')
    assert.equal(get('notesSaveIndicator').textContent,'notes.unsavedIndicator')
    assert.equal(get('notesSaveBtn').textContent,'notes.retrySave')
    source.update=(_,patch)=>ok(patch)
    save()
    await pause()
    assert.deepEqual(source.writes,Array(2).fill(['a','n1',{title:'my draft',body:'my words'}]))
    assert.equal(get('notesSaveIndicator').textContent,'notes.savedIndicator')
})

test('in-flight refresh and late acknowledgements cannot erase a second edit or report a false save',async t=>{
    const {get,source,api,edit,open,save}=fixture(t)
    const first=Promise.withResolvers()
    const second=Promise.withResolvers()
    const stale=Promise.withResolvers()
    source.update=()=>first.promise
    await api.reload()
    open()
    edit('notesEditTitle','one')
    save()
    edit('notesEditTitle','two')
    edit('notesEditBody','new')
    save()
    assert.equal(source.writes.length,1)
    api.finishSplitEdit()
    await api.reload()
    open()
    assert.equal(get('notesEditTitle').value,'two')
    assert.equal(get('notesSaveIndicator').textContent,'notes.savingIndicator')
    source.update=()=>second.promise
    first.resolve(ok({title:'one'}))
    await pause()
    assert.equal(source.writes.length,2)
    assert.equal(get('notesSaveIndicator').textContent,'notes.savingIndicator')
    assert.equal(api.getNotes()[0].body,'new')
    source.list=()=>stale.promise
    const refresh=api.reload()
    second.resolve(ok({title:'two',body:'new'}))
    await pause()
    stale.resolve(list(note))
    await refresh
    assert.equal(api.getNotes()[0].title,'two')
    assert.equal(api.getNotes()[0].body,'new')
})

test('offline drafts of different notes survive an empty remote list and can be retried independently',async t=>{
    const {get,source,api,edit,open,save}=fixture(t)
    source.list=()=>list(note,{...note,id:'n2'})
    source.update=()=>Promise.reject(Error('offline'))
    await api.reload()
    open()
    edit('notesEditTitle','A')
    open('n2')
    edit('notesEditTitle','B')
    api.finishSplitEdit()
    await pause()
    source.list=()=>list()
    await api.reload()
    assert.deepEqual(api.getNotes().map(n=>n.title),['A','B'])
    open('n2')
    save()
    await pause()
    assert.deepEqual(source.writes.at(-1),['a','n2',{title:'B'}])
    assert.equal(get('notesSaveIndicator').textContent,'notes.unsavedIndicator')
})

test('switching to Archive offline replaces the old list with the failed draft and keeps Retry working', async t => {
    const { api, source, open, edit, get, click, save } = fixture(t)
    source.list = () => list(note, { ...note, id: 'n2' })
    await api.reload()
    open()
    edit('notesEditBody', 'my archived draft')
    source.list = () => failure
    click('notesArchiveBtn')
    await pause()
    assert.deepEqual(api.getNotes().map(n => n.id), ['n2'])
    click('notesArchiveToggleBtn')
    assert.deepEqual(api.getNotes().map(n => n.id), ['n1'])
    await pause()
    assert.deepEqual(api.getNotes().map(n => n.id), ['n1'])
    assert.match(get('notesList').innerHTML, /notes.unsavedIndicator/)
    open()
    assert.equal(get('notesEditBody').value, 'my archived draft')
    assert.equal(get('notesSaveBtn').textContent, 'notes.retrySave')
    source.update = (_, patch) => ok(patch)
    save()
    await pause()
    assert.deepEqual(source.writes.at(-1), ['a', 'n1', { body: 'my archived draft', archived: true }])
    assert.equal(get('notesSaveIndicator').textContent, 'notes.savedIndicator')
})

test('switching back offline shows only drafts belonging to the current section', async t => {
    const { api, source, open, edit, get, click } = fixture(t)
    source.list = () => list(note, { ...note, id: 'n2' })
    await api.reload()
    source.list = () => failure
    open('n2')
    edit('notesEditBody', 'active draft')
    open()
    edit('notesEditBody', 'archived draft')
    click('notesArchiveBtn')
    await pause()
    for (const body of ['archived draft', 'active draft', 'archived draft']) {
        click('notesArchiveToggleBtn')
        await pause()
        assert.deepEqual(api.getNotes().map(n => n.body), [body])
        assert.match(get('notesList').innerHTML, /notes.unsavedIndicator/)
    }
})

test('deleting a draft retires its outstanding save and an older list cannot resurrect it',async t=>{
    const {api,source,open,edit,save,click}=fixture(t)
    const response=Promise.withResolvers()
    const stale=Promise.withResolvers()
    source.update=()=>response.promise
    await api.reload()
    open()
    edit('notesEditTitle','deleted')
    save()
    source.list=()=>stale.promise
    const loading=api.reload()
    await click('notesDeleteBtn')
    await pause()
    response.resolve(failure)
    stale.resolve(list(note))
    await loading
    await pause()
    assert.deepEqual(api.getNotes(),[])
    source.list=()=>list()
    await api.reload()
    assert.deepEqual(api.getNotes(),[])
})

test('an account change clears drafts and drops outstanding list and save results from the previous account',async t=>{
    const {source,api,open,edit,save,get}=fixture(t)
    const oldList=Promise.withResolvers()
    const oldPatch=Promise.withResolvers()
    source.update=()=>oldPatch.promise
    await api.reload()
    open()
    edit('notesEditTitle','private')
    save()
    edit('notesEditBody','private again')
    source.list=()=>oldList.promise
    const stale=api.reload()
    source.owner='b'
    source.list=()=>list({...note,title:'another owner'})
    await api.reload()
    oldList.resolve(list(note))
    oldPatch.resolve(ok({title:'private'}))
    await stale
    await pause()
    open()
    save()
    await pause()
    assert.equal(get('notesEditTitle').value,'another owner')
    assert.equal(get('notesEditBody').value,'body')
    assert.deepEqual(source.writes,[['a','n1',{title:'private'}]])
})

test('switch before debounce never sends the old user’s note to the new account',async t=>{
    const {api,source,open,edit,get}=fixture(t)
    await api.reload()
    open()
    edit('notesEditTitle','private')
    source.owner='b'
    api.finishSplitEdit()
    assert.equal(get('notesEditTitle').value,'')
    await api.reload()
    assert.equal(api.getNotes()[0].title,'original')
    assert.deepEqual(source.writes,[])
})

test('a failed first request merges its patch with newer edits, keeping the newest values',async t=>{
    const {api,source,open,edit,save}=fixture(t)
    const first=Promise.withResolvers()
    source.update=()=>first.promise
    await api.reload()
    open()
    edit('notesEditTitle','old')
    edit('notesEditBody','text')
    save()
    edit('notesEditTitle','latest')
    api.finishSplitEdit()
    source.update=(_,patch)=>ok(patch)
    first.resolve(failure)
    await pause()
    assert.equal(source.writes.length,2)
    assert.deepEqual(source.writes[1],['a','n1',{title:'latest',body:'text'}])
    assert.equal(api.getNotes()[0].title,'latest')
})

test('a response for another note is not a receipt for the active draft',async t=>{
    const {api,source,open,edit,save,get}=fixture(t)
    source.update=()=>ok({id:'n2'})
    await api.reload()
    open()
    edit('notesEditTitle','still here')
    save()
    await pause()
    assert.equal(get('notesSaveIndicator').textContent,'notes.unsavedIndicator')
    await api.reload()
    assert.equal(api.getNotes()[0].title,'still here')
})

test('notes search covers other folders, formatting and checklist rows, and Back keeps the query', async t => {
    const { get, source, api, edit, open, click } = fixture(t)
    source.list = () => list(note, { ...note, id:'n2', title:'Бюджет', folderId:'f2', body:'**Годовой** отчёт' },
        { ...note, id:'n3', title:'Задачи', type:'CHECKLIST', items:[{text:'купить ёлку'}] })
    await api.reload()
    api.setFolderFilter('f1')
    edit('notesSearchInput','отчет бюджет')
    assert.match(get('notesList').innerHTML, /data-id="n2"/)
    assert.doesNotMatch(get('notesList').innerHTML, /data-id="n1"/)
    open('n2')
    click('notesBackBtn')
    assert.equal(get('notesSearchInput').value,'отчет бюджет')
    edit('notesSearchInput','елку')
    assert.match(get('notesList').innerHTML, /data-id="n3"/)
    edit('notesSearchInput','')
    assert.doesNotMatch(get('notesList').innerHTML, /data-id="n3"/)
    source.owner='other'
    api.invalidate()
    assert.equal(get('notesSearchInput').value,'')
})

test('task links select the latest local draft by ID, never by title or from a prior account', async t => {
    const { get, source, api, edit, open } = fixture(t)
    source.list = () => list(note, { ...note, id:'n2' })
    await api.reload()
    open('n1')
    edit('notesEditBody','несохранённая правка')
    const choices = await api.taskNotes()
    assert.equal(choices[0].body,'несохранённая правка')
    assert.equal(api.openLinkedNote('n2'), true)
    assert.equal(get('notesEditBody').value,'body')
    assert.equal(api.openLinkedNote('n1'), true)
    assert.equal(get('notesEditBody').value,'несохранённая правка')
    assert.equal(api.openLinkedNote('deleted'), false)
    source.owner='other'
    assert.equal(api.openLinkedNote('n1'), false)
})

test('task picker drops an answer that arrived after logout', async t => {
    const { source, api } = fixture(t)
    let release
    source.list = () => new Promise(resolve => { release = resolve })
    const pending = api.taskNotes()
    source.owner='b'
    release(list(note))
    assert.deepEqual(await pending, [])
    assert.deepEqual(api.getNotes(), [])
})

test('task picker waits for a pending panel refresh and reuses its result', async t => {
    const { source, api } = fixture(t)
    let release, requests = 0
    source.list = () => new Promise(resolve => { requests++; release = resolve })
    const initial = api.reload()
    const choices = api.taskNotes()
    await pause()
    assert.equal(requests, 1)
    release(list(note))
    await initial
    assert.equal((await choices)[0]?.id, note.id)
})

test('account changes notify other note consumers once and discard stale references', async t => {
    const { source, api } = fixture(t)
    await api.reload()
    source.owner = 'b'
    api.invalidate()
    assert.deepEqual(api.getNotes(), [])
    assert.equal(source.changes, 1)
})
