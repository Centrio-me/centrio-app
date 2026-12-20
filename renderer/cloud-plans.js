'use strict'

const { getCurrentLanguage } = require('./i18n')

// Display amounts in the checkout currency. Only the website computes the final quote,
// including any credit for unused paid PRO time. No payment is requested by this module.
const terms = {
    annual: { pro: 1590, ultra: 4490, traffic: 468 },
    monthly: { pro: 199, ultra: 449, traffic: 39 }
}
const rubles = new Intl.NumberFormat('ru-RU', { useGrouping: 'always' })
const price = (amount) => rubles.format(amount) + '\u00a0₽'

function checkoutUrl(plan, period, lang) {
    if (!['pro', 'ultra'].includes(plan) || !Object.hasOwn(terms, period)) return null
    const base = lang === 'ru' ? '' : '/en'
    const query = new URLSearchParams({ tab: 'subscription', plan, period })
    return 'https://centrio.me' + base + '/dashboard?' + query
}

function showPeriod(section, period, tGet) {
    const term = terms[period]
    const yearly = period === 'annual'
    section.dataset.period = period
    for (const button of section.querySelectorAll('[data-term]')) {
        button.setAttribute('aria-pressed', String(button.dataset.term === period))
    }
    for (const plan of ['pro', 'ultra']) {
        const card = section.querySelector('[data-plan="' + plan.toUpperCase() + '"]')
        const amount = term[plan]
        card.querySelector('.lk-price').textContent = yearly ? '≈ ' + price(Math.round(amount / 12)) : price(amount)
        card.querySelector('.lk-period').textContent = tGet(
            !yearly && plan === 'ultra' ? 'cloud.plan30Days' : 'cloud.planPerMonth'
        )
        card.querySelector('.lk-total').textContent = yearly
            ? tGet('cloud.planBilledYear', { price: price(amount) })
            : ''
    }
    section.querySelector('#lkUltraTraffic').textContent = tGet('cloud.planUltraTraffic', { gb: term.traffic })
}

function renderPlans({ user, plan, ultra, trial, tGet }) {
    const section = document.getElementById('lkPersonalPlans')
    if (!section) return
    const personalPro = plan === 'PRO' || plan === 'PRO_YEAR'
    const teamOnly = plan === 'TEAM' || (!personalPro && user?.orgSummary?.orgProSeat === true)
    const teamHint = document.getElementById('lkTeamPlanHint')
    section.hidden = teamOnly
    teamHint.hidden = !teamOnly
    if (teamOnly) {
        const label = user?.orgSummary?.orgId && document.getElementById('teamSubName')?.textContent
        teamHint.querySelector('.lk-summary-title').textContent = label || 'TEAM'
        return
    }
    // The web dashboard does not offer a personal Ultra checkout for organisation accounts.
    // Keep an existing personal entitlement visible even if the owner later
    // joined an organisation without a paid seat.
    const offersUltra = !user?.orgSummary
    const current = ultra ? 'ULTRA' : personalPro ? 'PRO' : 'FREE'
    const paidUltra = ultra && !trial
    for (const card of section.querySelectorAll('[data-plan]')) {
        card.classList.toggle('is-current', card.dataset.plan === current)
    }
    const ultraCard = section.querySelector('#planCardUltra')
    ultraCard.hidden = !offersUltra && !ultra
    ultraCard.querySelector('.lk-plan-badge').textContent = tGet(trial ? 'cloud.planTrial' : 'cloud.planCurrent')
    const proAction = section.querySelector('#planBuyProBtn')
    const ultraAction = section.querySelector('#planBuyUltraBtn')
    const action = tGet(current === 'PRO' ? 'cloud.extend' : 'cloud.planBuy')
    proAction.textContent = action + ' PRO'
    ultraAction.textContent = tGet('cloud.planBuy') + ' PRO Ultra'
    proAction.hidden = paidUltra
    ultraAction.hidden = paidUltra || !offersUltra
    const hint = section.querySelector('#lkPlanHint')
    hint.hidden = !offersUltra || (!paidUltra && current !== 'PRO')
    hint.textContent = hint.hidden ? '' : tGet(paidUltra ? 'cloud.planUltraActive' : 'cloud.planUltraCredit')
    showPeriod(section, section.dataset.period, tGet)
}

function bindPlans({ openUrl, tGet }) {
    const section = document.getElementById('lkPersonalPlans')
    if (!section) return
    for (const button of section.querySelectorAll('[data-term]')) {
        button.addEventListener('click', () => showPeriod(section, button.dataset.term, tGet))
    }
    for (const [id, plan] of [
        ['planBuyProBtn', 'pro'],
        ['planBuyUltraBtn', 'ultra']
    ]) {
        const button = section.querySelector('#' + id)
        button.addEventListener('click', () => {
            if (button.closest('[hidden]')) return
            const url = checkoutUrl(plan, section.dataset.period, getCurrentLanguage())
            if (url) openUrl(url)
        })
    }
}

module.exports = { renderPlans, bindPlans, checkoutUrl }
