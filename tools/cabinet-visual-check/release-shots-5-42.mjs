// Кадры к релизу 5.42.0: ссылка на оплату за другого (админка и страница плательщика),
// выключение приложений в гайде, спокойный значок «РФ» у нод.
// node tools/cabinet-visual-check/release-shots-5-42.mjs <dist> <out>   (ONLY=01,03 — выборочно)
// Данные выдуманные: названия хостингов и домены подменены, настоящих пользователей нет.
import http from 'node:http'
import fs from 'node:fs'
import path from 'node:path'
import { chromium } from 'playwright'

const [, , dist, outDir] = process.argv
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.png': 'image/png', '.webp': 'image/webp' }
const server = await new Promise((r) => {
  const s = http.createServer((req, res) => {
    const url = (req.url ?? '/').split('?')[0]
    let file = path.join(dist, decodeURIComponent(url).replace(/^\/cabinet/, ''))
    if (!fs.existsSync(file) || fs.statSync(file).isDirectory()) file = path.join(dist, 'index.html')
    res.writeHead(200, { 'Content-Type': MIME[path.extname(file)] ?? 'application/octet-stream' })
    res.end(fs.readFileSync(file))
  })
  s.listen(5658, () => r(s))
})
fs.mkdirSync(outDir, { recursive: true })
const fxDir = path.resolve('tools/cabinet-visual-check/fixtures')
const load = (n) => JSON.parse(fs.readFileSync(path.join(fxDir, n), 'utf8'))
const tmp = (n) => JSON.parse(fs.readFileSync(path.resolve('.tmp', n), 'utf8'))

// Настоящие хостинги и домены из старых фикстур -> выдуманные.
const FAKE = [
  [/https?:\/\/[a-z0-9.-]+\/login/g, 'https://example.com/login'],
  [/([a-z0-9-]+)\.dodo-vpn\.net/g, '$1.example.com'],
  [/Wcloud Обход/g, 'Lumen Обход'], [/Wcloud/g, 'Lumen'],
  [/FreakHosting/g, 'PixelVPS'], [/HipHosting/g, 'HillHost'], [/Hostup/g, 'Fjord Cloud'],
  [/UpCloud/g, 'SkyRack'], [/Aeza/g, 'NordHost'], [/Dasabo/g, 'Basalt'], [/intezio/g, 'intera'],
  [/qwins\.co/g, 'quark.host'], [/xorek/g, 'orbis'], [/TEST Remnawave/g, 'Тестовая панель'],
  [/Germany4_Rastyan/g, 'Germany_Main'], [/Rastyan/g, 'Main'], [/Растян/g, 'резерв'],
]
const anon = (o) => { let s = JSON.stringify(o); for (const [re, to] of FAKE) s = s.replace(re, to); return JSON.parse(s) }

const AUTH = { '/auth/refresh': { access_token: 'stub', token_type: 'Bearer', expires_in: 3600 } }
const ADMIN = {
  '/me': { id: 1, email: 'admin@example.com', email_verified: true, language: 'ru', providers: ['password'], has_telegram_link: true, has_password: true, google_oauth_enabled: false, is_admin: true, customer_id: 1 },
  '/admin/bootstrap': { providers: {}, features: {} },
  '/admin/reviews': { enabled: true, items: [], total: 0, counts: { all: 0, pending: 0, published: 0, hidden: 0 } },
}

async function mark(locator, label, where = 'top') {
  await locator.first().evaluate((el, args) => {
    const [text, side] = args
    const r = el.getBoundingClientRect()
    const pad = 6
    const box = document.createElement('div')
    Object.assign(box.style, {
      position: 'fixed', left: `${r.left - pad}px`, top: `${r.top - pad}px`,
      width: `${r.width + pad * 2}px`, height: `${r.height + pad * 2}px`,
      border: '3px solid #FFB020', borderRadius: '14px', boxShadow: '0 0 0 5px rgba(255,176,32,.22)',
      pointerEvents: 'none', zIndex: 2147483646,
    })
    document.body.appendChild(box)
    if (!text) return
    const tag = document.createElement('div')
    tag.textContent = text
    Object.assign(tag.style, {
      position: 'fixed', background: '#FFB020', color: '#1d1400',
      font: '800 15px/1.2 Manrope, Inter, system-ui, sans-serif', padding: '7px 12px',
      borderRadius: '10px', zIndex: 2147483647, whiteSpace: 'nowrap', boxShadow: '0 6px 18px rgba(0,0,0,.35)',
    })
    document.body.appendChild(tag)
    const th = tag.offsetHeight
    const tw = tag.offsetWidth
    let top = side === 'bottom' || r.top - pad - th - 8 < 4 ? r.bottom + pad + 8 : r.top - pad - th - 8
    let left = Math.min(Math.max(4, r.left - pad), window.innerWidth - tw - 8)
    if (side === 'right') {
      top = r.top + (r.height - th) / 2
      left = Math.min(r.right + pad + 12, window.innerWidth - tw - 8)
    }
    if (side === 'left') {
      top = r.top + (r.height - th) / 2
      left = Math.max(4, r.left - pad - tw - 12)
    }
    tag.style.top = `${top}px`
    tag.style.left = `${left}px`
  }, [label, where], { timeout: 4000 }).catch((e) => console.log('MARK MISS', label, String(e).split('\n')[0].slice(0, 120)))
}

