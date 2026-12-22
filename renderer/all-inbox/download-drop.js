'use strict'

// Keep the drop capability in the host renderer. Neither the file path nor a
// synthetic drop event should reach the messenger behind the conversation.
const conversations = new WeakMap()

function registerInboxDrop(root, capture) {
    conversations.set(root, capture)
}

function captureInboxDrops(doc) {
    const targets = new Map()
    for (const root of doc.querySelectorAll('.aic:not([hidden])')) {
        const target = conversations.get(root)?.()
        if (target?.ready()) targets.set(root, target)
    }
    return targets
}

// A drag belongs to the conversation and login that were active at its start.
// The recipient can change both while hovering and while a thumbnail is built.
function createInboxDrop({ current, highlight, describe, append, notify }) {
    const owner = current()
    const ready = () => owner != null && current() === owner
    return {
        ready,
        highlight,
        async attach(record) {
            if (!ready() || record?.state !== 'completed') return
            const path = record.savePath
            let files
            try {
                if (path) files = await describe([path])
            } catch {
                // A failed IPC request and a file removed from disk both need feedback.
            }
            if (!ready()) return
            const file = files?.find(f => f.path === path)
            if (!file) return notify('Не удалось прикрепить файл. Проверьте, что он доступен и не превышает 2 ГБ.')
            append(file)
        }
    }
}

module.exports = { registerInboxDrop, captureInboxDrops, createInboxDrop }
