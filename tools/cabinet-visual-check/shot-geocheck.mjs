// Снимки окна GeoCheck: кнопка в «Подробностях», выбор маршрута, ожидание, отчёт (3 вкладки), ошибка.
// Данные выдуманные (адреса из документационных диапазонов), картинка отчёта — грубая имитация SVG ноды.
// Запуск: CAB_CHROME=... node tools/cabinet-visual-check/shot-geocheck.mjs [.tmp/geocheck]
import { chromium } from 'playwright'
import http from 'node:http'
import path from 'node:path'
import fs from 'node:fs'

const dist = path.resolve('internal/cabinet/web/dist')
const out = path.resolve(process.argv[2] || '.tmp/geocheck')
const only = process.env.ONLY // например "dark-desk"
fs.mkdirSync(out, { recursive: true })
const fx = JSON.parse(fs.readFileSync('tools/cabinet-visual-check/fixtures/admin-node-panels.json', 'utf8'))
const MIME = { '.js': 'text/javascript', '.css': 'text/css', '.html': 'text/html', '.svg': 'image/svg+xml', '.json': 'application/json', '.woff2': 'font/woff2' }

// ---- Выдуманный отчёт ----
const hop = (ttl, addr, asn, as_name, avg, extra = {}) =>
  addr ? { ttl, addr, asn, as_name, sent: 5, recv: 5, loss: 0, best_ms: avg * 0.9, avg_ms: avg, worst_ms: avg * 1.2, addrs: [addr], ...extra } : { ttl, sent: 5, recv: 0, loss: 1, best_ms: 0, avg_ms: 0, worst_ms: 0 }
