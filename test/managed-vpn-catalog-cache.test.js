// The Centrio VPN server list is kept between openings and restarts, so the panel answers at once.
const test = require('node:test')
const assert = require('node:assert/strict')
const { createManagedCatalogCache } = require('../main/services/managed-vpn-catalog-cache')

const item = link => ({ link, parsed: { name: link } })

function setup({ saved = null, fetchResult = [item('a'), item('b')], clock = { t: 1000 } } = {}) {
    let stored = saved
    const calls = []
    const cache = createManagedCatalogCache({
        fetchServers: url => {
            calls.push(url)
            return typeof fetchResult === 'function' ? fetchResult(url) : fetchResult
        },
        parseLink: link => {
            if (link === 'broken') throw new Error('unreadable')
            return { name: link }
        },
        load: () => stored,
        save: value => { stored = value },
        clear: () => { stored = null },
        now: () => clock.t,
        freshMs: 100,
        maxAgeMs: 1000
    })
    return { cache, calls, stored: () => stored }
}

test('the first read downloads the list and saves it', async () => {
    const { cache, calls, stored } = setup()
    const items = await cache.read('u1')
    assert.deepEqual(items.map(i => i.link), ['a', 'b'])
    assert.deepEqual(calls, ['u1'])
    assert.deepEqual(stored(), { url: 'u1', at: 1000, links: ['a', 'b'] })
})

test('a fresh list is served without downloading again', async () => {
    const { cache, calls } = setup()
    await cache.read('u1')
    await cache.read('u1')
    assert.equal(calls.length, 1)
})

test('a saved list answers at once after a restart and is refreshed in the background when old', async () => {
    const clock = { t: 1500 }
    const { cache, calls } = setup({ saved: { url: 'u1', at: 1000, links: ['x', 'broken', 'y'] }, clock })
    const items = await cache.read('u1')
    assert.deepEqual(items.map(i => i.link), ['x', 'y'])
    assert.deepEqual(calls, ['u1'])
    await new Promise(resolve => setImmediate(resolve))
    assert.deepEqual((await cache.read('u1')).map(i => i.link), ['a', 'b'])
})

test('a list saved for another subscription or too long ago is not used', async () => {
    const other = setup({ saved: { url: 'u2', at: 1000, links: ['x'] } })
    assert.deepEqual((await other.cache.read('u1')).map(i => i.link), ['a', 'b'])
    const old = setup({ saved: { url: 'u1', at: 1000, links: ['x'] }, clock: { t: 5000 } })
    assert.deepEqual((await old.cache.read('u1')).map(i => i.link), ['a', 'b'])
})

test('a failed first download is reported and nothing is saved', async () => {
    const { cache, stored } = setup({ fetchResult: () => Promise.reject(new Error('offline')) })
    await assert.rejects(cache.read('u1'))
    assert.equal(stored(), null)
})

test('one download is shared by reads that arrive together', async () => {
    let finish
    const { cache, calls } = setup({ fetchResult: () => new Promise(resolve => { finish = resolve }) })
    const first = cache.read('u1')
    const second = cache.read('u1')
    await new Promise(resolve => setImmediate(resolve))
    finish([item('a')])
    assert.deepEqual(await first, await second)
    assert.equal(calls.length, 1)
})

test('clearing (another account) drops the copy and ignores a download already running', async () => {
    let finish
    const { cache, stored } = setup({ fetchResult: () => new Promise(resolve => { finish = resolve }) })
    const pending = cache.read('u1')
    await new Promise(resolve => setImmediate(resolve))
    cache.clear()
    finish([item('a')])
    await pending
    assert.equal(stored(), null)
})
