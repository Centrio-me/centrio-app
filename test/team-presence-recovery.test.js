const test = require('node:test')
const assert = require('node:assert/strict')
const { createPresenceSender } = require('../renderer/team-presence')

test('a wake-up and a network reconnect share one presence update, including a delayed timer', async () => {
    let time = 0
    const calls = []
    const send = createPresenceSender(async (...keys) => { calls.push(keys); return true }, () => time)
    await send('team', 'member')
    time += 1800000
    await Promise.all([send('team', 'member'), send('team', 'member'), send('team', 'member')])
    time += 8000
    await send('team', 'member')
    assert.equal(calls.length, 2)
    time += 22000
    await send('team', 'member')
    await send('team', 'other')
    await send(null, 'other')
    assert.equal(calls.length, 4)
})

test('an offline attempt can retry without waiting for a full interval', async () => {
    let time = 0
    let calls = 0
    const send = createPresenceSender(async () => { if (++calls === 1) throw Error('offline'); return true }, () => time)
    await send('team', 'member')
    time += 9000
    await send('team', 'member')
    time += 10000
    await send('team', 'member')
    assert.equal(calls, 2)
})
