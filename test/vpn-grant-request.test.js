const assert = require('node:assert/strict')
const test = require('node:test')
const { EventEmitter } = require('node:events')
const https = require('node:https')
const api = require('../api')

test('VPN entitlement reads allow a slow provider and retry a broken response once', async t => {
    const calls = []
    t.mock.method(https, 'request', (options, deliver) => {
        const req = new EventEmitter()
        const call = { signal: !!options.signal }
        calls.push(call)
        req.setTimeout = timeout => { call.timeout = timeout }
        req.end = () => {
            const res = Object.assign(new EventEmitter(), { headers: { date: new Date().toUTCString() }, statusCode: 200 })
            deliver(res)
            if (calls.length === 1) {
                res.emit('aborted')
                res.emit('error', new Error('incomplete'))
                return
            }
            res.emit('data', '{}')
            res.emit('end')
        }
        return req
    })
    for (const getAccess of [api.getSignupVpnTrialAccess, api.getUltraVpnAccess]) {
        const response = await getAccess('fixture')
        assert.ok(Number.isFinite(response.serverTime))
    }
    await api.getSignupVpnTrial('fixture')
    assert.deepEqual(calls, [
        { signal: true, timeout: 23000 }, { signal: true, timeout: 23000 },
        { signal: true, timeout: 23000 }, { signal: false, timeout: 15000 }
    ])
})
