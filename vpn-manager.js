// VPN Manager — main process
// Управляет ДВУМЯ прокси-движками (2026-09-16, "давай ставить реально
// другой движок. Чтобы HAPP работал 1 в 1 как Centrio" — live user
// request, после того как выяснилось что XHTTP-серверы у пользователя
// вообще не подключались через sing-box):
//   - Xray-core — основной движок для vmess/vless/trojan/shadowsocks
//     (включая XHTTP/Reality/gRPC/WS/HTTPUpgrade транспорты) — тот же
//     движок, что использует Happ (подтверждено независимо несколькими
//     источниками, включая декомпилированный APK Happ на Android), гарантия
//     "1 в 1" совместимости с тем, что уже работает у пользователя там.
//   - sing-box — оставлен ТОЛЬКО для hysteria2:// ссылок, потому что
//     Xray-core в принципе не реализует протокол Hysteria2 (проверено
//     напрямую: `xray run -test` на конфиге с "protocol": "hysteria2" даёт
//     "unknown config id: hysteria2"), а терять уже рабочую поддержку
//     Hysteria2-ссылок при переходе на Xray-core не хотим.
// Одновременно работает один движок. Ручной VPN сохраняет порт 7890,
// управляемый VPN получает отдельный свободный локальный порт.
const { app, shell } = require('electron')
const path  = require('path')
const fs    = require('fs')
const https = require('https')
const http  = require('http')
const net   = require('net')
const crypto = require('crypto')
const { spawn, execFile } = require('child_process')
const AdmZip = require('adm-zip')
const store = require('./main/services/store')
const { encryptValue, decryptValue } = require('./main/services/secureStore')
const {
  parseVpnLink,
  parseSubscriptionBody,
  isSubscriptionStub,
  engineForOutbound,
  buildXrayConfig,
  buildSingboxConfig
} = require('./server-src/src/lib/vpn-profile')
const PROXY_PORT = 7890   // fixed port for manually configured VPN
const SING_BOX_VERSION = '1.11.4'
const XRAY_VERSION = '26.3.27'

// sing-box не публикует checksums.txt/подписи для релиза, поэтому хэши
// пинуются вручную (посчитаны из официальных ассетов GitHub-релиза v1.11.4).
// Защищает от подмены бинарника при компрометации CDN/mirror или MITM.
const SING_BOX_CHECKSUMS = {
  'sing-box-1.11.4-windows-amd64.zip':  '8a681dbd6fa84f03d41e9e8637a8ff4df3d1d209556585ebf004b48325f9d70e',
  'sing-box-1.11.4-darwin-amd64.tar.gz': 'ba5ee4d4630b6cb36c24f0f33d7f9b790b185eceebc74818ca6ff1283bd5e94b',
  'sing-box-1.11.4-darwin-arm64.tar.gz': 'f4349633befd75c972a5a958cbfb6236a1e20b585425ae7c3ec73e5fa29217c5',
  'sing-box-1.11.4-linux-amd64.tar.gz':  '0bb762ef286b36c2016d9107fc1f089be7a75f6d579b33f067d31e696c05927e'
}

// Xray-core, в отличие от sing-box, публикует официальные SHA2-256 .dgst
// файлы на каждый ассет релиза — хэши ниже переписаны из них напрямую
// (https://github.com/XTLS/Xray-core/releases/download/v26.3.27/<file>.dgst),
// не пересчитаны вручную, но подход тот же — пин от подмены бинарника.
const XRAY_CHECKSUMS = {
  'Xray-windows-64.zip':    'd004c39288ce9ada487c6f398c7c545f7d749e44bdfdd59dbc9f865afba4e1ad',
  'Xray-macos-64.zip':      'f5b0471d3459eff1b82e48af0aeac186abcc3298210070afbbbd8437a4e8b203',
  'Xray-macos-arm64-v8a.zip': '2e93a67e8aa1936ecefb307e120830fcbd4c643ab9b1c46a2d0838d5f8409eaf',
  'Xray-linux-64.zip':      '23cd9af937744d97776ee35ecad4972cf4b2109d1e0fe6be9930467608f7c8ae'
}

function verifyChecksum (filePath, filename, checksums) {
  const expected = checksums[filename]
  if (!expected) throw new Error(`Нет доверенной контрольной суммы для ${filename} — отменяю установку`)
  const data = fs.readFileSync(filePath)
  const actual = crypto.createHash('sha256').update(data).digest('hex')
  if (actual !== expected) {
    throw new Error(`Контрольная сумма не совпадает (ожидалось ${expected}, получено ${actual}) — файл мог быть подменён`)
  }
}

let engineProcess = null
let currentConfig  = null  // { name, link, outbound }
let proxyActive    = false
let activeProxyPort = PROXY_PORT

