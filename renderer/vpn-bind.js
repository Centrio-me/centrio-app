const { reachMilestone } = require('./milestones')
const { bindSignupVpnTrialStatus } = require('./signup-vpn-trial')
const { bindManagedVpn } = require('./managed-vpn')
const { splitFlag, flagImgUrl } = require('./vpn-country-flag')
// The visible VPN list and the active tunnel are independent. Changing a tab never changes routing.

// ── Понятные сообщения об ошибках (общие для bindVpnUi и bindVpnSettings) ──
// main-процесс присылает стабильный errorCode (см. errResult в main/ipc/vpn.js)
// вместо технического e.message ("sing-box не запустился за 20 секунд" и т.п.),
// чтобы пользователь видел понятный текст, а не внутреннее имя процесса/детали реализации.
const VPN_ERROR_KEYS = {
  VPN_START_TIMEOUT:          'network.vpnErrTimeout',
  VPN_START_CRASHED:          'network.vpnErrCrashed',
  VPN_NOT_INSTALLED:          'network.vpnErrNotInstalled',
  VPN_INVALID_LINK:           'network.vpnErrInvalidLink',
  VPN_PERSONAL_UNREACHABLE:   'network.vpnPersonalFailed',
  VPN_MANAGED_ACTIVE:         'network.vpnCentrioActive',
  VPN_SUBSCRIPTION_HTTP_ONLY: 'network.vpnErrSubHttpOnly',
  VPN_SUBSCRIPTION_EMPTY:     'network.vpnErrSubEmpty'
}
function friendlyVpnError (tGet, result, fallbackKey) {
  const mappedKey = result?.errorCode && VPN_ERROR_KEYS[result.errorCode]
  if (mappedKey) return tGet(mappedKey)
  return result?.error || tGet(fallbackKey || 'network.vpnError')
}

