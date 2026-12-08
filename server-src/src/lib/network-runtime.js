const { createNetworkPaymentIntegration } = require('./network-payment-integration')
const { createNetworkProAccess } = require('./network-pro-access')
const { createNetworkPaymentRouter } = require('../routes/network-payments')
const { getHexVerifiedCatalog } = require('./hex-verified-runtime')
const { publicHexCatalog } = require('./hex-profile-key')
const { createNetworkReconciler } = require('./network-reconcile-worker')

const ACCOUNT_ID = /^[a-z0-9][a-z0-9_-]{0,127}$/i
const POLL_INTERVAL_MS = 15_000
const MAX_CATALOG_AGE_MS = 360_000

function scopeAccounts(scope, mode, accountIds) {
  if (scope === 'public') {
    if (mode !== 'live') throw new TypeError('Public PRO Ultra requires live mode')
    if (accountIds.length) throw new TypeError('Public PRO Ultra cannot use a pilot account list')
    return null
  }
  if (scope !== 'pilot') throw new TypeError('Invalid PRO Ultra scope')
  const allowed = new Set(accountIds)
  if (!allowed.size || allowed.size > 100 || [...allowed].some(id => typeof id !== 'string' || !ACCOUNT_ID.test(id))) {
    throw new TypeError('PRO Ultra needs a restricted pilot account list')
  }
  return allowed
}

function networkPlanSettings(env) {
  const mode = env.CENTRIO_PRO_ULTRA_MODE
  if (!mode) return null
  if (!['test', 'live'].includes(mode)) throw new TypeError('Invalid PRO Ultra mode')
  const scope = env.CENTRIO_PRO_ULTRA_SCOPE || 'pilot'
  const accountIds = (env.CENTRIO_PRO_ULTRA_PILOT_ACCOUNTS || '').split(',').map(id => id.trim()).filter(Boolean)
  scopeAccounts(scope, mode, accountIds)
  const checkout = env.CENTRIO_PRO_ULTRA_CHECKOUT_ENABLED
  if (checkout && !['true', 'false'].includes(checkout)) throw new TypeError('Invalid PRO Ultra checkout setting')
  return {
    mode, scope, accountIds, checkoutEnabled: checkout === 'true',
    allowPilotRefund: env.CENTRIO_PRO_ULTRA_PILOT_REFUNDS === 'true',
    allowPublicRefund: env.CENTRIO_PRO_ULTRA_SELF_SERVICE_REFUNDS === 'true',
  }
}

function attachNetworkPlan(app, {
  workflow, prisma, authenticate, isTeamMember, scope = 'pilot', accountIds = [], checkoutEnabled = false,
  allowPilotRefund, allowPublicRefund, readCatalogHealth, clock = () => new Date(), teamUltra = null,
}) {
  const allowed = scopeAccounts(scope, workflow.mode, accountIds)
  const isInScope = user => !!user?.id && (!allowed || allowed.has(user.id))
  const canCheckout = async () => {
    if (checkoutEnabled !== true) return false
    if (workflow.mode === 'test') return true
    const snapshot = publicHexCatalog(await readCatalogHealth?.())
    const age = clock().getTime() - snapshot?.checkedAt
    return !!snapshot?.keys.length && age >= 0 && age < MAX_CATALOG_AGE_MS
  }
  const grant = workflow.adminGrant
  const allowedGrant = input => isInScope({ id: input.userId })
  if (grant) {
    app.locals.adminNetworkGrant = {
      quote: input => allowedGrant(input) ? grant.quote(input) : { status: 'account_unavailable' },
      request: input => allowedGrant(input) ? grant.request(input) : { status: 'account_unavailable' },
    }
  }
  const { read, profile } = createNetworkProAccess({ prisma, mode: workflow.mode, clock })
  app.locals.networkPlan = {
    // TEAM Ultra (2026-12-08): a seat holder of a team that pays the VPN gets proUltra from the team.
    profile: user => teamUltra?.profile(user, clock().getTime()) ?? (isInScope(user) ? profile(user) : { ...user, proUltra: null }),
    async featureUser(user) {
      if (!isInScope(user)) return user
      try { return await read(user) }
      catch { return user }
    },
    handleCashierNotification: workflow.handleCashierNotification,
  }
  app.use('/api/payments/ultra', createNetworkPaymentRouter({
    authenticate, workflow, readCatalogHealth, liveReady: true, isInScope, canCheckout,
    eligible: async user => !await isTeamMember(user.id),
    allowRefund: () => (scope === 'pilot' ? allowPilotRefund : allowPublicRefund) === true,
  }))
  const run = createNetworkReconciler({ prisma, workflow, clock, ...(allowed && { userIds: [...allowed] }) })
  if (!grant) return run
  return async () => {
    const [result] = await Promise.all([run(), grant.reconcile(isInScope)])
    return result
  }
}

function startNetworkPlan(app, { prisma, authenticate, isTeamMember, env = process.env }) {
  const settings = networkPlanSettings(env)
  if (!settings) return null
  const { mode } = settings
  const { readNetworkPaidCoverage } = require('./network-paid-coverage')
  const catalog = getHexVerifiedCatalog(env)
  // Before the PRO Ultra router: its GET /access answers TEAM Ultra employees and passes everyone else on.
  const teamUltra = require('./team-ultra-runtime').attachTeamUltra(app, {
    prisma, authenticate, env, readCatalogHealth: () => catalog?.read() ?? null, publicCatalog: publicHexCatalog,
  })
  const run = attachNetworkPlan(app, {
    ...settings, prisma, authenticate, isTeamMember, teamUltra,
    readCatalogHealth: () => catalog?.read() ?? null,
    workflow: createNetworkPaymentIntegration({
      mode, prisma, readPaidCoverage: readNetworkPaidCoverage,
      cashierOptions: {
        shopId: env.CENTRIO_PRO_ULTRA_SHOP_ID,
        secretKey: env.CENTRIO_PRO_ULTRA_CASHIER_KEY,
        returnUrl: env.CENTRIO_PRO_ULTRA_RETURN_URL,
      },
      hexOptions: {
        apiKey: env.CENTRIO_PRO_ULTRA_HEX_KEY,
        planIds: { '30d': env.CENTRIO_PRO_ULTRA_HEX_MONTH, year: env.CENTRIO_PRO_ULTRA_HEX_YEAR },
      },
    }),
  })
  let running = false
  const timer = setInterval(async () => {
    if (running) return
    running = true
    try { await run() }
    catch { console.warn('[PRO Ultra] could not check open orders') }
    finally { running = false }
  }, POLL_INTERVAL_MS)
  timer.unref()
  return () => clearInterval(timer)
}

module.exports = { attachNetworkPlan, networkPlanSettings, startNetworkPlan }
