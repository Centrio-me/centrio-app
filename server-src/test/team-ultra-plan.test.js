const test = require('node:test')
const assert = require('node:assert/strict')
const {
    planUltraSeats, planUltraUpgrade, computeUltraCredit, ultraEndsAt, ultraCoversPeriod, renewalPricePerSeat
} = require('../src/lib/team-ultra-plan')

const DAY = 24 * 60 * 60 * 1000
const now = new Date('2026-12-08T10:00:00Z')
const at = days => new Date(now.getTime() + days * DAY)
const TEAM_SEATS = {
    month: { pricePerSeat: '389.00', months: 1, label: 'TEAM 1 месяц' },
    year: { pricePerSeat: '4188.00', months: 12, label: 'TEAM 1 год' }
}

test('a new team chooses TEAM Ultra and pays 688 ₽ a seat a month, 7176 ₽ a year', () => {
    const org = { seatLimit: 0, seatsExpiresAt: null, ultraUntil: null }
    const month = planUltraSeats(org, { mode: 'new', seats: 5 }, { wantsUltra: true, period: 'month', teamSeatPlans: TEAM_SEATS }, now)
    assert.equal(month.teamPlan, 'ULTRA')
    assert.equal(month.unitPrice, 688)
    const year = planUltraSeats(org, { mode: 'new', seats: 5 }, { wantsUltra: true, period: 'year', teamSeatPlans: TEAM_SEATS }, now)
    assert.equal(year.unitPrice, 7176)
    const plain = planUltraSeats(org, { mode: 'new', seats: 5 }, { wantsUltra: false, period: 'month', teamSeatPlans: TEAM_SEATS }, now)
    assert.equal(plain.teamPlan, null)
    assert.equal(plain.unitPrice, 389)
})

test('seats added to an Ultra team are Ultra seats, whatever the owner picked', () => {
    const org = { seatLimit: 5, seatsExpiresAt: at(20), ultraUntil: at(20) }
    const add = planUltraSeats(org, { mode: 'add', seats: 2 }, { wantsUltra: false, period: 'month', teamSeatPlans: TEAM_SEATS }, now)
    assert.equal(add.teamPlan, 'ULTRA')
    assert.equal(add.unitPrice, 688)
})

test('seats added to a plain TEAM team stay TEAM seats', () => {
    const org = { seatLimit: 5, seatsExpiresAt: at(20), ultraUntil: null }
    const add = planUltraSeats(org, { mode: 'add', seats: 2 }, { wantsUltra: true, period: 'month', teamSeatPlans: TEAM_SEATS }, now)
    assert.equal(add.teamPlan, null)
    assert.equal(add.unitPrice, 389)
})

test('renewing a plain TEAM period as Ultra asks to add the VPN to the paid days first', () => {
    const org = { seatLimit: 5, seatsExpiresAt: at(20), ultraUntil: null }
    const renew = planUltraSeats(org, { mode: 'renew', seats: 5 }, { wantsUltra: true, period: 'month', teamSeatPlans: TEAM_SEATS }, now)
    assert.match(renew.error, /VPN/)
})

test('upgrading a paid TEAM period costs 299 ₽ a seat a month for the days left', () => {
    const org = { seatLimit: 5, seatsExpiresAt: at(15), ultraUntil: null }
    const up = planUltraUpgrade(org, now)
    assert.equal(up.seats, 5)
    assert.equal(up.days, 15)
    assert.equal(up.amount, (5 * 299 / 2).toFixed(2))
})

test('upgrading a yearly period uses the yearly VPN rate', () => {
    const org = { seatLimit: 10, seatsExpiresAt: at(365), ultraUntil: null }
    const up = planUltraUpgrade(org, now)
    assert.equal(up.amount, (10 * 2988).toFixed(2))
})

test('there is nothing to upgrade without paid seats or when the VPN already covers the period', () => {
    assert.match(planUltraUpgrade({ seatLimit: 5, seatsExpiresAt: null }, now).error, /оплатите/)
    assert.match(planUltraUpgrade({ seatLimit: 5, seatsExpiresAt: at(10), ultraUntil: at(10) }, now).error, /уже/)
})