// BUGFIX (2026-09-09, live user reports — "VPN постоянно отваливается...
// через себя не проводит никакой трафик", "вкладки не открываются"): the
// 'close' handler below always reset proxyActive/currentConfig, but NEVER
// told main/ipc/vpn.js to also reset the actual session proxy on
// defaultSession + every messenger partition. Those sessions are configured
// with session.setProxy({ proxyRules: 'socks5://127.0.0.1:7890' }) while VPN
// is on (see main/services/proxy.js) — that setting lives entirely in
// Chromium's network stack and has NOTHING to do with whether our own
// sing-box child process is still alive. So the moment sing-box exits
// unexpectedly (crash, killed by AV, laptop sleep/wake, network change —
// anything other than the user pressing "Disconnect", which already calls
// applyAllSessionsProxy(vpnProxyOff()) itself in vpn-disconnect), every
// webview session was left permanently pointed at a now-dead SOCKS5 port:
// every request in every messenger tab hangs/fails, while the VPN button
// still *looked* off/idle with no obvious error — exactly the reported
// "не пропускает трафик" / "вкладки не открываются", persisting until the
// user thought to manually reconnect. Fixed via a registrable callback
// (setUnexpectedExitHandler) that main/ipc/vpn.js wires to the same
// vpnProxyOff() reset used for an explicit disconnect, invoked only when
// the process died WITHOUT stopProxy() already having done that reset
// (tracked by expectingExit below, set right before we deliberately kill
// the process).
let expectingExit = false
let onUnexpectedExit = null
function setUnexpectedExitHandler (fn) { onUnexpectedExit = fn }

// ── Путь к бинарнику ──────────────────────────────────────────────
// BUGFIX (2026-09-16, "нельзя его один раз скачать и поместить сразу в
// приложение?" — прямой запрос после отчёта "с 10 раза скачалось и
// заработало"): scripts/download-engines.js скачивает оба движка ОДИН РАЗ
// на этапе сборки (CI/машина разработчика) и вшивает их в установщик через
// "extraResources" (package.json) — установщик кладёт их в
// process.resourcesPath/engines/<xray|singbox>/. Если такой готовый
// бинарник уже есть — просто копируем его в userData один раз при первом
// обращении, и сетевое скачивание на машине клиента вообще не понадобится.
// downloadXray()/downloadSingbox() остаются как fallback — для dev-режима
// (app.isPackaged === false, ресурсов нет) и на случай, если по какой-то
// причине extraResources не попал в конкретную сборку.
function ensureBundledEngine (binPath, subdir, binName) {
  if (fs.existsSync(binPath)) return binPath
  if (!app.isPackaged) return binPath
  const bundled = path.join(process.resourcesPath, 'engines', subdir, binName)
  if (fs.existsSync(bundled)) {
    try {
      fs.copyFileSync(bundled, binPath)
      if (process.platform !== 'win32') fs.chmodSync(binPath, '755')
    } catch (e) {
      console.error(`[VPN] failed to copy bundled ${subdir} binary:`, e.message)
    }
  }
  return binPath
}

function getSingboxPath () {
  const userData = app.getPath('userData')
  const dir = path.join(userData, 'singbox')
  if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true })
  const bin = process.platform === 'win32' ? 'sing-box.exe' : 'sing-box'
  return ensureBundledEngine(path.join(dir, bin), 'singbox', bin)
}

function getXrayPath () {
  const userData = app.getPath('userData')
  const dir = path.join(userData, 'xray')
  if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true })
  const bin = process.platform === 'win32' ? 'xray.exe' : 'xray'
  return ensureBundledEngine(path.join(dir, bin), 'xray', bin)
}

// ── Скачивание движка (sing-box ИЛИ Xray-core) ──────────────────────
// Общая логика вынесена в один генерик (2026-09-16, при добавлении
// Xray-core вторым движком) — было бы 90 строк дублирования иначе, один
// таймаут/прогресс/проверка-целостности/распаковка на оба движка.
//
// BUGFIX (2026-09-16, живой отчёт: "с 10 раза скачалось и заработало"):
// GitHub Releases (и его CDN objects.githubusercontent.com, куда ведёт
// редирект) нередко рвёт/тормозит соединение именно в тех сетях, где сам
// VPN и нужен — до этой правки КАЖДЫЙ обрыв сразу улетал наверх как ошибка
// в UI (see main/ipc/vpn.js), и пользователю приходилось вручную жать
// «Подключить» заново и заново. Теперь до 3 попыток скачивания делаются
// автоматически внутри одного вызова, с растущей паузой между ними —
// наружу уходит ошибка только если не получилось совсем.
const DOWNLOAD_MAX_ATTEMPTS = 3
const DOWNLOAD_RETRY_DELAYS_MS = [1000, 3000]

function downloadEngineBinary ({ binPath, filename, url, checksums, engineLabel, onProgress }) {
  if (fs.existsSync(binPath)) return Promise.resolve(binPath)

  async function attempt (n) {
    try {
      return await downloadEngineBinaryOnce({ binPath, filename, url, checksums, engineLabel, onProgress })
    } catch (err) {
      if (n >= DOWNLOAD_MAX_ATTEMPTS) throw err
      const delay = DOWNLOAD_RETRY_DELAYS_MS[n - 1] || 3000
      onProgress && onProgress({ stage: 'download', percent: 0, msg: `Повтор попытки скачивания ${engineLabel} (${n + 1}/${DOWNLOAD_MAX_ATTEMPTS})...` })
      await new Promise(r => setTimeout(r, delay))
      return attempt(n + 1)
    }
  }

  return attempt(1)
}

