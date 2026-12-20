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

test('only transient automatic retries can recheck saved routes for the same subscription', async () => {
    let code = 'VPN_SUBSCRIPTION_HTTP_502'
    let time = 92000
    const cache = createManagedCatalogCache({
        load: () => ({ url: 'sub', at: 1000, links: ['old'] }),
        parseLink: name => ({ name }), now: () => time, maxAgeMs: 120000,
        fetchServers: async () => { throw Object.assign(new Error('unavailable'), { code }) }
    })
    assert.equal((await cache.read('sub', false, true))[0].link, 'old')
    await assert.rejects(cache.read('sub', true, true))
    for (code of ['VPN_SUBSCRIPTION_HTTP_403', 'VPN_SUBSCRIPTION_UNSUPPORTED']) {
        await assert.rejects(cache.read('sub', false, true))
    }
    code = 'VPN_SUBSCRIPTION_HTTP_502'
    await assert.rejects(cache.read('other', false, true))
    time = 121000
    await assert.rejects(cache.read('sub', false, true))
})

test('a later 502 never restores a list rejected by the provider', async () => {
    let response = [item('old')]
    const { cache, stored } = setup({ fetchResult: () => response })
    await cache.read('sub')
    for (const status of [403, 502]) {
        response = Promise.reject(Object.assign(new Error('unavailable'), { code: 'VPN_SUBSCRIPTION_HTTP_' + status }))
        await assert.rejects(cache.read('sub', status === 403, true))
        assert.equal(stored(), null)
    }
})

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

test('switching grants while an old download is running cannot overwrite the new subscription', async () => {
    let finish
    const { cache, stored } = setup({ fetchResult: url => url === 'old'
        ? new Promise(resolve => { finish = resolve }) : [item('new')] })
    const delayed = cache.read('old', true)
    await cache.read('new', true)
    finish([item('obsolete')])
    await delayed
    assert.equal(stored().url, 'new')
    assert.deepEqual(stored().links, ['new'])
})

test('in-memory entries have the same maximum age as entries saved on disk', async () => {
    const clock = { t: 1000 }
    let name = 'before'
    const { cache } = setup({ clock, fetchResult: () => [item(name)] })
    await cache.read('sub')
    clock.t += 2000
    name = 'after'
    assert.equal((await cache.read('sub'))[0].link, 'after')
})

test('a manual refresh bypasses the fresh cache, waits for the download and keeps the last good list on failure', async () => {
    let response = [item('old')]
    const { cache, calls, stored } = setup({ fetchResult: () => response })
    await cache.read('u1')
    let finish
    response = new Promise(resolve => { finish = resolve })
    const reload = cache.read('u1', true)
    const concurrent = cache.read('u1', true)
    finish([item('new')])
    assert.equal((await reload)[0].link, 'new')
    assert.deepEqual(await concurrent, await reload)
    assert.equal(calls.length, 2)
    response = []
    assert.deepEqual(await cache.read('u1', true), [])
    response = Promise.reject(new Error('offline'))
    await assert.rejects(cache.read('u1', true), /offline/)
    assert.equal((await cache.read('u1'))[0].link, 'new')
    assert.deepEqual(stored().links, ['new'])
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
