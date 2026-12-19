'use strict'
// A local choice: a test on one computer must not change the interface on another one.
const generationKey = 'centrio.ui.generation'
function decorate(card, modern, tr) {
    card.classList.add('design-card')
    const diagram = document.createElement('span')
    diagram.className = modern ? 'design-diagram modern' : 'design-diagram classic'
    diagram.setAttribute('aria-hidden', 'true')
    diagram.innerHTML = '<i></i><b></b><em></em><em></em>'
    const copy = document.createElement('span')
    copy.className = 'design-copy'
    const name = document.createElement('strong')
    name.textContent = card.title
    const hint = document.createElement('small')
    hint.textContent = modern
        ? tr('Сплиты и рабочие панели', 'Split views and work tools')
        : tr('Привычное расположение', 'Familiar layout')
    copy.append(name, hint)
    const mark = document.createElement('i')
    mark.className = 'design-mark'
    mark.setAttribute('aria-hidden', 'true')
    card.replaceChildren(diagram, copy, mark)
}

function suggestDesign({ modern, classic, select, tr, afterDesign }) {
    if (!window.electronAPI || localStorage.getItem(generationKey)) return
    const dialog = document.createElement('dialog')
    dialog.id = 'studioIntro'
    dialog.setAttribute('aria-labelledby', 'studioIntroTitle')
    const title = document.createElement('h2')
    title.id = 'studioIntroTitle'
    title.textContent = tr('Какой интерфейс вам ближе?', 'Which interface do you prefer?')
    const note = document.createElement('p')
    note.textContent = tr(
        'Изменить выбор можно в настройках внешнего вида.',
        'You can change this later in Appearance.'
    )
    const logo = document.createElement('div')
    logo.className = 'design-brand'
    const img = document.createElement('img')
    img.src = 'assets/logo.png'
    img.alt = ''
    logo.append(img, 'Centrio 4.0')
    dialog.append(logo, title, note)
    let selected = modern.getAttribute('aria-pressed') === 'true'
    const cards = [modern, classic].map((original, i) => {
        const card = original.cloneNode(true)
        card.onclick = () => {
            selected = i === 0
            cards.forEach((c, j) => c.setAttribute('aria-pressed', String(i === j)))
        }
        dialog.append(card)
        return card
    })
    const done = document.createElement('button')
    done.type = 'button'
    done.className = 'design-confirm'
    done.textContent = tr('Продолжить', 'Continue')
    function finish(next) {
        watcher.disconnect()
        dialog.close()
        dialog.remove()
        select(next)
        afterDesign()
    }
    done.onclick = () => finish(selected)
    dialog.addEventListener('cancel', (e) => {
        e.preventDefault()
        finish(modern.getAttribute('aria-pressed') === 'true')
    })
    dialog.append(done)
    document.body.append(dialog)
    // Only show after the sign-in flow, splash, PIN screen and any other wizard have finished.
    const blockers =
        '#startupSplash:not(.hidden),#lockScreen,#onboardingTour,.onb-screen,.modal.show,.ann-overlay,dialog[open]:not(#studioIntro)'
    let delay
    function check() {
        clearTimeout(delay)
        if (localStorage.getItem(generationKey)) {
            watcher.disconnect()
            dialog.remove()
            return
        }
        if (
            document.body.classList.contains('startup-locked') ||
            [...document.querySelectorAll(blockers)].some((node) => {
                const style = getComputedStyle(node)
                return node.getClientRects().length && style.visibility !== 'hidden' && style.opacity !== '0'
            })
        ) {
            if (dialog.open) dialog.close()
            return
        }
        if (!dialog.open)
            delay = setTimeout(() => {
                if (!dialog.open && dialog.isConnected && !localStorage.getItem(generationKey)) dialog.showModal()
            }, 250)
    }
    const watcher = new MutationObserver(check)
    const opts = { attributes: true, attributeFilter: ['class', 'style', 'hidden'] }
    watcher.observe(document.body, { ...opts, childList: true })
    for (const node of document.querySelectorAll(
        '#appRoot,#startupSplash,#lockScreen,#onboardingTour,.onb-screen,.modal,.ann-overlay'
    ))
        watcher.observe(node, opts)
    check()
}
function mountDesign({
    modern,
    classic,
    choice,
    select,
    tr,
    store,
    hasEffectivePro,
    onExtensionToggle,
    applySettings
}) {
    decorate(modern, true, tr)
    decorate(classic, false, tr)
    const h = document.createElement('h3')
    h.textContent = tr('Интерфейс', 'Interface')
    choice.append(h, modern, classic)
    select(localStorage.getItem(generationKey) !== 'classic', false)
    const afterDesign = require('./studio-guide').bindGuide({
        choice,
        tr,
        store,
        hasEffectivePro,
        onExtensionToggle,
        applySettings,
        generationKey
    })
    suggestDesign({ modern, classic, select, tr, afterDesign })
}
module.exports = { mountDesign }
