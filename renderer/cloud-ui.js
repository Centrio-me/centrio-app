const { getCurrentLanguage } = require('./i18n')
const { DEFAULT_TAB, showCabinetTab } = require('./cloud-tabs')
const { profileAddressLine } = require('../shared/login-account')
const { activeProUltraExpiry, visibleSignupVpnTrial } = require('../shared/vpn-default')

const PRO_ULTRA_LABEL = 'PRO Ultra'

function createCloudUiApi({
    cloudStore,
    tGet,
    getUserInitial,
    getLocalStats,  // () => { messengers, folders, lastSyncAt }
    getCloudStats,  // async () => api-get-stats response data, or null on failure
    applyOrgLogo = () => {}, // (user) => void — swaps app logo images for the org's custom one, see renderer/org-branding.js
    // FEATURE (2026-09-21, "для PRO-пользователя, у которого уже привязана
    // карта, можно продлевать прямо в приложении в один клик" — live user
    // idea, approved for 2.9): () => { autoRenew, hasMethod, expiresAt } | null
    getAutoRenewStatus = async () => null,
    getSignupVpnTrial = () => cloudStore.getUser()?.signupVpnTrial
}) {
    const PRO_PLANS = new Set(['PRO', 'PRO_YEAR', 'TEAM'])
    const FREE_MESSENGER_LIMIT = 3
    const SOON_DAYS = 3
    const DAYS_LEFT_SHOW_FROM = 7
    const DAY_MS = 86400000
    const PLURAL_RULES = new Set(['one', 'few'])
    let autoRenewRenderId = 0

    // FEATURE (2026-09-10, "свяжи Pro-доступ с оплаченным местом в команде"):
    // also true for a member occupying a paid team seat (orgSummary.orgProSeat),
    // same OR branch just added to hasEffectivePro()/getUserIsPro() elsewhere.
    function _isPro(user) {
        return PRO_PLANS.has((user?.plan || '').toUpperCase()) || user?.orgSummary?.orgProSeat === true
    }

    // FEATURE (2026-09-10, "оформи так все в приложении, что человек
    // понимает, что у него про подписка команды. обводка у про команды
    // другая" — live user request): drives a visually distinct ring/badge
    // color (gold, vs. the personal-Pro indigo/cyan gradient) specifically
    // when Pro comes from a paid team seat rather than the user's own plan —
    // so a team member can tell at a glance WHY they have Pro.
    function _isTeamPro(user) {
        return user?.orgSummary?.orgProSeat === true
    }

    function _personalUltra(user, plan) {
        if (!cloudStore.isLoggedIn?.() || !user?.id || !['PRO', 'PRO_YEAR'].includes(plan) || _isTeamPro(user)) return null
        if (activeProUltraExpiry(user.proUltra) > 0) return user.proUltra
        return visibleSignupVpnTrial(getSignupVpnTrial())
    }

    // Адрес фото приходит с сервера. data:image/ — так хранится загруженное фото.
    function _safeAvatarSrc(src) {
        if (typeof src !== 'string') return null
        try {
            const u = new URL(src)
            return u.protocol === 'https:' || u.protocol === 'http:' || src.startsWith('data:image/') ? src : null
        } catch {
            return null
        }
    }

    // ── Sidebar cloudBtn ──────────────────────────────────────────
    // Подпись кнопки аккаунта в раскрытом сайдбаре: имя пользователя, если
    // оно есть, иначе — просто "Аккаунт". textContent (не innerHTML) —
    // имя приходит с сервера и не должно попадать в разметку как HTML.
    // Under the name sits the plan (a chip) and, for a paid one, until when it runs: the wide panel shows what you have at a glance.
    function _updateCloudBtnLabel(name, user) {
        let labelEl = document.getElementById('cloudBtnLabel')
        if (!labelEl) {
            const btn = document.getElementById('cloudBtn')
            if (!btn) return
            labelEl = document.createElement('span')
            labelEl.id = 'cloudBtnLabel'
            labelEl.className = 'activity-btn-label'
            btn.appendChild(labelEl)
        }
        labelEl.textContent = ''
        const nameEl = document.createElement('span')
        nameEl.className = 'cb-name'
        nameEl.textContent = name || tGet('cloud.accountBtn')
        labelEl.append(nameEl)
        if (!user) return
        const sub = document.createElement('span')
        sub.className = 'cb-sub'
        const plan = (user.plan || 'FREE').toUpperCase()
        const paid = _isPro(user)
        const isTeamPro = _isTeamPro(user)
        const ultra = _personalUltra(user, plan)
        const chip = document.createElement('span')
        chip.className = 'cb-chip' + (paid ? (isTeamPro ? ' is-team' : ' is-pro') : '')
        const paidLabel = isTeamPro || plan === 'TEAM' ? 'TEAM' : _planLabel(plan, Boolean(ultra))
        chip.textContent = paid ? paidLabel : tGet('cloud.planFree')
        sub.append(chip)
        const expiry = ultra ? ultra.expiresAt : (paid ? (user.planExpiresAt || user.planExpiry || user.expiresAt || null) : null)
        const when = expiry ? new Date(expiry) : null
        if (when && !Number.isNaN(when.getTime())) {
            const until = document.createElement('span')
            until.className = 'cb-until'
            until.textContent = tGet('vabout.until', { d: when.toLocaleDateString(undefined, { day: 'numeric', month: 'long' }) })
            sub.append(until)
        }
        labelEl.append(sub)
    }

    function updateCloudBtn() {
        const btn = document.getElementById('cloudBtn')
        if (!btn) return

        const user = cloudStore.getUser()
        applyOrgLogo(user)
        if (!user) {
            btn.innerHTML = `<svg width="20" height="20" viewBox="0 0 24 24" fill="none">
                <path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/>
                <circle cx="12" cy="7" r="4" stroke="currentColor" stroke-width="1.8"/>
            </svg>`
            btn.title = tGet('cloud.accountBtn')
            _updateCloudBtnLabel(null)
            return
        }

        const pro     = _isPro(user)
        const teamPro = _isTeamPro(user)
        const size  = pro ? 26 : 26  // inner avatar size
        const inner = `<div style="width:100%;height:100%;border-radius:50%;background:var(--accent);display:flex;align-items:center;justify-content:center;font-size:11px;font-weight:600;color:white;"></div>`

        if (pro) {
            btn.innerHTML = `
                <div class="sidebar-avatar-ring is-pro${teamPro ? ' is-team-pro' : ''}" style="width:30px;height:30px;" title="${teamPro ? (tGet('cloud.proFromTeam') || 'Pro от команды') : ''}">
                    <div class="sidebar-avatar-inner" style="width:${size}px;height:${size}px;">${inner}</div>
                </div>`
        } else {
            btn.innerHTML = `
                <div style="width:${size}px;height:${size}px;border-radius:50%;overflow:hidden;flex-shrink:0;">${inner}</div>`
        }
        // BUGFIX (2026-09-10, same audit as media-player-ui.js's VK Video
        // icon fix): inline onerror="..." is silently blocked by this app's
        // CSP (script-src 'self', no 'unsafe-inline') — attach via JS instead.
        const holder = btn.querySelector('[style*="background:var(--accent)"]')
        const avatarSrc = _safeAvatarSrc(user.avatar)
        if (holder) holder.textContent = getUserInitial(user)
        if (holder && avatarSrc) {
            const img = document.createElement('img')
            img.style.cssText = 'width:100%;height:100%;object-fit:cover;border-radius:50%;'
            img.addEventListener('error', () => img.remove())
            img.src = avatarSrc
            holder.textContent = ''
            holder.appendChild(img)
        }
        btn.title = user.name
        _updateCloudBtnLabel(user.name, user)
    }

    // ── Аватарка в модале ─────────────────────────────────────────
    function updateAvatarInModal(src) {
        const avatarEl = document.getElementById('cloudUserAvatar')
        const overlay  = document.getElementById('cloudAvatarOverlay')
        if (!avatarEl || !overlay) return

        if (src) {
            // Validate URL to prevent XSS via javascript: or other dangerous schemes
            const safeSrc = _safeAvatarSrc(src)

            if (safeSrc) {
                const img = document.createElement('img')
                img.src = safeSrc
                img.style.cssText = 'width:100%;height:100%;object-fit:cover;border-radius:50%;'
                img.onerror = () => { img.style.display = 'none' }
                avatarEl.textContent = ''
                avatarEl.appendChild(img)
            } else {
                // Unsafe src — fall back to initial letter
                const user = cloudStore.getUser()
                avatarEl.textContent = getUserInitial(user)
            }
            avatarEl.appendChild(overlay)
        } else {
            const user = cloudStore.getUser()
            avatarEl.textContent = getUserInitial(user)
            avatarEl.appendChild(overlay)
        }
    }

    // ── PRO-кольцо в модале ──────────────────────────────────────
    function _applyProRing(isPro, isTeamPro) {
        const ring = document.getElementById('cloudAvatarRing')
        if (!ring) return
        ring.classList.toggle('is-pro', isPro)
        ring.classList.toggle('is-team-pro', !!isTeamPro)
    }

    function _planLabel(plan, isUltra) {
        if (isUltra) return PRO_ULTRA_LABEL
        if (plan === 'FREE') return tGet('cloud.planFree')
        if (plan === 'TEAM') return 'Team'
        return tGet('cloud.planPro')
    }

    // ── Бейдж плана ──────────────────────────────────────────────
    // UPDATE (2026-09-10, "оформи так все в приложении, что человек
    // понимает, что у него про подписка команды" — live user request):
    // isTeamPro appends "· КОМАНДА" to the badge text and switches it to
    // the gold team-Pro color — the raw `plan` field alone (still FREE for
    // a team member whose personal plan is unpaid) wouldn't say why they
    // actually have Pro features.
    function _applyPlanBadge(plan, isTeamPro, isUltra) {
        const el = document.getElementById('cloudUserPlan')
        if (!el) return
        const name = _planLabel(plan, isUltra)
        el.textContent = isTeamPro ? `${name} · ${tGet('cloud.teamBadgeSuffix') || 'КОМАНДА'}` : name
        el.classList.toggle('is-pro', PRO_PLANS.has(plan) || isTeamPro)
        el.classList.toggle('is-team-pro', !!isTeamPro)
    }

    // ── Подсветка текущего тарифа ─────────────────────────────────
    function _updatePlanCards(plan, isUltra) {
        ;['FREE', 'PRO', 'PRO_YEAR'].forEach(p => {
            const idMap = { FREE: 'planCardFree', PRO: 'planCardPro', PRO_YEAR: 'planCardProYear' }
            const el = document.getElementById(idMap[p])
            if (el) el.classList.toggle('is-current', !isUltra && plan === p)
        })
    }

    // ── Форматирование даты синхронизации ─────────────────────────
    function _formatSyncDate(iso) {
        if (!iso) return '—'
        try {
            const d    = new Date(iso)
            const now  = new Date()
            const diff = now - d
            if (diff < 60_000) {
                return tGet('cloud.syncJustNow') || '< 1 min ago'
            }
            if (diff < 3_600_000) {
                const mins = Math.floor(diff / 60_000)
                const tpl  = tGet('cloud.syncMinAgo') || '{n} min ago'
                return tpl.replace('{n}', mins)
            }
            const isToday = d.toDateString() === now.toDateString()
            if (isToday) {
                return d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
            }
            return d.toLocaleDateString([], { day: 'numeric', month: 'short' })
        } catch {
            return '—'
        }
    }

    // ── Локальная статистика ──────────────────────────────────────
    function _renderLocalStats() {
        const stats = getLocalStats ? getLocalStats() : {}

        const msgEl  = document.getElementById('statMessengers')
        const fldEl  = document.getElementById('statFolders')
        const syncEl = document.getElementById('statLastSync')

        if (msgEl)  msgEl.textContent  = stats.messengers ?? '—'
        if (fldEl)  fldEl.textContent  = stats.folders    ?? '—'
        if (syncEl) syncEl.textContent = _formatSyncDate(stats.lastSyncAt)
    }

    // ── Активность (Pro): время в приложении / сообщения / streak ──
    function _formatDuration(seconds) {
        const mins = Math.round((seconds || 0) / 60)
        if (mins < 60) return `${mins}м`
        const h = Math.floor(mins / 60)
        const m = mins % 60
        return m ? `${h}ч ${m}м` : `${h}ч`
    }

    let _usageStatsRequestId = 0

    // ── График активности за 7 дней (кривая + подсказка при наведении) ──
    // REDESIGN (2026-09-30, "не нравится график за 7 дней. Сделай его
    // кривой по дням. И при наведении видно — сколько в день" — live
    // feedback): was a bar chart with the number always shown above each
    // bar — now a smoothed line/area chart (plain inline SVG, no charting
    // library in this project) with the per-day value only revealed on
    // hover via a tooltip. See styles.css's .cp-chart-* rules.
    const CHART_W = 640
    const CHART_H = 76
    const CHART_TOP_PAD = 14

    // Catmull-Rom → cubic-Bezier smoothing, the standard approach for a
    // curve that actually passes through every data point (not just an
    // approximation like a plain quadratic smoothing would give).
    function _smoothChartPath(points) {
        if (points.length < 2) return `M ${points[0].x} ${points[0].y}`
        let d = `M ${points[0].x} ${points[0].y}`
        for (let i = 0; i < points.length - 1; i++) {
            const p0 = points[i - 1] || points[i]
            const p1 = points[i]
            const p2 = points[i + 1]
            const p3 = points[i + 2] || p2
            const c1x = p1.x + (p2.x - p0.x) / 6
            const c1y = p1.y + (p2.y - p0.y) / 6
            const c2x = p2.x - (p3.x - p1.x) / 6
            const c2y = p2.y - (p3.y - p1.y) / 6
            d += ` C ${c1x},${c1y} ${c2x},${c2y} ${p2.x},${p2.y}`
        }
        return d
    }

    function _renderWeekChart(chart) {
        const hasData = Array.isArray(chart) && chart.length > 0
        const section = document.getElementById('cpWeekChart')
        if (section) section.style.display = hasData ? '' : 'none'
        if (!hasData) return
        ;['cpChartBars', 'lkOverviewChart'].forEach((id) => {
            const holder = document.getElementById(id)
            if (holder) _drawWeekChart(holder, chart)
        })
    }

    function _drawWeekChart(holder, chart) {
        const maxMinutes = Math.max(1, ...chart.map(d => d.minutes || 0))
        const todayIso   = new Date().toISOString().slice(0, 10)
        const n = chart.length

        const points = chart.map((day, i) => {
            const minutes = day.minutes || 0
            return {
                x: n === 1 ? CHART_W / 2 : (i / (n - 1)) * CHART_W,
                y: CHART_TOP_PAD + (CHART_H - CHART_TOP_PAD) * (1 - minutes / maxMinutes),
                minutes,
                isToday: day.date === todayIso,
                label: (day.label || '').replace('.', '')
            }
        })

        const linePath = _smoothChartPath(points)
        const areaPath = `${linePath} L ${points[n - 1].x} ${CHART_H} L ${points[0].x} ${CHART_H} Z`
        const gradId = 'cpChartGrad' + Math.random().toString(36).slice(2, 8)

        holder.textContent = ''

        const wrap = document.createElement('div')
        wrap.className = 'cp-chart-wrap'

        const svgNs = 'http://www.w3.org/2000/svg'
        const svg = document.createElementNS(svgNs, 'svg')
        svg.setAttribute('class', 'cp-chart-svg')
        svg.setAttribute('viewBox', `0 0 ${CHART_W} ${CHART_H}`)
        svg.setAttribute('preserveAspectRatio', 'none')
        svg.innerHTML =
            `<defs><linearGradient id="${gradId}" x1="0" y1="0" x2="0" y2="1">` +
            `<stop offset="0%" style="stop-color:var(--accent)" stop-opacity="0.35"/>` +
            `<stop offset="100%" style="stop-color:var(--accent)" stop-opacity="0"/>` +
            `</linearGradient></defs>` +
            `<path class="cp-chart-area" d="${areaPath}" fill="url(#${gradId})"/>` +
            `<path class="cp-chart-line" d="${linePath}" fill="none"/>`

        const tooltip = document.createElement('div')
        tooltip.className = 'cp-chart-tooltip'
        tooltip.style.display = 'none'

        wrap.appendChild(svg)

        // Точки обычными элементами: SVG растягивается по ширине окна и превращал круги в овалы
        points.forEach((p, i) => {
            const left = (p.x / CHART_W * 100) + '%'
            const top  = (p.y / CHART_H * 100) + '%'

            const dot = document.createElement('span')
            dot.className = 'lk-chart-dot' + (p.isToday ? ' is-today' : '')
            dot.style.left = left
            dot.style.top = top
            wrap.appendChild(dot)

            const hit = document.createElement('span')
            hit.className = 'lk-chart-hit'
            hit.style.left = left
            hit.style.top = top
            hit.addEventListener('mouseenter', () => {
                dot.classList.add('is-active')
                tooltip.textContent = `${p.label}: ${_formatDuration(p.minutes * 60)}`
                tooltip.style.left = left
                tooltip.style.top  = top
                tooltip.classList.toggle('align-start', i === 0)
                tooltip.classList.toggle('align-end', i === n - 1)
                tooltip.style.display = 'block'
            })
            hit.addEventListener('mouseleave', () => {
                dot.classList.remove('is-active')
                tooltip.style.display = 'none'
            })
            wrap.appendChild(hit)
        })

        wrap.appendChild(tooltip)
        holder.appendChild(wrap)

        const daysRow = document.createElement('div')
        daysRow.className = 'cp-chart-days'
        points.forEach((p) => {
            const dayEl = document.createElement('span')
            dayEl.className = 'cp-chart-day' + (p.isToday ? ' is-today' : '')
            dayEl.textContent = p.label
            daysRow.appendChild(dayEl)
        })
        holder.appendChild(daysRow)
    }

    // ── Разбивка активности по мессенджерам ──────────────────────
    // BUGFIX/FEATURE (2026-09-21): "По мессенджерами статистика слишком
    // много места занимает. Убери её" (turned it fully off) → then, same
    // conversation, "разбивку по мессенджерам ... можно вернуть компактнее
    // — не список полосок, а просто топ-3 без графика" (approved for 2.9).
    // Same section, same element ids — just top 3 by time, plain
    // name+duration rows, no bar-chart visualization (the width-scaled
    // .cp-service-bar-track/-fill markup from before this is gone).
    function _renderServicesBreakdown(services) {
        const section = document.getElementById('cpServicesBreakdown')
        const top3 = (Array.isArray(services) ? services : [])
            .filter(s => s.name && (s.minutes || 0) > 0)
            .sort((a, b) => (b.minutes || 0) - (a.minutes || 0))
            .slice(0, 3)

        if (section) section.style.display = top3.length ? '' : 'none'
        ;['cpServicesList', 'lkOverviewServices'].forEach((id) => {
            const list = document.getElementById(id)
            if (list) _fillServices(list, top3)
        })
    }

    function _fillServices(list, services) {
        list.textContent = ''
        services.forEach(s => {
            const row = document.createElement('div')
            row.className = 'cp-service-item-compact'

            const name = document.createElement('span')
            name.className = 'cp-service-name'
            name.textContent = s.name
            name.title = s.name

            const time = document.createElement('span')
            time.className = 'cp-service-time'
            time.textContent = _formatDuration((s.minutes || 0) * 60)

            row.appendChild(name)
            row.appendChild(time)
            list.appendChild(row)
        })
    }

    async function _renderCloudUsageStats() {
        const wrap = document.getElementById('cpUsageStats')
        const overview = document.getElementById('lkOverviewUsage')
        const overviewToday = document.getElementById('lkOverviewToday')
        if (!wrap || typeof getCloudStats !== 'function') return

        const requestId = ++_usageStatsRequestId
        wrap.style.display = ''

        const data = await getCloudStats().catch(() => null)
        if (requestId !== _usageStatsRequestId) return // окно успели закрыть/переоткрыть

        const todayEl  = document.getElementById('usageTodayTime')
        const weekEl   = document.getElementById('usageWeekTime')
        const streakEl = document.getElementById('usageStreak')
        const msgEl    = document.getElementById('usageMsgTotal')

        if (!data) {
            if (todayEl)  todayEl.textContent  = '—'
            if (weekEl)   weekEl.textContent   = '—'
            if (streakEl) streakEl.textContent = '—'
            if (msgEl)    msgEl.textContent    = '—'
            if (overview) overview.style.display = 'none'
            _renderWeekChart(null)
            _renderServicesBreakdown(null)
            return
        }

        if (overview) overview.style.display = ''
        if (overviewToday) overviewToday.textContent = _formatDuration(data.today?.appTime)
        if (todayEl)  todayEl.textContent  = _formatDuration(data.today?.appTime)
        if (weekEl)   weekEl.textContent   = _formatDuration(data.week?.appTime)
        if (streakEl) streakEl.textContent = String(data.streak ?? 0)
        if (msgEl) {
            const sent = data.total?.msgSent || 0
            const recv = data.total?.msgReceived || 0
            msgEl.textContent = String(sent + recv)
        }

        _renderWeekChart(data.chart)
        _renderServicesBreakdown(data.services)
    }

    // ── Открыть вид входа ─────────────────────────────────────────
    function openCloudLogin() {
        const modal = document.getElementById('cloudModal')
        if (!modal) return

        const content = modal.querySelector('.cloud-modal-content')
        if (content) content.classList.remove('profile-open')

        modal.classList.add('show')
        document.getElementById('cloudLoginView').style.display  = 'flex'
        document.getElementById('cloudProfileView').style.display = 'none'
        document.getElementById('cloudLoginError').style.display  = 'none'
        document.getElementById('cloudEmail').value    = ''
        document.getElementById('cloudPassword').value = ''
        document.dispatchEvent(new CustomEvent('cloud-login-opened'))
    }

    // ── Форматирование даты подписки ──────────────────────────────
    function _formatPlanExpiry(iso) {
        if (!iso) return null
        try {
            const d = new Date(iso)
            if (isNaN(d.getTime())) return null
            // REDESIGN (2026-09-30, approved mockup): shortened from
            // 'long' — a full month name ("19 ноября 2026 г.") sitting next
            // to a real user name in the widened header left too little
            // room for the name before it started truncating hard.
            return d.toLocaleDateString([], { day: 'numeric', month: 'short', year: 'numeric' })
        } catch { return null }
    }

    // ── Блок подписки команды ─────────────────────────────────────
    // Состояние считает сервер (orgState/orgDaysLeft в orgSummary): приложение только показывает его словами и
    // не пересчитывает по часам компьютера.
    const TEAM_MANAGE_URL = 'https://centrio.me/team'
    function _renderTeamSection(user) {
        const section = document.getElementById('teamSubSection')
        if (!section) return false
        const org = user?.orgSummary
        if (!org || !org.orgId) { section.style.display = 'none'; return false }

        const state = org.orgState || (org.orgSeatsExpiresAt ? 'active' : 'none')
        const date = _formatPlanExpiry(org.orgSeatsExpiresAt) || '—'
        const days = org.orgDaysLeft != null ? org.orgDaysLeft : ''
        const roleKey = { OWNER: 'teamRoleOwner', ADMIN: 'teamRoleAdmin' }[org.orgRole] || 'teamRoleMember'

        section.classList.toggle('is-expiring', state === 'expiring')
        section.classList.toggle('is-expired', state === 'expired')
        section.classList.toggle('is-none', state === 'none')
        document.getElementById('teamSubName').textContent =
            tGet('cloud.teamTeamTitle', { name: org.orgName || '' }) + ' · ' + tGet('cloud.' + roleKey) +
            // TEAM Ultra (2026-12-08): the team's seats come with Centrio VPN.
            (org.orgUltraUntil && Date.parse(org.orgUltraUntil) > Date.now() ? ' · TEAM Ultra' : '')
        document.getElementById('teamSubStatus').textContent = tGet({
            active: 'cloud.teamActive', expiring: 'cloud.teamExpiring', expired: 'cloud.teamExpired', none: 'cloud.teamNone'
        }[state] || 'cloud.teamNone', { date, days })
        document.getElementById('teamSubSeats').textContent =
            tGet('cloud.teamSeats', { used: org.orgSeatsUsed ?? 0, limit: org.orgSeatLimit ?? 0 })

        const btn = document.getElementById('teamManageBtn')
        if (btn) {
            const isOwner = org.orgRole === 'OWNER' || org.orgIsOwner === true
            btn.style.display = isOwner ? '' : 'none'
            btn.textContent = tGet('cloud.teamManage')
            btn.dataset.url = TEAM_MANAGE_URL
            if (!isOwner) document.getElementById('teamSubSeats').textContent += ' · ' + tGet('cloud.teamOwnerRenews')
        }
        // Employees always see what the manager sees about them (TEAM control, 2026-11-08).
        const sees = document.getElementById('teamSubSees')
        if (sees) sees.style.display = (org.orgRole === 'OWNER' || org.orgIsOwner === true) ? 'none' : ''
        section.style.display = 'flex'
        return true
    }

    // ── Сколько осталось подписки ─────────────────────────────────
    function _daysLeftText(days) {
        const rule = new Intl.PluralRules(getCurrentLanguage()).select(days)
        return tGet(`cloud.daysLeft_${PLURAL_RULES.has(rule) ? rule : 'other'}`, { n: days })
    }

    function _renderPlanTerm(expiry) {
        const el = document.getElementById('lkDaysLeft')
        if (!el) return
        const left = expiry ? Math.ceil((new Date(expiry).getTime() - Date.now()) / DAY_MS) : NaN
        const isKnown = Number.isFinite(left) && left >= 0
        el.textContent = isKnown ? _daysLeftText(left) : (tGet('cloud.subNoExpiry') || '—')
        el.classList.toggle('is-soon', isKnown && left <= SOON_DAYS)
        // 3.7.2 (owner's decision): the days-left count is shown only in the last week of PRO; the band keeps the
        // plan name and the end date the rest of the time. It replaced the status-bar strip, which is gone.
        el.style.display = isKnown && left <= DAYS_LEFT_SHOW_FROM ? '' : 'none'
    }

    function _renderAutoRenew(status) {
        const text = status ? tGet(status.autoRenew ? 'cloud.autoRenewOn' : 'cloud.autoRenewOff') : ''
        ;['lkAutoRenewBand', 'lkAutoRenewNote'].forEach((id) => {
            const el = document.getElementById(id)
            if (el) el.textContent = text
        })
    }

    function _renderFreeBand(isFree) {
        const band = document.getElementById('lkFreeBand')
        if (!band) return
        band.style.display = isFree ? 'flex' : 'none'
        const pitch = document.getElementById('lkFreePitch')
        if (pitch) pitch.style.display = isFree ? '' : 'none'
        const used = getLocalStats ? getLocalStats().messengers : null
        const usage = document.getElementById('lkFreeUsage')
        if (isFree && usage) usage.textContent = tGet('cloud.freeUsage', { used: used ?? 0, limit: FREE_MESSENGER_LIMIT })
    }

    // ── Обновляем PRO-секцию ──────────────────────────────────────
    function _renderProSection(user, plan, isPro, ultra) {
        const isUltra = Boolean(ultra)
        const renewalRenderId = ++autoRenewRenderId
        const usageStats  = document.getElementById('cpUsageStats')
        const overviewUsage = document.getElementById('lkOverviewUsage')
        const locked      = document.getElementById('lkActivityLocked')
        const subSummary  = document.getElementById('lkSubSummary')
        const proSection  = document.getElementById('proSubSection')
        const plansSection = document.querySelector('.cp-plans-section')
        const legacyToggle = document.getElementById('lkAutoRenewBtn')
        if (legacyToggle) {
            legacyToggle.hidden = isUltra
            // The subscription tab independently updates the legacy button's display style.
            legacyToggle.style.visibility = isUltra ? 'hidden' : ''
        }

        const hasTeam = _renderTeamSection(user)
        // Pro that comes only from a team seat has no personal subscription to show: the team block says it all
        const personalPro = PRO_PLANS.has(plan)
        _renderFreeBand(!isPro)
        if (locked) locked.style.display = isPro ? 'none' : 'flex'
        if (subSummary) subSummary.style.display = personalPro ? 'flex' : 'none'
        if (plansSection) plansSection.style.display = (!isPro || personalPro) ? '' : 'none'
        if (isPro) {
            // Показываем статистику и блок подписки
            if (proSection)  proSection.style.display  = (hasTeam && !personalPro) ? 'none' : 'flex'
            _renderCloudUsageStats()

            // Имя плана
            const planNameEl = document.getElementById('proSubPlanName')
            const planName = isUltra ? PRO_ULTRA_LABEL : (plan === 'PRO_YEAR' ? `${tGet('cloud.planPro')} ${tGet('cloud.planYear')}` : tGet('cloud.planPro'))
            if (planNameEl) planNameEl.textContent = planName

            // Дата окончания
            const expiryEl = document.getElementById('proSubExpiry')
            if (expiryEl) {
                // Сервер отдаёт поле как planExpiresAt (см. auth-server.js /auth/me и
                // payments-server.js) — раньше здесь проверялось planExpiry (без "es"),
                // которого никогда не существовало, поэтому дата всегда терялась и
                // подставлялось "Бессрочно" даже при реальном сроке подписки.
                const expiry = isUltra ? ultra.expiresAt : (user?.planExpiresAt || user?.planExpiry || user?.expiresAt || user?.subscriptionExpiresAt || null)
                const formatted = _formatPlanExpiry(expiry)
                const waitingForExpiry = !formatted && ultra?.status === 'pending'
                expiryEl.textContent = formatted || (waitingForExpiry ? tGet('network.vpnTrialPending') : tGet('cloud.subNoExpiry') || '—')
                _renderPlanTerm(expiry)
                const title = document.getElementById('lkSubTitle')
                if (title) title.textContent = waitingForExpiry
                    ? `${planName} · ${expiryEl.textContent}`
                    : `${planName} · ${tGet('cloud.subActiveUntil')} ${expiryEl.textContent}`
            }

            // FEATURE (2026-09-21, one-click renew — see param doc above):
            // fire-and-forget, doesn't block the rest of the profile from
            // rendering. Defaults the button back to "go to website" (the
            // pre-existing behavior) unless/until this resolves with a
            // saved card on file.
            const extendBtn = document.getElementById('proExtendBtn')
            if (extendBtn) {
                extendBtn.dataset.canRenewNow = 'false'
                extendBtn.textContent = tGet('cloud.extend')
                _renderAutoRenew(null)
                if (!isUltra) {
                    getAutoRenewStatus().then((status) => {
                        if (renewalRenderId !== autoRenewRenderId) return
                        _renderAutoRenew(status)
                        if (status?.hasMethod) {
                            extendBtn.dataset.canRenewNow = 'true'
                            extendBtn.textContent = tGet('cloud.renewNow')
                        }
                    }).catch(() => {})
                }
            }
        } else {
            // FREE: статистика использования и PRO-блок доступны только на Pro
            if (usageStats)  usageStats.style.display  = 'none'
            if (overviewUsage) overviewUsage.style.display = 'none'
            if (proSection)  proSection.style.display  = 'none'
        }
    }

    function renderProfilePlan(user) {
        const plan = (user?.plan || 'FREE').toUpperCase()
        const isPro = _isPro(user)
        const isTeamPro = _isTeamPro(user)
        const ultra = _personalUltra(user, plan)
        _applyPlanBadge(plan, isTeamPro, Boolean(ultra))
        _applyProRing(isPro, isTeamPro)
        _updatePlanCards(plan, Boolean(ultra))
        _renderProSection(user, plan, isPro, ultra)
        return isPro
    }

    function updateSignupVpnTrial() {
        updateCloudBtn()
        if (document.getElementById('cloudModal')?.classList.contains('show') &&
            document.getElementById('cloudProfileView')?.style.display === 'flex') {
            renderProfilePlan(cloudStore.getUser())
        }
    }

    // ── Открыть профиль ───────────────────────────────────────────
    function openCloudProfile() {
        const user  = cloudStore.getUser()
        const modal = document.getElementById('cloudModal')
        if (!modal) return

        const content = modal.querySelector('.cloud-modal-content')
        if (content) content.classList.add('profile-open')

        // Повторный вызов после обновления данных с сервера не должен сбрасывать открытый раздел
        if (!modal.classList.contains('show')) showCabinetTab(DEFAULT_TAB)
        modal.classList.add('show')
        document.getElementById('cloudLoginView').style.display   = 'none'
        document.getElementById('cloudProfileView').style.display = 'flex'

        document.getElementById('cloudUserName').textContent  = user?.name  || ''
        // An account made through Telegram has a stand-in address: it is never shown to the person.
        // A Telegram account has a stand-in address and a login account has a login: the person sees «Telegram» / «Логин: …»
        document.getElementById('cloudUserEmail').textContent = profileAddressLine(user, (login) => tGet('loginAcc.loginIs', { login }))

        const isPro = renderProfilePlan(user)
        updateAvatarInModal(user?.avatar || null)
        // «Друг Centrio» badge (renderer/beta-program.js)
        document.dispatchEvent(new CustomEvent('cloud-profile-shown', { detail: { user } }))

        document.getElementById('cloudEditNameWrap').style.display = 'none'
        document.getElementById('cloudEditNameBtn').style.display  = 'flex'

        const promoMsgEl = document.getElementById('cloudPromoMsg')
        if (promoMsgEl) promoMsgEl.style.display = 'none'

        _renderLocalStats()

        // FEATURE (2026-09-21, "для PRO поддержка и тикеты доступны прямо
        // из приложения"): decoupled from this module on purpose —
        // renderer/support-tickets-ui.js listens for this instead of
        // threading a callback through createCloudUiApi()'s params, same
        // reasoning as the existing DOM events this file already relies on
        // elsewhere (e.g. 'close-all-popups').
        document.dispatchEvent(new CustomEvent('cloud-profile-opened', { detail: { isPro } }))
    }

    return {
        updateCloudBtn,
        updateSignupVpnTrial,
        updateAvatarInModal,
        openCloudLogin,
        openCloudProfile,
        renderLocalStats: _renderLocalStats
    }
}

module.exports = { createCloudUiApi }
