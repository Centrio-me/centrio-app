'use strict'

// Keep the original key as the shared choice. Overrides follow the adapter,
// so renaming an account or adding a second Telegram does not lose its style.
const BG_KEY = 'centrio-all-inbox-bg'
const DEFAULT_BG = 'theme'
const CHANGED = 'centrio-inbox-background'
const SERVICES = new Map([
    ['telegram', 'Telegram'], ['max', 'MAX'], ['whatsapp', 'WhatsApp'], ['vk', 'VK'], ['instagram', 'Instagram']
])
const BACKGROUNDS = [
    { id: 'theme', name: 'В цвет темы' },
    { id: 'centrio', name: 'Centrio' },
    { id: 'max', name: 'MAX' },
    { id: 'boreal', name: 'Полюс' },
    { id: 'dunes', name: 'Дюны' },
    { id: 'porcelain', name: 'Фарфор' },
    { id: 'contour', name: 'Рельеф' },
    { id: 'plain', name: 'Без фона' },
    { id: 'telegram', name: 'Изумруд' },
    { id: 'telegram-light', name: 'Весна' },
    { id: 'whatsapp', name: 'Полночь' },
    { id: 'whatsapp-light', name: 'Песок' },
    { id: 'night', name: 'Ночь' },
    { id: 'aurora', name: 'Аврора' },
    { id: 'ocean', name: 'Океан' },
    { id: 'forest', name: 'Лес' },
    { id: 'sunset', name: 'Закат' },
    { id: 'graphite', name: 'Графит' },
    { id: 'paper', name: 'Бумага' }
]
const ids = new Set(BACKGROUNDS.map(bg => bg.id))
const key = service => service ? BG_KEY + ':' + service : BG_KEY
const pickBackground = saved => ids.has(saved) ? saved : DEFAULT_BG

const isPhoto = value => typeof value === 'string' && value.length <= 340000 &&
    /^data:image\/webp;base64,[A-Za-z0-9+/]+={0,2}$/.test(value)

async function encodePhoto(file) {
    if (!file || !['image/jpeg', 'image/png', 'image/webp'].includes(file.type) || file.size > 15 * 1024 * 1024)
        throw Error('Выберите JPG, PNG или WebP до 15 МБ')
    const photo = await createImageBitmap(file)
    try {
        const canvas = document.createElement('canvas')
        for (const limit of [1920, 1440, 1080, 800, 600]) {
            const scale = Math.min(1, limit / Math.max(photo.width, photo.height))
            canvas.width = Math.max(1, Math.round(photo.width * scale))
            canvas.height = Math.max(1, Math.round(photo.height * scale))
            canvas.getContext('2d').drawImage(photo, 0, 0, canvas.width, canvas.height)
            const data = canvas.toDataURL('image/webp', 0.83)
            if (isPhoto(data)) return data
        }
        throw Error('Слишком большое изображение')
    } finally { photo.close() }
}

function applyBackground(node, service) {
    const saved = readBackground(service)
    const photo = isPhoto(saved)
    node.dataset.bg = photo ? 'custom' : saved
    node.style.backgroundImage = photo ? 'url("' + saved + '")' : ''
}

function choice(service) {
    if (service && !SERVICES.has(service)) return null
    try {
        const saved = localStorage.getItem(key(service))
        return ids.has(saved) || isPhoto(saved) ? saved : null
    } catch { return null }
}

function readBackground(service) {
    return choice(service) || choice('') || DEFAULT_BG
}

function saveBackground(id, service = '') {
    if (service && !SERVICES.has(service)) return false
    if (!ids.has(id) && !isPhoto(id) && !(service && id === null)) return false
    try {
        if (id === null) localStorage.removeItem(key(service))
        else localStorage.setItem(key(service), id)
    } catch { return false }
    if (typeof document !== 'undefined') document.dispatchEvent(new CustomEvent(CHANGED))
    return true
}

function element(tag, cls, text) {
    const node = document.createElement(tag)
    node.className = cls
    if (text) node.textContent = text
    if (tag === 'button') node.type = 'button'
    return node
}