test('the VPN ends with the seats even if ultraUntil says later, and is off once the seats lapse', () => {
    assert.equal(ultraEndsAt({ seatsExpiresAt: at(5), ultraUntil: at(30) }, now).getTime(), at(5).getTime())
    assert.equal(ultraEndsAt({ seatsExpiresAt: at(-1), ultraUntil: at(30) }, now), null)
    assert.equal(ultraEndsAt({ seatsExpiresAt: at(5), ultraUntil: at(-1) }, now), null)
    assert.equal(ultraCoversPeriod({ seatsExpiresAt: at(5), ultraUntil: at(3) }, now), false)
})

test('a succeeded Ultra payment moves the VPN end with the seats and turns on Ultra renewal', () => {
    const org = { seatsExpiresAt: at(3), ultraUntil: at(3) }
    const credit = { seatsExpiresAt: at(33), seatLimit: 5 }
    assert.deepEqual(computeUltraCredit(org, { teamPlan: 'ULTRA', days: 0 }, credit, false), { ultraUntil: at(33), autoRenewUltra: true })
    assert.deepEqual(computeUltraCredit(org, { teamPlan: 'ULTRA', days: null }, credit, true), { ultraUntil: at(33), autoRenewUltra: true })
    assert.deepEqual(computeUltraCredit(org, { teamPlan: 'ULTRA', days: 3 }, credit, false), {})
    assert.deepEqual(computeUltraCredit(org, { teamPlan: 'ULTRA_UPGRADE', days: 3 }, credit, false), { ultraUntil: at(3), autoRenewUltra: true })
})

test('a plain TEAM renewal keeps the VPN only to the end of the days already paid for', () => {
    const org = { seatsExpiresAt: at(3), ultraUntil: at(3) }
    const credit = { seatsExpiresAt: at(33), seatLimit: 5 }
    assert.deepEqual(computeUltraCredit(org, { teamPlan: null, days: 0 }, credit, false), { autoRenewUltra: false })
    assert.deepEqual(computeUltraCredit(org, { teamPlan: null, days: 0 }, credit, true), {})
})

test('auto-renewal charges the Ultra price only for teams that chose it', () => {
    assert.equal(renewalPricePerSeat({ autoRenewUltra: true }, 1), 688)
    assert.equal(renewalPricePerSeat({ autoRenewUltra: true }, 12), 7176)
    assert.equal(renewalPricePerSeat({ autoRenewUltra: false }, 1), 389)
    assert.equal(renewalPricePerSeat({}, 12), 4188)
})

test('login/me carry proUltra for a seat holder of a TEAM Ultra team only', () => {
    const { teamUltraProfile } = require('../src/lib/team-ultra-runtime')
    const until = new Date(now.getTime() + 5 * DAY).toISOString()
    const holder = { id: 'u1', orgSummary: { orgProSeat: true, orgUltraUntil: until } }
    assert.deepEqual(teamUltraProfile(holder, now.getTime()).proUltra, { expiresAt: until, team: true })
    assert.equal(teamUltraProfile({ id: 'u2', orgSummary: { orgProSeat: false, orgUltraUntil: until } }, now.getTime()), null)
    assert.equal(teamUltraProfile({ id: 'u3', orgSummary: { orgProSeat: true, orgUltraUntil: null } }, now.getTime()), null)
    assert.equal(teamUltraProfile({ id: 'u4', orgSummary: null }, now.getTime()), null)
})

test('the team journal names TEAM Ultra payments', () => {
    const { describeOrgAudit } = require('../src/lib/org-audit-text')
    const up = describeOrgAudit({ action: 'seats.purchase', metaJson: { mode: 'ultra-upgrade', seats: 5, days: 12 } }, () => null)
    assert.match(up.title, /TEAM Ultra/)
    assert.equal(describeOrgAudit({ action: 'seats.purchase', metaJson: { mode: 'new', seats: 5 } }).title, 'Оплачены места')
})
