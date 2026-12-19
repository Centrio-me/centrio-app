// The Centrio VPN panel: the header says what is happening, rows stay put while latency is measured,
// a kept list shows without «Загружаем серверы…», and errors read as plain words.
const test = require('node:test')
const assert = require('node:assert/strict')
const { bindManagedVpn } = require('../renderer/managed-vpn')

function fakeElement(tag) {
    const listeners = {}
    const classes = new Set()
    const attributes = {}
    const element = {
        tagName: tag, children: [], hidden: false, disabled: false, checked: false, textContent: '', title: '', style: {},
        classList: {
            add: (...names) => names.forEach(name => classes.add(name)),
            remove: (...names) => names.forEach(name => classes.delete(name)),
            toggle: (name, on) => { if (on ?? !classes.has(name)) classes.add(name); else classes.delete(name) },
            contains: name => classes.has(name)
        },
        setAttribute: (name, value) => { attributes[name] = String(value) },
        getAttribute: name => attributes[name] ?? null,
        addEventListener: (type, fn) => { (listeners[type] ??= []).push(fn) },
        append: (...nodes) => { element.children.push(...nodes) },
        replaceChildren: (...nodes) => { element.children = nodes },
        focus: () => {},
        click: () => (listeners.click ?? []).map(fn => fn({})),
        fire: type => (listeners[type] ?? []).map(fn => fn({}))
    }
    return element
}

function setup({ answers, isManualActive, onSourceChange, schedule = () => null, cancel = () => {} }) {
    const ids = ['vpnManagedControls', 'vpnManagedPicker', 'vpnManagedServers', 'vpnManagedAction', 'vpnManagedResult',
        'vpnPanelStatus', 'vpnPanelStatusText', 'vpnReloadServers', 'vpnReloadLabel']
    const nodes = Object.fromEntries(ids.map(id => [id, fakeElement('div')]))
    const document = { getElementById: id => nodes[id] ?? null, createElement: fakeElement, activeElement: null }
    const calls = []
    const pending = []
    const invoke = (channel, ...args) => {
        calls.push(channel)
        const answer = answers[channel]
        if (answer === 'hold') return new Promise(resolve => pending.push(resolve))
        return Promise.resolve(typeof answer === 'function' ? answer(...args) : answer)
    }
    const panel = bindManagedVpn({
        document, authorizedInvoke: invoke, invokeIpc: invoke, isManualActive, onSourceChange,
        tGet: key => key, onLayout: () => {}, onPingBusy: () => {}, autoStart: false,
        getAccountId: () => 'user-1', getLanguage: () => 'en',
        scheduleCatalog: () => null, cancelCatalog: () => {}, schedule, cancel
    })
    const header = () => ({ state: nodes.vpnPanelStatus.getAttribute('data-state'), text: nodes.vpnPanelStatusText.textContent })
    const order = () => nodes.vpnManagedServers.children.map(child => child.children[0].value)
    return { panel, nodes, calls, pending, header, order }
}

const servers = [
    { id: 'nl', name: '🇳🇱 Netherlands', pingMs: 80 },
    { id: 'de', name: '🇩🇪 Germany', pingMs: 40 }
]
const tick = () => new Promise(resolve => setImmediate(resolve))

test('the header reads «Подключение…», then «Проверяем Telegram…», then «Подключён · country»', async () => {
    const t = setup({ answers: {
        'vpn-managed-servers': { success: true, data: { servers, activeServerId: null } },
        'vpn-managed-connect': 'hold'
    } })
    await t.panel.setEntitlement(true)
    assert.deepEqual(t.header(), { state: 'off', text: 'network.vpnStatusOff' })

    t.nodes.vpnManagedAction.click()
    await tick()
    assert.deepEqual(t.header(), { state: 'connecting', text: 'network.vpnConnecting' })
    t.panel.stageChanged({ stage: 'checking' })
    assert.deepEqual(t.header(), { state: 'checking', text: 'network.vpnChecking' })

    t.pending[0]({ success: true, data: { servers, activeServerId: 'nl' } })
    await tick()
    assert.equal(t.header().state, 'on')
    assert.match(t.header().text, /^network\.vpnStatusOn · .*Netherlands/)
    assert.equal(t.order()[0], 'nl', 'the connected server is listed first')
})

