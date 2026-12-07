'use strict'

// What happens to a user's plan when a PRO payment is refunded (audit 2026-12-07).
// A refund used to mark the payment REFUNDED and switch off auto-renew, but left
// plan/planExpiresAt untouched: pay, refund, and keep PRO. The refunded period is
// now taken back; if nothing paid is left, the user goes back to FREE.

function planAfterRefund(user, payment, now = new Date()) {
  if (!user || user.plan !== 'PRO' || !user.planExpiresAt) return null
  const months = Number(payment && payment.months) || 0
  const days = Number(payment && payment.days) || 0
  if (months <= 0 && days <= 0) return null
  const exp = new Date(user.planExpiresAt)
  if (months > 0) exp.setMonth(exp.getMonth() - months)
  if (days > 0) exp.setDate(exp.getDate() - days)
  if (exp > now) return { plan: 'PRO', planExpiresAt: exp, autoRenew: false }
  return { plan: 'FREE', planExpiresAt: exp, autoRenew: false }
}

module.exports = { planAfterRefund }