async function shot(name, route, vp, fx, prep) {
  const browser = await chromium.launch(process.env.CAB_CHROME ? { executablePath: process.env.CAB_CHROME } : {})
  const mobile = vp.width < 640
  const ctx = await browser.newContext({ viewport: vp, deviceScaleFactor: 2, locale: 'ru-RU', timezoneId: 'Europe/Moscow', colorScheme: 'dark', hasTouch: mobile, isMobile: mobile })
  await ctx.addInitScript(() => { try { localStorage.setItem('theme', 'dark'); localStorage.setItem('cab_theme', 'dark'); localStorage.setItem('onboarding_completed', 'true') } catch {} })
  const map = { ...AUTH, ...fx }
  await ctx.route('**/cabinet/api/**', (r) => {
    const u = new URL(r.request().url())
    const p = u.pathname.replace('/cabinet/api', '')
    const hit = map[p + u.search] ?? map[p]
    if (hit === undefined) console.log('UNMAPPED', name, p + u.search)
    r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(hit ?? {}) })
  })
  const page = await ctx.newPage()
  page.on('pageerror', (e) => console.log('PAGEERR', name, e.message.slice(0, 200)))
  await page.goto(`http://localhost:5658${route}`, { waitUntil: 'networkidle' })
  await page.waitForTimeout(1600)
  if (process.env.NOPREP) prep = null
  if (prep) await prep(page)
  await page.screenshot({ path: path.join(outDir, name) })
  await browser.close()
  console.log('ok', name)
}



const only = process.env.ONLY ? process.env.ONLY.split(',') : null
const want = (n) => !only || only.some((o) => n.startsWith(o))
const PC = { width: 1440, height: 900 }
const PHONE = { width: 390, height: 844 }
const BOOT = { '/admin/bootstrap': { providers: {}, features: {}, sales_mode: 'tariffs', version: '5.42.0' } }

if (want('01')) {
  const fx = load('admin-user.json')
  const price = (m, rub) => ({ months: m, amount_rub: rub })
  fx['/admin/tariffs'] = [
    { id: 1, slug: 'basic', name: 'Базовый', is_active: true, prices: [price(1, 200), price(3, 540), price(6, 990), price(12, 1800)] },
    { id: 2, slug: 'premium', name: 'Премиум', is_active: true, prices: [price(1, 350), price(3, 950)] },
  ]
  const quote = { tariff_name: 'Базовый', months: 3, amount_rub: 486, base_amount_rub: 540 }
  const base = '/admin/users/1560/payment-links'
  fx[base] = { items: [
    { id: 2, url: 'https://vpn.example.com/cabinet/pay/demo', state: 'active', tariff_name: 'Базовый', months: 3, expires_at: '2027-01-04T10:00:00Z', created_at: '2026-12-28T10:00:00Z' },
    { id: 1, url: 'https://vpn.example.com/cabinet/pay/old', state: 'paid', tariff_name: 'Базовый', months: 1, expires_at: '2026-12-05T10:00:00Z', created_at: '2026-11-28T10:00:00Z', payment_id: 9120 },
  ] }
  fx[base + '/quote'] = quote
  await shot('01-ssylka-na-oplatu-pk.png', '/cabinet/admin/users/1560', PC, { ...ADMIN, ...fx, ...BOOT }, async (page) => {
    await page.getByText('Ссылка на оплату', { exact: true }).first().click()
    await page.waitForTimeout(900)
    await page.locator('button').filter({ hasText: /^\s*3\s*мес\.?\s*$/ }).first().click({ timeout: 5000 })
    await page.waitForTimeout(500)
  })
}
if (want('02')) await shot('02-stranica-platelshchika-telefon.png', '/cabinet/pay/demo', PHONE, load('pay-link.json'))
if (want('03')) {
  const g = JSON.parse(JSON.stringify(load('admin-guide.json')).replaceAll('DoDo App', 'Demo App'))
  const ios = g['/admin/guide'].config.platforms.ios
  if (ios[1]) ios[1].disabled = true
  await shot('03-gaid-vyklyuchit-pk.png', '/cabinet/admin/guide', PC, { ...ADMIN, ...g, ...BOOT }, async (page) => {
    await page.getByText(ios[1].name, { exact: true }).first().click()
    await page.waitForTimeout(900)
  })
}
if (want('04')) {
  const d = anon(load('admin-nodes-checks.json'))
  for (const c of Object.values(d['/admin/status/targets'].checks)) {
    if (c.operators) continue
    Object.assign(c, { russia: { state: 'ok', ok: 28, total: 29 }, russia_source: 'cheburcheck', russia_failed: ['Demo Telecom (Псков)'] })
  }
  await shot('04-znachok-rf-telefon.png', '/cabinet/admin/nodes', PHONE, { ...ADMIN, ...d, ...BOOT }, async (page) => {
    await page.locator('button[aria-label^="Россия"]').first().click()
    await page.waitForTimeout(700)
  })
}
server.close()
