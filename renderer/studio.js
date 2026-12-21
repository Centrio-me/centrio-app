'use strict'
const Layout = require('./studio-layout')
const { toolId, toolKey, keys } = require('./split-members')
const { icon, label } = require('./split-tools')
const { tGet } = require('./i18n')

const paths = {
    sound: '<path d="M4 10v4m4-8v12m4-15v18m4-14v10m4-7v4" stroke-width="2"/>',
    back: '<path d="M19 12H5m7-7-7 7 7 7"/>',
    forward: '<path d="M5 12h14m-7-7 7 7-7 7"/>',
    reload: '<path d="M20 5v6h-6m6 0a8 8 0 1 0-1.6 6"/>',
    pageMore: '<path d="M5 12h.01M12 12h.01M19 12h.01" stroke-width="3.3"/>',
    single: '<rect x="2" y="4" width="20" height="16" rx="2"/>',
    duo: '<rect x="2" y="4" width="11" height="16" rx="2"/><rect x="16" y="4" width="6" height="16" rx="2"/>',
    stack: '<rect x="2" y="4" width="11" height="16" rx="2"/><rect x="16" y="4" width="6" height="6.5" rx="1.5"/><rect x="16" y="13.5" width="6" height="6.5" rx="1.5"/>',
    trio: '<rect x="2" y="4" width="5" height="16" rx="1.6"/><rect x="9.5" y="4" width="5" height="16" rx="1.6"/><rect x="17" y="4" width="5" height="16" rx="1.6"/>',
    quad: '<rect x="2" y="4" width="8.5" height="6.5" rx="1.5"/><rect x="13.5" y="4" width="8.5" height="6.5" rx="1.5"/><rect x="2" y="13.5" width="8.5" height="6.5" rx="1.5"/><rect x="13.5" y="13.5" width="8.5" height="6.5" rx="1.5"/>',
    split: '<rect x="3" y="3" width="18" height="18" rx="2"/><path d="M3 9h18M10 9v12"/>',
    add: '<path d="M5 12h14M12 5v14"/>',
    less: '<path d="M5 9h14M5 15h14"/>',
    swap: '<path d="M8 20V4m-4 4 4-4 4 4m4-4v16m4-4-4 4-4-4"/>',
    expand: '<path d="M14 4h6v6m-6 0 6-6M4 14v6h6m-6 0 6-6M4 10V4h6M4 4l6 6m4 10h6v-6m0 6-6-6"/>',
    shrink: '<path d="M10 4v6H4m0-6 6 6M4 14h6v6m0-6-6 6M20 4l-6 6m0-6v6h6m-6 10v-6h6m0 6-6-6"/>',
    save: '<path d="M5 21V5q0-2 2-2h10q2 0 2 2v16l-7-5-7 5ZM9 9h6m-3-3v6"/>',
    dots: '<path stroke-width="3.4" d="M5 12h.1m6.9 0h.1m6.9 0h.1"/>',
    tick: '<path d="m4 12 5 5L20 6"/>',
    sidebar: '<rect x="3" y="4" width="18" height="16" rx="3"/><path d="M9 4v16"/>',
    detach: '<path d="M13 4h7v7m0-7L10 14M9 5H5a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-4"/>',
    restore: '<path d="M20 4 10 14m0-7v7h7M9 5H5a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-4"/>'
}
const svg = (key) =>
    paths[key]
        ? `<svg width="18" height="18" aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.55" stroke-linecap="round" stroke-linejoin="round">${paths[key]}</svg>`
        : icon(key)
