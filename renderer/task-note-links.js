'use strict'

const { noteFilter } = require('./note-search')
const { noteToText } = require('./notes-format')

// The task stores references only. The current account supplies every title and preview.
function createTaskNoteLinks({ add, selected, picker, input, results, owner, getApi, save, tGet }) {
    let current = null
    const say = (key, fallback) => tGet('todos.' + key) || fallback
    const valid = () => !!current && current.owner === owner()
    const active = session => current === session && valid()

    function button(text, action) {
        const element = document.createElement('button')
        element.type = 'button'
        element.textContent = text
        element.addEventListener('click', action)
        return element
    }
    function hidePicker() {
        picker.hidden = true
        input.value = ''
        results.replaceChildren()
        add.setAttribute('aria-expanded', 'false')
    }
    function close() {
        current = null
        selected.replaceChildren()
        hidePicker()
    }
    function render(session) {
        if (!active(session)) return
        selected.replaceChildren()
        for (const id of session.ids) {
            const note = session.notes.get(id)
            const label = note ? note.title || noteToText(note).slice(0, 60) || say('untitledNote', 'Без названия')
                : session.loading ? '…' : say('missingNote', 'Заметка недоступна')
            const row = document.createElement('div')
            const open = button(label, () => {
                if (!active(session) || !note) return
                if (getApi()?.openLinkedNote(id)) save()
                else { session.notes.delete(id); render(session) }
            })
            open.disabled = !note
            open.title = say('openNote', 'Сохранить задачу и открыть заметку')
            const remove = button('×', () => {
                if (!active(session)) return
                session.ids.delete(id)
                render(session)
                if (!picker.hidden) search()
            })
            remove.title = say('unlinkNote', 'Убрать ссылку из задачи')
            remove.setAttribute('aria-label', remove.title + ' · ' + label)
            row.append(open, remove)
            selected.append(row)
        }
    }

    function search() {
        if (!valid()) return close()
        const session = current
        results.replaceChildren()
        if (session.loading) { results.textContent = '…'; return }
        const match = noteFilter(input.value)
        let count = 0
        for (const [id, note] of session.notes) {
            if (session.ids.has(id) || !match(note)) continue
            const label = noteToText(note).replace(/\s+/g, ' ').slice(0, 110)
            results.append(button(label || say('untitledNote', 'Без названия'), () => {
                if (!active(session)) return
                session.ids.add(id)
                render(session)
                hidePicker()
                add.focus()
            }))
            if (++count === 40) break
        }
        if (!count) results.textContent = session.failed ? say('noteError', 'Не удалось загрузить заметки. Повторите попытку.')
            : say('noNotes', 'Подходящих заметок нет')
    }

    async function load(session) {
        if (session.loading) return
        session.loading = true
        render(session)
        if (!picker.hidden) search()
        let notes
        try { notes = await getApi()?.taskNotes() } catch { notes = null }
        if (!active(session)) return
        session.loading = false
        session.failed = !Array.isArray(notes)
        session.notes = new Map((notes || []).map(note => [String(note.id), note]))
        render(session)
        if (!picker.hidden) search()
    }

    add.addEventListener('click', async () => {
        if (!valid()) return close()
        if (!picker.hidden) return hidePicker()
        picker.hidden = false
        add.setAttribute('aria-expanded', 'true')
        input.focus()
        await load(current)
    })
    input.addEventListener('input', search)
    picker.addEventListener('keydown', e => {
        if (e.key === 'Escape') {
            e.preventDefault()
            e.stopPropagation()
            hidePicker()
            add.focus()
        }
    })
    return {
        start(task) {
            close()
            const ids = Array.isArray(task.linkedNoteIds) ? task.linkedNoteIds.map(String) : []
            current = { owner: owner(), ids: new Set(ids), notes: new Map() }
            const available = getApi()?.canLinkNotes?.() !== false
            add.hidden = !available
            if (ids.length && available) return load(current)
        },
        apply(task) {
            if (!valid()) return
            if (current.ids.size) task.linkedNoteIds = [...current.ids]
            else delete task.linkedNoteIds
        },
        valid, close
    }
}

module.exports = { createTaskNoteLinks }
