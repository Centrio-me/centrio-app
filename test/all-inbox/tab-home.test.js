'use strict'
// node --test test/all-inbox
const test = require('node:test')
const assert = require('node:assert/strict')
const { createTabHomes, backScript, CURRENT } = require('../../renderer/all-inbox/tab-home')
const { adapterFor } = require('../../renderer/all-inbox/adapters')

const max = adapterFor('https://web.max.ru/')
const wa = adapterFor('https://web.whatsapp.com/')
const tg = adapterFor('https://web.telegram.org/k/')

// a tab that answers CURRENT with the chat it shows and records what it was told to open
function fakeTabs(open) {
    const shows = { ...open }
    const ran = []
    return {
        shows,
        ran,
        run: async (id, code) => {
            if (Object.values(CURRENT).includes(code)) return shows[id] || ''
            ran.push({ id, code })
            return true
        },
    }
}

test('the chat the person had open in MAX is put back when our window closes (Oleg, 2026-12-07)', async () => {
    const tabs = fakeTabs({ m1: '/-111' })
    const homes = createTabHomes(tabs)
    await homes.remember('m1', max)
    tabs.shows.m1 = '/-222' // ours opened another chat there
    await homes.remember('m1', max) // and a third: the first one is still the tab's own
    tabs.shows.m1 = '/-333'
    assert.equal(await homes.restore('m1'), true)
    assert.deepEqual(tabs.ran, [{ id: 'm1', code: max.navigate('/-111') }])
    assert.equal(homes.has('m1'), false)
})

test('«Открыть в мессенджере» keeps our chat in the tab', async () => {
    const tabs = fakeTabs({ w1: 'a@c.us' })
    const homes = createTabHomes(tabs)
    await homes.remember('w1', wa)
    tabs.shows.w1 = 'b@c.us'
    homes.letGo('w1')
    assert.equal(await homes.restore('w1'), false)
    assert.deepEqual(tabs.ran, [])
})

test('nothing is done when the tab already shows its own chat', async () => {
    const tabs = fakeTabs({ t1: '777' })
    const homes = createTabHomes(tabs)
    await homes.remember('t1', tg)
    assert.equal(await homes.restore('t1'), false)
    assert.deepEqual(tabs.ran, [])
})

test('Telegram and WhatsApp are brought back by the chat id, MAX with no chat open back to its list', () => {
    assert.equal(backScript(tg, '777'), tg.open('777'))
    assert.equal(backScript(wa, 'a@c.us'), wa.open('a@c.us'))
    assert.equal(backScript(tg, ''), null)
    assert.equal(backScript(wa, ''), null)
    assert.match(backScript(max, ''), /a\.href = '\/'/)
})

test('a tab that did not answer is left as it is', async () => {
    const homes = createTabHomes({ run: () => Promise.reject(new Error('gone')) })
    await homes.remember('m1', max)
    assert.equal(await homes.restore('m1'), false)
})

test('a timed-out MAX lookup is not permission to navigate back to the list', async () => {
    for (const answers of [[null, '/-2'], ['/-1', null]]) {
        const tabs = fakeTabs({})
        const homes = createTabHomes({ run: (id, code) => code === CURRENT.max ? answers.shift() : tabs.run(id, code) })
        await homes.remember('m1', max)
        assert.equal(await homes.restore('m1'), false)
        assert.deepEqual(tabs.ran, [])
    }
})

test('a delayed restore cannot undo a new selection or reopening the tab', async () => {
    for (const action of ['remember', 'letGo']) {
        const tabs = fakeTabs({ m1: '/-1' })
        const homes = createTabHomes(tabs)
        await homes.remember('m1', max)
        tabs.shows.m1 = '/-2'
        const restoring = homes.restore('m1')
        await Promise.resolve()
        await homes[action]('m1', max)
        assert.equal(await restoring, false)
        assert.deepEqual(tabs.ran, [])
        if (action === 'remember') {
            tabs.shows.m1 = '/-3'
            assert.equal(await homes.restore('m1'), true)
            assert.deepEqual(tabs.ran, [{ id: 'm1', code: max.navigate('/-1') }])
        }
    }
})

test('a messenger with no way to tell its chat is not noted', async () => {
    const homes = createTabHomes(fakeTabs({}))
    await homes.remember('v1', adapterFor('https://vk.com/im'))
    assert.equal(homes.has('v1'), false)
})
