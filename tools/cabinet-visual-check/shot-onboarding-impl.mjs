// Снимки реализованных «Первых шагов» и кнопки «?» с подставным API.
// node tools/cabinet-visual-check/shot-onboarding-impl.mjs <dist> <out>   (ONLY=a,b — выборочно)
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
  s.listen(5656, () => r(s))
})
fs.mkdirSync(outDir, { recursive: true })
const fxDir = path.resolve('tools/cabinet-visual-check/fixtures')
const load = (n) => JSON.parse(fs.readFileSync(path.join(fxDir, n), 'utf8'))

const AUTH = { '/auth/refresh': { access_token: 'stub', token_type: 'Bearer', expires_in: 3600 } }
const ADMIN = {
  '/me': { id: 1, email: 'admin@example.com', email_verified: true, language: 'ru', providers: ['password'], has_telegram_link: true, has_password: true, google_oauth_enabled: false, is_admin: true, customer_id: 1 },
  '/admin/bootstrap': { providers: {}, features: {}, sales_mode: 'tariffs', version: '5.39.0' },
  '/admin/reviews': { enabled: true, items: [], total: 0, counts: { all: 0, pending: 0, published: 0, hidden: 0 } },
  '/admin/attention': { items: [] },
  '/admin/attention/dismissed': { items: [] },
}
const OVERVIEW = load('admin-overview.json')

const onb = (o = {}) => ({
  active: true, hidden: false, client_paid: false, panel: true,
  tariff: { state: 'none' }, payment: false,
  trial: { decided: false, enabled: true, days: 3, traffic_gb: 10 },
  test_purchase: false, ...o,
})

async function shot(name, route, vp, fx, prep) {
  const browser = await chromium.launch(process.env.CAB_CHROME ? { executablePath: process.env.CAB_CHROME } : {})
  const mobile = vp.width < 640
  const ctx = await browser.newContext({ viewport: vp, deviceScaleFactor: 1, locale: 'ru-RU', timezoneId: 'Europe/Moscow', colorScheme: 'dark', hasTouch: mobile, isMobile: mobile })
  await ctx.addInitScript(() => { try { localStorage.setItem('theme', 'dark'); localStorage.setItem('cab_theme', 'dark'); localStorage.setItem('onboarding_completed', 'true') } catch {} })
  const map = { ...AUTH, ...ADMIN, ...OVERVIEW, ...fx }
  // Декор-тема как у сервиса: её отдаёт /auth/bootstrap, атрибут на <html> ставит само приложение.
  if (process.env.DECOR) map['/auth/bootstrap'] = { decor_theme: process.env.DECOR }
  await ctx.route('**/cabinet/api/**', (r) => {
    const u = new URL(r.request().url())
    const p = u.pathname.replace('/cabinet/api', '')
    const hit = map[p + u.search] ?? map[p]
    r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(hit ?? {}) })
  })
  const page = await ctx.newPage()
  page.on('pageerror', (e) => console.log('PAGEERR', name, e.message.slice(0, 200)))
  await page.goto(`http://localhost:5656${route}`, { waitUntil: process.env.WAIT ? 'domcontentloaded' : 'networkidle' })
  if (process.env.WAIT) await page.locator('#first-steps').waitFor()
  await page.waitForTimeout(Number(process.env.WAIT ?? 1200))
  if (prep) await prep(page)
  await page.screenshot({ path: path.join(outDir, name), fullPage: !!process.env.FULL })
  await browser.close()
  console.log('ok', name)
}

const only = process.env.ONLY ? process.env.ONLY.split(',') : null
const want = (n) => !only || only.includes(n)
const PC = { width: 1440, height: 1000 }

