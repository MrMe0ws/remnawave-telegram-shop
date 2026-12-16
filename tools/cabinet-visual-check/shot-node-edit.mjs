// Снимки формы окна ноды: «грязное» состояние, выпадающие списки, панель профилей, metadata.
// Запуск: CAB_CHROME=... node tools/cabinet-visual-check/shot-node-edit.mjs [.tmp/node-edit]
import { chromium } from 'playwright'
import http from 'node:http'
import path from 'node:path'
import fs from 'node:fs'

const dist = path.resolve('internal/cabinet/web/dist')
const out = path.resolve(process.argv[2] || '.tmp/node-edit')
fs.mkdirSync(out, { recursive: true })
const fx = JSON.parse(fs.readFileSync('tools/cabinet-visual-check/fixtures/admin-node-edit.json', 'utf8'))
const MIME = { '.js': 'text/javascript', '.css': 'text/css', '.html': 'text/html', '.svg': 'image/svg+xml', '.json': 'application/json', '.woff2': 'font/woff2' }
const fixtures = {
  '/auth/refresh': { access_token: 'stub', token_type: 'Bearer', expires_in: 3600 },
  '/me': { id: 1, email: 'a@example.com', email_verified: true, language: 'ru', providers: ['password'], has_telegram_link: true, has_password: true, google_oauth_enabled: false, is_admin: true, customer_id: 1 },
  '/admin/bootstrap': { providers: {}, features: {} },
  ...fx,
}
const server = http.createServer((req, res) => {
  const u = (req.url ?? '/').split('?')[0]
  let f = path.join(dist, u.replace(/^\/cabinet/, ''))
  if (!fs.existsSync(f) || fs.statSync(f).isDirectory()) f = path.join(dist, 'index.html')
  res.writeHead(200, { 'Content-Type': MIME[path.extname(f)] ?? 'application/octet-stream' })
  res.end(fs.readFileSync(f))
})
await new Promise((r) => server.listen(5601, r))
const browser = await chromium.launch(process.env.CAB_CHROME ? { executablePath: process.env.CAB_CHROME } : {})

async function open(theme, w, h, node = 'n3') {
  const ctx = await browser.newContext({ viewport: { width: w, height: h }, deviceScaleFactor: 1.5, colorScheme: theme, locale: 'ru-RU' })
  await ctx.addInitScript((m) => { localStorage.setItem('onboarding_completed', 'true'); localStorage.setItem('cab_theme', m) }, theme)
  await ctx.route('**/cabinet/api/**', (route) => {
    const p = new URL(route.request().url()).pathname.replace('/cabinet/api', '')
    route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(fixtures[p] ?? {}) })
  })
  const page = await ctx.newPage()
  page.on('pageerror', (e) => console.warn('pageerror', String(e)))
  await page.goto(`http://localhost:5601/cabinet/admin/nodes?node=${node}`, { waitUntil: 'networkidle' })
  await page.waitForTimeout(1500)
  return page
}
const body = (page) => page.locator('.admin-modal-panel > div.overflow-y-auto').first()

for (const theme of ['dark', 'light']) {
  const d = await open(theme, 1440, 1000)
  await body(d).evaluate((el) => (el.scrollTop = 560))
  await d.waitForTimeout(300)
  await d.screenshot({ path: `${out}/${theme}-desk-scrolled.png` })
  await body(d).evaluate((el) => (el.scrollTop = 99999))
  await d.waitForTimeout(300)
  await d.screenshot({ path: `${out}/${theme}-desk-bottom.png` })
  // Грязное состояние: меняем имя и теги, жмём «показать ключ».
  await body(d).evaluate((el) => (el.scrollTop = 0))
  await d.getByRole('textbox').first().waitFor()
  const name = d.locator('input[maxlength="100"]')
  await name.fill('Германия 2 премиум (новая)')
  await d.getByRole('button', { name: 'Показать ключ' }).click()
  await d.waitForTimeout(500)
  await d.screenshot({ path: `${out}/${theme}-desk-dirty.png` })
  // Ошибка валидации.
  await name.fill('')
  await d.waitForTimeout(200)
  await d.screenshot({ path: `${out}/${theme}-desk-error.png` })
  await name.fill('Германия 2 премиум')
  // Список стран.
  await d.getByPlaceholder('Выберите страну').click()
  await d.getByPlaceholder('Выберите страну').fill('фин')
  await d.waitForTimeout(300)
  await d.screenshot({ path: `${out}/${theme}-desk-country.png` })
  await d.getByText('Основное').first().click()
  // Metadata.
  await d.getByRole('button', { name: 'Metadata' }).click()
  await d.waitForTimeout(700)
  await d.screenshot({ path: `${out}/${theme}-desk-metadata.png` })
  await d.locator('button[aria-label="Закрыть"]').last().click()
  await d.waitForTimeout(500)
  // Панель профилей.
  await d.getByRole('button', { name: 'Выбрать профиль и инбаунды' }).click()
  await d.waitForTimeout(800)
  await d.getByText('Finland_Main').click()
  await d.waitForTimeout(300)
  await d.getByRole('checkbox', { name: 'fi-reality' }).click()
  await d.waitForTimeout(300)
  await d.screenshot({ path: `${out}/${theme}-desk-profiles.png` })
  await d.context().close()
}

const m = await open('dark', 390, 844)
await m.screenshot({ path: `${out}/mob-top.png` })
await body(m).evaluate((el) => (el.scrollTop = 700))
await m.waitForTimeout(300)
await m.screenshot({ path: `${out}/mob-mid.png` })
await body(m).evaluate((el) => (el.scrollTop = 99999))
await m.waitForTimeout(300)
await m.screenshot({ path: `${out}/mob-bottom.png` })
await m.locator('input[maxlength="100"]').fill('Новое имя')
await m.waitForTimeout(300)
await m.screenshot({ path: `${out}/mob-dirty.png` })
await m.getByRole('button', { name: 'Выбрать профиль и инбаунды' }).click({ force: true })
await m.waitForTimeout(800)
await m.screenshot({ path: `${out}/mob-profiles.png` })

await browser.close()
server.close()
console.log('ok')