function downloadEngineBinaryOnce ({ binPath, filename, url, checksums, engineLabel, onProgress }) {
  return new Promise((resolve, reject) => {
    if (fs.existsSync(binPath)) { resolve(binPath); return }

    const tmpFile = path.join(app.getPath('temp'), filename)
    onProgress && onProgress({ stage: 'download', percent: 0, msg: `Скачивание ${engineLabel}...` })

    const dlFile = fs.createWriteStream(tmpFile)

    // Закрываем файловый поток и подчищаем недокачанный файл перед reject —
    // иначе повторная попытка (см. downloadEngineBinary выше) может упереться
    // в файл, ещё занятый предыдущим (оборванным) потоком на Windows.
    function failWith (err) {
      dlFile.destroy()
      fs.unlink(tmpFile, () => {})
      reject(err)
    }

    // Без таймаута зависший/недоступный GitHub (частый случай именно в тех
    // сетях, где VPN и нужен) вешал скачивание навсегда — ни ошибки, ни
    // прогресса, пользователь видел просто "VPN не включился" без объяснений.
    // setTimeout здесь — таймаут простоя сокета (сбрасывается любой активностью),
    // а не общий лимit на всё скачивание, поэтому медленный, но живой канал не обрывается.
    const DOWNLOAD_IDLE_TIMEOUT_MS = 20000

    function doGet (urlStr) {
      const mod = urlStr.startsWith('https') ? https : http
      const req = mod.get(urlStr, (res) => {
        if (res.statusCode === 301 || res.statusCode === 302) {
          doGet(res.headers.location)
          return
        }
        const total = parseInt(res.headers['content-length'] || '0', 10)
        let received = 0
        res.on('data', chunk => {
          received += chunk.length
          dlFile.write(chunk)
          if (total && onProgress) {
            onProgress({ stage: 'download', percent: Math.round(received / total * 80), msg: 'Скачивание...' })
          }
        })
        res.on('end', () => {
          dlFile.end(() => {
            try {
              onProgress && onProgress({ stage: 'verify', percent: 82, msg: 'Проверка целостности...' })
              verifyChecksum(tmpFile, filename, checksums)
            } catch (err) {
              failWith(err)
              return
            }
            onProgress && onProgress({ stage: 'extract', percent: 85, msg: 'Распаковка...' })
            extractBinary(tmpFile, binPath, filename).then(() => {
              fs.unlink(tmpFile, () => {})
              if (process.platform !== 'win32') {
                fs.chmodSync(binPath, '755')
              }
              onProgress && onProgress({ stage: 'done', percent: 100, msg: 'Готово' })
              resolve(binPath)
            }).catch(failWith)
          })
        })
        res.on('error', failWith)
      })
      req.on('error', failWith)
      req.setTimeout(DOWNLOAD_IDLE_TIMEOUT_MS, () => {
        req.destroy(new Error(`Таймаут скачивания ${engineLabel} — сервер не отвечает`))
      })
    }

    doGet(url)
  })
}

function downloadSingbox (onProgress) {
  const ver = SING_BOX_VERSION
  let filename
  if (process.platform === 'win32') filename = `sing-box-${ver}-windows-amd64.zip`
  else if (process.platform === 'darwin') filename = `sing-box-${ver}-darwin-${process.arch === 'arm64' ? 'arm64' : 'amd64'}.tar.gz`
  else filename = `sing-box-${ver}-linux-amd64.tar.gz`

  return downloadEngineBinary({
    binPath: getSingboxPath(),
    filename,
    url: `https://github.com/SagerNet/sing-box/releases/download/v${ver}/${filename}`,
    checksums: SING_BOX_CHECKSUMS,
    engineLabel: 'sing-box',
    onProgress
  })
}

// Xray-core — единственный из двух архивов ВСЕГДА .zip на любой платформе
// (sing-box использует .zip только на Windows, .tar.gz на macOS/Linux —
// см. extractBinary()/extractZip() ниже, которая поэтому поддерживает оба).
function downloadXray (onProgress) {
  const ver = XRAY_VERSION
  let filename
  if (process.platform === 'win32') filename = 'Xray-windows-64.zip'
  else if (process.platform === 'darwin') filename = process.arch === 'arm64' ? 'Xray-macos-arm64-v8a.zip' : 'Xray-macos-64.zip'
  else filename = 'Xray-linux-64.zip'

  return downloadEngineBinary({
    binPath: getXrayPath(),
    filename,
    url: `https://github.com/XTLS/Xray-core/releases/download/v${ver}/${filename}`,
    checksums: XRAY_CHECKSUMS,
    engineLabel: 'Xray-core',
    onProgress
  })
}

function sanitizePath (p) {
  // Resolve and normalise; reject traversal attempts
  const resolved = path.resolve(p)
  if (resolved.includes('..')) throw new Error(`Path traversal rejected: ${p}`)
  return resolved
}