if (want('a')) await shot('a-new-admin-pc.png', '/cabinet/admin', PC, { '/admin/onboarding': onb() })
if (want('b')) await shot('b-auto-tariff-pc.png', '/cabinet/admin', PC, {
  '/admin/onboarding': onb({ tariff: { state: 'auto', id: 1, prices: [150, 400, 750, 1400] }, payment: true }),
}, async (page) => {
  await page.getByRole('button', { name: /Как проверить/ }).click()
  await page.waitForTimeout(400)
})
if (want('c')) await shot('c-trial-off-panel-down.png', '/cabinet/admin', PC, {
  '/admin/onboarding': onb({ panel: false, tariff: { state: 'ok' }, payment: true, trial: { decided: false, enabled: false, days: 0, traffic_gb: 0 } }),
})
if (want('d')) await shot('d-all-done.png', '/cabinet/admin', PC, {
  '/admin/onboarding': onb({ tariff: { state: 'ok' }, payment: true, trial: { decided: true, enabled: true, days: 3, traffic_gb: 10 }, test_purchase: true }),
})
if (want('e')) await shot('e-experienced.png', '/cabinet/admin', PC, { '/admin/onboarding': { active: false, hidden: false, client_paid: true } })
if (want('f')) await shot('f-help-tariffs.png', '/cabinet/admin/tariffs', PC, { ...load('admin-tariffs-full.json'), '/admin/onboarding': onb() }, async (page) => {
  await page.getByRole('button', { name: 'Подсказка по разделу' }).click()
  await page.waitForTimeout(500)
})
if (want('g')) await shot('g-mobile.png', '/cabinet/admin', { width: 390, height: 844 }, { '/admin/onboarding': onb({ tariff: { state: 'ok' } }) })
if (want('h')) await shot('h-mobile-menu.png', '/cabinet/admin', { width: 390, height: 844 }, { '/admin/onboarding': onb({ tariff: { state: 'ok' } }) }, async (page) => {
  await page.getByRole('button', { name: /Меню|menu/i }).first().click()
  await page.waitForTimeout(600)
})
if (want('i')) await shot('i-collapsed.png', '/cabinet/admin', PC, { '/admin/onboarding': onb({ tariff: { state: 'ok' } }) }, async (page) => {
  await page.getByRole('button', { name: 'Свернуть «Первые шаги»' }).click()
  await page.waitForTimeout(400)
})
const M = { width: 390, height: 844 }
if (want('j')) await shot('j-settings-pay.png', '/cabinet/admin/settings?open=payments', PC, { ...load('admin-settings-full.json'), '/admin/onboarding': onb() })
if (want('k')) await shot('k-users-mobile.png', '/cabinet/admin/users', M, { ...load('users-mobile-5-36.json'), '/admin/onboarding': onb() })
if (want('l')) await shot('l-infra-mobile.png', '/cabinet/admin/infra', M, { ...load('admin-infra.json'), '/admin/onboarding': onb() })
if (want('m')) await shot('m-settings-mobile.png', '/cabinet/admin/settings', M, { ...load('admin-settings-full.json'), '/admin/onboarding': onb() })
if (want('n')) await shot('n-payments-mobile.png', '/cabinet/admin/payments', M, { ...load('admin-payments.json'), '/admin/onboarding': onb() })
if (want('o')) await shot('o-tariffs-mobile.png', '/cabinet/admin/tariffs', M, { ...load('admin-tariffs-full.json'), '/admin/onboarding': onb() })
const NEXT = (o = {}) => onb({
  phase: 'next', client_paid: true,
  next: [
    { id: 'status', done: false, skipped: false },
    { id: 'alerts', done: true, skipped: false },
    { id: 'moynalog', done: false, skipped: true },
    { id: 'links', done: false, skipped: false },
    { id: 'backup', done: false, skipped: false },
  ], ...o,
})
if (want('p')) await shot('p-next-pc.png', '/cabinet/admin', PC, { '/admin/onboarding': NEXT() })
if (want('q')) await shot('q-next-mobile.png', '/cabinet/admin', M, { '/admin/onboarding': NEXT() })
if (want('r')) await shot('r-next-done.png', '/cabinet/admin', PC, {
  '/admin/onboarding': NEXT({ next: ['status', 'alerts', 'moynalog', 'links', 'backup'].map((id) => ({ id, done: id !== 'moynalog', skipped: id === 'moynalog' })) }),
})
server.close()