const HOST = [64500, 'EXAMPLE-HOST - Example Hosting AB']
const UP = [64501, 'UPSTREAM-NET - Upstream Carrier AB']
const mkTarget = (id, name, verdict, rtt, score, dest, extra = {}) => ({
  id, name, host: name, resolved: `198.51.100.${10 + id.length}`, method: 'icmp', anycast: !!extra.anycast,
  dest_asn: dest[0], dest_as_name: dest[1], verdict, score, rtt_ms: rtt, excess_ms: Math.max(0, rtt - 0.56), jitter_ms: 0.07, loss: 0,
  hops: extra.hops ?? [
    hop(1, '203.0.113.1', ...HOST, 0.52),
    hop(2, '203.0.113.130', ...UP, 0.35, { host: 'et-0-1-3-1.core1.upstream.example' }),
    hop(3),
    hop(4, '203.0.113.200', ...UP, 1.43, { host: 'et0-366.edge2.upstream.example' }),
    hop(5, '198.51.100.4', ...dest, 0.69),
    hop(6, `198.51.100.${10 + id.length}`, ...dest, rtt, { host: `edge-${id}.example.net` }),
  ],
  transits: extra.transits,
  notes: [
    verdict === 'direct' ? 'as fast as this connection reaches anything, so the content sits in your own network or metro' : `${Math.round(rtt)} ms further than your best target, which puts the handover elsewhere on the continent`,
    'loss shown at intermediate hops is usually router rate limiting; only loss that persists to the destination is real',
  ],
})
const G = [15169, 'GOOGLE - Google LLC'], CF = [13335, 'CLOUDFLARENET - Cloudflare, Inc.'], TG = [62041, 'Telegram - Telegram Messenger Inc']
const targets = [
  mkTarget('google', 'google.com', 'peered', 25.21, 70, G),
  mkTarget('youtube', 'youtube.com', 'peered', 24.98, 70, G),
  mkTarget('google_dns', 'dns.google (8.8.8.8)', 'direct', 1.14, 100, G, { anycast: true }),
  mkTarget('cloudflare', 'cloudflare.com', 'direct', 1.14, 100, CF, { anycast: true }),
  mkTarget('cf_dns', 'one.one.one.one (1.1.1.1)', 'direct', 1.1, 100, CF, { anycast: true }),
  mkTarget('netflix', 'netflix.com', 'direct', 0.79, 100, [40027, 'NETFLIX-ASN - Netflix Streaming Services Inc.']),
  mkTarget('facebook', 'facebook.com', 'direct', 0.56, 100, [32934, 'FACEBOOK - Facebook, Inc.']),
  mkTarget('telegram', 'Telegram DC2', 'peered', 26.04, 70, TG),
  mkTarget('telegram_dc5', 'Telegram DC5', 'detour', 177.28, 30, [62014, 'Telegram - Telegram Messenger Inc'], {
    hops: [hop(1, '203.0.113.1', ...HOST, 0.53), hop(2, '203.0.113.130', ...UP, 0.51), hop(3, '192.0.2.135', undefined, undefined, 20.6, { host: '192.0.2.135.ix.example.eu' }), hop(4, '192.0.2.162', 64502, 'FARAWAY-AS - Long Haul Ltd', 171.9), hop(5), hop(6), hop(7, '198.51.100.130', 62014, 'Telegram - Telegram Messenger Inc', 177.32)],
  }),
  mkTarget('fastly', 'fastly.com', 'transit', 1.02, 88, [54113, 'FASTLY - Fastly, Inc.'], { anycast: true, transits: [{ asn: 174, name: 'Cogent', ttl: 5 }] }),
  mkTarget('steam', 'steamcontent.com', 'transit', 18.21, 78, [32590, 'VALVE-CORPORATION - Valve Corporation'], { transits: [{ asn: 6453, name: 'Tata', ttl: 4 }] }),
  mkTarget('anthropic', 'claude.ai', 'direct', 1.21, 100, [399358, 'ANTHROPIC - Anthropic, PBC'], { anycast: true }),
  mkTarget('quad9', 'Quad9 (9.9.9.9)', 'direct', 0.69, 100, [19281, 'QUAD9-AS-1 - Quad9'], { anycast: true }),
]
const report = {
  schema: 1, tool: '0.3.0 (50e084b)', timestamp: '2026-12-06T13:24:48Z', duration_ms: 10602,
  identity: { ipv4: '203.0.113.171', asn: 64500, as_name: 'EXAMPLE-HOST - Example Hosting AB', org: 'Example Hosting AB', as_country: 'SE' },
  transport: { resolver: 'Cloudflare' }, findings: [],
  reputation: { type: 'Business', residential: true, risk: 0, confidence: 100, proxy: false, vpn: false, tor: false, hosting: false, city: 'Stockholm', country: 'Sweden', country_code: 'SE', devices_in_subnet: 23 },
  consensus: { ipv4: [{ code: 'SE', country: 'Sweden', count: 26, total: 29, percent: 89.66 }, { code: 'RU', country: 'Russia', count: 2, total: 29, percent: 6.9 }] },
  connectivity: { icmp_available: true, privileged: true, score: 89, latency_floor_ms: 0.56, breakdown: { direct: 8, peered: 3, transit: 2, detour: 1, intercepted: 0, failed: 0 }, targets },
}
// Имитация картинки ноды: тёмный «терминал» с текстом.
function fakeSvg() {
  const W = 946, lines = []
  let y = 60
  const t = (x, s, c = '#c9d1d9', b = false) => lines.push(`<text x="${x}" y="${y}" fill="${c}" font-weight="${b ? 700 : 400}">${s.replace(/&/g, '&amp;').replace(/</g, '&lt;')}</text>`)
  t(28, 'geocheck', '#58a6ff', true); t(98, '0.3.0 (50e084b)'); y += 17
  t(28, 'where the internet thinks you are, and how directly you reach it', '#8b949e'); y += 34
  for (const [k, v] of [['IPv4', '203.0.113.171'], ['Network', 'AS64500  Example Hosting AB'], ['Via', 'DoH Cloudflare']]) { t(28, k, '#8b949e'); t(118, v, '#e6edf3', true); y += 17 }
  y += 20; t(28, 'Direct connectivity', '#58a6ff', true); y += 30
  for (const tg of targets) {
    const c = { direct: '#7ee787', peered: '#7ee787', transit: '#e3b341', detour: '#f0883e' }[tg.verdict]
    t(40, tg.name); t(232, '● ' + tg.verdict, c); t(380, tg.rtt_ms.toFixed(2) + ' ms', '#7ee787'); t(470, '0%', '#8b949e'); t(520, String(tg.hops.length)); t(560, `AS${tg.dest_asn} ${tg.dest_as_name}`, '#8b949e'); y += 17
  }
  y += 30
  for (let i = 0; i < 40; i++) { t(40, `filler line ${i + 1} · Service ${i}`, '#8b949e'); t(260, 'SE  Sweden', '#e6edf3', true); y += 17 }
  const H = y + 40
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}"><rect width="${W}" height="${H}" rx="14" fill="#0d1117"/><g font-family="ui-monospace, Menlo, Consolas, monospace" font-size="12.5">${lines.join('')}</g></svg>`
}
const imageB64 = Buffer.from(fakeSvg(), 'utf8').toString('base64')

const fixtures = {
  '/auth/refresh': { access_token: 'stub', token_type: 'Bearer', expires_in: 3600 },
  '/me': { id: 1, email: 'a@example.com', email_verified: true, language: 'ru', providers: ['password'], has_telegram_link: true, has_password: true, google_oauth_enabled: false, is_admin: true, customer_id: 1 },
  '/admin/bootstrap': { providers: {}, features: {} },
  ...fx,
}
fixtures['/admin/nodes/n3'] = { ...fixtures['/admin/nodes/n3'], name: 'Швеция', country_code: 'SE', system: { ...fixtures['/admin/nodes/n3'].system, network_interfaces: ['eth0', 'eth1'] } }

