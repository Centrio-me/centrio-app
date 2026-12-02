// Pure VPN profile interpretation shared by the desktop and server.

// ── Парсинг VPN ссылок ───────────────────────────────────────────
function parseVpnLink (link) {
  link = link.trim()

  if (link.startsWith('vmess://')) return parseVmess(link)
  if (link.startsWith('vless://')) return parseVless(link)
  if (link.startsWith('trojan://')) return parseTrojan(link)
  if (link.startsWith('ss://'))    return parseShadowsocks(link)
  if (link.startsWith('hysteria2://') || link.startsWith('hy2://')) return parseHysteria2(link)

  const err = new Error('Неизвестный формат ссылки. Поддерживаются: vmess, vless, trojan, ss, hysteria2')
  err.code = 'VPN_INVALID_LINK'
  throw err
}

// TLS-проверка сертификата включена по умолчанию (защита от MITM на туннеле).
// Отключить можно только если сама ссылка это явно просит через query-параметр.
function isInsecureAllowed (params) {
  return params.get('allowInsecure') === '1' || params.get('insecure') === '1'
}

function parseVmess (link) {
  const b64 = link.slice('vmess://'.length)
  const json = JSON.parse(Buffer.from(b64, 'base64').toString('utf8'))
  const name = json.ps || json.add || 'VMess'

  const outbound = {
    type:       'vmess',
    tag:        'proxy',
    server:     json.add,
    server_port: parseInt(json.port, 10),
    uuid:       json.id,
    security:   json.scy || json.type || 'auto',
    alter_id:   parseInt(json.aid || '0', 10),
    transport:  buildTransport(json)
  }
  if (json.tls === 'tls') {
    // Проверка TLS-сертификата включена по умолчанию (защита от MITM на туннеле).
    // Отключить можно только если сама ссылка это явно просит.
    const insecure = json.allowInsecure === true || json.allowInsecure === '1' || json['skip-cert-verify'] === true
    outbound.tls = { enabled: true, server_name: json.sni || json.host || json.add, insecure }
  }
  return { name, outbound }
}

function parseVless (link) {
  const url    = new URL(link)
  const name   = decodeURIComponent(url.hash.slice(1)) || url.hostname
  const params = url.searchParams

  const flow = params.get('flow') || ''
  const outbound = {
    type:        'vless',
    tag:         'proxy',
    server:      url.hostname,
    server_port: parseInt(url.port || '443', 10),
    uuid:        url.username
  }
  if (flow) outbound.flow = flow

  const security  = params.get('security') || ''
  const transport = buildTransportFromParams(params)
  if (transport) outbound.transport = transport

  if (security === 'tls') {
    outbound.tls = {
      enabled:     true,
      server_name: params.get('sni') || url.hostname,
      insecure:    isInsecureAllowed(params)
    }
  } else if (security === 'reality') {
    outbound.tls = {
      enabled:     true,
      server_name: params.get('sni') || url.hostname,
      insecure:    false,
      utls:        { enabled: true, fingerprint: params.get('fp') || 'chrome' },
      reality:     {
        enabled:    true,
        public_key: params.get('pbk') || '',
        short_id:   params.get('sid') ?? ''   // пустая строка допустима — не удалять!
      }
    }
  }

  return { name, outbound }
}

function parseTrojan (link) {
  const url   = new URL(link)
  const name  = decodeURIComponent(url.hash.slice(1)) || url.hostname
  const params = url.searchParams

  const outbound = {
    type:        'trojan',
    tag:         'proxy',
    server:      url.hostname,
    server_port: parseInt(url.port || '443', 10),
    password:    decodeURIComponent(url.username),
    tls:         { enabled: true, server_name: params.get('sni') || url.hostname, insecure: isInsecureAllowed(params) }
  }
  const transport = buildTransportFromParams(params)
  if (transport) outbound.transport = transport

  return { name, outbound }
}

