'use strict'

// Reuse the normal panel switches. Only explicit changes are committed, so a
// concurrent settings sync cannot be replaced with a stale copy of the layout.
const toolKeys = ['notes', 'todos', 'quickReplies', 'passwords']

function readChoices(store) {
    const settings = store.get('settings', {}) || {}
    const hidden = store.get('rightbarLayout', null)?.hidden
    const result = {
        showTabs: settings.showTabs !== false,
        split: store.get('extensionsState', {})?.split === true
    }
    for (const id of toolKeys) {
        result[id] =
            id === 'passwords' ? settings.passwordManager !== false : !(Array.isArray(hidden) && hidden.includes(id))
    }
    return result
}

function saveChoices(before, draft, { store, hasEffectivePro, applySettings, onExtensionToggle, busy, togglePanel }) {
    const pro = hasEffectivePro()
    if (draft.showTabs !== before.showTabs) {
        const settings = { ...store.get('settings', {}), showTabs: draft.showTabs }
        store.set('settings', settings)
        applySettings(settings)
    }
    if (pro && draft.split !== before.split && (draft.split || !busy('split'))) {
        store.set('extensionsState', { ...store.get('extensionsState', {}), split: draft.split })
        onExtensionToggle('split', draft.split)
    }
    for (const id of toolKeys) {
        if (before[id] !== draft[id] && (id === 'passwords' || pro) && !busy(id)) togglePanel(id, draft[id])
    }
}
const by = (id) => document.getElementById(id)
function el(tag, name, text) {
    const node = document.createElement(tag)
    node.className = name
    if (text) node.textContent = text
    return node
}
function button(name, text, action) {
    const b = el('button', name, text)
    b.type = 'button'
    b.addEventListener('click', action)
    return b
}
function busy(id) {
    return !!document.querySelector(
        id === 'split' ? '.content-area.split-active' : '.split-tool[data-tool="' + id + '"]'
    )
}
function togglePanel(id, visible) {
    document.dispatchEvent(new CustomEvent('rightbar-item-toggle', { detail: { id, visible } }))
}

function labels(tr) {
    return {
        notes: [
            tr('Заметки', 'Notes'),
            tr('Записывайте договорённости рядом с чатом.', 'Keep meeting notes beside a conversation.')
        ],
        todos: [
            tr('Задачи', 'Tasks'),
            tr('Соберите дела на сегодня в одном списке.', 'Keep today’s to-do list in one place.')
        ],
        quickReplies: [
            tr('Быстрые ответы', 'Quick replies'),
            tr('Сохраняйте фразы, которые часто отправляете.', 'Save phrases you send often.')
        ],
        passwords: [
            tr('Пароли', 'Passwords'),
            tr('Открывайте хранилище по мастер-паролю.', 'Unlock your vault with a master password.')
        ],
        showTabs: [
            tr('Вкладки сверху', 'Tabs at the top'),
            tr('Показывать названия открытых сервисов.', 'Show the names of open services.')
        ],
        split: [
            tr('Сплит', 'Split view'),
            tr('Открывайте несколько панелей рядом.', 'Keep several panes side by side.')
        ]
    }
}

// The preview uses only neutral examples. There are no live chats or account details.
function preview(draft, layout, tr, modern) {
    const frame = el('div', 'sg-preview')
    frame.setAttribute('aria-hidden', 'true')
    const bar = el('div', 'sg-mini-bar')
    const brand = el('img', '')
    brand.src = 'assets/logo.png'
    brand.alt = ''
    bar.append(brand, 'Centrio')
    if (draft.showTabs) bar.append(el('span', '', 'Telegram'), el('span', '', 'WhatsApp'))
    const body = el('div', 'sg-mini-body')
    const rail = el('div', 'sg-mini-rail')
    for (const name of ['telegram', 'whatsapp']) {
        const img = el('img', '')
        img.src = 'assets/logomessenger/' + name + '.png'
        img.alt = ''
        rail.append(img)
    }
    rail.append(el('b', '', '+'))
    const tools = el('div', 'sg-mini-rail sg-mini-tools')
    for (const id of toolKeys.filter((key) => draft[key])) {
        const svg = by(id + 'Btn')
            ?.querySelector('svg')
            ?.cloneNode(true)
        if (svg) tools.append(svg)
    }
    if (modern) rail.append(tools)
    const grid = el('div', 'sg-mini-grid sg-panes-' + layout)
    const names = labels(tr)
    const panes = [
        tr('Команда', 'Team'),
        ...['notes', 'todos', 'passwords'].filter((key) => draft[key]).map((id) => names[id][0]),
        'WhatsApp',
        'Telegram',
        tr('Все чаты', 'All chats')
    ]
    for (const title of panes.slice(0, layout)) {
        const pane = el('div', 'sg-mini-pane')
        pane.append(el('strong', '', title), el('i', ''), el('i', ''))
        grid.append(pane)
    }
    body.append(rail, grid)
    if (!modern) body.append(tools)
    frame.append(bar, body)
    return frame
}

