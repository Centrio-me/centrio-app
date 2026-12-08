// Shared display-only pricing constants for marketing surfaces (homepage
// plan cards, /pricing). Centrio only charges in RUB — the EUR figures
// below are NOT a live FX conversion, they're fixed, clean SaaS price
// points (X.99 / X.49) shown to non-Russian-language visitors so a EN/FR/
// IT/ZH reader isn't shown a ruble figure they have no intuition for.
// If the RUB price changes, update the matching EUR entry by hand — there's
// no automatic link between them, same manual-sync convention already used
// between org.js/autoRenew.js/team/page.tsx for the actual billed amount.
//
// Actual billing (what a card is charged) always happens in RUB via
// centrio-api — this file only controls what number is *printed* on the
// page for a given language, never what gets charged.
export interface DualPrice {
  rub: string
  eur: string
}

export const PRICE = {
  free: { rub: '0 ₽', eur: '0 €' },
  proMonthly: { rub: '199 ₽', eur: '2.99 €' },
  proAnnualPerMonth: { rub: '133 ₽', eur: '1.99 €' },
  proAnnualTotal: { rub: '1 590 ₽', eur: '23.90 €' },
  proMonthlyTotalStrike: { rub: '2 388 ₽', eur: '35.90 €' },
  // TEAM Старт — kept in sync by hand with SEAT_PLANS in centrio-api's
  // src/routes/org.js + src/cron/autoRenew.js and the web app's
  // src/app/team/page.tsx (2026-09-29: 389₽/349₽ (billing: SEAT_PLANS in org.js)).
  teamMonthly: { rub: '389 ₽', eur: '8 €' },
  teamAnnual: { rub: '349 ₽', eur: '7 €' },
} as const

/** Renders a DualPrice for the given language — 'ru' shows rubles, anything else shows euros. */
export function priceFor(price: DualPrice, lang: string): string {
  return lang === 'ru' ? price.rub : price.eur
}

// Numeric per-seat prices for the TEAM seat counter (needs to multiply by
// seat count, so a formatted DualPrice string above isn't enough here).
// Same 2026-09-29 389₽/349₽ figures as PRICE.teamMonthly/teamAnnual, just
// as numbers.
export const TEAM_SEAT_PRICE = {
  monthly: { rub: 389, eur: 8 },
  annual: { rub: 349, eur: 7 },
} as const

// TEAM Ultra (2026-12-08): TEAM seat + Centrio VPN on 5 devices for every employee, rubles only.
// Kept in sync by hand with TEAM_ULTRA_SEAT_PLANS in centrio-api's src/lib/team-ultra-plan.js (688 = 389 + 299;
// a year is 598/mo = 349 + 249, billed 7176 ₽ a seat).
export const TEAM_ULTRA_SEAT_PRICE = {
  monthly: { rub: 688 },
  annual: { rub: 598 },
} as const

export const TEAM_MIN_SEATS = 5
export const TEAM_MAX_SEATS_SELF_SERVICE = 49

/** Formats a computed seat-counter total in the given language's currency. */
export function formatTotal(amount: number, lang: string): string {
  return lang === 'ru'
    ? `${Math.round(amount).toLocaleString('ru-RU')} ₽`
    : `${amount.toFixed(2)} €`
}