function parseShadowsocks (link) {
  let name = ''
  let rest = link.slice('ss://'.length)

  // Разбиваем имя (после #)
  const hashIdx = rest.lastIndexOf('#')
  if (hashIdx >= 0) { name = decodeURIComponent(rest.slice(hashIdx + 1)); rest = rest.slice(0, hashIdx) }

  let method, password, host, port

  try {
    // Новый формат: ss://method:password@host:port
    if (rest.includes('@')) {
      const atIdx = rest.lastIndexOf('@')
      const userInfo = Buffer.from(rest.slice(0, atIdx), 'base64').toString('utf8')
      const hostInfo = rest.slice(atIdx + 1)
      ;[method, password] = userInfo.split(':')
      const lastColon = hostInfo.lastIndexOf(':')
      host = hostInfo.slice(0, lastColon)
      port = hostInfo.slice(lastColon + 1)
    } else {
      // Старый формат: ss://base64(method:password@host:port)
      const decoded = Buffer.from(rest, 'base64').toString('utf8')
      const match = decoded.match(/^(.+?):(.+)@(.+):(\d+)$/)
      if (!match) throw new Error('bad ss format')
      ;[, method, password, host, port] = match
    }
  } catch (e) {
    const err = new Error('Не удалось разобрать Shadowsocks ссылку')
    err.code = 'VPN_INVALID_LINK'
    throw err
  }

  const outbound = {
    type:        'shadowsocks',
    tag:         'proxy',
    server:      host,
    server_port: parseInt(port, 10),
    method:      method,
    password:    password
  }

  return { name: name || host, outbound }
}

function parseHysteria2 (link) {
  const url   = new URL(link.replace('hy2://', 'hysteria2://'))
  const name  = decodeURIComponent(url.hash.slice(1)) || url.hostname
  const params = url.searchParams

  const outbound = {
    type:        'hysteria2',
    tag:         'proxy',
    server:      url.hostname,
    server_port: parseInt(url.port || '443', 10),
    password:    url.username,
    tls:         { enabled: true, server_name: params.get('sni') || url.hostname, insecure: isInsecureAllowed(params) }
  }
  return { name, outbound }
}

function buildTransport (vmessJson) {
  const net = vmessJson.net || 'tcp'
  if (net === 'ws') {
    return {
      type: 'ws',
      path: vmessJson.path || '/',
      headers: vmessJson.host ? { Host: vmessJson.host } : undefined
    }
  }
  if (net === 'grpc') return { type: 'grpc', service_name: vmessJson.path || '' }
  if (net === 'h2')   return { type: 'http', host: vmessJson.host ? [vmessJson.host] : [], path: vmessJson.path || '/' }
  return undefined
}

function buildTransportFromParams (params) {
  const type = params.get('type') || 'tcp'

  if (type === 'tcp') {
    // TCP — transport не нужен
    return null
  }

  if (type === 'ws') {
    const t = { type: 'ws', path: params.get('path') || '/' }
    const host = params.get('host')
    if (host) t.headers = { Host: host }
    return t
  }

  if (type === 'grpc') {
    return { type: 'grpc', service_name: params.get('serviceName') || params.get('path') || '' }
  }

  if (type === 'h2' || type === 'http') {
    const host = params.get('host')
    return { type: 'http', host: host ? [host] : [], path: params.get('path') || '/' }
  }

  // FEATURE (2026-09-16, "давай ставить реально другой движок. Чтобы HAPP
  // работал 1 в 1 как Centrio" — live user request): this briefly threw
  // VPN_UNSUPPORTED_TRANSPORT here (2.8.2) after confirming sing-box has
  // never supported XHTTP (upstream PR SagerNet/sing-box#4326 was closed
  // without merging). Now that startProxy() routes vmess/vless/trojan/
  // shadowsocks links through Xray-core instead (see engineForOutbound and
  // buildXrayOutboundFromSingbox) — the same engine Happ itself uses,
  // where XHTTP originated and is natively supported — this transport
  // object is real output again, just consumed by a different engine than
  // it used to be. sing-box is now only ever reached for hysteria2://
  // links (Xray-core doesn't implement that protocol at all), which never
  // use this function.
  if (type === 'xhttp' || type === 'splithttp') {
    const t = { type: 'xhttp', path: params.get('path') || '/' }
    const host = params.get('host')
    const mode = params.get('mode')
    if (host) t.host = host
    if (mode && mode !== 'auto') t.method = mode
    try {
      const extra = params.get('extra')
      if (extra) t.extra = JSON.parse(extra)
    } catch (e) { /* ignore malformed extra */ }
    return t
  }

  if (type === 'httpupgrade') {
    const t = { type: 'httpupgrade', path: params.get('path') || '/' }
    const host = params.get('host')
    if (host) t.host = host
    return t
  }

  return null
}

