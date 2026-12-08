// Cron-задача для автопродления подписок
// Запускается в src/cron/autoRenew.js на сервере

const cron = require('node-cron')
const axios = require('axios')
const { setTimeout: delay } = require('node:timers/promises')
const { v4: uuidv4 } = require('uuid')
const prisma = require('../utils/prisma')
const { settleStoredProPayment } = require('../lib/network-paid-coverage')
const { reserveProAutoRenewal } = require('../lib/network-renewal-guard')
const { sendAutoRenewFailedEmail, sendOrgSeatsRenewFailedEmail } = require('../lib/email')
const { renewalPricePerSeat, ultraCoversPeriod, TEAM_PLAN } = require('../lib/team-ultra-plan')

const YK_SHOP   = process.env.YUKASSA_SHOP_ID
const YK_SECRET = process.env.YUKASSA_SECRET_KEY
const YK_API    = 'https://api.yookassa.ru/v3'
const PRO_RENEWAL_RETRY_WINDOW_MS = 60_000
const PRO_RENEWAL_CREATE_REJECTIONS = {
  400: 'invalid_request',
  401: 'invalid_credentials',
  403: 'forbidden',
  404: 'not_found',
  429: 'too_many_requests',
}
const PRO_RENEWAL_TRANSPORT_ERRORS = new Set([
  'ECONNABORTED', 'ECONNRESET', 'ECONNREFUSED', 'EPIPE', 'ETIMEDOUT', 'EAI_AGAIN', 'ENETUNREACH', 'ERR_NETWORK',
])

function ykAuth () { return { username: YK_SHOP, password: YK_SECRET } }

function proRenewalReservationWhere({ user, payment, logId }) {
  return { id: logId, userId: user.id, paymentId: payment.id, status: 'RESERVED' }
}

async function closeRejectedProRenewal(reservation) {
  const marker = proRenewalReservationWhere(reservation)
  return prisma.$transaction(async tx => {
    // The webhook and checkout use the same user lock.
    const [account] = await tx.$queryRaw`SELECT "id" FROM "User" WHERE "id" = ${marker.userId} FOR UPDATE`
    if (!account || !await tx.autoRenewLog.findFirst({ where: marker, select: { id: true } })) return false

    const closed = await tx.payment.updateMany({
      where: { id: marker.paymentId, userId: account.id, provider: 'yookassa', plan: 'PRO', currency: 'RUB',
        orgId: null, providerPayId: null, status: 'PENDING' },
      data: { status: 'CANCELLED' },
    })
    if (closed.count !== 1) return false

    const recorded = await tx.autoRenewLog.updateMany({ where: marker, data: { status: 'CREATE_REJECTED' } })
    if (recorded.count !== 1) throw new Error('PRO renewal rejection lost its reservation')
    return true
  })
}

async function createProRenewalPayment(reservation, request) {
  const options = {
    auth: ykAuth(),
    headers: { 'Idempotence-Key': reservation.payment.id },
    timeout: 12_000,
    maxRedirects: 0,
  }
  const startedAt = Date.now()
  try {
    return await axios.post(YK_API + '/payments', request, options)
  } catch (error) {
    if (!axios.isAxiosError(error)) throw error
    const { response } = error
    if (response) {
      const { status, data } = response
      const rejectionCode = PRO_RENEWAL_CREATE_REJECTIONS[status]
      const basicAuthRejection = status === 401 && data?.code === undefined &&
        data?.parameter === 'Authorization' && typeof data.description === 'string' && data.description.trim()
      if (data?.type === 'error' && typeof data.id === 'string' && data.id.trim() &&
          ((rejectionCode && data.code === rejectionCode) || basicAuthRejection)) {
        if (await closeRejectedProRenewal(reservation)) {
          console.warn('[AutoRenew] PRO renewal payment creation rejected')
        }
        return null
      }
      if (!(status >= 500 && status < 600)) throw error
    } else if (!PRO_RENEWAL_TRANSPORT_ERRORS.has(error.code)) {
      throw error
    }

    // Once creation is uncertain, only a payment response or webhook can
    // settle the reservation. Retry once with the identical payload and key.
    await delay(1000)
    const elapsed = Date.now() - startedAt
    if (elapsed < 0 || elapsed >= PRO_RENEWAL_RETRY_WINDOW_MS) throw error
    return axios.post(YK_API + '/payments', request, options)
  }
}