function openGuide(deps, replay) {
    const { tr, store, hasEffectivePro } = deps
    const pro = hasEffectivePro()
    const modern = document.documentElement.dataset.studio === '4'
    const before = readChoices(store)
    const draft = { ...before }
    const names = labels(tr)
    const dialog = el('dialog', '')
    dialog.id = 'studioGuide'
    dialog.setAttribute('aria-labelledby', 'studioGuideTitle')
    dialog.setAttribute('aria-describedby', 'studioGuideDesc')
    const head = el('div', 'sg-head')
    const brand = el('div', 'design-brand')
    const logo = el('img', '')
    logo.src = 'assets/logo.png'
    logo.alt = ''
    brand.append(logo, 'Centrio')
    const count = el('span', 'sg-count')
    const progress = el('div', 'sg-progress')
    progress.setAttribute('aria-hidden', 'true')
    const title = el('h2', '')
    title.id = 'studioGuideTitle'
    title.tabIndex = -1
    const subtitle = el('p', '')
    subtitle.id = 'studioGuideDesc'
    const content = el('div', 'sg-content')
    const foot = el('div', 'sg-footer')
    const steps = [
        [
            tr('Что держать под рукой?', 'What do you use most?'),
            tr(
                'Выберите инструменты для боковой панели. Изменить набор можно в разделе «Расширения».',
                'Choose tools for your sidebar. Change them anytime in Extensions.'
            )
        ],
        [
            tr('Настройте окно', 'Set up your window'),
            tr(
                'Включайте и выключайте функции. На примере видно, как изменится окно.',
                'Try the switches to see how your workspace will look.'
            )
        ],
        [
            tr('Попробуйте на примере', 'Try a sample workspace'),
            tr(
                'Нажмите на режим, чтобы увидеть его в действии. Пример не меняет открытые чаты.',
                'Select a view to explore it. Your open chats stay as they are.'
            )
        ]
    ]
    let page = 0
    const back = button('sg-back', tr('Назад', 'Back'), () => show(page - 1))
    const next = button('sg-next', '', () => {
        if (page < steps.length - 1) show(page + 1)
        else {
            saveChoices(before, draft, { ...deps, busy, togglePanel })
            close(openExtensions.checked ? 'extensions' : null)
        }
    })
    const openExtensions = el('input', '')
    openExtensions.type = 'checkbox'
    head.append(
        brand,
        count,
        button('sg-skip', tr('Пропустить', 'Skip'), () => close(null))
    )
    foot.append(back, next)
    dialog.append(head, progress, title, subtitle, content, foot)
    dialog.addEventListener('cancel', (e) => {
        e.preventDefault()
        close(null)
    })
    dialog.addEventListener('keydown', (e) => e.stopPropagation())

    const lockObserver = new MutationObserver(() => {
        if (locked()) close(null, true)
    })
    function close(section, interrupted = false) {
        lockObserver.disconnect()
        dialog.close()
        dialog.remove()
        if (interrupted) return
        if (replay || section) {
            by('settingsBtn')?.click()
            document.querySelector('.settings-nav-item[data-section="' + (section || 'appearance') + '"]')?.click()
            if (!section) by('studioGuideReplay')?.focus()
        }
    }
    function option(id, onChange) {
        const lockedPlan = !pro && !['passwords', 'showTabs'].includes(id)
        const inUse = busy(id)
        const label = el('label', 'sg-option')
        const input = el('input', '')
        input.type = 'checkbox'
        input.setAttribute('role', 'switch')
        input.setAttribute('aria-label', names[id][0])
        input.dataset.guideOption = id
        input.checked = draft[id]
        input.disabled = lockedPlan || inUse
        input.addEventListener('change', () => {
            draft[id] = input.checked
            onChange?.()
        })
        const text = el('span', 'sg-option-text')
        const description = el('small', '')
        description.id = 'guideHint-' + id
        description.textContent = lockedPlan
            ? tr('Настройка доступна с PRO', 'Customisation requires PRO')
            : inUse
              ? tr('Сейчас открыто в сплите', 'In use in split view')
              : names[id][1]
        input.setAttribute('aria-describedby', description.id)
        text.append(el('strong', '', names[id][0]), description)
        const icon = by(id + 'Btn')
            ?.querySelector('svg')
            ?.cloneNode(true)
        if (icon && toolKeys.includes(id)) {
            const tile = el('span', 'sg-icon')
            tile.setAttribute('aria-hidden', 'true')
            tile.append(icon)
            label.append(tile)
        }
        label.append(text, input)
        return label
    }

    function show(i) {
        page = i
        count.textContent = page + 1 + ' / ' + steps.length
        progress.replaceChildren(...steps.map((_, j) => el('i', j <= page ? 'sg-on' : '')))
        title.textContent = steps[page][0]
        subtitle.textContent = steps[page][1]
        back.hidden = page === 0
        next.textContent = page === steps.length - 1 ? tr('Применить', 'Apply') : tr('Далее', 'Next')
        content.replaceChildren()
        if (page === 0) {
            const grid = el('div', 'sg-options')
            for (const id of toolKeys) grid.append(option(id))
            content.append(grid)
            const where = modern
                ? tr(
                      'Быстрые ответы находятся в меню «…» на боковой панели.',
                      'Quick replies are in the sidebar’s “…” menu.'
                  )
                : tr('Инструменты появятся на панели справа.', 'Your tools appear on the right.')
            content.append(el('p', 'sg-tip', where))
        } else if (page === 1) {
            const columns = el('div', 'sg-columns')
            const options = el('div', 'sg-options')
            const redraw = () => columns.lastChild.replaceWith(preview(draft, draft.split ? 2 : 1, tr, modern))
            options.append(option('showTabs', redraw), option('split', redraw))
            columns.append(options, preview(draft, draft.split ? 2 : 1, tr, modern))
            content.append(
                columns,
                el(
                    'p',
                    'sg-tip',
                    tr(
                        'Нажмите плюс на панели мессенджеров. Для второго аккаунта добавьте тот же сервис ещё раз.',
                        'Use the plus on the messenger bar to add a service. Add it again for a second account.'
                    )
                )
            )
        } else {
            const modes = el('div', 'sg-modes')
            const hint = el('p', 'sg-hint')
            hint.setAttribute('aria-live', 'polite')
            const details = [
                [
                    1,
                    tr('Чаты', 'Chats'),
                    tr(
                        'Откройте мессенджер нажатием на его значок. Колокольчик открывает центр уведомлений.',
                        'Select a service icon to open it. The bell opens your notification centre.'
                    )
                ],
                [
                    2,
                    modern ? tr('Работа', 'Work') : tr('Две панели', 'Two panes'),
                    tr(
                        'В меню «Сплит» выберите две панели. Нажмите на название панели, чтобы заменить её, или потяните разделитель, чтобы изменить ширину.',
                        'Choose two panes in Split view. Click a pane title to change its contents or drag the divider to resize.'
                    )
                ],
                [
                    4,
                    modern ? tr('Обзор', 'Overview') : tr('Четыре панели', 'Four panes'),
                    modern
                        ? tr(
                              'Нажмите «Обзор» для четырёх панелей. Перетащите заголовок, чтобы поменять панели местами. Двойной щелчок развернёт панель.',
                              'Open Overview for four panes. Drag a heading to swap panes. Double-click the heading to expand one.'
                          )
                        : tr(
                              'Выберите схему 2 × 2 в меню сплита. Клик по панели переводит в неё фокус.',
                              'Choose the 2 × 2 layout in Split view. Click a pane to focus it.'
                          )
                ]
            ]
            const example = el('div', 'sg-example')
            function display(n) {
                const [layout, , copy] = details[n]
                example.replaceChildren(preview(draft, layout, tr, modern))
                hint.textContent =
                    copy +
                    (n > 0 && !draft.split
                        ? tr(' Для этого нужен включённый сплит и PRO.', ' Requires PRO and Split view.')
                        : '')
                ;[...modes.children].forEach((b, j) => b.setAttribute('aria-pressed', String(j === n)))
            }
            details.forEach(([, text], n) => modes.append(button('sg-mode', text, () => display(n))))
            display(0)
            const learn = el('label', 'sg-learn')
            learn.append(
                openExtensions,
                tr(
                    'После настройки открыть «Расширения» — переводчик, проверка текста и другие инструменты.',
                    'Open Extensions after setup to explore translation, spell check and more.'
                )
            )
            const panel = el('div', 'sg-columns')
            panel.append(example, hint)
            content.append(modes, panel, learn)
        }
        content.scrollTop = 0
        dialog.scrollTop = 0
        title.focus({ preventScroll: true })
    }

    document.body.append(dialog)
    show(0)
    dialog.showModal()
    title.focus({ preventScroll: true })
    for (const node of [document.body, by('lockScreen')]) {
        if (node) lockObserver.observe(node, { attributes: true, attributeFilter: ['class', 'style'] })
    }
}
function locked() {
    return document.body.classList.contains('startup-locked') || !!by('lockScreen')?.getClientRects().length
}

function bindGuide(deps) {
    const { choice, tr, generationKey } = deps
    function open(replay) {
        if (locked() || by('studioGuide') || by('studioIntro')?.open) return
        if (replay) by('closeSettingsBtn')?.click()
        openGuide(deps, replay)
    }
    const replay = button('sg-replay', tr('Настроить с подсказками', 'Guided setup'), () => open(true))
    replay.id = 'studioGuideReplay'
    replay.setAttribute('aria-haspopup', 'dialog')
    choice.after(replay)
    // The existing install and team sign-in paths do not emit this event.
    // Wait for the new user to choose their interface before opening the lesson.
    let pending = false
    function afterDesign() {
        if (!pending || !localStorage.getItem(generationKey)) return
        pending = false
        open(false)
    }
    document.addEventListener(
        'centrio-setup-ready',
        () => {
            pending = true
            afterDesign()
        },
        { once: true }
    )
    return afterDesign
}
module.exports = { bindGuide, readChoices, saveChoices }
