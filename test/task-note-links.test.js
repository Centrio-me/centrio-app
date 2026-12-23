'use strict'
const test = require('node:test')
const assert = require('node:assert/strict')
const { createTaskNoteLinks } = require('../renderer/task-note-links')

class Element {
    constructor() { this.children = []; this.value = ''; this.style = {} }
    append(...items) { this.children.push(...items) }
    replaceChildren(...items) { this.children = items }
    addEventListener(name, fn) { this[name] = fn }
    setAttribute() {}
    focus() {}
}
function fixture(t) {
    const previous = global.document
    global.document = { createElement: () => new Element() }
    t.after(() => { global.document = previous })
    const [add, selected, picker, input, results] = Array.from({length:5}, () => new Element())
    const source = { owner:'a', list: async () => [{ id:'id1', title:'Встреча', body:'план проекта' }, { id:'id2', title:'Встреча', body:'отчёт' }] }
    const opened = []
    const links = createTaskNoteLinks({ add, selected, picker, input, results,
        owner: () => source.owner, getApi: () => ({ taskNotes: source.list, openLinkedNote: id => { opened.push(id); return true } }),
        save: () => true, tGet: () => '' })
    return { links, add, selected, input, results, source, opened }
}
test('linking and unlinking keep task details intact, only IDs are persisted, and opening uses the chosen ID', async t => {
    const { links, add, selected, input, results, opened } = fixture(t)
    const task = { notes:'мои детали' }
    links.start(task)
    await add.click()
    input.value = 'отчет'
    input.input()
    assert.equal(results.children.length, 1)
    results.children[0].click()
    links.apply(task)
    assert.deepEqual(task, { notes:'мои детали', linkedNoteIds:['id2'] })
    await links.start(task)
    selected.children[0].children[0].click()
    assert.deepEqual(opened,['id2'])
    selected.children[0].children[1].click()
    links.apply(task)
    assert.deepEqual(task, { notes:'мои детали' })
})

test('a late response never binds titles to the next task, missing notes stay linked until unlinked', async t => {
    const { links, selected, source } = fixture(t)
    let release
    source.list = () => new Promise(resolve => { release = resolve })
    const first = links.start({linkedNoteIds:['id1']})
    const second = {linkedNoteIds:['id2']}
    source.list = async () => []
    await links.start(second)
    release([{id:'id1', title:'private'}])
    await first
    assert.equal(selected.children.length, 1)
    assert.equal(selected.children[0].children[0].disabled, true)
    links.apply(second)
    assert.deepEqual(second, {linkedNoteIds:['id2']})
    source.owner = 'b'
    assert.equal(links.valid(), false)
})
