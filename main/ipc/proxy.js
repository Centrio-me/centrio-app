const { ipcMain } = require('electron')
const {
    applyGlobalProxy,
    applyMessengerProxy,
    testProxy
} = require('../services/proxy')
const { wrapIpc } = require('../utils/ipc')
const { ownsManagedRoute, runVpnEngineOperation } = require('./vpn')

function registerProxyIpc() {
    ipcMain.handle('apply-global-proxy', async (event, proxySettings) => {
        return runVpnEngineOperation(() => wrapIpc(async () => {
            // The global settings screen already saved this preference; managed disconnect will restore it.
            if (ownsManagedRoute()) return { deferred: true }
            await applyGlobalProxy(proxySettings)
            return null
        }))
    })

    ipcMain.handle('apply-messenger-proxy', async (event, messengerId, proxySettings) => {
        return runVpnEngineOperation(() => wrapIpc(async () => {
            if (ownsManagedRoute(messengerId)) throw new Error('Messenger proxy is managed by Centrio VPN')
            await applyMessengerProxy(messengerId, proxySettings)
            return null
        }))
    })

    ipcMain.handle('test-proxy', async (event, proxySettings) => {
        return wrapIpc(async () => {
            return await testProxy(proxySettings)
        })
    })
}

module.exports = registerProxyIpc