const server = http.createServer((req, res) => {
  const u = (req.url ?? '/').split('?')[0]
  let f = path.join(dist, u.replace(/^\/cabinet/, ''))
  if (!fs.existsSync(f) || fs.statSync(f).isDirectory()) f = path.join(dist, 'index.html')
  res.writeHead(200, { 'Content-Type': MIME[path.extname(f)] ?? 'application/octet-stream' })
  res.end(fs.readFileSync(f))
})
await new Promise((r) => server.listen(5604, r))
const browser = await chromium.launch(process.env.CAB_CHROME ? { executablePath: process.env.CAB_CHROME } : {})

async function open(theme, w, h, scenario) {
  const ctx = await browser.newContext({ viewport: { width: w, height: h }, deviceScaleFactor: 1.5, colorScheme: theme, locale: 'ru-RU' })
  await ctx.addInitScript((m) => { localStorage.setItem('onboarding_completed', 'true'); localStorage.setItem('cab_theme', m) }, theme)
  let polls = 0
  await ctx.route('**/cabinet/api/**', (route) => {
    const p = new URL(route.request().url()).pathname.replace('/cabinet/api', '')
    if (p === '/admin/nodes/n3/geocheck') return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ job_id: 'j1' }) })
    if (p === '/admin/nodes/n3/geocheck/j1') {
      polls++
      const body =
        scenario === 'fail' ? { state: 'failed', message: 'Node is not connected' }
        : polls <= scenario.pending ? { state: 'pending' }
        : { state: 'done', image_svg: imageB64, report }
      return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(body) })
    }
    route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(fixtures[p] ?? {}) })
  })
  const page = await ctx.newPage()
  page.on('pageerror', (e) => console.warn('pageerror', String(e)))
  page.on('console', (m) => m.type() === 'error' && console.warn('console', m.text()))
  await page.goto(`http://localhost:5604/cabinet/admin/nodes?node=n3`, { waitUntil: 'networkidle' })
  if (process.env.DECOR) await page.evaluate((d) => { document.documentElement.dataset.cabinetDecor = d }, process.env.DECOR)
  await page.waitForTimeout(1500)
  return page
}

const sh = async (p, n, wait = 600) => { await p.waitForTimeout(wait); await p.screenshot({ path: `${out}/${n}.png` }) }
for (const theme of ['dark', 'light']) {
  for (const [tag, w, ht] of [['desk', 1440, 900], ['mob', 390, 800]]) {
    const k = `${theme}-${tag}`
    if (only && only !== k) continue
    let p = await open(theme, w, ht, { pending: 3 })
    const btn = p.getByRole('button', { name: 'GeoCheck' }).first()
    if (tag === 'desk') { await btn.hover(); await sh(p, `${k}-0-button`, 400) }
    await btn.click()
    await sh(p, `${k}-1-form`)
    await p.getByRole('tab', { name: 'IP-адрес' }).click()
    await p.keyboard.type('203.0.113')
    await sh(p, `${k}-2-ip-invalid`)
    await p.getByRole('tab', { name: 'Интерфейс' }).click()
    await sh(p, `${k}-3-iface`)
    await p.getByRole('tab', { name: 'По умолчанию' }).click()
    await p.getByRole('button', { name: 'Запустить проверку' }).click()
    await sh(p, `${k}-4-running`, 1500)
    await p.getByRole('tab', { name: 'Отчёт' }).waitFor({ timeout: 20000 })
    await sh(p, `${k}-5-report`, 900)
    await p.getByRole('tab', { name: 'Traceroute' }).click()
    await sh(p, `${k}-6-trace`)
    await p.getByRole('option', { name: /Telegram DC5/ }).click()
    await sh(p, `${k}-7-trace-dc5`)
    await p.getByRole('tab', { name: 'JSON' }).click()
    await sh(p, `${k}-8-json`)
    if (tag === 'desk') {
      await p.getByRole('tab', { name: 'Отчёт' }).click()
      await p.getByRole('button', { name: 'На весь экран' }).click()
      await sh(p, `${k}-9-full`)
      await p.keyboard.press('Escape')
      await p.waitForTimeout(400)
      console.log(k, 'после Esc: окно ноды открыто =', await p.getByRole('button', { name: 'GeoCheck' }).count() > 0, ', окно GeoCheck =', await p.getByRole('dialog', { name: 'GeoCheck' }).count())
    }
    await p.context().close()

    p = await open(theme, w, ht, 'fail')
    await p.getByRole('button', { name: 'GeoCheck' }).first().click()
    await p.getByRole('button', { name: 'Запустить проверку' }).click()
    await sh(p, `${k}-10-error`, 3000)
    await p.context().close()
  }
}
await browser.close()
server.close()
console.log('done →', out)