async function runAutoRenew () {
  const now = new Date()
  const deadline = new Date(now.getTime() + 3 * 24 * 60 * 60 * 1000)
  const candidates = await prisma.user.findMany({
    where: { plan: 'PRO', autoRenew: true, autoRenewPayMethodId: { not: null }, planExpiresAt: { lte: deadline, gt: now } },
    select: { id: true },
  })

  for (const { id: userId } of candidates) {
    let reservation
    try {
      reservation = await reserveProAutoRenewal(prisma, { userId, now, deadline })
      if (!reservation) continue
      const { user, payment, logId } = reservation
      const { id: paymentId, months } = payment
      const amount = payment.amount.toFixed(2)
      const label = months === 12 ? 'Centrio Pro — 1 год (автопродление)' : 'Centrio Pro — 1 месяц (автопродление)'
      const response = await createProRenewalPayment(reservation, {
        amount: { value: amount, currency: 'RUB' },
        capture: true,
        description: label,
        payment_method_id: user.autoRenewPayMethodId,
        metadata: { userId, plan: 'PRO', months, autoRenew: true, autoRenewPaymentId: paymentId },
        receipt: {
          customer: { email: user.email },
          items: [{ description: label, quantity: '1.00', amount: { value: amount, currency: 'RUB' },
            vat_code: 1, payment_mode: 'full_payment', payment_subject: 'service' }],
        },
      })
      if (response === null) continue
      const { data: yk } = response
      if (typeof yk?.id !== 'string' || !yk.id || !['succeeded', 'pending', 'waiting_for_capture', 'canceled'].includes(yk.status) ||
          yk.amount?.currency !== 'RUB' || yk.amount?.value !== amount || yk.metadata?.autoRenewPaymentId !== paymentId) {
        throw new Error('Unverified PRO renewal response')
      }

      await prisma.payment.updateMany({
        where: { id: paymentId, userId, providerPayId: null, status: 'PENDING' }, data: { providerPayId: yk.id },
      })
      const stored = await prisma.payment.findUnique({ where: { id: paymentId } })
      if (stored?.providerPayId !== yk.id) throw new Error('PRO renewal identity mismatch')

      if (yk.status === 'succeeded') {
        const { status } = await settleStoredProPayment({ prisma, payment: stored, providerPayment: yk, recordAutoRenew: false })
        if (!['settled', 'already_processed'].includes(status)) throw new Error('PRO renewal settlement pending')
      } else if (yk.status === 'canceled') {
        const cancelled = await prisma.payment.updateMany({
          where: { id: paymentId, userId, providerPayId: yk.id, status: 'PENDING' }, data: { status: 'CANCELLED' },
        })
        if (cancelled.count === 1) {
          sendAutoRenewFailedEmail(user, yk.cancellation_details?.reason || 'payment declined')
            .catch(() => console.warn('[AutoRenew] Could not send PRO renewal status'))
        }
      }
      await prisma.autoRenewLog.update({ where: { id: logId }, data: { status: yk.status } })
    } catch {
      console.warn('[AutoRenew] PRO renewal needs reconciliation')
      if (reservation) await prisma.autoRenewLog.updateMany({ where: proRenewalReservationWhere(reservation),
        data: { status: 'RECONCILIATION_REQUIRED' } }).catch(() => {})
    }
  }

  const expired = await prisma.user.updateMany({
    where: { plan: 'PRO', planExpiresAt: { lt: now } },
    data: { plan: 'FREE', autoRenew: false },
  })
  if (expired.count > 0) console.log('[AutoRenew] Downgraded ' + expired.count + ' expired PRO users to FREE')
}

