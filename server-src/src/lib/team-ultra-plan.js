// TEAM Ultra (2026-12-08): a TEAM seat with Centrio VPN (5 devices) for every employee on a paid seat.
// 688 ₽ per seat a month = 389 ₽ TEAM + 299 ₽ VPN; a year is 598 ₽ a month (349 + 249) = 7176 ₽ per seat.
// Pure helpers only: the routes and the auto-renew cron decide WHAT is bought here, never from client input.
//
// Organization.ultraUntil   — the VPN is paid up to this moment (never later than seatsExpiresAt in practice);
// Organization.autoRenewUltra — the next renewal charges the Ultra price (and extends ultraUntil with the seats);
// Payment.teamPlan          — null for a plain TEAM payment, 'ULTRA' for TEAM Ultra seats, 'ULTRA_UPGRADE' for
//                             adding the VPN to an already paid TEAM period (the rest of that period only).

const DAY_MS = 24 * 60 * 60 * 1000

const TEAM_ULTRA_SEAT_PLANS = Object.freeze({
    month: Object.freeze({ pricePerSeat: '688.00', months: 1, label: 'Centrio TEAM Ultra — место с VPN, 1 месяц' }),
    year: Object.freeze({ pricePerSeat: '7176.00', months: 12, label: 'Centrio TEAM Ultra — место с VPN, 1 год' }) // 598 ₽/мес × 12
})

// The VPN part alone, used to price an upgrade of a paid TEAM period by the days left.
const VPN_ADDON = Object.freeze({ month: 299, year: 249 * 12 })

const TEAM_PLAN = Object.freeze({ TEAM: null, ULTRA: 'ULTRA', ULTRA_UPGRADE: 'ULTRA_UPGRADE' })

const isDate = value => value instanceof Date && Number.isFinite(value.getTime())

function seatsActive(org, now = new Date()) {
    return isDate(org?.seatsExpiresAt) && org.seatsExpiresAt > now
}

/** The moment the team's VPN ends, or null when the team has no VPN now. Never later than the paid seats. */
function ultraEndsAt(org, now = new Date()) {
    if (!seatsActive(org, now) || !isDate(org.ultraUntil) || org.ultraUntil <= now) return null
    return org.ultraUntil < org.seatsExpiresAt ? org.ultraUntil : org.seatsExpiresAt
}

/** Whether the VPN covers the whole paid period, so seats added or renewed now must be Ultra seats too. */
function ultraCoversPeriod(org, now = new Date()) {
    const end = ultraEndsAt(org, now)
    return !!end && end.getTime() >= org.seatsExpiresAt.getTime()
}

/**
 * What the owner may buy at Ultra price, decided from the org's state and the seat order already planned by
 * lib/org.js planSeatOrder (mode new | renew | add). Returns { teamPlan, seatPlan, unitPrice } or { error }.
 *  - wantsUltra = the owner chose TEAM Ultra; a team that already has the VPN for its whole period buys
 *    added seats at Ultra price whatever it chose (every seat of an Ultra team has the VPN);
 *  - renewing an active plain TEAM period as Ultra is refused: the days already paid would stay without VPN —
 *    the site offers «Подключить VPN» (upgrade) for those first.
 */
function planUltraSeats(org, order, { wantsUltra, period, teamSeatPlans }, now = new Date()) {
    const covered = ultraCoversPeriod(org, now)
    const ultra = order.mode === 'add' ? covered : wantsUltra === true
    if (!ultra) {
        const cfg = teamSeatPlans[period]
        const unit = order.mode === 'add' ? parseFloat(teamSeatPlans.month.pricePerSeat) : parseFloat(cfg.pricePerSeat)
        return { teamPlan: TEAM_PLAN.TEAM, seatPlan: cfg, unitPrice: unit }
    }
    if (order.mode === 'renew' && !covered) {
        return { error: 'Сначала подключите VPN на оставшиеся дни (кнопка «Перейти на TEAM Ultra»), затем продлите' }
    }
    const cfg = TEAM_ULTRA_SEAT_PLANS[period]
    const unit = order.mode === 'add' ? parseFloat(TEAM_ULTRA_SEAT_PLANS.month.pricePerSeat) : parseFloat(cfg.pricePerSeat)
    return { teamPlan: TEAM_PLAN.ULTRA, seatPlan: cfg, unitPrice: unit }
}

/**
 * Adding the VPN to an already paid TEAM period: every seat, for the days left. A period with more than a month
 * left (a yearly payment) is priced at the yearly VPN rate, otherwise at the monthly one.
 * Returns { seats, days, amount } (amount in rubles, 2 decimals, at least 1 ₽) or { error }.
 */
function planUltraUpgrade(org, now = new Date()) {
    if (!seatsActive(org, now)) return { error: 'Сначала оплатите места — TEAM Ultra подключается к оплаченному периоду' }
    if (ultraCoversPeriod(org, now)) return { error: 'VPN уже подключён до конца оплаченного периода' }
    const seats = Math.max(1, org.seatLimit || 0)
    const from = ultraEndsAt(org, now) || now
    const days = Math.max(1, Math.ceil((org.seatsExpiresAt.getTime() - from.getTime()) / DAY_MS))
    const perDay = days > 31 ? VPN_ADDON.year / 365 : VPN_ADDON.month / 30
    const amount = Math.max(1, Math.round(seats * perDay * days * 100) / 100)
    return { seats, days, amount: amount.toFixed(2) }
}

/**
 * The org fields a succeeded seat payment changes for TEAM Ultra, given the seat credit lib/org.js computed
 * (computeSeatCredit). Pure; the caller merges it into the same organization update.
 */
function computeUltraCredit(org, payment, seatCredit, isRenewal) {
    const plan = payment?.teamPlan ?? null
    if (plan === TEAM_PLAN.ULTRA_UPGRADE) return { ultraUntil: org.seatsExpiresAt, autoRenewUltra: true }
    if (plan === TEAM_PLAN.ULTRA) {
        if (!isRenewal && payment.days > 0) return {} // added seats: the period and its VPN stay as they are
        return { ultraUntil: seatCredit.seatsExpiresAt, autoRenewUltra: true }
    }
    // A plain TEAM payment: an Ultra team that renews as TEAM keeps its VPN to the end of the days it paid for.
    if (isRenewal || payment?.days > 0) return {}
    return { autoRenewUltra: false }
}

/** Per-seat price the auto-renew cron charges, by the org's choice and the months of the last payment. */
function renewalPricePerSeat(org, months) {
    if (org.autoRenewUltra === true) return months === 12 ? 598 * 12 : 688
    return months === 12 ? 349 * 12 : 389
}

module.exports = {
    TEAM_ULTRA_SEAT_PLANS,
    VPN_ADDON,
    TEAM_PLAN,
    ultraEndsAt,
    ultraCoversPeriod,
    planUltraSeats,
    planUltraUpgrade,
    computeUltraCredit,
    renewalPricePerSeat
}