test('while switching, the server being connected is the one marked', async () => {
    const t = setup({ answers: {
        'vpn-managed-servers': { success: true, data: { servers, activeServerId: 'nl' } },
        'vpn-managed-connect': 'hold'
    } })
    await t.panel.setEntitlement(true)
    const row = id => t.nodes.vpnManagedServers.children.find(child => child.children[0].value === id)
    const radio = row('de').children[0]
    radio.checked = true
    radio.fire('change')
    await tick()
    assert.equal(row('de').classList.contains('selected'), true)
    assert.equal(row('nl').classList.contains('selected'), false)
    assert.equal(t.header().text, 'network.vpnConnecting')
})

test('a server picked by hand that cannot open the messengers stays yellow and says so', async () => {
    const t = setup({ answers: {
        'vpn-managed-servers': { success: true, data: { servers, activeServerId: 'de', activeLimited: true } }
    } })
    await t.panel.setEntitlement(true)
    assert.equal(t.header().state, 'limited')
    assert.equal(t.nodes.vpnManagedResult.textContent, 'network.managedVpnLimited')
})

test('latency chips distinguish fresh, stale and missing samples and reset while measuring', async () => {
    const data = { activeServerId: null, servers: [
        { id: 'a', name: 'A', pingMs: 99 }, { id: 'b', name: 'B', pingMs: 100 },
        { id: 'c', name: 'C', pingMs: 250 }, { id: 'd', name: 'D', pingMs: 6, pingStale: true },
        { id: 'e', name: 'E', pingMs: null }
    ] }
    const t = setup({ answers: { 'vpn-managed-servers': { success: true, data }, 'vpn-managed-ping': 'hold' } })
    await t.panel.setEntitlement(true)
    const levels = () => t.nodes.vpnManagedServers.children.map(row => row.children[2].getAttribute('data-quality'))
    assert.deepEqual(levels(), ['good', 'ok', 'bad', 'stale', 'missing'])
    const measuring = t.panel.refreshLatency()
    await tick()
    assert.ok(levels().every(level => level === 'pending'))
    t.pending[0]({ success: true, data })
    await measuring
    assert.deepEqual(levels(), ['good', 'ok', 'bad', 'stale', 'missing'])
})

test('rows keep their place while latency arrives and are sorted when the measurement ends', async () => {
    const t = setup({ answers: {
        'vpn-managed-servers': { success: true, data: { servers: [{ id: 'a', name: 'A' }, { id: 'b', name: 'B' }], activeServerId: null } },
        'vpn-managed-ping': 'hold'
    } })
    await t.panel.setEntitlement(true)
    const measuring = t.panel.refreshLatency()
    await tick()
    t.panel.pingProgress({ requestId: 1, samples: [{ id: 'b', pingMs: 10 }] })
    t.panel.pingProgress({ requestId: 1, samples: [{ id: 'a', pingMs: 300 }] })
    assert.deepEqual(t.order(), ['a', 'b'], 'no jumping during the measurement')
    t.pending[0]({ success: true, data: { servers: [{ id: 'a', name: 'A', pingMs: 300 }, { id: 'b', name: 'B', pingMs: 10 }], activeServerId: null } })
    await measuring
    assert.deepEqual(t.order(), ['b', 'a'])
})

test('a list already on screen is not replaced by «Загружаем серверы…» while it refreshes', async () => {
    let answer = { success: true, data: { servers, activeServerId: null } }
    const t = setup({ answers: { 'vpn-managed-servers': () => answer } })
    await t.panel.setEntitlement(true)
    answer = new Promise(() => {})
    void t.panel.refresh()
    assert.notEqual(t.nodes.vpnManagedResult.textContent, 'network.vpnManagedLoading')
    assert.equal(t.nodes.vpnManagedServers.children.length, 2)
})