function extractBinary (archivePath, destBin, filename) {
  return new Promise((resolve, reject) => {
    // Validate paths before use to prevent injection
    let safeArchive, safeDestBin
    try {
      safeArchive  = sanitizePath(archivePath)
      safeDestBin  = sanitizePath(destBin)
    } catch (e) {
      return reject(e)
    }

    const destDir = path.dirname(safeDestBin)
    const binName = path.basename(safeDestBin)

    if (filename.endsWith('.zip')) {
      // BUGFIX (2026-09-16, добавление Xray-core вторым движком): раньше
      // .zip распаковывался только через PowerShell Expand-Archive — верно
      // для sing-box (единственный движок, где .zip встречается ТОЛЬКО на
      // Windows), но Xray-core публикует .zip на ВСЕХ платформах (macOS и
      // Linux тоже), а PowerShell там просто нет. adm-zip (уже зависимость
      // проекта, см. main/services/extensions.js) — чистый JS, работает
      // одинаково везде, заодно убирает shell-вызов PowerShell с
      // экранированием путей как класс риска.
      const tmpOut = sanitizePath(path.join(destDir, '_tmp_extract'))
      if (!fs.existsSync(tmpOut)) fs.mkdirSync(tmpOut, { recursive: true })
      try {
        const zip = new AdmZip(safeArchive)
        zip.extractAllTo(tmpOut, true)
        const found = findFile(tmpOut, binName)
        if (!found) { reject(new Error(`${binName} not found in archive`)); return }
        fs.copyFileSync(found, destBin)
        fs.rmSync(tmpOut, { recursive: true, force: true })
        resolve()
      } catch (err) {
        reject(err)
      }
    } else {
      // macOS / Linux — tar.gz (только sing-box; Xray-core сюда никогда не
      // попадает, у него везде .zip, см. ветку выше).
      // BUGFIX (2026-09-16): findFile() ниже искала жёстко зашитое имя
      // 'sing-box', игнорируя переданный параметр destBin/binName — раньше
      // сходило с рук, потому что единственным вызывающим кодом был сам
      // sing-box, для которого 'sing-box' и есть правильное имя. Теперь,
      // когда extractBinary() — общая функция на оба движка, эта ветка
      // должна искать РЕАЛЬНОЕ целевое имя файла, а не константу.
      const tmpOut = path.join(destDir, '_tmp_extract')
      if (!fs.existsSync(tmpOut)) fs.mkdirSync(tmpOut, { recursive: true })
      execFile('tar', ['-xzf', archivePath, '-C', tmpOut], (err) => {
        if (err) { reject(err); return }
        const found = findFile(tmpOut, binName)
        if (!found) { reject(new Error(`${binName} not found in archive`)); return }
        fs.copyFileSync(found, destBin)
        fs.rmSync(tmpOut, { recursive: true, force: true })
        resolve()
      })
    }
  })
}

function findFile (dir, name) {
  for (const entry of fs.readdirSync(dir)) {
    const full = path.join(dir, entry)
    const stat = fs.statSync(full)
    if (stat.isDirectory()) {
      const found = findFile(full, name)
      if (found) return found
    } else if (entry === name) {
      return full
    }
  }
  return null
}

// ── Подписки (subscription URLs) ─────────────────────────────────
// Принимает http(s):// URL, возвращает [{ parsed, link }]
// Подписки: разные провайдеры (Marzban, Remnawave, 3x-ui, Hiddify...) по-разному реагируют на
// User-Agent и редиректы, а раньше любая ошибка тут превращалась в молчаливое «конфигурации не
// найдены». Теперь: несколько User-Agent по очереди (в том числе как у Happ), редиректы 301/302/
// 303/307/308, таймаут, внятные ошибки по коду ответа и отдельное сообщение для зашифрованных
// ссылок Happ (happ://crypt...), которые Centrio прочитать не может (2026-10-02, "у клиентки
// не работает VPN, хотя через HAPP всё работает").
const SUBSCRIPTION_USER_AGENTS = ['Happ/2.0.0', 'v2rayN/6.0', 'sing-box/1.11.4']

// Many providers (Remnawave and others) bind a subscription to a device and answer a client that does not send a
// device id with a single placeholder entry ("Приложение не поддерживается", server 0.0.0.0). Happ sends these
// headers, so we do too. The id is stable per computer and carries nothing personal (a hash).
function subscriptionDeviceHeaders () {
  const os = require('os')
  const crypto = require('crypto')
  const seed = [os.hostname(), os.platform(), os.arch(), (os.cpus()[0] || {}).model || '', os.homedir()].join('|')
  return {
    'x-hwid': crypto.createHash('sha256').update('centrio-vpn|' + seed).digest('hex').slice(0, 16),
    'x-device-os': process.platform === 'win32' ? 'Windows' : (process.platform === 'darwin' ? 'macOS' : 'Linux'),
    'x-ver-os': os.release(),
    'x-device-model': 'Centrio Desktop'
  }
}
const SUBSCRIPTION_MAX_REDIRECTS = 5
const SUBSCRIPTION_TIMEOUT_MS = 20000
const SUBSCRIPTION_MAX_BYTES = 5 * 1024 * 1024

