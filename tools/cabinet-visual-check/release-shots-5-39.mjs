// Кадры к релизу 5.39.0: cisPay и свои названия кнопок, фильтр по тарифу, тарифы в статистике,
// сертификаты нод, оценки провайдеров, продление до своей даты.
// node tools/cabinet-visual-check/release-shots-5-39.mjs <dist> <out>   (ONLY=01,03 — выборочно)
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
  s.listen(5655, () => r(s))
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
  await page.goto(`http://localhost:5655${route}`, { waitUntil: 'networkidle' })
  await page.waitForTimeout(1600)
  if (prep) await prep(page)
  await page.screenshot({ path: path.join(outDir, name) })
  await browser.close()
  console.log('ok', name)
}

// --- Оформление: cisPay (СБП, карта, крипта) и своё название кнопки
const CHECKOUT = { ...load('home-regular.json'), ...load('checkout-methods-new.json') }
CHECKOUT['/me/notifications/unread'] = { count: 0, items: [] }
CHECKOUT['/auth/bootstrap'] = {
  ...CHECKOUT['/auth/bootstrap'],
  payment_providers: { yookassa: true, telegram: true, cispay: true, cispay_sbp: true, cispay_card: true, cispay_crypto: true },
  yookassa_methods: ['sbp'],
  cispay_methods: ['sbp', 'card', 'crypto'],
  checkout_default_method: 'cispay_sbp',
  payment_method_labels: { 'yookassa:sbp': 'Оплата по QR' },
}

// --- Инфраструктура с оценками провайдеров
const INFRA = anon(load('admin-infra.json'))
{
  const u = (n) => `aaaa00${String(n).padStart(2, '0')}-0000-4000-8000-000000000000`
  INFRA['/admin/infra/providers'].meta = {
    [u(1)]: { rating: 1, note: 'Вечером скорость проседает. Не продлевать.' },
    [u(3)]: { rating: 3, note: 'Стабильно, пинг до МСК ~28 мс.' },
    [u(5)]: { rating: 1, note: '' },
    [u(7)]: { rating: 3, note: 'IP чистый, YouTube без капчи.' },
    [u(9)]: { rating: 2, note: '' },
  }
}

const CERTS = { ...ADMIN, ...anon(load('admin-nodes-certs.json')) }
const only = process.env.ONLY ? process.env.ONLY.split(',') : null
const want = (n) => !only || only.some((o) => n.startsWith(o))
const PC = { width: 1440, height: 900 }

if (want('01')) await shot('01-oplata-cispay-pk.png', '/cabinet/checkout?tariff=premium&months=1', { width: 1440, height: 1000 }, CHECKOUT, async (page) => {
  await page.getByRole('button', { name: /Изменить/ }).first().click()
  await page.waitForTimeout(900)
  await mark(page.getByText('Оплата по QR', { exact: true }).last().locator('xpath=ancestor::button[1]'), 'Своё название кнопки', 'left')
  await mark(page.locator('button').filter({ hasText: 'СБП' }).filter({ hasText: 'cisPay' }).last(), 'Касса cisPay: СБП, карта, крипта', 'right')
})
if (want('02')) await shot('02-polzovateli-filtr-tarif-pk.png', '/cabinet/admin/users', PC, { ...ADMIN, ...anon(tmp('tf/users.json')) }, async (page) => {
  await page.locator('th button[aria-label*="ариф"]').first().click()
  await page.waitForTimeout(600)
  await mark(page.getByRole('menu').or(page.getByRole('listbox')).first(), 'Фильтр по тарифу со счётчиками', 'left')
})
if (want('03')) await shot('03-statistika-tarify-pk.png', '/cabinet/admin/stats', PC, { ...ADMIN, ...anon(tmp('tf/stats.json')) }, async (page) => {
  await page.getByRole('tab', { name: /Пользователи/ }).first().click()
  await page.waitForTimeout(900)
  const title = page.getByText(/Кто на каком тарифе/).first()
  await title.scrollIntoViewIfNeeded()
  await page.evaluate(() => window.scrollBy(0, -90))
  await page.waitForTimeout(600)
  await mark(title, 'Новый блок в статистике', 'right')
})
if (want('04')) await shot('04-nody-sertifikaty-spisok-pk.png', '/cabinet/admin/nodes', PC, CERTS, async (page) => {
  await mark(page.getByText('истёк', { exact: true }).first(), 'Срок сертификата домена', 'left')
})
if (want('05')) await shot('05-noda-sertifikaty-pk.png', '/cabinet/admin/nodes?node=n3', PC, CERTS, async (page) => {
  const h = page.getByText('Сертификаты', { exact: true }).last()
  await h.scrollIntoViewIfNeeded()
  await h.click().catch(() => {})
  await page.waitForTimeout(900)
  await h.scrollIntoViewIfNeeded()
  await mark(h, 'Сертификаты доменов ноды', 'left')
})
if (want('06')) await shot('06-provaidery-ocenka-pk.png', '/cabinet/admin/infra', PC, { ...ADMIN, ...INFRA }, async (page) => {
  await page.getByRole('tab', { name: /Провайдеры/ }).click()
  await page.waitForTimeout(900)
  await mark(page.getByRole('button', { name: /Сортировка/ }), 'Сортировка и фильтр по оценке', 'left')
})
if (want('07')) await shot('07-prodlit-do-daty-pk.png', '/cabinet/admin/infra', PC, { ...ADMIN, ...INFRA }, async (page) => {
  await page.getByRole('tab', { name: /Провайдеры/ }).click()
  await page.waitForTimeout(900)
  await page.getByRole('button', { name: /^Оплатить$/ }).first().click()
  await page.waitForTimeout(800)
  await page.getByRole('button', { name: /Другая дата/ }).last().click()
  await page.waitForTimeout(700)
  await mark(page.getByRole('button', { name: /Другая дата/ }).last(), 'Продлить до своей даты', 'left')
})
if (want('08')) await shot('08-oplata-cispay-telefon.png', '/cabinet/checkout?tariff=premium&months=1', { width: 390, height: 844 }, CHECKOUT, async (page) => {
  const btn = page.getByText(/cisPay/).first()
  await btn.scrollIntoViewIfNeeded()
  await page.evaluate(() => window.scrollBy(0, -160))
  await page.waitForTimeout(500)
})
server.close()