// ── Xray-JSON подписки ──────────────────────────────────────────
// Some providers answer a Happ-like client with an array of full Xray configs instead of vless:// lines. Each one is
// turned back into a share link so the rest of the pipeline (saving, parsing, connecting) stays unchanged.
function xrayConfigToLink (cfg) {
  const out = (cfg && Array.isArray(cfg.outbounds) ? cfg.outbounds : []).find(o => o && (o.protocol === 'vless' || o.protocol === 'hysteria'))
  if (!out) return null
  const name = encodeURIComponent(String(cfg.remarks || 'server').trim())
  const ss = out.streamSettings || {}
  if (out.protocol === 'hysteria') {
    const st = out.settings || {}
    const auth = (ss.hysteriaSettings || {}).auth
    if (!st.address || !auth) return null
    const tls = ss.tlsSettings || {}
    const q = new URLSearchParams()
    if (tls.serverName) q.set('sni', tls.serverName)
    if (Array.isArray(tls.alpn) && tls.alpn.length) q.set('alpn', tls.alpn.join(','))
    return `hysteria2://${encodeURIComponent(auth)}@${st.address}:${st.port || 443}?${q.toString()}#${name}`
  }
  const vnext = ((out.settings || {}).vnext || [])[0]
  const user = vnext && (vnext.users || [])[0]
  if (!vnext || !user || !user.id) return null
  const q = new URLSearchParams()
  q.set('encryption', user.encryption || 'none')
  if (user.flow) q.set('flow', user.flow)
  const network = ss.network || 'tcp'
  q.set('type', network)
  const security = ss.security || 'none'
  q.set('security', security)
  const tls = security === 'reality' ? (ss.realitySettings || {}) : (ss.tlsSettings || {})
  if (tls.serverName) q.set('sni', tls.serverName)
  if (tls.fingerprint) q.set('fp', tls.fingerprint)
  if (security === 'reality') {
    if (tls.publicKey) q.set('pbk', tls.publicKey)
    q.set('sid', tls.shortId || '')
    if (tls.spiderX) q.set('spx', tls.spiderX)
  }
  if (network === 'ws') {
    const ws = ss.wsSettings || {}
    if (ws.path) q.set('path', ws.path)
    if (ws.headers && ws.headers.Host) q.set('host', ws.headers.Host)
  } else if (network === 'grpc') {
    if ((ss.grpcSettings || {}).serviceName) q.set('serviceName', ss.grpcSettings.serviceName)
  } else if (network === 'xhttp' || network === 'splithttp') {
    const xhttp = ss.xhttpSettings || ss.splithttpSettings || {}
    for (const key of ['path', 'host', 'mode']) {
      if (typeof xhttp[key] === 'string') q.set(key, xhttp[key])
    }
    if (xhttp.extra && typeof xhttp.extra === 'object') q.set('extra', JSON.stringify(xhttp.extra))
  }
  return `vless://${user.id}@${vnext.address}:${vnext.port || 443}?${q.toString()}#${name}`
}

function xrayJsonToLinks (text) {
  const trimmed = String(text || '').trim()
  if (!(trimmed.startsWith('[') || trimmed.startsWith('{'))) return null
  let data
  try { data = JSON.parse(trimmed) } catch (e) { return null }
  const list = Array.isArray(data) ? data : [data]
  const links = list.map(xrayConfigToLink).filter(Boolean)
  return links.length ? links : null
}

// The placeholder a provider returns to a client it does not serve: a dummy server on 0.0.0.0.
function isSubscriptionStub (parsed) {
  const o = parsed && parsed.outbound
  return !!o && (o.server === '0.0.0.0' || /не поддерж|not supported|unsupported/i.test(parsed.name || ''))
}

