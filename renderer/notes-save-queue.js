'use strict'

// One in-flight write per note. The latest local values stay available for
// refreshing the list until that particular write has been acknowledged.
function createSaveQueue({
    delay,
    send,
    onResult = () => {},
    setTimeout: setT = setTimeout,
    clearTimeout: clearT = clearTimeout
}) {
    const drafts = new Map()
    let lastId = null

    function start(id, draft) {
        const sent = draft.changes
        draft.changes = null
        draft.sending = sent
        draft.failed = false
        draft.requested = false

        function finish(ok, result) {
            // A deleted note or a previous account cannot update the new view.
            if (drafts.get(id) !== draft) return
            draft.sending = null
            if (!ok) {
                draft.changes = { ...sent, ...draft.changes }
                draft.failed = true
            }
            if (!draft.changes) drafts.delete(id)
            const again = draft.requested && draft.changes
            if (again) start(id, draft)
            onResult(id, ok, result)
        }

        let request
        try {
            request = send(id, sent)
        } catch {
            finish(false)
            return
        }
        if (typeof request?.then === 'function') {
            request.then(
                (result) => finish(result?.success === true, result),
                () => finish(false)
            )
        } else {
            // A synchronous sink completes immediately (used by local tests).
            finish(request !== false && request?.success !== false, request)
        }
    }

    function flush(id = lastId, retry = false) {
        const draft = drafts.get(id)
        if (!draft) return false
        clearT(draft.timer)
        draft.timer = null
        if (!draft.changes || (draft.failed && !retry)) return true
        if (draft.sending) draft.requested = true
        else start(id, draft)
        return true
    }

    function add(id, change, note) {
        if (lastId !== id) flush()
        lastId = id
        const draft = drafts.get(id) || {}
        drafts.set(id, draft)
        draft.note = note
        draft.failed = false
        draft.changes = { ...draft.changes, ...change }
        clearT(draft.timer)
        // A fresh edit warrants one new attempt even if its predecessor
        // failed while this debounce timer was pending.
        draft.timer = setT(() => flush(id, true), delay)
    }

    function pending(id) {
        const draft = drafts.get(id)
        return { ...draft?.sending, ...draft?.changes }
    }

    function discard(id) {
        clearT(drafts.get(id)?.timer)
        drafts.delete(id)
    }

    function merge(list, archived) {
        const notes = new Map(list.map((note) => [note.id, note]))
        for (const [id, draft] of drafts) {
            const base = notes.get(id) || draft.note
            if (base) notes.set(id, { ...base, ...pending(id) })
        }
        return [...notes.values()].filter((note) => !!note.archived === archived)
    }

    return {
        add,
        flush,
        pending,
        discard,
        merge,
        clear() {
            for (const id of drafts.keys()) discard(id)
        },
        has: (id) => drafts.has(id),
        failed: (id) => drafts.get(id)?.failed === true
    }
}

module.exports = { createSaveQueue }
