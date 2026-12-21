'use strict'
// node --test test/all-inbox
const test = require('node:test')
const assert = require('node:assert/strict')
const { withListMemo, resolveListAvatars } = require('../../renderer/all-inbox/list-memo')

// the page script runs in the tab; here a plain object stands in for its window
function runInTab(script, win) {
    return new Function('window', `return ${script}`)(win)
}

const PIC = 'data:image/jpeg;base64,AAAA'

test('switching between an embedded avatar and a URL never restores the wrong photo', () => {
    const win = {}
    const cache = new Map()
    const script = withListMemo('window.rows', 'switch')
    for (const avatar of [PIC, 'https://i.example/other.jpg', PIC]) {
        win.rows = [{ key: '17', avatar }]
        const result = resolveListAvatars(runInTab(script, win), cache)
        assert.equal(result.chats[0].avatar, avatar)
        assert.equal(result.missing, false)
    }
})

test('both sides retire old avatars without losing a large active list or thrashing on a partial read', () => {
    const win = {}
    const cache = new Map()
    const script = withListMemo('window.rows', 'large')
    function read(rows) {
        win.rows = rows
        const raw = runInTab(script, win)
        const resolved = resolveListAvatars(raw, cache)
        assert.equal(resolved.missing, false)
        assert.deepEqual(resolved.chats, rows)
        return raw
    }
    const list = Array.from({ length: 1200 }, (_, i) => ({ key: String(i), avatar: PIC + i }))
    const next = list.map(c => ({ ...c, key: 'new-' + c.key }))
    read(list)
    read(next)
    read(next.slice(0, 3))
    assert.ok(read(next).every(c => c.avatar === '@' + c.key))
    assert.ok(!cache.has('0'))
    assert.equal(read(list)[0].avatar, PIC + '0')
})

test('equal-size replacement in an async list crosses once without mutating the source chat', async () => {
    const win = { rows: [{ key: '17', avatar: PIC }] }
    const script = withListMemo('Promise.resolve(window.rows)', 'one')
    assert.equal((await runInTab(script, win))[0].avatar, PIC)
    assert.equal((await runInTab(script, win))[0].avatar, '@17')
    assert.equal(win.rows[0].avatar, PIC)
    win.rows[0].avatar = PIC.replace('AAAA', 'BBBB')
    assert.equal((await runInTab(script, win))[0].avatar, win.rows[0].avatar)
})

test('Telegram photos can arrive as a blob, a URL or queued download', async () => {
    const { PHOTO_HELPER } = require('../../renderer/all-inbox/telegram-photo')
    const read = new Function('fetch', PHOTO_HELPER + ';return __ciPhotoBlob')
    const picture = new Blob(['a'])
    const loader = read(async url => ({ blob: () => url === 'blob:demo' ? picture : null }))
    for (const value of [picture, 'blob:demo', {url:'blob:demo'}, {loadPromise:Promise.resolve('blob:demo')}]) {
        assert.equal(await loader({loadAvatar:()=>value},1,{}),picture)
    }
    assert.equal(await loader({loadAvatar:()=>undefined},1,{}),null)
})

test('an avatar crosses from the tab once; after that only its key comes', () => {
    const win = {}
    const script = withListMemo(`[{ key: "1", title: "A", avatar: ${JSON.stringify(PIC)} }]`, 's1')
    assert.equal(runInTab(script, win)[0].avatar, PIC)
    assert.equal(runInTab(script, win)[0].avatar, '@1')
})

test('a changed avatar crosses again', () => {
    const win = {}
    let pic = PIC
    win.pic = () => pic
    const script = withListMemo('[{ key: "1", title: "A", avatar: window.pic() }]', 's1')
    runInTab(script, win)
    pic = 'data:image/jpeg;base64,BBBBBB'
    assert.equal(runInTab(script, win)[0].avatar, pic)
})

test('a new session sends every avatar again', () => {
    const win = {}
    const run = (s) => runInTab(withListMemo(`[{ key: "1", title: "A", avatar: ${JSON.stringify(PIC)} }]`, s), win)
    run('s1')
    assert.equal(run('s2')[0].avatar, PIC)
})

test('keys are filled from what we already have; a key we do not have is reported', () => {
    const cache = new Map()
    const first = resolveListAvatars([{ key: '1', avatar: PIC }, { key: '2', avatar: '' }], cache)
    assert.equal(first.missing, false)
    assert.equal(first.chats[0].avatar, PIC)
    const again = resolveListAvatars([{ key: '1', avatar: '@1' }], cache)
    assert.equal(again.chats[0].avatar, PIC)
    const lost = resolveListAvatars([{ key: '3', avatar: '@3' }], cache)
    assert.equal(lost.missing, true)
    assert.equal(lost.chats[0].avatar, '')
})

test('a row read while its picture was loading keeps the picture it had (MAX, 3.15.3)', () => {
    const cache = new Map()
    resolveListAvatars([{ key: 'Олег', avatar: PIC }, { key: 'Анна', avatar: 'https://i.example/a.jpg' }], cache)
    const later = resolveListAvatars([{ key: 'Олег', avatar: '' }, { key: 'Анна' }, { key: 'Пётр', avatar: '' }], cache)
    assert.equal(later.chats[0].avatar, PIC)
    assert.equal(later.chats[1].avatar, 'https://i.example/a.jpg')
    assert.equal(later.chats[2].avatar, '')
    assert.equal(later.missing, false)
})

test('a chat drawn with its own icon is not given a picture', () => {
    const cache = new Map([['me', PIC]])
    assert.equal(resolveListAvatars([{ key: 'me', avatar: '', icon: 'saved' }], cache).chats[0].avatar, '')
})

test('a list that is not a list passes through untouched', () => {
    assert.deepEqual(resolveListAvatars(null, new Map()), { chats: null, missing: false })
})