// Корпоративная версия (TEAM) — Phase 1 seat auto-renew (см. Obsidian →
// Centrio → Корпоративная версия). Mirrors runAutoRenew() above almost
// exactly (same YooKassa saved-payment-method flow, same 24h dedupe window,
// same soft-failure vs. hard-error split) but operates on Organization rows
// instead of User rows, and logs to OrgAuditLog instead of AutoRenewLog —
// AutoRenewLog.userId is a required field in the current schema, so reusing
// it here would need its own migration; OrgAuditLog already exists for
// exactly this per-org activity trail and the org's OWNER can see renewal
// attempts there via GET /api/org/:orgId/audit.
async function runOrgSeatAutoRenew () {
  console.log('[AutoRenew] Checking organization seats...')

  const now      = new Date()
  const deadline = new Date(now.getTime() + 3 * 24 * 60 * 60 * 1000) // +3 дня

  const orgs = await prisma.organization.findMany({
    where: {
      autoRenewSeats: true,
      autoRenewPayMethodId: { not: null },
      seatsExpiresAt: { lte: deadline, gt: now }
    },
    include: {
      owner: { select: { id: true, email: true, name: true } },
      payments: {
        where: { status: 'SUCCEEDED', orgId: { not: null } },
        orderBy: { createdAt: 'desc' },
        take: 1,
        select: { months: true, seats: true }
      }
    }
  })

  console.log('[AutoRenew] Found ' + orgs.length + ' organizations to renew seats for')

  for (const org of orgs) {
    try {
      const lastPayment = org.payments[0]
      const months = lastPayment?.months || 1
      const seats  = lastPayment?.seats || org.seatLimit
      // Same TEAM Старт per-seat pricing as landing/org-routes.js's
      // SEAT_PLANS — kept in sync manually since this file and org-routes.js
      // are deployed as separate route/cron modules (see deploy-path notes
      // in both files); if pricing changes, update both.
      // TEAM Ultra (2026-12-08): a team whose VPN covers the period it renews keeps the VPN — 688 ₽ / 598 ₽×12.
      const ultra = org.autoRenewUltra === true && ultraCoversPeriod(org, now)
      const pricePerSeat = renewalPricePerSeat({ autoRenewUltra: ultra }, months) // as SEAT_PLANS in routes/org.js
      const amount = (pricePerSeat * seats).toFixed(2)
      const product = ultra ? 'Centrio TEAM Ultra' : 'Centrio TEAM Старт'
      const label  = months === 12
        ? `${product} — ${seats} мест, 1 год (автопродление)`
        : `${product} — ${seats} мест, 1 месяц (автопродление)`

      const recentLog = await prisma.orgAuditLog.findFirst({
        where: {
          orgId: org.id,
          action: { startsWith: 'seats.autorenew' },
          createdAt: { gt: new Date(now.getTime() - 24 * 60 * 60 * 1000) }
        }
      })
      if (recentLog) {
        console.log('[AutoRenew] Skipping org ' + org.id + ' — already attempted in 24h')
        continue
      }

      const ikey = uuidv4()
      const { data: yk } = await axios.post(`${YK_API}/payments`, {
        amount:            { value: amount, currency: 'RUB' },
        capture:           true,
        description:       label,
        payment_method_id: org.autoRenewPayMethodId,
        metadata:          { orgId: org.id, plan: 'TEAM', seats, months, autoRenew: true, ...(ultra ? { teamPlan: TEAM_PLAN.ULTRA } : {}) },
        receipt: {
          customer: { email: org.owner.email },
          items: [{
            description:     label,
            quantity:        '1.00',
            amount:          { value: amount, currency: 'RUB' },
            vat_code:        1,
            payment_mode:    'full_payment',
            payment_subject: 'service'
          }]
        }
      }, {
        auth:    ykAuth(),
        headers: { 'Idempotence-Key': ikey }
      })

      await prisma.payment.create({
        data: {
          userId:        org.ownerId,
          amount:        parseFloat(amount),
          currency:      'RUB',
          status:        yk.status === 'succeeded' ? 'SUCCEEDED' : 'PENDING',
          provider:      'yookassa',
          providerPayId: yk.id,
          plan:          'TEAM',
          months,
          orgId:         org.id,
          seats,
          teamPlan:      ultra ? TEAM_PLAN.ULTRA : null
        }
      })

      if (yk.status === 'succeeded') {
        const base = org.seatsExpiresAt && org.seatsExpiresAt > now ? org.seatsExpiresAt : now
        const exp  = new Date(base)
        exp.setMonth(exp.getMonth() + months)
        await prisma.organization.update({ where: { id: org.id }, data: { seatsExpiresAt: exp, ...(ultra ? { ultraUntil: exp } : {}) } })
        await prisma.orgAuditLog.create({
          data: { orgId: org.id, actorUserId: org.ownerId, action: 'seats.autorenew.success', metaJson: { seats, months, expiresAt: exp, ...(ultra ? { teamPlan: TEAM_PLAN.ULTRA } : {}) } }
        })
        console.log('[AutoRenew] Renewed seats for org ' + org.id + ' until ' + exp.toISOString())
      } else if (yk.status === 'canceled') {
        // Soft failure (e.g. declined card) — same YooKassa behavior as the
        // personal-plan branch above: a normal response, not a thrown error.
        console.log('[AutoRenew] Seat payment declined for org ' + org.id + ' status=' + yk.status)
        await prisma.orgAuditLog.create({
          data: { orgId: org.id, actorUserId: org.ownerId, action: 'seats.autorenew.failed', metaJson: { reason: yk.cancellation_details?.reason || 'payment declined' } }
        })
        sendOrgSeatsRenewFailedEmail(org.owner, org.name, yk.cancellation_details?.reason || 'payment declined')
          .catch(e => console.error('[AutoRenew] org failure email send failed:', e.message))
      } else {
        console.log('[AutoRenew] Seat payment created for org ' + org.id + ' status=' + yk.status)
      }
    } catch (err) {
      console.error('[AutoRenew] Error for org ' + org.id + ':', err.response?.data || err.message)
      await prisma.orgAuditLog.create({
        data: { orgId: org.id, actorUserId: org.ownerId, action: 'seats.autorenew.error', metaJson: { error: String(err.message).slice(0, 200) } }
      }).catch(() => {})
      sendOrgSeatsRenewFailedEmail(org.owner, org.name, err.response?.data?.description || err.message)
        .catch(e => console.error('[AutoRenew] org failure email send failed:', e.message))
    }
  }

  // Понизить организации с истёкшими местами и без автопродления — членство
  // и данные не удаляются (Phase 1 намеренно не реализует блокировку
  // доступа участников при истечении, это UI-предупреждение уровня Phase 2+
  // вместе с остальной org-policy механикой), но autoRenewSeats/токен оплаты
  // сбрасываются так же, как это делается для личных PRO-подписок выше.
  const expiredOrgs = await prisma.organization.updateMany({
    where: { seatsExpiresAt: { lt: now }, autoRenewSeats: true },
    data:  { autoRenewSeats: false }
  })
  if (expiredOrgs.count > 0) {
    console.log('[AutoRenew] Disabled auto-renew for ' + expiredOrgs.count + ' expired organizations')
  }
}

function startAutoRenewCron () {
  // Каждый день в 10:00 UTC
  cron.schedule('0 10 * * *', async () => {
    try { await runAutoRenew() }
    catch (e) { console.error('[AutoRenew] Cron error:', e.message) }
    try { await runOrgSeatAutoRenew() }
    catch (e) { console.error('[AutoRenew] Org seats cron error:', e.message) }
  })
  console.log('[AutoRenew] Cron scheduled: daily at 10:00 UTC')
}

module.exports = { startAutoRenewCron, runAutoRenew, runOrgSeatAutoRenew }