// Both the in-chat menu and Settings use the same choices and live previews.
function createPicker(t, onChoose) {
    const grid = element('div', 'aib-grid')
    const reset = element('button', 'aib-inherit', t('bgInherit', 'Как у всех'))
    const error = element('span', 'aib-error')
    error.setAttribute('role', 'status')
    let service = ''
    const tools = element('div', 'aib-custom')
    const upload = element('button', 'aib-inherit', 'Загрузить свой фон')
    const remove = element('button', 'aib-inherit', 'Удалить')
    const file = element('input', '')
    file.type = 'file'
    file.hidden = true
    file.accept = 'image/jpeg,image/png,image/webp'
    tools.append(upload, remove, file)
    let ticket = 0
    upload.addEventListener('click', () => { file.value = ''; file.click() })
    file.addEventListener('change', async () => {
        const selected = file.files[0]
        if (!selected) return
        const current = ++ticket
        upload.disabled = true
        try {
            const data = await encodePhoto(selected)
            if (ticket === current) select(data)
        } catch {
            if (ticket === current) error.textContent = 'Не удалось открыть изображение. Выберите JPG, PNG или WebP до 15 МБ.'
        } finally { upload.disabled = false }
    })
    remove.addEventListener('click', () => select(service ? null : DEFAULT_BG))
    const options = BACKGROUNDS.map(({ id, name }) => {
        const b = element('button', 'aib-swatch')
        b.dataset.bg = id
        const label = id === 'max' || id === 'centrio' ? name : t('bgNames.' + id, name)
        b.title = label
        b.append(element('span', 'aib-name', label))
        b.addEventListener('click', () => select(id))
        grid.append(b)
        return b
    })
    reset.addEventListener('click', () => select(null))
    function select(id) {
        ticket++
        if (!saveBackground(id, service)) {
            error.textContent = t('bgError', 'Не удалось сохранить фон')
            return
        }
        render(service)
        onChoose()
    }
    function render(scope) {
        if (scope !== service) ticket++
        service = SERVICES.has(scope) ? scope : ''
        const active = readBackground(service)
        remove.hidden = !isPhoto(choice(service))
        upload.textContent = remove.hidden ? 'Загрузить свой фон' : 'Заменить фон'
        tools.style.backgroundImage = isPhoto(active) ? 'url("' + active + '")' : ''
        const inherited = service && !choice(service)
        reset.hidden = !service
        reset.setAttribute('aria-pressed', String(Boolean(inherited)))
        reset.disabled = Boolean(inherited)
        for (const b of options) {
            const on = active === b.dataset.bg
            b.classList.toggle('is-on', on)
            b.setAttribute('aria-pressed', String(on))
        }
        error.textContent = ''
    }
    return { grid, reset, render, error, tools }
}

function createBackgroundSettings(t) {
    const panel = element('div', 'aib-settings')
    const header = element('div', 'aib-heading')
    const title = element('span', 'settings-label')
    const tabs = element('div', 'aib-services')
    tabs.setAttribute('role', 'group')
    tabs.setAttribute('aria-label', t('bgTitle', 'Фон чата'))
    let scope = ''
    const picker = createPicker(t, refresh)
    function refresh() {
        title.textContent = t('bgTitle', 'Фон чата') + (scope ? ' · ' + SERVICES.get(scope) : '')
        for (const b of tabs.children) {
            b.setAttribute('aria-pressed', String(scope === b.dataset.service))
            b.classList.toggle('has-choice', !!b.dataset.service && !!choice(b.dataset.service))
        }
        picker.render(scope)
    }
    for (const [service, name] of [['', t('bgAll', 'Общий фон')], ...SERVICES]) {
        const b = element('button', 'aib-service', service ? '' : name)
        b.dataset.service = service
        b.title = name
        b.setAttribute('aria-label', name)
        if (service) {
            const icon = element('img', 'aib-icon')
            icon.alt = ''
            icon.src = 'assets/logomessenger/' + service + '.png'
            b.append(icon)
        }
        b.addEventListener('click', () => { scope = service; refresh() })
        tabs.append(b)
    }
    header.append(title, picker.reset, tabs)
    panel.append(header, picker.tools, picker.grid, picker.error)
    refresh()
    return panel
}

function createBackgroundMenu(t, onChoose) {
    const el = element('div', 'aib-menu')
    el.hidden = true
    el.setAttribute('role', 'group')
    const header = element('div', 'aib-heading')
    const title = element('div', 'aib-title')
    const picker = createPicker(t, onChoose)
    header.append(title, picker.reset)
    el.append(header, picker.tools, picker.grid, picker.error)
    return {
        el,
        render(service) {
            title.textContent = SERVICES.get(service) || t('bgAll', 'Общий фон')
            el.setAttribute('aria-label', t('bgTitle', 'Фон чата') + ' · ' + title.textContent)
            picker.render(service)
        },
        toggle(force) { el.hidden = typeof force === 'boolean' ? !force : !el.hidden; return !el.hidden },
        isOpen: () => !el.hidden
    }
}

module.exports = {
    applyBackground, encodePhoto, CHANGED, BG_KEY, BACKGROUNDS, DEFAULT_BG, pickBackground, readBackground, saveBackground,
    createBackgroundMenu, createBackgroundSettings
}
