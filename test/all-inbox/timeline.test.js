'use strict'
const test = require('node:test')
const assert = require('node:assert/strict')
const { buildTimeline } = require('../../renderer/all-inbox/timeline')

const NOW = Date.UTC(2026, 10, 11, 12, 0, 0)
const msgs = (list) => buildTimeline(list, NOW).filter((r) => r.type === 'msg')

test('a file size shows the file, not Telegram\'s download progress', () => {
    const [row] = msgs([{ id: '1', kind: 'file', name: 'a.png', size: '0 Б / 25 КБ', at: NOW }])
    assert.equal(row.size, '25 КБ')
    const [plain] = msgs([{ id: '2', kind: 'file', name: 'b.pdf', size: '1.2 MB', at: NOW }])
    assert.equal(plain.size, '1.2 MB')
})

test('messages get a day divider and keep their order', () => {
    const rows = buildTimeline([{ id: '1', text: 'а', at: NOW - 1000 }, { id: '2', text: 'б', at: NOW }], NOW)
    assert.equal(rows[0].type, 'day')
    assert.deepEqual(rows.filter((r) => r.type === 'msg').map((r) => r.text), ['а', 'б'])
})

test('a Telegram album keeps the key of each picture, so it opens in full size', () => {
    const album = [{ src: 'data:image/png;base64,AA', picture: 'k1', x: 0, y: 0, w: 0.5, h: 1, ratio: 1 }, { src: 'data:image/png;base64,BB', picture: 'k2', x: 0.5, y: 0, w: 0.5, h: 1, ratio: 1 }]
    const [row] = msgs([{ id: '1', kind: 'photo', album, at: NOW }])
    assert.deepEqual(row.album.map((a) => a.picture), ['k1', 'k2'])
})

test('photos with only a clock time (MAX) a couple of minutes apart still become one album', () => {
    const p = (id, time) => ({ id, kind: 'photo', media: 'data:image/png;base64,' + id, out: true, time })
    const rows = msgs([p('1', '18:41'), p('2', '18:43'), p('3', '18:45'), p('4', '18:55')])
    assert.equal(rows.length, 2)
    assert.equal(rows[0].album.length, 3)
})

test('a shared contact keeps its name, phone and picture', () => {
    const [row] = msgs([{ id: '1', kind: 'contact', name: 'Жахонгир Нематов', phone: '+7 999 123-45-67', media: 'data:image/png;base64,AA', at: NOW }])
    assert.equal(row.kind, 'contact')
    assert.equal(row.name, 'Жахонгир Нематов')
    assert.equal(row.phone, '+7 999 123-45-67')
    assert.equal(row.media, 'data:image/png;base64,AA')
})

test('signature changes when a message changes without changing its length or id', () => {
    const { signature } = require('../../renderer/all-inbox/timeline')
    const base = { type: 'msg', id: '5', out: true, read: false, kind: 'photo', text: 'кот', media: 'data:image/jpeg;base64,PLACEHOLDER', size: '0 Б', duration: '', name: '', album: null, reactions: [] }
    const sig = signature([base])
    assert.notStrictEqual(signature([{ ...base, media: 'data:image/jpeg;base64,THE-REAL-PHOTO' }]), sig, 'the placeholder became the photo')
    assert.notStrictEqual(signature([{ ...base, text: 'кит' }]), sig, 'an edit of the same length')
    assert.notStrictEqual(signature([{ ...base, size: '25 КБ' }]), sig, 'the size came')
    assert.notStrictEqual(signature([{ ...base, duration: '0:29' }]), sig, 'the length came')
    assert.notStrictEqual(signature([{ ...base, album: [{ src: 'data:a' }, { src: 'data:b' }] }]), signature([{ ...base, album: [{ src: 'data:a' }, { src: 'data:c' }] }]), 'a photo of an album loaded')
})

test('a voice message keeps its waveform: given as values, or as Telegram packed bytes', () => {
    const rows = buildTimeline([
        { id: '1', kind: 'voice', wave: [0, 10, 31, 99, 'x'] },
        { id: '2', kind: 'voice', waveBytes: [0xff, 0x03] },
        { id: '3', kind: 'text', text: 'hi', wave: [5] }
    ], Date.now()).filter((r) => r.type === 'msg')
    assert.deepEqual(rows[0].wave, [0, 10, 31, 31])
    assert.deepEqual(rows[1].wave, [31, 31, 0])
    assert.deepEqual(rows[2].wave, [])
})

test('signature changes on a one-letter edit anywhere in a long text', () => {
    const { signature } = require('../../renderer/all-inbox/timeline')
    const long = 'а'.repeat(150) + 'б' + 'а'.repeat(150)
    const row = (text) => ({ type: 'msg', id: '7', kind: 'text', text, reactions: [] })
    for (let at = 0; at < long.length; at += 37) {
        const edited = long.slice(0, at) + 'в' + long.slice(at + 1)
        assert.notStrictEqual(signature([row(edited)]), signature([row(long)]), `edit at ${at}`)
    }
})

