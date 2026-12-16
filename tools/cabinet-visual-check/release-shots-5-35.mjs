// Кадры к релизу 5.35.0 (отзывы клиентов): node tools/cabinet-visual-check/release-shots-5-35.mjs <dist> <out>
// Данные выдуманные: имена, тексты и даты придуманы для снимков, настоящих пользователей и их отзывов здесь нет.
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
  s.listen(5651, () => r(s))
})
fs.mkdirSync(outDir, { recursive: true })

const review = (id, name, rating, body, extra = {}) => ({
  id, rating, body, author_name: name, author_avatar_url: null, client_since: '2026-08-14',
  tariff_label: '', is_trial: false, created_at: `2026-11-${10 + id}T10:00:00Z`, ...extra,
})
const items = [
  review(1, 'Алексей', 5, 'Пользуюсь с зимы, ни одного разрыва. Видео и стримы идут без буферизации даже вечером.', { tariff_label: 'Годовой' }),
  review(2, 'Мария', 4, 'Подключила на телефон и ноутбук за пару минут. Хотелось бы больше локаций в Азии.', {
    tariff_label: '3 месяца', reply: { body: 'Спасибо! Азию уже добавляем: на днях появятся Япония и Сингапур.', at: '2026-11-18T09:00:00Z' },
  }),
  review(3, null, 5, 'Попробовал по совету друга и остался. Поддержка отвечает быстро.', { is_trial: true, client_since: '2026-10-02' }),
  review(4, 'Игорь', 5, 'Всё работает стабильно, оплата прошла с первого раза, ключ подключился сразу.', { tariff_label: 'Месяц', client_since: '2026-09-21' }),
  review(5, 'Ольга', 3, 'Скорость днём бывает не очень, вечером отлично. В целом довольна.', { tariff_label: 'Месяц', client_since: '2026-10-30' }),
  review(6, 'Денис', 5, 'Сервис выручил в поездке, везде всё открывалось. Рекомендую.', { tariff_label: 'Годовой', client_since: '2026-07-05' }),
]
const mine = { ...items[1], status: 'published', visibility: 'name', display_name: 'Мария' }
const adminItems = items.map((r, i) => ({
  ...r, status: i === 0 ? 'pending' : 'published', visibility: r.author_name ? 'name' : 'anonymous',
  display_name: r.author_name ?? '', by_admin: i === 3, customer_id: 100 + i, telegram_id: null,
  updated_at: r.created_at, published_at: r.created_at,
}))
const ME = { id: 1, email: 'user@example.com', email_verified: true, language: 'ru', providers: ['telegram'], has_telegram_link: true, has_password: false, google_oauth_enabled: false, is_admin: true, customer_id: 1 }
const AUTH = { '/auth/refresh': { access_token: 'stub', token_type: 'Bearer', expires_in: 3600 }, '/me': ME, '/admin/bootstrap': { providers: {}, features: {} } }
const settings = JSON.parse(fs.readFileSync(path.resolve('tools/cabinet-visual-check/fixtures/admin-settings-full.json'), 'utf8'))
settings['/admin/settings'].groups.push({
  id: 'reviews',
  fields: [
    { key: 'REVIEWS_ENABLED', type: 'bool', value: 'true', source: 'db', instant: true },
    { key: 'REVIEWS_WRITE_POLICY', type: 'enum', value: 'trial_paid', source: 'db', instant: false, enum_values: ['verified', 'trial_paid', 'paid'] },
    { key: 'REVIEWS_PUBLISH_MODE', type: 'enum', value: 'moderated', source: 'db', instant: false, enum_values: ['instant', 'moderated'] },
    { key: 'REVIEWS_LANDING_LIMIT', type: 'int', value: '6', source: 'db', instant: false },
  ],
})
const FX = {
  '/public/reviews': { enabled: true, items },
  '/public/reviews/featured': { items },
  '/me/review': { enabled: true, moderated: true, can_write: true, policy: 'trial_paid', author: { name: 'Мария' }, review: mine },
  '/admin/reviews': { enabled: true, items: adminItems, total: adminItems.length, counts: { all: 6, pending: 1, published: 5, hidden: 0 } },
  ...settings,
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
    tag.style.top = `${top}px`
    tag.style.left = `${left}px`
  }, [label, where])
}

async function shot(name, route, vp, prep) {
  const browser = await chromium.launch()
  const ctx = await browser.newContext({ viewport: vp, deviceScaleFactor: 2, locale: 'ru-RU', timezoneId: 'Europe/Moscow', colorScheme: 'dark' })
  await ctx.addInitScript(() => { try { localStorage.setItem('theme', 'dark'); localStorage.setItem('cab_theme', 'dark'); localStorage.setItem('onboarding_completed', 'true') } catch {} })
  const map = { ...AUTH, ...FX }
  await ctx.route('**/cabinet/api/**', (r) => {
    const p = new URL(r.request().url()).pathname.replace('/cabinet/api', '')
    r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(map[p] ?? {}) })
  })
  const page = await ctx.newPage()
  await page.goto(`http://localhost:5651${route}`, { waitUntil: 'networkidle' })
  await page.waitForTimeout(1800)
  if (prep) await prep(page)
  await page.screenshot({ path: path.join(outDir, name) })
  await browser.close()
  console.log('ok', name)
}

// Обзор раздела «Отзывы» целиком: раздел новый, поэтому без выделений — просто как он выглядит.
await shot('01-otzyvy-pk.png', '/cabinet/reviews', { width: 1440, height: 860 })
await shot('02-otzyvy-telefon.png', '/cabinet/reviews', { width: 390, height: 844 })
await shot('03-forma-otzyva-telefon.png', '/cabinet/reviews/write', { width: 390, height: 844 })
await shot('04-lending-otzyvy.png', '/cabinet/landing', { width: 1440, height: 900 }, async (page) => {
  await page.locator('#reviews').scrollIntoViewIfNeeded()
  await page.waitForTimeout(1200)
})
await shot('05-moderaciya-admin.png', '/cabinet/admin/reviews', { width: 1440, height: 760 })
await shot('06-okno-otzyva-admin.png', '/cabinet/admin/reviews', { width: 1440, height: 1100 }, async (page) => {
  await page.getByRole('button', { name: 'Ответить' }).first().click()
  await page.waitForTimeout(900)
})
await shot('07-nastroyki-otzyvov.png', '/cabinet/admin/settings', { width: 1440, height: 1100 }, async (page) => {
  await page.getByRole('button', { name: 'Отзывы' }).first().click()
  await page.waitForTimeout(900)
  await page.mouse.move(2, 2)
  await page.evaluate(() => window.scrollTo(0, 0))
  await page.waitForTimeout(300)
})

server.close()
