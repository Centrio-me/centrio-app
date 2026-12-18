const test = require('node:test')
const assert = require('node:assert/strict')
const net = require('node:net')
const { once } = require('node:events')
const { chooseVpnPort } = require('../main/services/vpn-port')

test('a busy port gets a replacement and the original listener is still reachable', async t => {
    const listener = net.createServer(socket => socket.end('unchanged'))
    listener.listen(0, '127.0.0.1')
    await once(listener, 'listening')
    t.after(() => listener.close())
    const busy = listener.address().port
    const chosen = await chooseVpnPort(busy)
    assert.ok(chosen > 0 && chosen !== busy)
    assert.equal(await chooseVpnPort(chosen), chosen)
    const probe = net.connect(busy, '127.0.0.1')
    t.after(() => probe.destroy())
    assert.equal(String((await once(probe, 'data'))[0]), 'unchanged')
})