function subscriptionError (code, message) {
  const err = new Error(message)
  err.code = code
  return err
}

function isManagedSubscriptionUrl (url) {
  return url.origin === 'https://api.relayhub.surf' && !url.username && !url.password &&
    url.pathname.startsWith('/sub/') && url.pathname.length > '/sub/'.length
}

function fetchSubscriptionOnce (url, userAgent, redirectsLeft, allowUrl) {
  return new Promise((resolve, reject) => {
    let parsedUrl
    try { parsedUrl = new URL(url) } catch (e) {
      reject(subscriptionError('VPN_SUBSCRIPTION_BAD_URL', 'Некорректная ссылка подписки'))
      return
    }
    if (allowUrl && !allowUrl(parsedUrl)) {
      reject(subscriptionError('VPN_SUBSCRIPTION_BAD_URL', 'Недопустимый адрес подписки Centrio VPN'))
      return
    }
    if (parsedUrl.protocol !== 'https:') {
      reject(subscriptionError('VPN_SUBSCRIPTION_HTTP_ONLY', 'Subscription URL must use HTTPS (plain HTTP is not allowed)'))
      return
    }
    const req = https.get(parsedUrl, { headers: { 'User-Agent': userAgent, Accept: '*/*', ...subscriptionDeviceHeaders() }, timeout: SUBSCRIPTION_TIMEOUT_MS }, (res) => {
      const status = res.statusCode || 0
      if ([301, 302, 303, 307, 308].includes(status) && res.headers.location) {
        res.resume()
        if (redirectsLeft <= 0) {
          reject(subscriptionError('VPN_SUBSCRIPTION_REDIRECTS', 'Слишком много перенаправлений у сервера подписки'))
          return
        }
        let next
        try { next = new URL(res.headers.location, parsedUrl).toString() } catch (e) {
          reject(subscriptionError('VPN_SUBSCRIPTION_BAD_URL', 'Сервер подписки вернул некорректное перенаправление'))
          return
        }
        resolve(fetchSubscriptionOnce(next, userAgent, redirectsLeft - 1, allowUrl))
        return
      }
      if (status < 200 || status >= 300) {
        res.resume()
        reject(subscriptionError('VPN_SUBSCRIPTION_HTTP_' + status, 'Сервер подписки ответил кодом ' + status))
        return
      }
      let raw = ''
      res.setEncoding('utf8')
      res.on('data', (chunk) => {
        raw += chunk
        if (raw.length > SUBSCRIPTION_MAX_BYTES) req.destroy(subscriptionError('VPN_SUBSCRIPTION_TOO_LARGE', 'Подписка слишком большая'))
      })
      res.on('end', () => resolve(raw))
      res.on('error', reject)
    })
    req.on('timeout', () => req.destroy(subscriptionError('VPN_SUBSCRIPTION_TIMEOUT', 'Сервер подписки не ответил вовремя')))
    req.on('error', reject)
  })
}

async function fetchSubscription (url, allowUrl) {
  let lastError = null
  let sawHappLinks = false
  let sawStub = false
  for (const userAgent of SUBSCRIPTION_USER_AGENTS) {
    try {
      const raw = await fetchSubscriptionOnce(url, userAgent, SUBSCRIPTION_MAX_REDIRECTS, allowUrl)
      const { results: allResults, hasHappLinks } = parseSubscriptionBody(raw)
      const results = allResults.filter(r => !isSubscriptionStub(r.parsed))
      if (allResults.length > 0 && results.length === 0) sawStub = true
      if (results.length > 0) return results
      if (hasHappLinks) sawHappLinks = true
    } catch (e) {
      lastError = e
      if (e.code === 'VPN_SUBSCRIPTION_BAD_URL' || e.code === 'VPN_SUBSCRIPTION_HTTP_ONLY') break
    }
  }
  if (sawHappLinks) {
    throw subscriptionError('VPN_SUBSCRIPTION_HAPP_CRYPT', 'Эта подписка в формате Happ (happ://crypt…), Centrio её прочитать не может. Попросите у провайдера обычную ссылку подписки: https://… со списком vless://, vmess://, trojan://.')
  }
  if (sawStub) {
    throw subscriptionError('VPN_SUBSCRIPTION_UNSUPPORTED', 'Сервер подписки не принял Centrio как поддерживаемое приложение (вернул заглушку «Приложение не поддерживается»). Возможно, у подписки исчерпан лимит устройств: удалите ненужное устройство в личном кабинете провайдера или попросите другую ссылку.')
  }
  if (lastError) throw lastError
  return []
}

function fetchManagedSubscription (url) {
  return fetchSubscription(url, isManagedSubscriptionUrl)
}

// ── Проверка: слушает ли порт ─────────────────────────────────────
function checkPortListening (port) {
  return new Promise(resolve => {
    const sock = new net.Socket()
    sock.setTimeout(300)
    sock.on('connect', () => { sock.destroy(); resolve(true) })
    sock.on('error',   () => resolve(false))
    sock.on('timeout', () => { sock.destroy(); resolve(false) })
    sock.connect(port, '127.0.0.1')
  })
}