function bindVpnUi ({
  invokeIpc, tGet, ipcRenderer, onVpnStatusChange, state, authorizedInvoke, getAccountId, getLanguage,
  onSignupVpnTrialStatus
}) {
  const btn   = document.getElementById('vpnBtn')
  const panel = document.getElementById('vpnPanel')
  if (!btn || !panel) return
  const trialCard = document.getElementById('vpnSignupTrial')
  const trialStatus = document.getElementById('vpnSignupTrialStatus')
  const pingButton = document.getElementById('vpnRefreshPing')
  const sources = document.getElementById('vpnSources')
  const centrioButton = document.getElementById('vpnShowCentrio')
  const personalButton = document.getElementById('vpnShowPersonal')
  const sourceHint = document.getElementById('vpnSourceHint')
  const personalWarning = document.getElementById('vpnPersonalWarning')
  const personalList = document.getElementById('vpnPersonalServers')
  let manualBusy = false
  let statusRead = 0
  const isManualActive = () => Boolean(status.active && !status.managed)
  let status = { active: false, port: 7890, name: null, configs: [] }
  let manualPingCount = 0
  let managedPingBusy = false
  function updatePingButton () {
    if (!pingButton) return
    const centrio = panel.dataset.vpnView === 'centrio'
    const busy = centrio ? managedPingBusy : manualPingCount > 0
    pingButton.disabled = busy
    pingButton.setAttribute('aria-busy', String(busy))
  }
  function updateSourceHint () {
    const centrio = panel.dataset.vpnView === 'centrio'
    const otherActive = centrio ? isManualActive() : status.active && status.managed
    personalWarning.hidden = !status.personalFailed || status.active || manualBusy
    personalWarning.textContent = personalWarning.hidden ? '' : tGet(centrio ? 'network.vpnPersonalFallback' : 'network.vpnPersonalFailed')
    panel.classList.toggle('vpn-centrio-active', Boolean(status.active && status.managed))
    sourceHint.hidden = sources.hidden || !otherActive
    sourceHint.textContent = sourceHint.hidden ? '' : tGet(centrio ? 'network.managedVpnManualActive' : 'network.vpnCentrioActive')
  }

  // Browsing another list must never disconnect a tunnel or change the saved startup choice.
  function showSource (centrio) {
    panel.dataset.vpnView = centrio ? 'centrio' : 'personal'
    centrioButton.setAttribute('aria-pressed', String(centrio))
    personalButton.setAttribute('aria-pressed', String(!centrio))
    personalList.hidden = centrio
    panel.querySelector('.vpn-server-scroll').scrollTop = 0
    updateSourceHint()
    updatePingButton()
    requestAnimationFrame(positionPanel)
  }
  centrioButton.addEventListener('click', () => showSource(true))
  personalButton.addEventListener('click', () => {
    showSource(false)
    startPings(status.configs)
  })
  const autoStart = window.electronAPI?.managedVpnAutostart === true
  const managed = bindManagedVpn({ document, authorizedInvoke, invokeIpc, tGet, autoStart, getAccountId, getLanguage,
    isManualActive: () => manualBusy || status.checking || isManualActive(),
    onSourceChange: enabled => {
      sources.hidden = !enabled
      showSource(enabled)
      if (!enabled || panel.style.display !== 'none') render()
    },
    onPingBusy: active => { managedPingBusy = active; updatePingButton() },
    onLayout: () => requestAnimationFrame(positionPanel)
  })
  const trial = trialCard && trialStatus && bindSignupVpnTrialStatus({
    card: trialCard,
    status: trialStatus,
    fetchTrial: () => authorizedInvoke('api-signup-vpn-trial'),
    getAccountId,
    getLanguage,
    watchInBackground: true,
    isPaidActive: () => managed?.hasPaid?.() === true,
    onEntitlement: (entitled) => managed?.setEntitlement(entitled),
    onStatus: onSignupVpnTrialStatus,
    tGet,
    onLayout: () => requestAnimationFrame(positionPanel)
  })

  // BUGFIX (2026-09-10, same audit as media-player-ui.js's VK Video icon
  // fix): inline onerror="..." on .vpn-flag-img is silently blocked by this
  // app's CSP (script-src 'self', no 'unsafe-inline'). Flag rows get
  // rebuilt on every render(), so instead of re-attaching a listener per
  // <img> after each rebuild, delegate once here — 'error' doesn't bubble,
  // but it does fire during the capture phase on ancestors.
  panel.addEventListener('error', (e) => {
    if (e.target?.classList?.contains('vpn-flag-img')) e.target.style.display = 'none'
  }, true)

  // ── Состояние ─────────────────────────────────────────────────────
  let selectedId   = null   // выбранный конфиг в списке
  let pings        = {}     // { [id]: ms | null | 'pending' }
  let connectedAt  = null   // Date.now() при подключении
  let timerIv      = null   // setInterval для таймера

  // ── Экранирование ─────────────────────────────────────────────────
  function esc (s) {
    return String(s || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
  }


  // ── HTML имени конфига (флаг-картинка + текст) ───────────────────
  function nameHtml (name) {
    const { emoji, label } = splitFlag(name)
    if (emoji) {
      const url = flagImgUrl(emoji)
      return `<img class="vpn-flag-img" src="${url}" alt="${esc(emoji)}"><span class="vpn-config-name">${esc(label)}</span>`
    }
    return `<span class="vpn-config-name">${esc(label)}</span>`
  }

  // ── Таймер подключения ────────────────────────────────────────────
  function formatDuration (ms) {
    const s = Math.floor(ms / 1000)
    const h = Math.floor(s / 3600)
    const m = Math.floor((s % 3600) / 60)
    const sec = s % 60
    if (h > 0) return `${h}:${String(m).padStart(2, '0')}:${String(sec).padStart(2, '0')}`
    return `${String(m).padStart(2, '0')}:${String(sec).padStart(2, '0')}`
  }

  function startTimer () {
    if (!connectedAt) connectedAt = Date.now()
    if (timerIv) clearInterval(timerIv)
    timerIv = setInterval(() => {
      const el = document.getElementById('vpnTimer')
      if (el && connectedAt) el.textContent = formatDuration(Date.now() - connectedAt)
    }, 1000)
  }

  function stopTimer () {
    if (timerIv) { clearInterval(timerIv); timerIv = null }
    connectedAt = null
  }

  async function syncEngineStatus () {
    const read = ++statusRead
    try {
      const current = await invokeIpc('vpn-status')
      if (!current || read !== statusRead) return
      status = current
      if (!isManualActive()) stopTimer()
      else if (!timerIv) startTimer()
      updateBtn()
      if (!manualBusy && panel.style.display !== 'none') render()
    } catch { /* The next panel opening asks the engine again. */ }
  }

  // ── Пинг-бейдж ───────────────────────────────────────────────────
  function pingBadge (id) {
    const p = pings[id]
    if (p === 'pending') return `<span class="vpn-ping vpn-ping-pending">${esc(tGet('network.vpnPinging'))}</span>`
    if (p === null)      return `<span class="vpn-ping vpn-ping-fail">${esc(tGet('network.vpnPingFail'))}</span>`
    if (typeof p === 'number') {
      const cls = p < 100 ? 'good' : p < 250 ? 'ok' : 'bad'
      return `<span class="vpn-ping vpn-ping-${cls}">${esc(tGet('network.vpnPingMs', { ms: p }))}</span>`
    }
    return '<span class="vpn-ping" aria-hidden="true"></span>'
  }

  // ── Пересортировка строк по пингу ────────────────────────────────
  // Серверы с быстрым пингом — вверх, без отклика (null) — вниз,
  // ещё пингуются/неизвестно — посередине. Сортировка стабильна.
  function pingSortKey (id) {
    const p = pings[id]
    if (typeof p === 'number') return p          // числовой пинг — по возрастанию
    if (p === null)            return 1e9        // нет отклика → в самый низ
    return 5e8                                   // pending / неизвестно → середина
  }

  function reorderConfigRows () {
    const list = panel.querySelector('.vpn-configs-list')
    if (!list) return
    const rows = Array.from(list.querySelectorAll('.vpn-config-item'))
    if (rows.length < 2) return
    rows.sort((a, b) => pingSortKey(a.dataset.id) - pingSortKey(b.dataset.id))
    rows.forEach(r => list.appendChild(r))
  }

  // ── Обновить CSS-класс кнопки VPN в сайдбаре ─────────────────────
  function updateBtn () {
    btn.classList.toggle('vpn-active', !!status.active)
    btn.title = status.active ? `VPN: ${status.name || 'ON'}` : 'VPN'
    // Уведомляем renderer.js о фактическом статусе подключения, чтобы щиты
    // мессенджеров в сайдбаре гасли/загорались синхронно с реальным состоянием VPN,
    // а не только с пользовательским предпочтением "использовать VPN".
    if (typeof onVpnStatusChange === 'function') onVpnStatusChange(!!status.active)
  }

  // ── Найти конфиг по id ────────────────────────────────────────────
  function findConfig (id) {
    return (status.configs || []).find(c => c.id === id) || null
  }

  // ── Репинг одного конфига ─────────────────────────────────────────
  function renderPingBadge (id) {
    const row = panel.querySelector(`.vpn-config-item[data-id="${id}"]`)
    if (row) {
      const existing = row.querySelector('[class^="vpn-ping"]')
      if (existing) existing.outerHTML = pingBadge(id)
      else {
        const right = row.querySelector('.vpn-config-right')
        if (right) right.insertAdjacentHTML('afterbegin', pingBadge(id))
      }
    }
  }

  async function repingOne (id) {
    const conf = findConfig(id)
    if (!conf || pings[id] === 'pending') return
    pings[id] = 'pending'
    manualPingCount++
    updatePingButton()
    let ms = null
    try {
      renderPingBadge(id)
      ms = (await invokeIpc('vpn-ping', conf.link))?.ms ?? null
    } catch { /* An unsuccessful measurement is shown without a value. */ }
    finally {
      manualPingCount--
      updatePingButton()
    }
    if (findConfig(id)?.link !== conf.link) return
    pings[id] = ms
    renderPingBadge(id)
    reorderConfigRows()
  }

  // ── Репинг всех сохранённых конфигов сразу (кнопка "Обновить пинг") ──
  function repingAll () {
    for (const c of (status.configs || [])) repingOne(c.id)
  }

  pingButton?.addEventListener('click', event => {
    event.stopPropagation()
    if (pingButton.disabled) return
    if (panel.dataset.vpnView === 'centrio') void managed?.refreshLatency?.()
    else repingAll()
  })

  // ── Рендер панели ─────────────────────────────────────────────────
  function render () {
    const body = panel.querySelector('.vpn-panel-body')
    const footer = panel.querySelector('.vpn-panel-footer')
    const actions = panel.querySelector('.vpn-manual-actions')
    if (!body || !footer || !actions) return

    const configs = status.configs || []

    // Выбранный по умолчанию — активный конфиг (если подключены) или первый
    if (!selectedId || !findConfig(selectedId) || (isManualActive() && findConfig(selectedId)?.name !== status.name)) {
      const activeConf = configs.find(c => status.active && !status.managed && c.name === status.name)
      selectedId = activeConf?.id || configs[0]?.id || null
    }

    const selConf  = findConfig(selectedId)
    const isActive = isManualActive()
    panel.classList.toggle('vpn-manual-active', Boolean(isActive))
    updateSourceHint()
    managed?.syncStatus()
    const managedControls = document.getElementById('vpnManagedControls')
    const panelStatus = document.getElementById('vpnPanelStatus')
    const statusText = document.getElementById('vpnPanelStatusText')
    if (panelStatus && statusText && (manualBusy || status.checking)) {
      panelStatus.dataset.state = 'checking'
      statusText.textContent = tGet('network.vpnPersonalChecking')
    } else if (panelStatus && statusText && (isActive || managedControls?.hidden !== false)) {
      panelStatus.dataset.state = isActive ? 'on' : 'off'
      statusText.textContent = isActive && status.name
        ? tGet('network.vpnStatusOn') + ' · ' + splitFlag(status.name).label
        : tGet(isActive ? 'network.vpnStatusOn' : 'network.vpnStatusOff')
    }
    if (pingButton) {
      const label = tGet('network.vpnRefreshPing')
      pingButton.title = label
      pingButton.setAttribute('aria-label', label)
    }

    // ─── Статусная строка + главная кнопка ───────────────────────
    let topHtml
    if (status.managed && configs.length) {
      topHtml = ''
    } else if (isActive) {
      const timerStr = connectedAt ? formatDuration(Date.now() - connectedAt) : '00:00'
      topHtml = `
        <div class="vpn-status-block connected">
          <span class="vpn-dot-green"></span>
          <div class="vpn-status-info">
            <span class="vpn-status-label">${nameHtml(status.name || 'VPN')}</span>
            <span class="vpn-status-port">SOCKS5 :${status.port} · <span id="vpnTimer" class="vpn-timer">${timerStr}</span></span>
          </div>
        </div>`
    } else if (selConf && !sources.hidden) {
      topHtml = ''
    } else if (selConf) {
      topHtml = `
        <div class="vpn-status-block disconnected">
          <span class="vpn-dot-grey"></span>
          <div class="vpn-status-info">
            <span class="vpn-status-label">${nameHtml(selConf.name)}</span>
            <span class="vpn-status-port">${esc(tGet('network.vpnSelectHint'))}</span>
          </div>
        </div>`
    } else {
      topHtml = `
        <div class="vpn-status-block disconnected vpn-empty-configs">
          <span class="vpn-dot-grey"></span>
          <div class="vpn-status-info">
            <span class="vpn-status-label" style="color:var(--text-muted)">${esc(tGet('network.vpnNoConfigs'))}</span>
          </div>
        </div>`
    }

    // ─── Список конфигов ─────────────────────────────────────────
    let listHtml = ''
    if (configs.length > 0) {
      listHtml = `
        ${sources.hidden ? `<div class="vpn-section-label">${esc(tGet('network.vpnSaved'))}</div>` : ''}
        <div class="vpn-configs-list">
          ${configs.map(c => {
            const isSel    = c.id === selectedId
            const isConn   = isActive && c.name === status.name
            return `
              <div class="vpn-config-item ${isSel ? 'selected' : ''} ${isConn ? 'active' : ''}"
                   data-id="${esc(c.id)}">
                <div class="vpn-config-label">
                  ${nameHtml(c.name)}
                </div>
                <div class="vpn-config-right">
                  ${pingBadge(c.id)}
                  <button class="vpn-cfg-repingbtn" data-id="${esc(c.id)}" title="${tGet('network.vpnTest') || 'Test'}" style="background:none;border:none;color:rgba(255,255,255,0.25);cursor:pointer;padding:2px 5px;font-size:13px;line-height:1;border-radius:4px;transition:color .15s" onmouseover="this.style.color='rgba(255,255,255,0.65)'" onmouseout="this.style.color='rgba(255,255,255,0.25)'">↻</button>
                  <button class="vpn-cfg-delete" data-id="${esc(c.id)}" title="${esc(tGet('network.vpnDeleteBtn'))}">
                    <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5">
                      <line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/>
                    </svg>
                  </button>
                  <span class="vpn-saved-choice-state" aria-hidden="true"></span>
                </div>
              </div>`
          }).join('')}
        </div>`
    }

    // ─── Кнопка «Добавить» → открывает настройки на вкладке Сеть ──
    const addBtnHtml = `
      <div class="vpn-add-hint">
        <button type="button" class="vpn-add-settings-btn" id="vpnAddSettingsBtn"
                aria-label="${esc(tGet('network.vpnAddLink'))}" title="${esc(tGet('network.vpnAddLink'))}">
          ${esc(tGet('modal.addBtn'))}
        </button>
      </div>`

    body.innerHTML = `
      ${topHtml ? `<div class="vpn-top-section">${topHtml}</div>` : ''}
      ${listHtml}`
    actions.innerHTML = `${isActive || (selConf && !status.managed) ? `
      <button type="button" class="vpn-main-btn ${isActive ? 'vpn-main-disconnect' : 'vpn-main-connect'}" id="vpnMainBtn">
        ${esc(tGet(isActive ? 'network.vpnDisconnect' : 'network.vpnConnect'))}
      </button>` : ''}${addBtnHtml}`
    footer.innerHTML = `
      <div class="vpn-status-bar" id="vpnStatusBar" style="display:none"></div>
      <div class="vpn-download-area" id="vpnDownloadArea" style="display:none">
        <div class="vpn-download-label">${esc(tGet('network.vpnDownloading'))}</div>
        <div class="vpn-progress-track"><div class="vpn-progress-fill" id="vpnProgressFill"></div></div>
        <div class="vpn-progress-msg" id="vpnProgressMsg"></div>
      </div>`

    // Вешаем обработчики
    document.getElementById('vpnMainBtn')?.addEventListener('click', () => {
      if (manualBusy) return
      if (isActive) disconnect()
      else if (selConf) connectSaved(selConf)
    })

    body.querySelectorAll('.vpn-config-item').forEach(el => {
      el.addEventListener('click', (e) => {
        if (manualBusy) return
        if (e.target.closest('.vpn-cfg-delete') || e.target.closest('.vpn-cfg-repingbtn')) return
        e.stopPropagation()   // панель не должна закрываться при выборе конфига
        const newId = el.dataset.id
        // Если VPN активен и выбираем другой конфиг — автопереключение
        if (isActive && newId !== selectedId) {
          const newConf = findConfig(newId)
          if (newConf) {
            selectedId = newId
            connectSaved(newConf)
            return
          }
        }
        selectedId = newId
        render()
      })
    })

    body.querySelectorAll('.vpn-cfg-repingbtn').forEach(b => {
      b.addEventListener('click', (e) => {
        e.stopPropagation()
        repingOne(b.dataset.id)
      })
    })

    body.querySelectorAll('.vpn-cfg-delete').forEach(b => {
      b.addEventListener('click', (e) => {
        e.stopPropagation()
        deleteCfg(b.dataset.id)
      })
    })

    // Восстановить порядок по пингу после полного ре-рендера
    reorderConfigRows()

    // Кнопка «Добавить» → открывает настройки > Сеть > VPN
    document.getElementById('vpnAddSettingsBtn')?.addEventListener('click', (e) => {
      e.stopPropagation()
      closePanel()
      // Открываем настройки на вкладке Сеть
      const settingsBtn = document.getElementById('settingsBtn')
      settingsBtn?.click()
      setTimeout(() => {
        const networkTab = document.querySelector('.settings-nav-item[data-section="network"]')
        networkTab?.click()
        if (document.getElementById('settingsVpnBody')?.style.display === 'none') {
          document.getElementById('settingsVpnToggle')?.click()
        }
        document.getElementById('settingsVpnInput')?.focus()
      }, 80)
    })
  }

  // ── Статусная строка ──────────────────────────────────────────────
  function setStatus (msg, isError) {
    const bar = document.getElementById('vpnStatusBar')
    if (!bar) return
    bar.textContent   = msg
    bar.style.color   = isError ? '#ef4444' : '#22c55e'
    bar.style.display = msg ? 'block' : 'none'
  }

  function showProgress (percent, msg) {
    const area = document.getElementById('vpnDownloadArea')
    const fill = document.getElementById('vpnProgressFill')
    const pmsg = document.getElementById('vpnProgressMsg')
    if (area) area.style.display = percent >= 0 ? 'block' : 'none'
    if (fill) fill.style.width   = percent + '%'
    if (pmsg) pmsg.textContent   = msg || ''
  }

  // ── Пинг всех конфигов фоном ──────────────────────────────────────
  function startPings (configs) {
    if (!configs || !configs.length) return
    for (const c of configs) {
      if (pings[c.id] !== undefined) continue   // уже pinging/пинговали
      void repingOne(c.id)
    }
  }

  // Keep the previous status until the engine confirms a change. A second click must never start
  // a parallel connect or delete a profile while it is being checked.
  async function manualOperation (operation, disconnecting = false) {
    if (manualBusy) return
    manualBusy = true
    ++statusRead
    panel.setAttribute('aria-busy', 'true')
    const buttons = panel.querySelectorAll('#vpnMainBtn, .vpn-cfg-delete, #vpnAddSettingsBtn')
    for (const button of buttons) button.disabled = true
    const heading = document.getElementById('vpnPanelStatusText')
    const state = document.getElementById('vpnPanelStatus')
    const label = tGet(disconnecting ? 'network.vpnDisconnecting' : 'network.vpnPersonalChecking')
    if (heading) heading.textContent = label
    if (state) state.dataset.state = disconnecting ? 'disconnecting' : 'checking'
    updateSourceHint()
    managed?.syncStatus()
    let failure = ''
    try {
      const result = await operation()
      if (result?.success && result.status) {
        ++statusRead
        status = result.status
        stopTimer()
        if (isManualActive()) {
          startTimer()
          reachMilestone('vpn')
        }
      } else {
        failure = friendlyVpnError(tGet, result, 'network.vpnError')
        await syncEngineStatus()
      }
    } catch {
      failure = tGet('network.vpnError')
      await syncEngineStatus()
    } finally {
      manualBusy = false
      panel.setAttribute('aria-busy', 'false')
      updateBtn()
      render()
      if (failure && !status.personalFailed) setStatus(failure, true)
      requestAnimationFrame(positionPanel)
    }
  }

  function connectSaved (conf) {
    return manualOperation(async () => {
      const result = await invokeIpc('vpn-connect-saved', conf.link)
      if (!result?.needsDownload) return result
      showProgress(0, tGet('network.vpnPreparing'))
      window.electronAPI?.onVpnProgress?.(p => showProgress(p.percent, p.msg))
      try { return await invokeIpc('vpn-download-and-connect', conf.link) }
      finally {
        window.electronAPI?.offVpnProgress?.()
        showProgress(-1, '')
      }
    })
  }

  function disconnect () {
    return manualOperation(() => invokeIpc('vpn-disconnect'), true)
  }

  // ── Удалить конфиг ────────────────────────────────────────────────
  async function deleteCfg (id) {
    try {
      const result = await invokeIpc('vpn-delete-config', id)
      if (result.success) {
        status.configs = result.configs
        delete pings[id]
        if (selectedId === id) selectedId = result.configs[0]?.id || null
        render()
      }
    } catch {}
  }

  // ── Открыть/закрыть панель ────────────────────────────────────────
  function positionPanel () {
    if (panel.style.display === 'none') return
    const rect = btn.getBoundingClientRect()
    // Measure the layout box so the opening animation does not shift the final anchor.
    const width = panel.offsetWidth
    const height = panel.offsetHeight
    const left = Math.min(rect.right + 10, window.innerWidth - width - 12)
    const top = Math.min(rect.bottom - height, window.innerHeight - height - 12)
    panel.style.left = `${Math.max(12, left)}px`
    panel.style.top = `${Math.max(12, top)}px`
  }

  async function openPanel () {
    document.dispatchEvent(new CustomEvent('close-all-popups'))

    await syncEngineStatus()
    render()

    panel.style.display = 'flex'
    positionPanel()
    const serverScroll = panel.querySelector('.vpn-server-scroll')
    if (serverScroll) serverScroll.scrollTop = 0
    void trial?.open()
    void managed?.refresh()

    document.dispatchEvent(new CustomEvent('popup-opened'))

    // Запускаем пинг фоном (только новые конфиги)
    if (!personalList.hidden) startPings(status.configs)
  }

  function closePanel () {
    panel.style.display = 'none'
    trial?.close()
  }

  window.addEventListener('resize', positionPanel)
  document.addEventListener('close-all-popups', closePanel)

  btn.addEventListener('click', (e) => {
    e.stopPropagation()
    if (panel.style.display === 'none' || !panel.style.display) openPanel()
    else closePanel()
  })

  document.addEventListener('click', (e) => {
    if (panel.style.display === 'none') return
    // composedPath() захватывает путь в момент диспатча — безопасен даже если render()
    // удалил e.target из DOM (panel.contains() вернул бы false для удалённых элементов).
    const path = e.composedPath ? e.composedPath() : [e.target]
    if (!path.includes(panel) && !path.includes(btn)) closePanel()
  })

  // Инициализация статуса при запуске (тихое восстановление)
  void syncEngineStatus()

  // BUGFIX ("VPN-щиты/кнопка не обновляются после авто-восстановления"):
  // main/window.js подключает VPN асинхронно, спустя ~3 сек после загрузки
  // окна (_tryRestoreVpn), и шлёт 'vpn-restored' по завершении — но здесь
  // этот канал никогда не слушался. Единственный статус, который видел
  // рендерер, — это самый первый vpn-status выше, снятый ДО того, как
  // авто-восстановление вообще началось (VPN тогда ещё не активен), так что
  // кнопка/щиты в сайдбаре навсегда застревали в состоянии "выключено", пока
  // пользователь вручную не открывал панель VPN.
  ipcRenderer?.on('vpn-restored', (s) => {
    statusRead++
    status = s || status
    if (isManualActive()) startTimer()
    updateBtn()
    if (panel.style.display !== 'none') render()
  })

  // BUGFIX (2026-09-09, live user reports — "VPN постоянно отваливается...
  // не пропускает трафик", "после перезапуска программы начинает работать"):
  // see main/ipc/vpn.js setUnexpectedExitHandler / vpn-manager.js
  // setUnexpectedExitHandler for the root cause — an unexpected sing-box
  // exit is now caught in the main process and the sessions reset, but the
  // panel here previously had no way to learn that happened (vpn-status is
  // pull-only) and would keep showing a stale "connected" state. Re-fetch
  // status so the button/panel immediately reflect the real (disconnected)
  // state instead of only updating the next time the user reopens the panel.
  ipcRenderer?.on('vpn-unexpected-disconnect', () => {
    void syncEngineStatus()
  })
  ipcRenderer?.on('vpn-restore-failed', () => { void syncEngineStatus() })
  ipcRenderer?.on('vpn-managed-state-changed', (payload) => {
    managed?.routeChanged?.(payload)
    if (!payload?.recover) void managed?.refresh()
    void syncEngineStatus()
  })
  ipcRenderer?.on('vpn-managed-ping-progress', (payload) => managed?.pingProgress(payload))
  ipcRenderer?.on('vpn-managed-stage', (payload) => managed?.stageChanged?.(payload))

  // BUGFIX (2026-09-16, "ВПН сломали... визуально включается но ВА и ТГ
  // сразу отваливаются, не переподключаются" — live user report, reproduced
  // by dispatching a trivial local SOCKS5 relay — no real VPN tunnel
  // involved — at an already-loaded WhatsApp Web session: it immediately
  // showed its own "В браузере произошла ошибка базы данных. Повторите
  // привязку устройства" and never recovered on its own). main/ipc/vpn.js
  // now sends 'vpn-proxy-changed' after every proxy application
  // (connect/disconnect/unexpected-exit-reset/per-app toggle) — main only
  // has access to Chromium `session` objects, not to the actual <webview>
  // DOM elements, so it can't reload them itself; that has to happen here.
  // A page whose own JS doesn't gracefully survive its network context
  // changing mid-session (WhatsApp Web's IndexedDB-backed multi-device
  // session apparently doesn't) needs a clean reload against the new proxy
  // rather than being left to somehow self-heal in place.
  //
  // BUGFIX (2026-09-16, live report right after: "ещё быстрее — никаких
  // перезагрузок любых вкладок при подключении и отключении ВПН"): reloading
  // every affected tab immediately (even the already-scoped list from the
  // previous fix) was still visibly disruptive — every background tab
  // flashed at once. Only the tab the user is actually LOOKING AT right now
  // needs an immediate reload (it has to keep working without the user doing
  // anything); every other affected tab is instead just flagged via
  // data-pending-proxy-reload and reloads lazily the next time the user
  // switches to it (see switchTab() in renderer/messengers.js) — by then the
  // reload is invisible, since the tab wasn't rendered yet anyway.
  ipcRenderer?.on('vpn-proxy-changed', (payload) => {
    if (!state || !Array.isArray(state.activeMessengers)) return
    const ids = payload?.messengerIds
    const messengers = Array.isArray(ids)
      ? state.activeMessengers.filter(m => ids.includes(m.id))
      : state.activeMessengers   // null/undefined — редкий полный сброс (см. main/ipc/vpn.js)
    messengers.forEach((m) => {
      const wv = document.getElementById(`webview-${m.id}`)
      if (!wv || typeof wv.reload !== 'function' || typeof wv.getURL !== 'function' || !wv.getURL()) return
      if (m.id === state.activeTabId) {
        try { wv.reload() } catch {}
      } else {
        wv.dataset.pendingProxyReload = '1'
      }
    })
  })
  return (profile) => {
    const managedRefresh = managed?.setProfile(profile)
    trial?.paidChanged()
    void trial?.accountChanged()
    return managedRefresh
  }
}

// ── Инициализация VPN-секции в настройках ────────────────────────────────
// Рендерит список конфигов, обрабатывает textarea импорта
function bindVpnSettings ({ invokeIpc, tGet, applyI18n, getActiveMessengers, onAppVpnModeChange }) {
  const listEl   = document.getElementById('settingsVpnList')
  const input    = document.getElementById('settingsVpnInput')
  const importBtn= document.getElementById('settingsVpnImportBtn')
  const statusEl = document.getElementById('settingsVpnStatus')
  const subRow = document.getElementById('settingsVpnSubscription')
  const subHost = document.getElementById('settingsVpnSubscriptionHost')
  const subRefresh = document.getElementById('settingsVpnSubscriptionRefresh')
  if (!listEl || !importBtn) return

  // BUGFIX (2026-09-10, same as bindVpnUi above) — delegated fallback for
  // .vpn-flag-img error events in the Settings > Сеть VPN list too.
  listEl.addEventListener('error', (e) => {
    if (e.target?.classList?.contains('vpn-flag-img')) e.target.style.display = 'none'
  }, true)

  function esc (s) {
    return String(s || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
  }

  function setStatus (msg, isError) {
    if (!statusEl) return
    statusEl.textContent   = msg
    statusEl.style.color   = isError ? '#ef4444' : '#22c55e'
    statusEl.style.display = msg ? 'block' : 'none'
  }

  async function renderSubscription () {
    if (!subRow || !subHost) return
    const saved = await invokeIpc('vpn-get-subscription').catch(() => null)
    if (!saved?.success) return
    let hostname = ''
    try {
      const url = new URL(saved.url)
      if (url.protocol === 'https:' || url.protocol === 'http:') hostname = url.hostname
    } catch {}
    subHost.textContent = hostname
    subRow.hidden = !hostname
  }

  async function refreshSubscription () {
    if (!subRefresh || !subRow || subRow.hidden || subRefresh.disabled || importBtn.disabled) return
    subRefresh.disabled = true
    importBtn.disabled = true
    setStatus(tGet('network.vpnRefreshing'), false)
    try {
      const result = await invokeIpc('vpn-refresh-subscription')
      if (!result?.success) {
        setStatus(friendlyVpnError(tGet, result, 'network.vpnError'), true)
        return
      }
      renderList(result.status?.configs || [])
      setStatus(tGet('network.vpnRefreshed', { n: result.imported }), false)
    } catch {
      setStatus(tGet('network.vpnError'), true)
    } finally {
      subRefresh.disabled = false
      importBtn.disabled = false
    }
  }

  function renderList (configs) {
    if (!configs || !configs.length) {
      listEl.innerHTML = `<div class="settings-vpn-empty">${esc(tGet('network.vpnNoConfigs'))}</div>`
      return
    }
    listEl.innerHTML = configs.map(c => {
      const { emoji, label } = splitFlag(c.name)
      const flagHtml = emoji
        ? `<img class="vpn-flag-img" src="${flagImgUrl(emoji)}" alt="${esc(emoji)}">`
        : ''
      return `
        <div class="settings-vpn-item">
          <span class="settings-vpn-name">${flagHtml}${esc(label)}</span>
          <button class="settings-vpn-delete" data-id="${esc(c.id)}" title="${esc(tGet('network.vpnDeleteBtn'))}">
            <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5">
              <line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/>
            </svg>
          </button>
        </div>`
    }).join('')

    listEl.querySelectorAll('.settings-vpn-delete').forEach(b => {
      b.addEventListener('click', async () => {
        const result = await invokeIpc('vpn-delete-config', b.dataset.id).catch(() => null)
        if (result?.success) renderList(result.configs)
      })
    })
  }

  // ── Список приложений с VPN-галочками ────────────────────────────
  async function refreshAppsList () {
    const appsListEl = document.getElementById('settingsVpnAppsList')
    if (!appsListEl) return

    const messengers = getActiveMessengers ? getActiveMessengers() : []
    const modesResult = await invokeIpc('vpn-get-app-modes').catch(() => ({ modes: {} }))
    const modes = modesResult?.modes || {}

    if (!messengers.length) {
      appsListEl.innerHTML = `<div class="settings-vpn-empty" style="padding:8px 0;">${esc(tGet('network.vpnAppsEmpty'))}</div>`
      return
    }

    appsListEl.innerHTML = messengers.map(m => {
      const enabled = modes[m.id] !== false
      return `
        <div class="settings-vpn-app-row">
          <span class="settings-vpn-app-name">${esc(m.name)}</span>
          <label class="toggle" title="${esc(tGet(enabled ? 'network.vpnCtx' : 'network.vpnCtxDisable'))}">
            <input type="checkbox" class="vpn-app-toggle" data-id="${esc(m.id)}" ${enabled ? 'checked' : ''}>
            <span class="toggle-slider"></span>
          </label>
        </div>`
    }).join('')

    appsListEl.querySelectorAll('.vpn-app-toggle').forEach(cb => {
      cb.addEventListener('change', async () => {
        const result = await invokeIpc('vpn-set-app-vpn', cb.dataset.id, cb.checked).catch(() => null)
        // Синхронизируем щит в сайдбаре сразу, не дожидаясь следующего открытия настроек/панели VPN.
        if (result?.success !== false && typeof onAppVpnModeChange === 'function') {
          onAppVpnModeChange(cb.dataset.id, cb.checked)
        }
      })
    })
  }

  // Загрузить статус при открытии настроек
  async function refresh () {
    const st = await invokeIpc('vpn-status').catch(() => ({ configs: [] }))
    renderList(st.configs || [])
    void renderSubscription()
    refreshAppsList()
    applyI18n(listEl.parentElement)
  }

  async function doImport () {
    const link = input?.value?.trim()
    if (!link || importBtn.disabled) return
    importBtn.disabled = true
    if (subRefresh) subRefresh.disabled = true
    setStatus(tGet('network.vpnConnecting'), false)

    try {
      let result = await invokeIpc('vpn-connect', link)

      if (result.needsDownload) {
        setStatus(tGet('network.vpnDownloading'), false)
        result = await invokeIpc('vpn-download-and-connect', link)
      }

      if (result.success) {
        if (input) input.value = ''
        const msg = result.imported > 1
          ? tGet('network.vpnImported', { n: result.imported, name: result.status?.name || '' })
          : tGet('network.vpnConnected', { name: result.status?.name || '' })
        setStatus(msg, false)
        renderList(result.status?.configs || [])
        void renderSubscription()
        // Обновить кнопку VPN в сайдбаре
        const vpnBtn = document.getElementById('vpnBtn')
        if (vpnBtn && result.status?.active) vpnBtn.classList.add('vpn-active')
      } else {
        setStatus(friendlyVpnError(tGet, result, 'network.vpnError'), true)
      }
    } catch (e) {
      setStatus(e.message || tGet('network.vpnError'), true)
    } finally {
      importBtn.disabled = false
      if (subRefresh) subRefresh.disabled = false
    }
  }

  importBtn.addEventListener('click', doImport)
  subRefresh?.addEventListener('click', refreshSubscription)
  input?.addEventListener('keydown', e => {
    if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) doImport()
  })

  // Обновляем список при открытии настроек
  document.getElementById('settingsBtn')?.addEventListener('click', refresh)
  // Также при клике на вкладку Сеть
  document.querySelector('.settings-nav-item[data-section="network"]')?.addEventListener('click', refresh)

  // Инициальная загрузка
  refresh()
}

module.exports = { bindVpnUi, bindVpnSettings }
