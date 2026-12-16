// Снимки вкладки «Провайдеры» инфраструктуры: оценка (рамка + значок), заметка, сортировка/фильтр,
// подсказка по флагу ноды, окно редактирования с оценкой и заметкой. ПК и телефон.
// Сначала собрать dist: cd web/cabinet && npm run build:only
// Запуск: CAB_CHROME=... node tools/cabinet-visual-check/shot-infra-providers.mjs [.tmp/infra-providers]
import { chromium } from 'playwright'
import http from 'node:http'
import path from 'node:path'
import fs from 'node:fs'

const dist = path.resolve('internal/cabinet/web/dist')
const out = path.resolve(process.argv[2] || '.tmp/infra-providers')
fs.mkdirSync(out, { recursive: true })
const base = JSON.parse(fs.readFileSync('tools/cabinet-visual-check/fixtures/admin-infra.json', 'utf8'))
const u = (n) => `aaaa00${String(n).padStart(2, '0')}-0000-4000-8000-000000000000`
base['/admin/infra/providers'].meta = {
  [u(1)]: { rating: 1, note: 'Скорость проседает вечером до 40 Мбит. Не продлевать.' },
  [u(3)]: { rating: 3, note: 'Стабильно, пинг до МСК ~28 мс. Поддержка отвечает за 10 минут.' },
  [u(5)]: { rating: 1, note: '' },
  [u(7)]: { rating: 3, note: 'Шведский IP не в чёрных списках, YouTube без капчи.' },
  [u(9)]: { rating: 2, note: '' },
  [u(99)]: { rating: null, note: 'Блокировали аккаунт без объяснений, деньги вернули через месяц.' },
}
const MIME = { '.js': 'text/javascript', '.css': 'text/css', '.html': 'text/html', '.svg': 'image/svg+xml', '.json': 'application/json', '.woff2': 'font/woff2' }
const server = http.createServer((req, res) => {
  const p = (req.url ?? '/').split('?')[0]
  let f = path.join(dist, p.replace(/^\/cabinet/, ''))
  if (!fs.existsSync(f) || fs.statSync(f).isDirectory()) f = path.join(dist, 'index.html')
  res.writeHead(200, { 'Content-Type': MIME[path.extname(f)] ?? 'application/octet-stream' })
  res.end(fs.readFileSync(f))
})
await new Promise((r) => server.listen(5612, r))
const browser = await chromium.launch(process.env.CAB_CHROME ? { executablePath: process.env.CAB_CHROME } : {})
const errors = []
const puts = []

async function open(w, h) {
  const fx = JSON.parse(JSON.stringify(base))
  Object.assign(fx, {
    '/auth/refresh': { access_token: 'stub', token_type: 'Bearer', expires_in: 3600 },
    '/me': { id: 1, email: 'a@example.com', email_verified: true, language: 'ru', providers: ['password'], has_telegram_link: true, has_password: true, is_admin: true, customer_id: 1 },
    '/admin/bootstrap': { providers: {}, features: {} },
  })
  const ctx = await browser.newContext({ viewport: { width: w, height: h }, deviceScaleFactor: 1.5, colorScheme: 'dark', locale: 'ru-RU', timezoneId: 'Europe/Moscow', hasTouch: w < 640, isMobile: w < 640 })
  await ctx.addInitScript(() => {
    localStorage.setItem('onboarding_completed', 'true')
    localStorage.setItem('cab_theme', 'dark')
  })
  await ctx.route('**/cabinet/api/**', async (route) => {
    const req = route.request()
    const p = new URL(req.url()).pathname.replace('/cabinet/api', '')
    if (p === '/admin/infra/provider-meta' && req.method() === 'PUT') {
      puts.push(JSON.parse(req.postData() ?? '{}'))
      return route.fulfill({ status: 200, contentType: 'application/json', body: req.postData() ?? '{}' })
    }
    route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(fx[p] ?? {}) })
  })
  const page = await ctx.newPage()
  page.on('pageerror', (e) => errors.push(String(e)))
  await page.goto('http://localhost:5612/cabinet/admin/infra', { waitUntil: 'networkidle' })
  await page.waitForTimeout(1200)
  await page.getByRole('tab', { name: /Провайдеры/ }).click()
  await page.waitForTimeout(900)
  return page
}
const shot = (page, name, full = false) => page.screenshot({ path: `${out}/${name}.png`, fullPage: full })

// ── ПК ──
let page = await open(1440, 1000)
await shot(page, 'pc-list', true)
await page.locator('button[aria-label="Германия 3"], button[aria-expanded]').first()
const flags = page.locator('main button[aria-expanded="false"] span.inline-flex.h-\\[14px\\]')
await flags.nth(2).hover()
await page.waitForTimeout(400)
await shot(page, 'pc-flag-tip')
await page.mouse.move(5, 5)
await page.waitForTimeout(300)
await page.getByRole('button', { name: /Сортировка/ }).click()
await page.waitForTimeout(300)
await shot(page, 'pc-sort-menu')
await page.getByRole('menuitem', { name: /Сначала хорошие/ }).click()
await page.waitForTimeout(500)
await shot(page, 'pc-sorted-good', true)
await page.getByRole('button', { name: /Сортировка/ }).click()
await page.getByRole('button', { name: /^Плохие$/ }).click()
await page.keyboard.press('Escape')
await page.waitForTimeout(400)
await shot(page, 'pc-filter-bad')
// окно редактирования: Hostup (хороший, с заметкой)
await page.getByRole('button', { name: /Сортировка/ }).click()
await page.getByRole('button', { name: /^Все$/ }).click()
await page.keyboard.press('Escape')
await page.waitForTimeout(300)
const card = page.locator('div.flex.flex-col.rounded-2xl', { hasText: 'Hostup' }).first()
await card.getByRole('button', { name: 'Действия' }).click()
await page.waitForTimeout(250)
await page.getByRole('menuitem', { name: /Изменить провайдера/ }).click()
await page.waitForTimeout(500)
await shot(page, 'pc-edit')
// сменить оценку на «Плохой», дописать заметку, сохранить
await page.getByRole('radio', { name: /Плохой/ }).click()
await page.locator('textarea').fill('Проверка сохранения заметки')
await page.waitForTimeout(200)
await shot(page, 'pc-edit-changed')
await page.getByRole('button', { name: /Сохранить/ }).click()
await page.waitForTimeout(800)
await page.context().close()

// ── Телефон ──
page = await open(390, 844)
await shot(page, 'm-list')
await shot(page, 'm-list-full', true)
const mflags = page.locator('main button[aria-expanded="false"] span.inline-flex.h-\\[14px\\]')
await mflags.nth(2).click()
await page.waitForTimeout(400)
await shot(page, 'm-flag-tip')
await page.mouse.click(5, 300)
await page.waitForTimeout(300)
await page.getByRole('button', { name: /Сортировка/ }).click()
await page.waitForTimeout(300)
await shot(page, 'm-sort-menu')
await page.keyboard.press('Escape')
await page.locator('button.text-left', { hasText: 'qwins.co' }).first().click()
await page.waitForTimeout(600)
await shot(page, 'm-edit')
await page.context().close()

await browser.close()
server.close()
console.log('PUT provider-meta:', JSON.stringify(puts))
console.log(errors.length ? 'PAGE ERRORS:\n' + errors.join('\n') : 'no page errors')