function chooseManagedProxyPort () {
  return new Promise((resolve, reject) => {
    const reservation = net.createServer()
    reservation.once('error', reject)
    reservation.listen({ host: '127.0.0.1', port: 0, exclusive: true }, () => {
      const port = reservation.address()?.port
      reservation.close(error => {
        if (error) reject(error)
        else if (!Number.isInteger(port) || port < 1 || port > 65535) reject(new Error('No loopback port available'))
        else resolve(port)
      })
    })
  })
}

// BUGFIX (2026-09-09, live user reports — "даже когда я вручную переключаю
// — они всё равно не подключаются... после перезапуска программы начинает
// работать"): `engineProcess` (the in-memory child-process handle) is our
// ONLY source of truth for "is something already on port 7890" — the
// 'if (engineProcess) await stopProxy()' guard below does nothing if that
// variable is already null, which is exactly what happens after the crash
// this file's other 2026-09-09 fix targets, OR if `proc.kill()` in
// stopProxy() didn't actually terminate the OS process (e.g. it was already
// wedged/hung — a hung process is unkillable by a plain SIGTERM/kill() on
// some hangs, taskkill /f /t is the reliable fallback and is ALREADY used
// there, but only for a process stopProxy() knows about). A previous
// sing-box that our own tracking lost (crash race, or literally any prior
// run this process didn't clean up) can be left listening-but-broken on
// 7890 — checkPortListening() below then reports "started" for the NEW
// connect attempt because *something* accepts the TCP connection, even
// though it's the old dead tunnel, not the new one. Only a full app restart
// (which tears down every child process Windows attached to this process)
// cleared it — reconnecting inside the running app never did. Fix:
// unconditionally check the port BEFORE trusting our own bookkeeping, and
// force-kill whatever OS process actually owns it if it's not the process
// we're about to spawn.
async function killStrayProcessOnPort (port) {
  const listening = await checkPortListening(port)
  if (!listening) return
  try {
    if (process.platform === 'win32') {
      const { execSync } = require('child_process')
      const out = execSync(`netstat -ano -p tcp | findstr :${port}`, { encoding: 'utf8' }).toString()
      const pids = new Set()
      for (const line of out.split(/\r?\n/)) {
        const m = line.trim().match(/LISTENING\s+(\d+)\s*$/)
        if (m) pids.add(m[1])
      }
      for (const pid of pids) {
        try { execFile('taskkill', ['/pid', pid, '/f', '/t'], () => {}) } catch (_) {}
      }
    } else {
      const { execSync } = require('child_process')
      const out = execSync(`lsof -ti tcp:${port}`, { encoding: 'utf8' }).toString()
      for (const pid of out.split(/\s+/).filter(Boolean)) {
        try { process.kill(Number(pid), 'SIGKILL') } catch (_) {}
      }
    }
  } catch (_) {
    // No matching process found (findstr/lsof exit non-zero on no match) — fine, nothing to clean up.
  }
  // Give the OS a moment to actually release the socket before we try to bind it ourselves.
  await new Promise((r) => setTimeout(r, 400))
}

