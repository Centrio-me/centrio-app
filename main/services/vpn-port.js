'use strict'

const net = require('node:net')

// Probe the bind, never look up or stop another application's listener.
function reserve(port) {
    return new Promise((resolve, reject) => {
        const socket = net.createServer()
        socket.once('error', reject)
        socket.listen({ host: '127.0.0.1', port, exclusive: true }, () => {
            const assigned = socket.address().port
            socket.close(error => error ? reject(error) : resolve(assigned))
        })
    })
}

async function chooseVpnPort(preferred = 0) {
    try { return await reserve(preferred) }
    catch (error) {
        if (preferred && ['EADDRINUSE', 'EACCES'].includes(error.code)) return reserve(0)
        throw error
    }
}

module.exports = { chooseVpnPort }
