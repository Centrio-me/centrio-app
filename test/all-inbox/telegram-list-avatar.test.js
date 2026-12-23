'use strict'
const test = require('node:test')
const assert = require('node:assert/strict')
const vm = require('node:vm')
const { adapterFor } = require('../../renderer/all-inbox/adapters')

test('a late Telegram channel avatar can be discovered after the title was cached, without borrowing another service’s photo', async () => {
    let now = 1765180800000
    const peers = []
    const requests = []
    const managers = {
        dialogsStorage: { getFolderDialogs: async folder => folder ? [] : [{ peerId: -17, topMessage:{ date: 1 } }] },
        appUsersManager: {},
        appChatsManager: { getChat: async id => { peers.push(id); return { title: 'Канал', photo: peers.length > 1 ? {photo_id:44} : null } } },
        appAvatarsManager: { loadAvatar: async peer => { requests.push(peer); return null } }
    }
    const window = { rootScope:{ managers, myId: 99 } }
    const ctx = vm.createContext({ window, document: { querySelectorAll: () => [] }, Date:{ now: () => now }, setTimeout, clearTimeout })
    const list = () => vm.runInContext(adapterFor('https://web.telegram.org/k/').LIST, ctx)
    assert.equal((await list())[0].title, 'Канал')
    await list()
    assert.deepEqual(peers, [17])
    now += 90000
    await list()
    await new Promise(resolve => setImmediate(resolve))
    await list()
    assert.deepEqual(peers, [17,17])
    assert.deepEqual(requests, [-17])
})