// ── Запуск / остановка прокси ─────────────────────────────────────
async function startProxy (parsed, onLog, { managed = false } = {}) {
  if (managed && engineProcess) {
    throw Object.assign(new Error('Локальный порт VPN уже занят'), { code: 'VPN_PORT_IN_USE' })
  }
  const port = managed ? await chooseManagedProxyPort() : PROXY_PORT
  if (managed && engineProcess) {
    throw Object.assign(new Error('Локальный порт VPN уже занят'), { code: 'VPN_PORT_IN_USE' })
  }
  if (engineProcess) await stopProxy()
  if (!managed) await killStrayProcessOnPort(PROXY_PORT)

  const engine  = engineForOutbound(parsed.outbound)
  const getProfileEnginePath = engine === 'xray' ? getXrayPath : getSingboxPath
  const binaryName = engine === 'xray' ? 'xray' : 'sing-box'
  const extension = process.platform === 'win32' ? '.exe' : ''
  // Managed startup depends on the bundled engine's stdin and readiness behavior.
  const binPath = managed && app.isPackaged
    ? path.join(process.resourcesPath, 'engines', engine, binaryName + extension)
    : getProfileEnginePath()
  if (!fs.existsSync(binPath)) {
    const err = new Error(engine === 'xray' ? 'Xray-core не установлен' : 'sing-box не установлен')
    err.code = 'VPN_NOT_INSTALLED'
    err.engine = engine
    throw err
  }

  const config  = engine === 'xray' ? buildXrayConfig(parsed.outbound, port) : buildSingboxConfig(parsed.outbound, port)
  const cfgDir  = path.join(app.getPath('userData'), engine === 'xray' ? 'xray' : 'singbox')
  const cfgPath = managed ? (engine === 'xray' ? 'stdin:' : 'stdin') : path.join(cfgDir, engine === 'xray' ? 'xray-config.json' : 'config.json')
  if (!managed) fs.writeFileSync(cfgPath, JSON.stringify(config, null, 2), 'utf8')

  let child
  const startup = new Promise((resolve, reject) => {
    child = engineProcess = spawn(binPath, ['run', '-c', cfgPath], {
      detached: false,
      stdio:    [managed ? 'pipe' : 'ignore', 'pipe', 'pipe']
    })
    if (managed) {
      // Both bundled engines accept stdin. Their exit handlers report any parse/start error.
      child.stdin.on('error', () => {})
      child.stdin.end(JSON.stringify(config))
    }

    let started = false
    let failed = false
    let engineReady = !managed
    function rejectStartup(error) {
      if (started || failed) return
      failed = true
      clearTimeout(timeout)
      clearInterval(portPoller)
      reject(error)
    }

    function markStarted() {
      if (started || failed || engineProcess !== child) return
      started = true
      clearTimeout(timeout)
      clearInterval(portPoller)
      proxyActive = true
      activeProxyPort = port
      currentConfig = parsed
      resolve(port)
    }

    // Ключевое исправление: таймаут теперь 20с, и есть поллинг порта каждые 300мс.
    // Проблема была в log.level:'warn' — INFO-сообщение "started" не выводилось.
    // Сейчас оба метода работают параллельно: поллинг порта + парсинг логов.
    const timeout = setTimeout(() => {
      if (!started) {
        clearInterval(portPoller)
        const err = new Error((engine === 'xray' ? 'Xray-core' : 'sing-box') + ' не запустился за 20 секунд')
        err.code = 'VPN_START_TIMEOUT'
        rejectStartup(err)
      }
    }, 20000)

    // Managed mode also needs our child to report readiness. A different process
    // could bind the selected port between releasing its reservation and spawn.
    const portPoller = setInterval(async () => {
      if (started || failed) { clearInterval(portPoller); return }
      if (engineReady && await checkPortListening(port)) markStarted()
    }, 300)

    function checkLine (line) {
      onLog && onLog(line)
      if (managed && (engine === 'xray' ? /\bXray\s+\S+\s+started\b/i.test(line) : /\bsing-box started\b/i.test(line))) {
        engineReady = true
      }
      // Парсим логи как запасной вариант (работает при log.level:'info')
      if (!managed && !started && !failed && (line.includes('started') || line.includes('inbound') || line.includes('listening'))) {
        markStarted()
      }
      // BUGFIX (2026-09-09, same live report as the DNS schema fix above):
      // sing-box's own FATAL config-decode errors print as "FATAL[...]"
      // (uppercase, ANSI-colored) — this check only ever matched lowercase
      // 'fatal', so a real, immediate config error (like the DNS schema
      // mismatch just fixed) never got caught here and fell through to the
      // generic 20-second VPN_START_TIMEOUT instead of surfacing the actual
      // reason. Case-insensitive now so any future config regression fails
      // fast with a real error message instead of a silent timeout.
      //
      // Xray-core doesn't print "fatal"/"panic" on a config error — it prints
      // "Failed to start: ..." (confirmed via direct binary testing), so that
      // phrase is checked too. sing-box never emits it, so this is safe for
      // both engines.
      const lower = line.toLowerCase()
      if (!started && (lower.includes('panic') || lower.includes('fatal') || lower.includes('failed to start'))) {
        clearTimeout(timeout)
        clearInterval(portPoller)
        const err = new Error(managed ? 'Не удалось запустить VPN-движок' : (engine === 'xray' ? 'Xray-core' : 'sing-box') + ': ' + line.trim())
        err.code = 'VPN_START_CRASHED'
        rejectStartup(err)
      }
    }

    function readEngineLines(stream) {
      let partial = ''
      stream.on('data', chunk => {
        const lines = (partial + chunk.toString()).split('\n')
        partial = lines.pop()
        lines.forEach(checkLine)
      })
      stream.on('end', () => { if (partial) checkLine(partial) })
    }
    readEngineLines(child.stdout)
    readEngineLines(child.stderr)

    child.on('error', (err) => {
      clearTimeout(timeout)
      clearInterval(portPoller)
      if (!started) rejectStartup(err)
    })

    child.on('close', (code) => {
      if (managed && !started) {
        rejectStartup(Object.assign(new Error('VPN-движок завершился до запуска'), { code: 'VPN_START_CRASHED' }))
      }
      clearInterval(portPoller)
      if (engineProcess && engineProcess !== child) return
      const wasActive     = proxyActive
      const wasExpected   = expectingExit
      engineProcess = null
      proxyActive    = false
      activeProxyPort = PROXY_PORT
      currentConfig  = null
      expectingExit  = false
      onLog && onLog(`[VPN] ${engine === 'xray' ? 'Xray-core' : 'sing-box'} exited with code ${code}`)
      // See BUGFIX above setUnexpectedExitHandler — only fires for a real
      // crash/kill, not for our own stopProxy()-initiated shutdown.
      if (wasActive && !wasExpected && onUnexpectedExit) {
        try { onUnexpectedExit(code) } catch (_) {}
      }
    })
  })
  return startup.catch(async (error) => {
    if (managed && child && engineProcess === child) await stopProxy()
    throw error
  })
}