test('a poll keeps its question, options, votes and shares; results show once voted or closed', () => {
    const rows = buildTimeline([
        { id: '1', kind: 'poll', text: 'склеенный текст опроса', poll: { question: 'Берём?', type: 'anon', multiple: false, closed: false, voted: true, total: 4,
            options: [{ text: 'Да', votes: 3, chosen: true }, { text: 'Нет', votes: 1 }, { text: '', votes: 9 }] } },
        { id: '2', kind: 'poll', poll: { question: 'Когда?', options: [{ text: 'Сегодня', votes: 0 }, { text: 'Завтра', votes: 0 }] } },
        { id: '3', kind: 'poll', poll: { question: '', options: [] } }
    ], Date.now()).filter((r) => r.type === 'msg')
    const p = rows[0].poll
    assert.equal(rows[0].text, '')
    assert.equal(p.question, 'Берём?')
    assert.equal(p.type, 'anon')
    assert.equal(p.showResults, true)
    assert.deepEqual(p.options.map((o) => [o.text, o.votes, o.pct, o.chosen]), [['Да', 3, 75, true], ['Нет', 1, 25, false]])
    assert.equal(rows[1].poll.showResults, false)
    assert.equal(rows[1].poll.type, 'public')
    assert.equal(rows.length, 2, 'a poll with no question and no options is not drawn')
})

test('poll texts keep every letter and only squeeze spaces', () => {
    const rows = buildTimeline([{ id: '1', kind: 'poll', poll: { question: 'Yes  or   so?', options: [{ text: 'Sure, sis' }] } }], Date.now()).filter((r) => r.type === 'msg')
    assert.equal(rows[0].poll.question, 'Yes or so?')
    assert.equal(rows[0].poll.options[0].text, 'Sure, sis')
})

test('a duration keeps only its time, not the icons around it', () => {
    const rows = buildTimeline([{ id: '1', kind: 'video', duration: ' 0:09 \ue900\n' }], Date.now()).filter((r) => r.type === 'msg')
    assert.equal(rows[0].duration, '0:09')
})

test('a shared post with no words of its own is kept as its card', () => {
    const rows = buildTimeline([{ id: '1', kind: 'text', text: '', webpage: { url: 'https://www.instagram.com/reel/x/', site: 'Instagram', title: 'tipadiler', image: 'https://cdn/x.jpg' } }], Date.now()).filter((r) => r.type === 'msg')
    assert.equal(rows.length, 1)
    assert.equal(rows[0].webpage.title, 'tipadiler')
})

test('a poll option keeps its place in the messenger poll even when an empty one before it is left out', () => {
    const rows = buildTimeline([{ id: '1', kind: 'poll', poll: { question: 'Q', options: [{ text: '' }, { text: 'A' }, { text: 'B' }] } }], Date.now()).filter((r) => r.type === 'msg')
    assert.deepEqual(rows[0].poll.options.map((o) => [o.text, o.index]), [['A', 1], ['B', 2]])
})

test('a reaction given as a picture (MAX) is kept, other pictures are not (3.8.3)', () => {

    const img = 'data:image/png;base64,iVBORw0KGgo='
    const rows = buildTimeline([{ id: 'a', kind: 'text', text: 'hi', time: '10:00', reactions: [{ e: '', img, n: '2', mine: true }, { e: '', img: 'https://evil/x.png', n: '1' }] }], Date.now())
    const m = rows.find((r) => r.type === 'msg')
    assert.deepStrictEqual(m.reactions, [{ e: '', img, n: '2', mine: true }])
})

test('the topic of a group with topics stands as a pill after the day mark', () => {
    const NOW = Date.UTC(2026, 10, 13, 12, 0, 0)
    const rows = buildTimeline([
        { id: '1', kind: 'text', text: 'вчера', at: NOW - 86400000 },
        { id: '2', kind: 'text', text: 'привет', at: NOW - 60000, topic: '📆 Расписание' },
        { id: '3', kind: 'text', text: 'ещё', at: NOW - 30000 }
    ], NOW)
    const shape = rows.map((r) => r.type + (r.topic ? ':topic' : ''))
    assert.deepEqual(shape, ['day', 'msg', 'day', 'note:topic', 'msg', 'msg'])
    assert.equal(rows[3].text, '📆 Расписание')
})

test('a video inside a Telegram album is marked with its length and the number of its own message', () => {
    const album = [
        { src: 'data:image/png;base64,AA', picture: 'k1', x: 0, y: 0, w: 0.5, h: 1, ratio: 1 },
        { src: 'data:image/png;base64,BB', picture: 'k2', x: 0.5, y: 0, w: 0.5, h: 1, ratio: 1, video: true, duration: '0:56', mid: '4295069522' }
    ]
    const [row] = msgs([{ id: '1', kind: 'photo', album, at: NOW }])
    assert.equal(row.album[0].video, false)
    assert.equal(row.album[1].video, true)
    assert.equal(row.album[1].duration, '0:56')
    assert.equal(row.album[1].mid, '4295069522')
    // a number that is not digits only reaches the window as nothing
    const [bad] = msgs([{ id: '2', kind: 'photo', album: [{ ...album[0] }, { ...album[1], mid: '12);alert(1)' }], at: NOW }])
    assert.equal(bad.album[1].mid, '121')
})

test('the timeline keeps quote targets including the second photo of a grouped run', () => {
    const { quoteRow } = require('../../renderer/all-inbox/notice')
    const photos = ['1', '2'].map(id => ({ id, kind: 'photo', out: true, media: 'data:image/png;base64,BB', at: NOW }))
    const rows = msgs([...photos, { id: '3', text: 'hi', reply: 'Фото', replyId: '2', at: NOW + 1000 }])
    assert.equal(rows.length, 2)
    assert.equal(rows[1].replyId, '2')
    assert.equal(quoteRow(rows, rows[1]), rows[0])
})