test('no answer from the Centrio server reads «Нет связи с сервером Centrio»', async () => {
    const t = setup({ answers: { 'vpn-managed-servers': { success: false, errorCode: 'VPN_MANAGED_OFFLINE' } } })
    await t.panel.setEntitlement(true)
    assert.equal(t.nodes.vpnManagedResult.textContent, 'network.managedVpnOffline')
})

test('TEAM Ultra reloads a previously empty list once while a personal VPN stays connected', async () => {
    let finish
    const sources = []
    const t = setup({ isManualActive: () => true, onSourceChange: value => sources.push(value), answers: {
        'vpn-managed-servers': (source, force) => {
            if (source !== 'paid' || !force) return { success: true, data: { servers: [] } }
            return new Promise(resolve => { finish = resolve })
        }
    } })
    t.nodes.vpnPanelStatusText.textContent = 'Connected · Personal'
    await t.panel.setProfile({ id: 'user-1', proUltra: { team: true, expiresAt: new Date(Date.now() + 60000).toISOString() } })
    assert.deepEqual(sources, [true])
    assert.deepEqual(t.order(), [])
    const button = t.nodes.vpnReloadServers
    const [loading] = button.click()
    button.click()
    assert.equal(button.disabled, true)
    assert.equal(button.getAttribute('aria-busy'), 'true')
    finish({ success: true, data: { servers } })
    await loading
    assert.equal(button.disabled, false)
    assert.equal(t.nodes.vpnReloadLabel.textContent, 'network.vpnReloaded')
    assert.deepEqual(t.order(), ['de', 'nl'])
    assert.equal(t.header().text, 'Connected · Personal')
    assert.deepEqual(t.calls, ['vpn-managed-servers', 'vpn-managed-servers'])
    assert.equal(t.nodes.vpnManagedPicker.disabled, true)
    await t.panel.setProfile({ id: 'user-1', proUltra: null })
    assert.deepEqual(sources, [true, false])
    assert.deepEqual(t.order(), [])
})

test('a late manual reload cannot repopulate a panel after Ultra expires', async () => {
    const t = setup({ answers: { 'vpn-managed-servers': 'hold' } })
    const first = t.panel.setEntitlement(true)
    t.pending.shift()({ success: true, data: { servers } })
    await first
    const [reload] = t.nodes.vpnReloadServers.click()
    await t.panel.setEntitlement(false)
    t.pending.shift()({ success: true, data: { servers } })
    await reload
    assert.deepEqual(t.order(), [])
    assert.equal(t.nodes.vpnManagedControls.hidden, true)
    assert.equal(t.nodes.vpnReloadServers.getAttribute('aria-busy'), 'false')
})

test('route recovery is scoped, cancelable, limited, and cleared on entitlement loss', async () => {
    const timers = new Set()
    const snapshot = activeServerId => ({ success: true, data: { servers, activeServerId } })
    const t = setup({ schedule: f => { timers.add(f); return f }, cancel: f => timers.delete(f), answers: {
        'vpn-managed-servers': snapshot('nl'),
        'vpn-managed-autostart': snapshot('de'),
        'vpn-managed-disconnect': snapshot(null)
    } })
    await t.panel.setEntitlement(true)
    const drop = (owner = 'user-1') => t.panel.routeChanged({ active: false, recover: { owner, source: 'trial' } })
    drop('other')
    assert.equal(timers.size, 0)
    drop()
    assert.equal(t.nodes.vpnManagedAction.textContent, 'network.vpnCancelRecovery')
    await Promise.all(t.nodes.vpnManagedAction.click())
    assert.equal(timers.size, 0)
    drop()
    await t.panel.setEntitlement(false)
    assert.equal(timers.size, 0)
    await t.panel.setEntitlement(true)
    for (let i = 0; i < 3; i++) {
        drop()
        const [attempt] = timers
        timers.delete(attempt)
        await attempt()
        assert.equal(t.header().state, 'on')
    }
    drop()
    assert.equal(timers.size, 0)
    assert.equal(t.nodes.vpnManagedResult.textContent, 'network.vpnRecoveryStopped')
    assert.equal(t.calls.filter(channel => channel === 'vpn-managed-autostart').length, 3)
})
