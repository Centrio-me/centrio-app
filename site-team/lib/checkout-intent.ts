export type CheckoutPeriod = 'monthly' | 'annual'
// 'team-ultra' (2026-12-08): TEAM seats with Centrio VPN, bought in the team cabinet like 'team'.
export type CheckoutIntent = { plan: 'pro' | 'ultra' | 'team' | 'team-ultra'; period: CheckoutPeriod }
export const isTeamIntent = (intent?: CheckoutIntent | null) => intent?.plan === 'team' || intent?.plan === 'team-ultra'

type SearchParams = Pick<URLSearchParams, 'getAll'>
type CheckoutStorage = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>

const OAUTH_CHECKOUT_KEY = 'centrioOAuthCheckout'
const EMAIL_CHECKOUT_COOKIE = 'centrioEmailCheckout'
const OAUTH_CHECKOUT_TTL_MS = 30 * 60_000

function readPeriod(value: unknown): CheckoutPeriod | null {
  return value === 'monthly' || value === 'annual' ? value : null
}

function singleValue(params: SearchParams, key: string): string | null {
  const values = params.getAll(key)
  return values.length === 1 ? values[0] : null
}

function parseIntent(plan: unknown, period: unknown): CheckoutIntent | null {
  const validPeriod = readPeriod(period)
  if ((plan !== 'pro' && plan !== 'ultra' && plan !== 'team' && plan !== 'team-ultra') || !validPeriod) return null
  return { plan, period: validPeriod }
}

export function readCheckoutIntent(params: SearchParams): CheckoutIntent | null {
  return parseIntent(singleValue(params, 'plan'), singleValue(params, 'period'))
}

export function getPricingPeriod(params: SearchParams, fallback: CheckoutPeriod): CheckoutPeriod {
  return readPeriod(singleValue(params, 'period')) ?? fallback
}

export function checkoutAuthPath(page: 'login' | 'register', lang: string, intent?: CheckoutIntent | null): string {
  const path = `${lang === 'en' ? '/en' : ''}/auth/${page}`
  return intent ? `${path}?${new URLSearchParams(intent)}` : path
}

export function checkoutDestination(lang: string, intent?: CheckoutIntent | null): string {
  const base = lang === 'en' ? '/en' : ''
  if (!intent) return `${base}/dashboard`

  const isTeam = isTeamIntent(intent)
  const query = new URLSearchParams({ tab: isTeam ? 'billing' : 'subscription', ...intent })
  return `${base}/${isTeam ? 'team' : 'dashboard'}?${query}`
}

export function checkoutLoginAfterUnauthorized(pathname: string, search: string): string | null {
  const english = pathname === '/en' || pathname.startsWith('/en/')
  const path = (english ? pathname.slice(3) : pathname).replace(/\/$/, '')
  if (path === '/auth' || path.startsWith('/auth/')) return null

  const intent = readCheckoutIntent(new URLSearchParams(search))
  const matchesCabinet = path === '/team' ? isTeamIntent(intent) : path === '/dashboard' && !!intent && !isTeamIntent(intent)
  return checkoutAuthPath('login', english ? 'en' : 'ru', matchesCabinet ? intent : null)
}

export function rememberOAuthCheckout(storage: CheckoutStorage, intent: CheckoutIntent | null, lang: string, now = Date.now()): void {
  try {
    if (intent) storage.setItem(OAUTH_CHECKOUT_KEY, JSON.stringify({ ...intent, lang: lang === 'en' ? 'en' : 'ru', rememberedAt: now }))
    else storage.removeItem(OAUTH_CHECKOUT_KEY)
  } catch { /* Signing in still works with browser storage disabled. */ }
}

function readOAuthCheckout(storage: CheckoutStorage, now: number, consume: boolean): { intent: CheckoutIntent; lang: 'ru' | 'en' } | null {
  try {
    const raw = storage.getItem(OAUTH_CHECKOUT_KEY)
    if (!raw) return null
    if (consume) storage.removeItem(OAUTH_CHECKOUT_KEY)
    const saved: unknown = JSON.parse(raw)
    if (!saved || typeof saved !== 'object' || !('plan' in saved) || !('period' in saved) || !('rememberedAt' in saved) || !('lang' in saved)) return null
    if (typeof saved.rememberedAt !== 'number' || !Number.isFinite(saved.rememberedAt) || saved.rememberedAt > now || now - saved.rememberedAt >= OAUTH_CHECKOUT_TTL_MS) return null
    const intent = parseIntent(saved.plan, saved.period)
    return intent ? { intent, lang: saved.lang === 'en' ? 'en' : 'ru' } : null
  } catch { return null }
}

export function takeOAuthCheckout(storage: CheckoutStorage, now = Date.now()): string | null {
  const saved = readOAuthCheckout(storage, now, true)
  return saved ? checkoutDestination(saved.lang, saved.intent) : null
}

export function getOAuthCheckoutRetry(storage: CheckoutStorage, now = Date.now()): string | null {
  const saved = readOAuthCheckout(storage, now, false)
  return saved ? checkoutAuthPath('login', saved.lang, saved.intent) : null
}

export function rememberBrowserOAuthCheckout(intent: CheckoutIntent | null, lang: string): void {
  try { rememberOAuthCheckout(window.sessionStorage, intent, lang) } catch { /* Storage may be disabled. */ }
}

export function takeBrowserOAuthCheckout(): string | null {
  try { return takeOAuthCheckout(window.sessionStorage) } catch { return null }
}

export function getBrowserOAuthCheckoutRetry(): string | null {
  try { return getOAuthCheckoutRetry(window.sessionStorage) } catch { return null }
}

export function writeEmailCheckout(intent: CheckoutIntent | null): void {
  try {
    const value = intent ? encodeURIComponent(new URLSearchParams(intent).toString()) : ''
    const age = intent ? OAUTH_CHECKOUT_TTL_MS / 1000 : 0
    const secure = window.location.protocol === 'https:' ? '; Secure' : ''
    document.cookie = `${EMAIL_CHECKOUT_COOKIE}=${value}; Path=/; Max-Age=${age}; SameSite=Lax${secure}`
  } catch { /* Continue registration when cookies are disabled. */ }
}

export function takeEmailCheckout(): CheckoutIntent | null {
  try {
    const prefix = `${EMAIL_CHECKOUT_COOKIE}=`
    const value = document.cookie.split('; ').find((cookie) => cookie.startsWith(prefix))
    if (!value) return null
    writeEmailCheckout(null)
    return readCheckoutIntent(new URLSearchParams(decodeURIComponent(value.slice(prefix.length))))
  } catch { return null }
}