const by = (id) => document.getElementById(id)
function el(tag, name, text) {
    const e = document.createElement(tag)
    e.className = name
    if (text) e.textContent = text
    return e
}
function button(i, title, action, onlyIcon = false) {
    const b = el('button', 'st-button')
    b.type = 'button'
    if (i) b.innerHTML = svg(i)
    b.title = title
    b.setAttribute('aria-label', title)
    if (!onlyIcon) b.append(el('span', '', title))
    b.onclick = action
    return b
}
function bindStudio({
    state,
    splitApi: s,
    store,
    switchTab,
    contentArea,
    hasEffectivePro,
    requirePro,
    onExtensionToggle,
    getCurrentLanguage,
    detachedApi,
    applySettings,
    isChatWidgetMessenger,
    mediaPlayerUiApi
}) {
    const tr = (ru, en) => (getCurrentLanguage() === 'ru' ? ru : en)
    const root = document.documentElement
    const tools = s.tools
    const enabled = () => root.dataset.studio === '4'
    const splitTitle = tr('Сплит', 'Split')
    const names = {
        single: tr('Окно', 'Single'),
        duo: '1 + 1',
        stack: '1 + 2',
        trio: tr('Три', 'Three'),
        quad: '2 × 2'
    }
    const labelOf = (id) =>
        !id
            ? tr('Выбрать панель', 'Choose pane')
            : toolKey(id)
              ? toolKey(id) === 'inbox'
                  ? tr('Все чаты', 'All chats')
                  : label(toolKey(id))
              : state.activeMessengers.find((m) => m.id === id)?.name || tr('Мессенджер', 'Messenger')
    const nav = el('nav', 'st-nav')
    nav.id = 'studioNav'
    const top = el('div', 'st-top')
    const choice = by('studioChoice')
    const pop = el('div', 'st-popup')
    const shelf = el('div', 'st-shelf')
    const drop = el('div', 'st-drop')
    const popupHost = document.body
    pop.id = 'studioPopup'
    pop.hidden = drop.hidden = true
    popupHost.append(pop)
    contentArea.append(drop)
    document.querySelector('.titlebar-drag').before(nav)
    document.querySelector('.titlebar-right').prepend(top)
    document.querySelector('#activityBar .activity-bottom').before(shelf)
    let zoom = null,
        dragId = null,
        anchor = null,
        work = null,
        dashboard = null
    const current = () =>
        state.splitMode ? Layout.members(state) : [tools.inboxOpen() ? toolId('inbox') : state.activeTabId]
    const mode = () =>
        !state.splitMode
            ? 'single'
            : state.studioMode || { '2col': 'duo', '2x2': 'quad', '3col': 'trio' }[state.splitLayout] || 'custom'
    const snapshot = () => ({
        mode: mode(),
        slots: current(),
        tree: state.splitLayout === 'custom' ? structuredClone(state.splitTree) : null,
        rowPct: state.gridRowPct,
        sidePct: state.gridSidePct
    })
    function close() {
        if (anchor?.matches('.st-page-more,#titlebarActiveTab')) anchor.setAttribute('aria-expanded', 'false')
        pop.classList.remove('st-page-menu')
        pop.hidden = true
        pop.replaceChildren()
        anchor = null
    }
    function popup(target, title, fill, point) {
        close()
        s.hideLayoutPicker()
        s.hideZonePicker()
        anchor = target
        const titlebar = el('div', 'st-heading', title)
        titlebar.append(button('close', tr('Закрыть', 'Close'), close, true))
        pop.replaceChildren(titlebar)
        fill()
        pop.hidden = false
        const r = target.getBoundingClientRect()
        const x = point ? point.clientX : r.right - pop.offsetWidth + 10
        const y = point ? point.currentTarget.getBoundingClientRect().bottom + 4 : r.bottom + 6
        pop.style.left = Math.max(10, Math.min(innerWidth - pop.offsetWidth - 10, x)) + 'px'
        pop.style.top = Math.max(8, Math.min(innerHeight - pop.offsetHeight - 8, y)) + 'px'
    }
    function toggle(target, render) {
        if (target === anchor) close()
        else render()
    }
    function guard(fn) {
        close()
        if (!state.activeTabId) return by('addMessengerBtn').click()
        if (!hasEffectivePro()) return requirePro('extensions')
        if (!store.get('extensionsState', {})?.split) {
            popup(split, splitTitle, () => {
                pop.append(
                    el(
                        'p',
                        'st-hint',
                        tr(
                            'Открывайте чаты и инструменты рядом. Отключить сплит можно в разделе «Расширения».',
                            'Open chats and tools side by side. Manage split view in Extensions.'
                        )
                    ),
                    button('duo', tr('Включить сплит', 'Enable split'), () => {
                        if (!hasEffectivePro()) return close()
                        store.set('extensionsState', { ...store.get('extensionsState', {}), split: true })
                        onExtensionToggle('split', true)
                        close()
                        fn()
                    })
                )
            })
            return
        }
        fn()
    }
    function showSingle(id) {
        close()
        unzoom()
        if (state.splitMode) s.exitSplitMode()
        if (id === toolId('inbox') && tools.enabled('inbox')) window.__centrioAllInbox.setOpen(true)
        else {
            if (tools.inboxOpen()) window.__centrioAllInbox.setOpen(false)
            if (toolKey(id)) by(toolKey(id) + 'Btn')?.click()
            else if (id && tools.canUse(id)) switchTab(id)
        }
        sync()
    }
    function open(plan) {
        if (!hasEffectivePro() || !store.get('extensionsState', {})?.split) {
            close()
            return false
        }
        if (plan.mode === 'single') return showSingle(plan.slots[0])
        unzoom()
        close()
        if (!s.enterWorkspace(plan)) {
            popup(split, splitTitle, () =>
                pop.append(
                    el(
                        'p',
                        'st-hint',
                        tr(
                            'Эта панель больше недоступна. Выберите другую раскладку.',
                            'This pane is unavailable. Choose a different layout.'
                        )
                    )
                )
            )
            return false
        }
        sync()
        return true
    }
    function fillSlots(mode, initial) {
        const slots = initial.slice(0, Layout.count[mode])
        const choices = [...['notes', 'todos', 'passwords', 'inbox'].map(toolId), state.activeTabId]
        while (slots.length < Layout.count[mode])
            slots.push(choices.find((id) => !slots.includes(id) && tools.canUse(id)) || null)
        return slots
    }
    function resize(mode) {
        if (mode === 'single') return showSingle(current().find(Boolean))
        const base = current()
        if (open({ mode, slots: fillSlots(mode, base) })) panels()
    }
    function replace(index, id) {
        const plan = snapshot()
        if (plan.mode === 'custom' && !plan.tree) return s.showLayoutPicker()
        plan.slots = Layout.assign(plan.slots, index, id)
        open(plan)
    }
    function remove(index) {
        const slots = current()
        slots.splice(index, 1)
        if (slots.length <= 1 || !slots.some(Boolean)) return showSingle(slots.find(Boolean))
        const next = Layout.bySize[slots.length]
        if (next) open({ mode: next, slots })
        else s.showLayoutPicker()
    }
    function pick(target, index) {
        popup(target, tr('Выбрать панель', 'Choose pane'), () => {
            for (const id of [...keys.map(toolId), ...state.activeMessengers.map((m) => m.id)].filter(tools.canUse)) {
                const b = button(toolKey(id) || 'single', labelOf(id), () => replace(index, id))
                b.dataset.member = id
                if (current().includes(id))
                    b.insertAdjacentHTML('beforeend', svg(current()[index] === id ? 'tick' : 'swap'))
                pop.append(b)
            }
        })
    }
    function presets(save = false) {
        popup(save ? split : more, tr('Мои раскладки', 'My layouts'), () => {
            const form = el('form', 'st-line')
            const input = el('input', 'st-name')
            input.placeholder = tr('Название раскладки', 'Layout name')
            input.maxLength = 48
            const submit = button('save', tr('Сохранить', 'Save'))
            submit.type = 'submit'
            form.append(input, submit)
            form.onsubmit = (e) => {
                e.preventDefault()
                if (input.value.trim() && s.saveCurrentAsPreset(input.value.trim())) presets()
                else input.focus()
            }
            pop.append(form)
            for (const p of s.getPresets()) {
                const row = el('div', 'st-line')
                row.append(
                    button('split', p.name, () => {
                        close()
                        unzoom()
                        s.applyPreset(p.id)
                    }),
                    button(
                        'save',
                        tr('Закрепить или открепить', 'Toggle pin'),
                        () => {
                            s.togglePinPreset(p.id)
                            presets()
                        },
                        true
                    )
                )
                pop.append(row)
            }
            pop.append(
                button('dots', tr('Управление раскладками', 'Manage layouts'), () => {
                    close()
                    s.showLayoutPicker()
                })
            )
            if (save) queueMicrotask(() => input.focus())
        })
    }
    function panels() {
        popup(split, splitTitle, () => {
            const tiles = el('div', 'st-tiles')
            for (const [key, name] of Object.entries(names)) {
                const tile = button(key, name, () => resize(key))
                tile.dataset.stMode = key
                tile.setAttribute('aria-pressed', String(mode() === key))
                tiles.append(tile)
            }
            pop.append(tiles)
            if (mode() === 'custom' && state.splitLayout !== 'custom') {
                pop.append(
                    button('split', tr('Изменить текущую схему', 'Edit current layout'), () => {
                        close()
                        s.showLayoutPicker()
                    })
                )
                return
            }
            pop.append(el('div', 'st-caption', tr('Панели', 'Panes')))
            const slots = current()
            slots.forEach((id, index) => {
                const row = el('div', 'st-line')
                row.append(
                    el('small', '', String(index + 1)),
                    button(toolKey(id) || 'single', labelOf(id), () => pick(split, index))
                )
                if (slots.length > 1)
                    row.append(
                        button(
                            'swap',
                            tr('Поменять местами', 'Swap'),
                            () => {
                                const next = (index + 1) % slots.length
                                if (id) replace(next, id)
                                else replace(index, slots[next])
                                panels()
                            },
                            true
                        ),
                        button('close', tr('Убрать панель', 'Remove pane'), () => remove(index), true)
                    )
                pop.append(row)
            })
            pop.append(
                el(
                    'p',
                    'st-hint',
                    tr(
                        'Перетащите панель за верхнюю полоску. Двойной щелчок по разделителю вернёт исходные пропорции.',
                        'Drag a pane by its header. Double-click a divider to reset its position.'
                    )
                )
            )
            const actions = el('div', 'st-actions')
            actions.append(
                button('less', tr('Сбросить размеры', 'Reset sizes'), () =>
                    open({ mode: mode(), slots, tree: mode() === 'custom' ? state.splitTree : null })
                ),
                button('save', tr('Сохранить как…', 'Save as…'), () => presets(true))
            )
            pop.append(actions)
            pop.append(
                button('dots', tr('Другие схемы и раскладки', 'More layouts'), () => {
                    close()
                    s.showLayoutPicker()
                })
            )
        })
    }
    const chats = button('single', tr('Чаты', 'Chats'), () => {
        if (!state.activeTabId) return by('addMessengerBtn').click()
        const inbox = tools.enabled('inbox') && !tools.inboxOpen()
        showSingle(inbox ? toolId('inbox') : state.activeTabId)
    })
    const office = button('duo', tr('Работа', 'Work'), () =>
        guard(() => {
            if (state.splitMode && mode() !== 'quad') return zoom ? unzoom() : panels()
            if (work?.slots.every((id) => !id || tools.canUse(id))) return open(work)
            open({
                mode: 'duo',
                slots: fillSlots('duo', [tools.enabled('inbox') ? toolId('inbox') : state.activeTabId])
            })
        })
    )
    const overview = button('quad', tr('Обзор', 'Overview'), () =>
        guard(() => {
            if (mode() === 'quad') return zoom ? unzoom() : panels()
            if (dashboard?.slots.every((id) => !id || tools.canUse(id))) return open(dashboard)
            const slots = current()
            if (!state.splitMode && tools.enabled('inbox')) slots[0] = toolId('inbox')
            open({ mode: 'quad', slots: fillSlots('quad', slots) })
        })
    )
    const more = button(
        'add',
        tr('Мои раскладки', 'My layouts'),
        () => toggle(more, () => guard(() => presets())),
        true
    )
    const split = button('split', splitTitle, () => toggle(split, () => guard(panels)))
    const detachTitle = tr('Вынести в отдельное окно', 'Open in separate window')
    const returnTitle = tr('Вернуть в Centrio', 'Bring back to Centrio')
    function updateDetach(b, id) {
        const messenger = state.activeMessengers.find((m) => m.id === id)
        b.hidden = !detachedApi || !messenger || !!isChatWidgetMessenger?.(messenger)
        if (b.hidden) return
        const back = detachedApi.isDetached(id)
        const title = back ? returnTitle : detachTitle
        if (b.title !== title) {
            b.innerHTML = svg(back ? 'restore' : 'detach')
            b.title = title
            b.setAttribute('aria-label', title)
        }
    }
    async function moveWindow(id, b) {
        if (!detachedApi || b.disabled || !tools.canUse(id)) return
        b.disabled = true
        try {
            if (zoom) unzoom()
            const ok = await (detachedApi.isDetached(id) ? detachedApi.bringBack(id) : detachedApi.detach(id))
            if (ok === false) throw Error('Window unavailable')
        } catch {
            popup(b, tr('Окно мессенджера', 'Messenger window'), () =>
                pop.append(
                    el(
                        'p',
                        'st-hint',
                        tr(
                            'Не удалось переместить мессенджер. Попробуйте ещё раз.',
                            'Could not move the messenger. Try again.'
                        )
                    )
                )
            )
        } finally {
            b.disabled = false
            if (b === windowButton) updateWindowButton()
            else updateDetach(b, id)
        }
    }
    const windowButton = button('detach', detachTitle, () => moveWindow(state.activeTabId, windowButton), true)
    windowButton.id = 'studioWindow'
    function updateWindowButton() {
        updateDetach(windowButton, state.activeTabId)
        if (state.splitMode || tools.inboxOpen()) windowButton.hidden = true
        updateTitleMenu()
    }
    new MutationObserver(updateWindowButton).observe(by('tabsContent'), { childList: true })
    new MutationObserver(updateWindowButton).observe(by('allInboxBtn'), {
        attributes: true,
        attributeFilter: ['class']
    })
    // The active class is applied after the switch notification in the same turn.
    document.addEventListener('centrio-tab-switched', () => queueMicrotask(updateWindowButton))
    split.id = 'studioSplit'
    split.insertAdjacentHTML('beforeend', svg('replace'))
    nav.append(chats, office, overview, more)
    const notice = by('appNotifBtn')
    const badge = by('appNotifBadge')
    const alerts = button('', tr('Уведомления', 'Notifications'), () => notice.click(), true)
    alerts.id = 'studioAlerts'
    alerts.setAttribute('aria-controls', 'appNotifPanel')
    const counter = el('span', 'st-counter')
    counter.setAttribute('aria-hidden', 'true')
    alerts.append(notice.querySelector('svg').cloneNode(true), counter)
    function syncAlerts() {
        const n = badge.hidden || badge.style.display === 'none' ? '' : badge.textContent.trim()
        counter.textContent = n
        alerts.setAttribute('aria-expanded', String(notice.classList.contains('active')))
        alerts.setAttribute('aria-label', n ? alerts.title + ' · ' + n : alerts.title)
    }
    const alertWatcher = new MutationObserver(syncAlerts)
    alertWatcher.observe(badge, { attributes: true, childList: true, characterData: true, subtree: true })
    alertWatcher.observe(notice, { attributes: true, attributeFilter: ['class'] })
    syncAlerts()
    const statusActions = [
        [by('statusMemory'), tr('Диспетчер вкладок', 'Tab manager')],
        [by('statusUnread'), alerts.title]
    ]
    for (const [node, title] of statusActions) {
        node.setAttribute('aria-label', title)
        node.addEventListener('keydown', (e) => {
            if (enabled() && (e.key === 'Enter' || e.key === ' ')) {
                e.preventDefault()
                node.click()
            }
        })
    }
    by('statusUnread').addEventListener('click', () => {
        if (enabled()) notice.click()
    })
    const closeAlerts = button('close', tr('Закрыть уведомления', 'Close notifications'), () => notice.click(), true)
    closeAlerts.classList.add('st-alert-close')
    by('appNotifPanel').querySelector('.app-notif-header-actions').append(closeAlerts)
    const player = button('sound', tr('Медиаплеер', 'Media player'), null, true)
    player.id = 'studioPlayer'
    player.hidden = true
    top.append(windowButton, player, split, alerts)
    mediaPlayerUiApi?.bindStudioShortcut(player)
    const setTitlebar = require('./studio-titlebar').bindStudioTitlebar({ enabled, tr })
    const proxies = []
    for (const k of ['notes', 'todos', 'passwords']) {
        const original = by(k + 'Btn')
        const id = toolId(k)
        const proxy = button(
            k,
            labelOf(id),
            () => {
                if (!state.splitMode || tools.has(k) || !tools.enabled(k) || !state.studioMode) {
                    if (zoom && zoom !== id) unzoom()
                    original.click()
                    return
                }
                guard(() => {
                    const p = snapshot()
                    const empty = p.slots.indexOf(null)
                    if (empty >= 0) return replace(empty, id)
                    if (p.slots.length < 4)
                        return open({ mode: p.slots.length === 2 ? 'stack' : 'quad', slots: [...p.slots, id] })
                    popup(proxy, tr('Какую панель заменить?', 'Replace which pane?'), () => {
                        p.slots.forEach((v, i) =>
                            pop.append(button(toolKey(v) || 'single', labelOf(v), () => replace(i, id)))
                        )
                    })
                })
            },
            true
        )
        proxy.draggable = true
        proxy.dataset.stMember = id
        shelf.append(proxy)
        proxies.push({ key: k, original, proxy })
    }
    // These two tools can become shortcuts but aren't split members.
    for (const key of ['quickReplies', 'assistant']) {
        const original = by(key + 'Btn')
        const proxy = button('', original.title || tGet('rightbar.' + key), () => original.click(), true)
        proxy.append(original.querySelector('svg').cloneNode(true))
        shelf.append(proxy)
        proxies.push({ key, original, proxy })
    }
    const extras = button('dots', tr('Все инструменты', 'All tools'), null, true)
    shelf.append(extras)
    const hideTools = require('./studio-frame').bindStudioFrame({ root, button, enabled, tr, extras })
    function syncProxies() {
        for (const { original, proxy } of proxies) {
            proxy.hidden =
                original.hidden || original.classList.contains('rb-user-hidden') || original.style.display === 'none'
            proxy.disabled = original.disabled
            proxy.classList.toggle('active', original.classList.contains('active'))
        }
    }
    syncProxies()
    require('./studio-rail').bindStudioRail({ root, enabled, extras, proxies })
    new MutationObserver(syncProxies).observe(by('rightActivityBar'), {
        subtree: true,
        attributes: true,
        attributeFilter: ['class', 'style', 'hidden', 'disabled']
    })
    const barFor = (id) =>
        [...contentArea.querySelectorAll('.st-webbar,.split-tool-bar')].find((x) => x.dataset.stMember === id)
    const viewFor = (id) =>
        toolKey(id) ? contentArea.querySelector('.split-tool[data-tool="' + toolKey(id) + '"]') : by('webview-' + id)
    let motionTimer
    function animateBounds() {
        if (!enabled() || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return
        clearTimeout(motionTimer)
        root.classList.add('st-motion')
        motionTimer = setTimeout(() => root.classList.remove('st-motion'), 210)
    }
    function unzoom() {
        if (zoom) animateBounds()
        zoom = null
        root.classList.remove('st-zoom')
        contentArea.querySelectorAll('.st-max').forEach((x) => x.classList.remove('st-max'))
        syncZoom()
    }
    function syncZoom() {
        for (const b of contentArea.querySelectorAll('.st-expand')) {
            const full = !!zoom && b.parentElement.dataset.stMember === zoom
            if (b.dataset.expanded === String(full)) continue
            b.dataset.expanded = String(full)
            b.innerHTML = svg(full ? 'shrink' : 'expand')
            b.title = full ? tr('Вернуть раскладку', 'Restore layout') : tr('Развернуть панель', 'Expand pane')
            b.setAttribute('aria-label', b.title)
        }
    }
    function maximize(id) {
        if (zoom === id) return unzoom()
        const view = viewFor(id)
        if (!view) return
        unzoom()
        animateBounds()
        zoom = id
        view.classList.add('st-max')
        barFor(id)?.classList.add('st-max')
        root.classList.add('st-zoom')
        if (toolKey(id)) tools.focusTool(toolKey(id))
        else view.focus()
        syncZoom()
    }
    function rects() {
        if (!state.splitMode) return [{ left: 0, top: 0, width: 100, height: 100 }]
        const visual = []
        const list = s.rectangles()
        const sorted = Layout.validOrder(state.splitOrder, list.length)
        list.forEach((r, i) => {
            visual[sorted ? state.splitOrder[i] : i] = r
        })
        return visual
    }
    function position(node, r) {
        for (const prop of ['left', 'width', 'top', 'height']) node.style[prop] = r[prop] + '%'
    }
    // Each header owns its guest. The selected tab can be a different pane.
    const pageActions = ['back', 'forward', 'reload']
    function pageHistory(view) {
        try {
            return { back: view.canGoBack(), forward: view.canGoForward(), reload: true }
        } catch {
            // Electron exposes navigation only after the guest is attached.
            return { back: false, forward: false, reload: false }
        }
    }
    function syncPageActions(bar, view) {
        const available = pageHistory(view)
        const update = (b) => {
            b.disabled = !available[b.dataset.pageAction]
        }
        bar.querySelectorAll('[data-page-action]').forEach(update)
        if (bar.contains(anchor)) pop.querySelectorAll('[data-page-action]').forEach(update)
    }
    function pageButton(id, action, compact) {
        const b = button(
            action,
            tGet('pagemenu.' + action),
            () => {
                close()
                if (!enabled() || (state.splitMode ? !current().includes(id) : titlePageId() !== id)) return
                const view = viewFor(id)
                if (!view?.matches('webview') || !pageHistory(view)[action]) return
                if (action === 'back') view.goBack()
                else if (action === 'forward') view.goForward()
                else view.reload()
            },
            compact
        )
        b.dataset.pageAction = action
        return b
    }
    function showPageMenu(target, id, point) {
        const view = viewFor(id)
        if (!view?.matches('webview')) return
        popup(
            target,
            labelOf(id),
            () => {
                pop.classList.add('st-page-menu')
                const available = pageHistory(view)
                for (const action of pageActions) {
                    const item = pageButton(id, action, false)
                    item.disabled = !available[action]
                    pop.append(item)
                }
            },
            point
        )
        if (target.matches('.st-page-more,#titlebarActiveTab')) target.setAttribute('aria-expanded', 'true')
        pop.querySelector('button[data-page-action]:enabled')?.focus({ preventScroll: true })
    }

    // When the tab strip is hidden, the title beside the logo is the tab's
    // only visible name. Its menu belongs to the page that opened it.
    const activeTitle = by('titlebarActiveTab')
    function titlePageId() {
        const id = state.activeTabId
        return enabled() &&
            !state.splitMode &&
            id &&
            !document.body.classList.contains('all-inbox-chat-open') &&
            viewFor(id)?.matches('webview.active')
            ? id
            : null
    }
    function updateTitleMenu() {
        if (!activeTitle) return
        if (titlePageId()) {
            activeTitle.setAttribute('role', 'button')
            activeTitle.setAttribute('aria-controls', pop.id)
            activeTitle.setAttribute('aria-expanded', String(anchor === activeTitle))
            activeTitle.tabIndex = 0
        } else {
            if (anchor === activeTitle) close()
            for (const attr of ['role', 'aria-controls', 'aria-expanded', 'tabindex']) activeTitle.removeAttribute(attr)
        }
    }
    function titleMenu(event) {
        const id = titlePageId()
        if (!id) return
        event.preventDefault()
        event.stopPropagation()
        toggle(activeTitle, () => showPageMenu(activeTitle, id))
    }
    activeTitle?.addEventListener('click', titleMenu)
    activeTitle?.addEventListener('contextmenu', titleMenu)
    new MutationObserver(updateTitleMenu).observe(document.body, { attributes: true, attributeFilter: ['class'] })
    activeTitle?.addEventListener('keydown', (event) => {
        if (event.key === 'Enter' || event.key === ' ') titleMenu(event)
    })
    function setupPageNavigation(bar, view) {
        const id = view.id.slice(8)
        const nav = el('div', 'st-page-nav')
        const more = button(
            'pageMore',
            tGet('foldersView.more'),
            () => toggle(more, () => showPageMenu(more, id)),
            true
        )
        more.classList.add('st-page-more')
        more.setAttribute('aria-controls', pop.id)
        more.setAttribute('aria-expanded', 'false')
        nav.append(...pageActions.map((action) => pageButton(id, action, true)))
        if (bar.classList.contains('st-page-only')) {
            const title = bar.firstElementChild
            title.onclick = () => toggle(title, () => showPageMenu(title, id))
        }
        bar.firstElementChild.after(nav, more)
        bar.oncontextmenu = (e) => {
            e.preventDefault()
            e.stopPropagation()
            const target = e.target.closest('button') || bar.firstElementChild
            showPageMenu(target, id, e.clientX || e.clientY ? e : null)
        }
        syncPageActions(bar, view)
    }
    // Capture on the shared parent so resizing, zooming and rebuilding headers
    // never attach more listeners to a long-lived messenger.
    for (const name of [
        'dom-ready',
        'did-navigate',
        'did-navigate-in-page',
        'did-stop-loading',
        'render-process-gone'
    ]) {
        contentArea.addEventListener(
            name,
            ({ target }) => {
                if (activeTitle && anchor === activeTitle && target === viewFor(state.activeTabId))
                    syncPageActions(activeTitle, target)
                if (!target.matches?.('webview.st-web')) return
                const bar = barFor(target.id.slice(8))
                if (bar) syncPageActions(bar, target)
            },
            true
        )
    }
    function wireBar(bar, id, index) {
        bar.dataset.stMember = id
        bar.draggable = true
        if (!bar.querySelector('.st-expand')) {
            const expand = button('expand', '', () => maximize(id), true)
            expand.classList.add('st-expand')
            bar.insertBefore(expand, bar.querySelector('.st-detach,.split-tool-close'))
            bar.ondblclick = (e) => {
                if (!e.target.closest('button')) maximize(id)
            }
        }
        const change = bar.querySelector('.split-tool-change')
        if (change) {
            change.disabled = false
            if (id === toolId('inbox')) change.querySelector('span').textContent = labelOf(id)
        }
        bar.dataset.index = String(index)
    }
    function clearBars() {
        unzoom()
        for (const n of contentArea.querySelectorAll('.st-webbar,.st-expand')) n.remove()
        for (const n of contentArea.querySelectorAll('.st-web')) {
            n.classList.remove('st-web')
            n.style.removeProperty('--st-height')
        }
        for (const bar of contentArea.querySelectorAll('.split-tool-bar')) {
            bar.draggable = false
            bar.ondblclick = null
            if (bar.dataset.stMember === toolId('inbox'))
                bar.querySelector('.split-tool-change span').textContent = label('inbox')
            delete bar.dataset.stMember
        }
        if (state.splitMode) tools.sync(s.rectangles())
    }
    function sync() {
        if (!enabled()) return
        const plan = snapshot()
        updateWindowButton()
        const editable = !!(state.splitMode && (state.studioMode || plan.mode === 'quad'))
        if (zoom && (!editable || !plan.slots.includes(zoom) || !viewFor(zoom)?.classList.contains('st-max'))) unzoom()
        if (state.studioMode && ['duo', 'trio', 'stack'].includes(plan.mode)) work = plan
        if (state.studioMode === 'quad') dashboard = plan
        chats.setAttribute('aria-pressed', String(!state.splitMode))
        overview.setAttribute('aria-pressed', String(plan.mode === 'quad'))
        office.setAttribute('aria-pressed', String(state.splitMode && plan.mode !== 'quad'))
        syncProxies()
        const rect = rects()
        // Old saved layouts keep their original pane order, locks and picker.
        // They only need the page commands, without the Studio layout editor.
        const showHeader = (id) =>
            state.splitMode && plan.slots.includes(id) && (editable || viewFor(id)?.matches('webview'))
        for (const b of contentArea.querySelectorAll('.st-webbar')) {
            if (!showHeader(b.dataset.stMember) || b.classList.contains('st-page-only') === editable) {
                if (b.contains(anchor)) close()
                b.remove()
            }
        }
        for (const v of contentArea.querySelectorAll('.st-web')) {
            if (!showHeader(v.id.slice(8))) {
                v.classList.remove('st-web')
                v.style.removeProperty('--st-height')
            }
        }
        if (!editable && contentArea.querySelector('.st-expand')) clearBars()
        if (!state.splitMode) return
        plan.slots.forEach((id, index) => {
            const r = rect[index]
            const view = id && viewFor(id)
            if (!view || !r) return
            let bar = barFor(id)
            if (!editable) {
                if (!view.matches('webview')) return
                if (!bar) {
                    bar = el('div', 'st-webbar split-tool-bar st-page-only')
                    bar.dataset.stMember = id
                    bar.append(button('single', labelOf(id)))
                    contentArea.append(bar)
                    setupPageNavigation(bar, view)
                }
                view.classList.add('st-web')
                view.style.setProperty('--st-height', r.height + '%')
                position(bar, r)
                return
            }
            if (toolKey(id)) bar = view.querySelector('.split-tool-bar')
            else {
                if (!bar) {
                    bar = el('div', 'st-webbar split-tool-bar')
                    const change = button('single', labelOf(id), () => pick(bar, Number(bar.dataset.index)))
                    change.insertAdjacentHTML('beforeend', svg('replace'))
                    const dismiss = button(
                        'close',
                        tr('Убрать панель', 'Remove pane'),
                        () => remove(Number(bar.dataset.index)),
                        true
                    )
                    dismiss.classList.add('split-tool-close')
                    bar.append(change, dismiss)
                    contentArea.append(bar)
                }
                const hasPage = view.matches('webview')
                if (hasPage && !bar.querySelector('.st-page-nav')) setupPageNavigation(bar, view)
                if (!hasPage && bar.querySelector('.st-page-nav')) {
                    if (bar.contains(anchor)) close()
                    bar.querySelectorAll('.st-page-nav,.st-page-more').forEach((n) => n.remove())
                    bar.oncontextmenu = null
                }
                let detach = bar.querySelector('.st-detach')
                if (!detach) {
                    detach = button('detach', detachTitle, () => moveWindow(id, detach), true)
                    detach.classList.add('st-detach')
                    bar.insertBefore(detach, bar.querySelector('.split-tool-close'))
                }
                updateDetach(detach, id)
                view.classList.add('st-web')
                view.style.setProperty('--st-height', r.height + '%')
                position(bar, r)
            }
            wireBar(bar, id, index)
        })
        syncZoom()
    }
    let pending = false
    s.watchLayout((resizing) => {
        // The panes are already mounted. Keep their headers in step without
        // rebuilding controls, querying guest navigation or changing focus.
        if (resizing && !pending && enabled()) {
            const boxes = rects()
            const slots = current()
            for (const bar of contentArea.querySelectorAll('.st-webbar')) {
                const id = bar.dataset.stMember
                const r = boxes[slots.indexOf(id)]
                if (!r) continue
                position(bar, r)
                viewFor(id)?.style.setProperty('--st-height', r.height + '%')
            }
            return
        }
        if (!pending)
            queueMicrotask(() => {
                pending = false
                sync()
            })
        pending = true
    })
    contentArea.addEventListener(
        'click',
        (e) => {
            if (!enabled() || !(state.studioMode || mode() === 'quad')) return
            const bar = e.target.closest('.split-tool-bar[data-st-member]:not(.st-webbar)')
            if (!bar) return
            const index = Number(bar.dataset.index)
            if (e.target.closest('.split-tool-change')) {
                e.stopImmediatePropagation()
                pick(bar, index)
            }
            if (e.target.closest('.split-tool-close')) {
                e.stopImmediatePropagation()
                remove(index)
            }
        },
        true
    )
    function stopDrag() {
        dragId = null
        drop.hidden = true
        drop.replaceChildren()
    }
    function dropPlan(e) {
        const bounds = contentArea.getBoundingClientRect()
        const x = ((e.clientX - bounds.left) / bounds.width) * 100
        const y = ((e.clientY - bounds.top) / bounds.height) * 100
        const areas = rects()
        const i = areas.findIndex((r) => x >= r.left && x < r.left + r.width && y >= r.top && y < r.top + r.height)
        if (i < 0) return null
        const r = { ...areas[i] }
        const target = Layout.dropTarget(current(), i, dragId, (x - r.left) / r.width)
        if (!target) return null
        if (target.action === 'insert') {
            if (target.side === 1) r.left += r.width * 0.62
            r.width *= 0.38
        }
        return { target, r }
    }
    document.addEventListener(
        'dragstart',
        (e) => {
            if (
                !enabled() ||
                zoom ||
                !hasEffectivePro() ||
                !state.activeTabId ||
                !store.get('extensionsState', {})?.split
            )
                return
            if (state.splitMode && !state.studioMode && mode() !== 'quad') return
            const source = e.target.closest('[data-st-member],.messenger-item[id^="sidebar-"]')
            if (!source || e.target.closest('input,textarea,[contenteditable=true]')) return
            const id = source.dataset.stMember || source.id.slice(8)
            if (!tools.canUse(id)) return
            dragId = id
            close()
            e.dataTransfer.effectAllowed = 'move'
            if (source.dataset.stMember) e.dataTransfer.setData('application/x-centrio-pane', 'move')
            drop.replaceChildren(el('div', 'st-target'))
            drop.hidden = false
            queueMicrotask(() => {
                if (e.defaultPrevented) stopDrag()
            })
        },
        true
    )
    drop.ondragover = (e) => {
        if (!dragId) return
        e.preventDefault()
        e.stopPropagation()
        e.dataTransfer.dropEffect = 'move'
        const plan = dropPlan(e)
        const hint = drop.firstChild
        hint.hidden = !plan
        if (!plan) return
        position(hint, plan.r)
        hint.textContent = {
            insert: tr('Добавить рядом', 'Open alongside'),
            fill: tr('Открыть', 'Open'),
            swap: tr('Поменять местами', 'Swap'),
            replace: tr('Заменить панель', 'Replace pane')
        }[plan.target.action]
    }
    drop.ondrop = (e) => {
        e.preventDefault()
        e.stopPropagation()
        const plan = dropPlan(e)
        stopDrag()
        if (!plan) return
        const before = snapshot()
        const next = plan.target.mode ? plan.target : { ...before, slots: plan.target.slots }
        if (open(next)) {
            const undo = button('swap', tr('Отменить перестановку', 'Undo move'), () => {
                undo.remove()
                open(before)
            })
            undo.classList.add('st-undo')
            contentArea.querySelector('.st-undo')?.remove()
            contentArea.append(undo)
            setTimeout(() => undo.remove(), 4500)
        }
    }
    document.addEventListener('centrio-switch-request', (e) => {
        if (pop.classList.contains('st-page-menu')) close()
        if (zoom && zoom !== e.detail?.id) unzoom()
    })
    document.addEventListener('dragend', stopDrag, true)
    document.addEventListener(
        'pointerdown',
        (e) => {
            if (!enabled()) return
            if (!pop.contains(e.target) && !anchor?.contains(e.target)) close()
            if (!extras.contains(e.target) && !e.target.closest('#rightActivityBar')) hideTools()
        },
        true
    )
    document.addEventListener(
        'keydown',
        (e) => {
            if (!enabled() || e.key !== 'Escape' || (!zoom && pop.hidden && !root.classList.contains('st-extra')))
                return
            if (document.querySelector('.modal.show,.modal.active,#lockScreen[style*="display: flex"]')) return
            e.preventDefault()
            e.stopImmediatePropagation()
            if (!pop.hidden) {
                if (pop.classList.contains('st-page-menu')) anchor?.focus({ preventScroll: true })
                close()
            } else if (root.classList.contains('st-extra')) {
                hideTools()
                extras.focus()
            } else unzoom()
        },
        true
    )
    window.addEventListener('resize', () => {
        if (pop.classList.contains('st-page-menu')) close()
    })
    window.addEventListener('blur', () => {
        stopDrag()
        close()
    })
    document.addEventListener('close-all-popups', close)
    const modern = button('stack', 'Centrio 4.0', () => select(true))
    const classic = button('single', tr('Классический', 'Classic'), () => select(false))
    function select(next, persist = true) {
        if (persist) document.dispatchEvent(new CustomEvent('close-all-popups'))
        close()
        stopDrag()
        hideTools()
        if (next) root.dataset.studio = '4'
        else {
            delete root.dataset.studio
            clearBars()
        }
        setTitlebar(next)
        if (!next) updateTitleMenu()
        if (persist) localStorage.setItem('centrio.ui.generation', next ? '4' : 'classic')
        for (const [node] of statusActions) {
            if (next) {
                node.tabIndex = 0
                node.setAttribute('role', 'button')
            } else {
                node.removeAttribute('tabindex')
                node.removeAttribute('role')
            }
        }
        modern.setAttribute('aria-pressed', String(next))
        classic.setAttribute('aria-pressed', String(!next))
        window.dispatchEvent(new Event('resize'))
        sync()
    }
    require('./studio-design').mountDesign({
        modern,
        classic,
        choice,
        select,
        tr,
        store,
        hasEffectivePro,
        onExtensionToggle,
        applySettings
    })
}
module.exports = { bindStudio }
