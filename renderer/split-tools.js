const { getCurrentLanguage, tGet } = require('./i18n')
const { keys, placeTools, toolId, toolKey } = require('./split-members')

const words = {
    ru: ['Что открыть рядом?', 'Мессенджеры', 'Выбрать содержимое', 'Заменить', 'Убрать из сплита'],
    en: ['Open alongside', 'Messengers', 'Choose content', 'Replace', 'Remove from split'],
    de: ['Daneben öffnen', 'Messenger', 'Inhalt wählen', 'Ersetzen', 'Aus Ansicht entfernen'],
    es: ['Abrir al lado', 'Mensajería', 'Elegir contenido', 'Reemplazar', 'Quitar de la vista'],
    fr: ['Ouvrir à côté', 'Messageries', 'Choisir le contenu', 'Remplacer', 'Retirer du partage'],
    it: ['Apri accanto', 'Messaggistica', 'Scegli contenuto', 'Sostituisci', 'Rimuovi dalla vista'],
    zh: ['并排打开', '即时通讯', '选择内容', '替换', '从分屏移除']
}
const text = i => (words[getCurrentLanguage()] || words.en)[i]
const label = key => tGet(key === 'inbox' ? 'v380.allInbox.title' : 'rightbar.' + key)
const icons = {
    inbox: '<path d="M8 15H5l-3 3V5a2 2 0 0 1 2-2h12a2 2 0 0 1 2 2v3"/><path d="M9 9h11a2 2 0 0 1 2 2v10l-3-3H9a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2Z"/>',
    notes: '<path d="M5 3h14a2 2 0 0 1 2 2v10l-6 6H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2ZM15 21v-6h6M7 8h10M7 12h6"/>',
    todos: '<rect x="3" y="3" width="18" height="18" rx="5"/><path d="m7 12 3 3 7-7"/>',
    passwords: '<rect x="4" y="10" width="16" height="11" rx="3"/><path d="M7 10V7a5 5 0 0 1 10 0v3M12 14v3"/>',
    replace: '<path d="m7 10 5 5 5-5"/>', close: '<path d="m6 6 12 12M6 18 18 6"/>'
}
const icon = key => '<svg width="20" height="20" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round">' + icons[key] + '</svg>'
function element(tag, cls, title) {
    const el = document.createElement(tag)
    el.className = cls
    if (title) el.textContent = title
    if (tag === 'button') el.type = 'button'
    return el
}