function parseSubscriptionBody (raw) {
  let text = String(raw || '').trim()
  const xrayLinks = xrayJsonToLinks(text)
  if (xrayLinks) text = xrayLinks.join('\n')
  // base64 (обычный или url-safe): берём расшифровку только если внутри ссылки
  try {
    const decoded = Buffer.from(text.replace(/-/g, '+').replace(/_/g, '/'), 'base64').toString('utf8')
    if (decoded.includes('://')) text = decoded
  } catch (e) { /* не base64 — разбираем как есть */ }

  const lines = text.split(/[\r\n]+/).map((l) => l.trim()).filter((l) => l.includes('://'))
  const results = []
  let hasHappLinks = false
  for (const line of lines) {
    if (/^happ:\/\//i.test(line)) { hasHappLinks = true; continue }
    // http(s):// — не рекурсируем
    if (line.startsWith('http://') || line.startsWith('https://')) continue
    try {
      results.push({ parsed: parseVpnLink(line), link: line })
    } catch (e) { /* пропускаем нераспознанные строки */ }
  }
  return { results, hasHappLinks }
}

// ── Генерация конфига sing-box ────────────────────────────────────
function buildSingboxConfig (outbound, port) {
  const outboundClean = JSON.parse(JSON.stringify(outbound))
  // Убираем только null/undefined. Пустые строки НЕ трогаем —
  // short_id: "" в Reality является допустимым значением!
  function clean (obj) {
    if (typeof obj !== 'object' || !obj) return obj
    for (const k of Object.keys(obj)) {
      if (obj[k] === null || obj[k] === undefined) delete obj[k]
      else if (typeof obj[k] === 'object') clean(obj[k])
    }
    return obj
  }
  clean(outboundClean)

  return {
    log: { level: 'info', timestamp: false },
    // BUGFIX (2026-09-09, live user report — "это очень актуально для
    // России"): no `dns` block existed at all before this, so sing-box fell
    // back to whatever DNS the OS/network hands it to resolve the VPN
    // server's own hostname (when a config uses a domain rather than a bare
    // IP) — in networks with DNS-level interception/poisoning (common
    // exactly where a VPN is most needed), that resolution can silently
    // return a wrong/blocked address before the tunnel is even up, with no
    // error surfaced anywhere in this app — it would just look like "не
    // подключается" for every server. Routes DNS queries through an
    // encrypted DoH resolver over the DIRECT path (not the not-yet-
    // established proxy — this only resolves the proxy server itself),
    // sidestepping a tampered local resolver.
    //
    // BUGFIX (2026-09-09, live report "VPN не подключается вообще, таймаут
    // на любом сервере" — CRITICAL regression from the DNS fix above): this
    // block originally used sing-box's NEW (1.12+) DNS server schema
    // ({ type, server, detour }). The bundled sing-box engine is pinned to
    // 1.11.4, which only understands the legacy schema
    // ({ tag, address, detour }) — every single connect attempt failed
    // instantly with "decode config: dns.servers[0].type: unknown field
    // 'type'", sing-box exited immediately, and NOTHING in this app ever
    // surfaced that — it just
    // looked like a generic 20s timeout on every server. Confirmed by
    // running the shipped sing-box.exe directly against the actual
    // generated config.json.
    dns: {
      servers: [
        { tag: 'remote', address: 'https://1.1.1.1/dns-query', detour: 'direct' }
      ],
      final: 'remote',
      strategy: 'prefer_ipv4'
    },
    inbounds: [{
      type: 'mixed',
      tag:  'mixed-in',
      listen: '127.0.0.1',
      listen_port: port,
      sniff: true
    }],
    outbounds: [
      outboundClean,
      { type: 'direct', tag: 'direct' }
    ],
    route: {
      rules: [],
      final: 'proxy'
    }
  }
}

// ── Генерация конфига Xray-core ─────────────────────────────────────
// FEATURE (2026-09-16, замена движка): а не переписывать parseVmess/parseVless/parseTrojan/
// parseShadowsocks с нуля под схему Xray-core (риск сломать уже
// проверенный, живой код разбора самих ссылок) — этот адаптер берёт УЖЕ
// собранный sing-box-style `outbound` (те функции не трогали вообще) и
// переводит его в эквивалентный объект схемы Xray-core. hysteria2 сюда
// никогда не попадает — для него отдельная ветка в VPN-менеджере,
// которая продолжает идти через buildSingboxConfig() как раньше.
function buildXrayOutboundFromSingbox (outbound) {
  const protocol = outbound.type // 'vless' | 'vmess' | 'trojan' | 'shadowsocks'
  let settings

  if (protocol === 'vless' || protocol === 'vmess') {
    const user = protocol === 'vless'
      ? { id: outbound.uuid, encryption: 'none', ...(outbound.flow ? { flow: outbound.flow } : {}) }
      : { id: outbound.uuid, alterId: outbound.alter_id || 0, security: outbound.security || 'auto' }
    settings = { vnext: [{ address: outbound.server, port: outbound.server_port, users: [user] }] }
  } else if (protocol === 'trojan') {
    settings = { servers: [{ address: outbound.server, port: outbound.server_port, password: outbound.password }] }
  } else if (protocol === 'shadowsocks') {
    settings = { servers: [{ address: outbound.server, port: outbound.server_port, method: outbound.method, password: outbound.password }] }
  } else {
    throw new Error(`buildXrayOutboundFromSingbox: unsupported protocol "${protocol}"`)
  }

  const streamSettings = { network: 'tcp' }
  const t = outbound.transport
  if (t) {
    if (t.type === 'ws') {
      streamSettings.network = 'ws'
      streamSettings.wsSettings = { path: t.path, ...(t.headers ? { headers: t.headers } : {}) }
    } else if (t.type === 'grpc') {
      streamSettings.network = 'grpc'
      streamSettings.grpcSettings = { serviceName: t.service_name }
    } else if (t.type === 'http') {
      // sing-box's buildTransport()/buildTransportFromParams() use 'http'
      // for both h2 (vmess ?net=h2) and vless ?type=http — Xray-core's own
      // schema splits these differently ('http' network IS h2-based in
      // Xray too, same underlying protocol), so a straight pass-through is
      // correct here, not a bug to reconcile.
      streamSettings.network = 'http'
      streamSettings.httpSettings = { path: t.path, ...(t.host?.length ? { host: t.host } : {}) }
    } else if (t.type === 'xhttp') {
      streamSettings.network = 'xhttp'
      streamSettings.xhttpSettings = {
        path: t.path,
        ...(t.host ? { host: t.host } : {}),
        ...(t.method ? { mode: t.method } : {}),
        ...(t.extra ? { extra: t.extra } : {})
      }
    } else if (t.type === 'httpupgrade') {
      streamSettings.network = 'httpupgrade'
      streamSettings.httpupgradeSettings = { path: t.path, ...(t.host ? { host: t.host } : {}) }
    }
  }

  if (outbound.tls?.enabled) {
    if (outbound.tls.reality?.enabled) {
      streamSettings.security = 'reality'
      streamSettings.realitySettings = {
        serverName: outbound.tls.server_name,
        fingerprint: outbound.tls.utls?.fingerprint || 'chrome',
        publicKey: outbound.tls.reality.public_key,
        shortId: outbound.tls.reality.short_id ?? ''
      }
    } else {
      streamSettings.security = 'tls'
      streamSettings.tlsSettings = {
        serverName: outbound.tls.server_name,
        allowInsecure: !!outbound.tls.insecure
      }
    }
  }

  return { tag: 'proxy', protocol, settings, streamSettings }
}

function buildXrayConfig (outbound, port) {
  return {
    log: { loglevel: 'warning' },
    inbounds: [{
      tag: 'socks-in',
      listen: '127.0.0.1',
      port,
      protocol: 'socks',
      settings: { auth: 'noauth', udp: true }
    }],
    outbounds: [
      buildXrayOutboundFromSingbox(outbound),
      { tag: 'direct', protocol: 'freedom' }
    ]
  }
}

// ── Выбор движка ──────────────────────────────────────────────────
// FEATURE (2026-09-16, второй движок): единственное место, где решается,
// КАКОЙ движок обслуживает ссылку. hysteria2 — единственный протокол, для
// которого Xray-core в принципе не реализует outbound (проверено
// напрямую), всё остальное (vless/vmess/trojan/shadowsocks, включая
// XHTTP/Reality/gRPC/WS/HTTPUpgrade транспорты) идёт через Xray-core —
// тот же движок, что и Happ.
function engineForOutbound (outbound) {
  return outbound.type === 'hysteria2' ? 'singbox' : 'xray'
}

module.exports = {
  parseVpnLink,
  parseSubscriptionBody,
  isSubscriptionStub,
  engineForOutbound,
  buildXrayConfig,
  buildSingboxConfig
}