async function stopProxy () {
  if (engineProcess) {
    const proc = engineProcess
    expectingExit  = true  // this kill is deliberate — don't treat the resulting 'close' as a crash
    engineProcess = null  // обнуляем сразу, чтобы close-обработчик не конфликтовал

    // Дожидаемся реального завершения процесса (а не просто отправки сигнала),
    // иначе быстрый reconnect может ударить в ещё занятый порт 7890 и молча
    // не забиндиться — единственный симптом тогда: общий 20-секундный таймаут
    // при следующем connect. Таймаут-страховка на случай, если 'exit' не придёт.
    await new Promise((resolve) => {
      let settled = false
      const finish = () => { if (!settled) { settled = true; resolve() } }
      proc.once('exit', finish)
      setTimeout(finish, 3000)

      try { proc.kill() } catch (_) {}
      // На Windows kill() иногда не убивает дочерние процессы — taskkill /f /t надёжнее
      if (process.platform === 'win32' && proc.pid) {
        const { execFile } = require('child_process')
        execFile('taskkill', ['/pid', String(proc.pid), '/f', '/t'], { stdio: 'ignore' }, () => {})
      }
    })
  }
  proxyActive   = false
  activeProxyPort = PROXY_PORT
  currentConfig = null
}

function getStatus () {
  return {
    active:  proxyActive,
    port:    activeProxyPort,
    name:    currentConfig?.name || null,
    configs: getSavedConfigs()
  }
}

// ── Сохранённые конфиги ───────────────────────────────────────────
// VPN-ссылки содержат креды (UUID/пароль) в самом URI, поэтому поле
// `link` шифруется через safeStorage (main/services/secureStore.js)
// перед записью в electron-store, а не хранится как есть.
function getSavedConfigs () {
  const raw = store.get('vpnConfigs', [])
  return raw.map(c => ({ ...c, link: decryptValue(c.link) }))
}

function saveConfig (name, link) {
  const raw = store.get('vpnConfigs', [])
  const existing = raw.findIndex(c => decryptValue(c.link) === link)
  if (existing >= 0) {
    raw[existing].name = name
  } else {
    raw.push({ id: Date.now().toString(), name, link: encryptValue(link) })
  }
  store.set('vpnConfigs', raw)
  return getSavedConfigs()
}

function deleteConfig (id) {
  const raw = store.get('vpnConfigs', []).filter(c => c.id !== id)
  store.set('vpnConfigs', raw)
  return getSavedConfigs()
}

// ── Пинг — TCP-соединение до хоста VPN-сервера ───────────────────
// Возвращает задержку в мс или null если недоступен
function pingServer (host, port, timeoutMs = 3000) {
  return new Promise((resolve) => {
    const start  = Date.now()
    const socket = new net.Socket()
    let done = false

    function finish (ms) {
      if (done) return
      done = true
      socket.destroy()
      resolve(ms)
    }

    socket.setTimeout(timeoutMs)
    socket.on('connect', () => finish(Date.now() - start))
    socket.on('error',   () => finish(null))
    socket.on('timeout', () => finish(null))
    socket.connect(port, host)
  })
}

// Пингует сохранённый конфиг по его ссылке — парсит хост:порт и делает TCP-замер
function pingConfig (link) {
  try {
    const parsed = parseVpnLink(link)
    const ob = parsed.outbound
    if (!ob || !ob.server || !ob.server_port) return Promise.resolve(null)
    return pingServer(ob.server, ob.server_port)
  } catch (e) {
    return Promise.resolve(null)
  }
}

// ── Cleanup on quit ───────────────────────────────────────────────
app.on('before-quit', () => {
  if (engineProcess) engineProcess.kill('SIGTERM')
})

module.exports = {
  getSingboxPath,
  downloadSingbox,
  getXrayPath,
  downloadXray,
  engineForOutbound,
  parseVpnLink,
  fetchSubscription,
  fetchManagedSubscription,
  startProxy,
  stopProxy,
  getStatus,
  getSavedConfigs,
  saveConfig,
  deleteConfig,
  pingServer,
  pingConfig,
  PROXY_PORT,
  // BUGFIX (2026-09-09, live report "No handler registered for
  // 'vpn-connect'" — CRITICAL regression from this session's own VPN fix):
  // setUnexpectedExitHandler was defined above but never added here, so
  // main/ipc/vpn.js's `getVpn().setUnexpectedExitHandler(...)` — called at
  // the very top of registerVpnIpc(), before any ipcMain.handle(...) — threw
  // "is not a function" on every app start. That exception aborted
  // registerVpnIpc() entirely (no vpn-* channel ever got registered) and,
  // since main/bootstrap/registerIpc.js calls registration functions
  // sequentially and unconditionally, silently broke everything registered
  // after it too (screenshot, settingsPortability, extensions,
  // lockBackground, assistant). Always smoke-test require()+registration
  // after touching this file's exports — this shipped in 2.6.2 unverified.
  setUnexpectedExitHandler
}