function createSplitTools({ state, contentArea, focus, choose, remove }) {
    const panes = new Map()
    let bindings = {}
    const enabled = key => !!bindings[key]?.enabled()
    const locked = () => !!state.splitPresetId
    function focusTool(key) {
        const pane = panes.get(key)
        if (!pane) return false
        focus(pane.index)
        const fields = pane.host.querySelectorAll('input:not([type=hidden]):not([disabled]), textarea, [contenteditable=true]')
        const field = [...fields].find(node => node.getClientRects().length)
        const target = field || pane.host
        target.focus({ preventScroll: true })
        return true
    }
    function create(key, index) {
        const host = element('section', 'split-tool')
        host.dataset.tool = key
        host.tabIndex = -1
        host.setAttribute('aria-label', label(key))
        const pane = { host, index }
        const bar = element('div', 'split-tool-bar')
        const change = element('button', 'split-tool-change')
        change.innerHTML = icon(key)
        change.append(element('span', '', label(key)))
        change.insertAdjacentHTML('beforeend', icon('replace'))
        change.title = text(3)
        change.onclick = e => { e.stopPropagation(); choose(pane.index) }
        const close = element('button', 'split-tool-close')
        close.title = text(4)
        close.setAttribute('aria-label', text(4))
        close.innerHTML = icon('close')
        close.onclick = e => { e.stopPropagation(); remove(key) }
        const body = element('div', 'split-tool-body')
        bar.append(change, close)
        host.append(bar, body)
        const activate = () => focus(pane.index)
        host.addEventListener('pointerdown', activate, true)
        host.addEventListener('focusin', activate)
        contentArea.append(host)
        panes.set(key, pane)
        const release = bindings[key].mount(body, () => remove(key))
        // Keep the tool's own buttons, including password lock and note creation.
        // Move them back before their controller returns to the side panel.
        const actions = body.querySelector('.app-notif-header-actions')
        const origin = actions?.parentElement
        if (actions) bar.insertBefore(actions, close)
        pane.dispose = () => {
            if (actions) origin.append(actions)
            release?.()
        }
        return pane
    }
    function resize(rects) {
        for (const { host, index } of panes.values()) {
            const r = rects[index]
            if (r) Object.assign(host.style, { left: r.left + '%', top: r.top + '%', width: r.width + '%', height: r.height + '%' })
        }
    }
    function sync(rects) {
        const slots = placeTools(state)
        for (const [key, pane] of panes) {
            if (slots.has(key)) continue
            panes.delete(key)
            pane.dispose?.()
            pane.host.remove()
        }
        // A preset can replace a standalone inbox, including a chat covering the whole window.
        if (state.splitMode && !slots.has('inbox') && bindings.inbox?.isOpen()) bindings.inbox.close()
        contentArea.classList.toggle('split-has-inbox', slots.has('inbox'))
        contentArea.classList.toggle('split-inbox-first', slots.get('inbox') === 0 || !!state.splitPrimaryTool)
        for (const [key, index] of slots) {
            const r = rects[index]
            if (!r || !bindings[key]) continue
            const pane = panes.get(key) || create(key, index)
            pane.index = index
            const { host } = pane
            host.querySelector('.split-tool-change').disabled = locked() || index === 0
            host.querySelector('.split-tool-close').hidden = locked()
        }
        resize(rects)
    }

    function picker(list, selected, chooseId) {
        list.replaceChildren()
        const tools = element('div', 'split-tool-options')
        for (const key of keys.filter(enabled)) {
            const id = toolId(key)
            const button = element('button', 'split-tool-option')
            button.dataset.tool = key
            button.disabled = panes.has(key)
            button.setAttribute('aria-pressed', String(id === selected))
            button.innerHTML = icon(key)
            button.append(element('span', '', label(key)))
            button.onclick = () => chooseId(id)
            tools.append(button)
        }
        if (tools.childElementCount) list.append(tools)
        const messengers = element('div', 'split-picker-apps')
        for (const m of state.activeMessengers) {
            if (state.orgStrict && !m.orgAssigned && !String(m.id).startsWith('org:')) continue
            const button = element('button', 'split-picker-item')
            if (m.id === state.activeTabId || m.id === selected) {
                button.disabled = true
                button.classList.add('is-primary')
            }
            const image = document.createElement('img')
            image.width = image.height = 40
            image.onerror = () => { image.hidden = true }
            try { image.src = m.icon || 'https://www.google.com/s2/favicons?domain=' + new URL(m.url).hostname + '&sz=64' }
            catch { image.hidden = true }
            button.title = m.name
            button.append(image, element('span', '', m.name))
            button.onclick = () => chooseId(m.id)
            messengers.append(button)
        }
        if (messengers.querySelector('button:not(:disabled)')) list.append(element('div', 'split-picker-group', text(1)), messengers)
    }
    function bind(controllers) {
        bindings = controllers
        for (const key of keys) {
            const button = document.getElementById(key === 'inbox' ? 'allInboxBtn' : key + 'Btn')
            button?.addEventListener('click', e => {
                if (!panes.has(key)) return
                e.stopImmediatePropagation()
                focusTool(key)
            }, true)
            if (button) new MutationObserver(() => {
                if (panes.has(key) && !enabled(key)) remove(key)
            }).observe(button, { attributes: true, attributeFilter: ['class', 'hidden'] })
        }
    }
    return { bindPanels: deps => bindPanels(bind, deps), enabled, sync, resize, picker, focusTool, text, has: key => panes.has(key),
        get active() { return panes.size > 0 },
        available: () => keys.some(enabled),
        canUse: id => toolKey(id) ? enabled(toolKey(id)) : state.activeMessengers.some(m =>
            m.id === id && (!state.orgStrict || m.orgAssigned || String(id).startsWith('org:'))),
        inboxOpen: () => enabled('inbox') && bindings.inbox.isOpen() && !panes.has('inbox') }
}
function bindPanels(bind, { rightPanelButtons, rightPanelSections, closeRightPanel, getActiveKey,
    allInboxAccess, notesWindow, hasEffectivePro, todosUiApiRef, passwordsApi, store }) {
    // Reuse each live panel and its existing handlers. Opening a second copy
    // would duplicate IDs, editor state and sensitive fields.
    function panelTool(key) {
        return {
            enabled: () => !rightPanelButtons[key]?.classList.contains('rb-user-hidden') &&
                (key !== 'passwords' || (store.get('settings', {}) || {}).passwordManager !== false),
            mount(host) {
                const panel = rightPanelSections[key]
                const button = rightPanelButtons[key]
                const anchor = document.createComment(key)
                panel.before(anchor)
                if (getActiveKey() === key) closeRightPanel()
                host.append(panel)
                panel.classList.add('active')
                button.classList.add('active')
                if (key === 'todos') todosUiApiRef.refresh()
                return () => {
                    if (key === 'passwords') passwordsApi.conceal()
                    panel.classList.remove('active')
                    button.classList.remove('active')
                    anchor.replaceWith(panel)
                }
            }
        }
    }
    bind({
        inbox: {
            enabled: () => !!window.__centrioAllInbox && allInboxAccess.canOpen({ quiet: true }),
            isOpen: () => !!window.__centrioAllInbox?.isOpen(),
            close: () => window.__centrioAllInbox.setOpen(false),
            mount: (host, remove) => window.__centrioAllInbox.mountSplit(host, remove)
        },
        notes: {
            enabled: () => hasEffectivePro() && !rightPanelButtons.notes.classList.contains('rb-user-hidden'),
            mount(host) {
                rightPanelButtons.notes.classList.add('active')
                const release = notesWindow.mountSplit(host)
                return () => { release(); rightPanelButtons.notes.classList.remove('active') }
            }
        },
        todos: panelTool('todos'),
        passwords: panelTool('passwords')
    })
}

module.exports = { createSplitTools, icon, label }
