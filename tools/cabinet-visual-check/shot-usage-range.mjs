// Снимки формы окна ноды: «грязное» состояние, выпадающие списки, панель профилей, metadata.
// Запуск: CAB_CHROME=... node tools/cabinet-visual-check/shot-node-edit.mjs [.tmp/usage-range]
import { chromium } from 'playwright'
import http from 'node:http'
import path from 'node:path'
import fs from 'node:fs'

const dist = path.resolve('internal/cabinet/web/dist')
const out = path.resolve(process.argv[2] || '.tmp/usage-range')
fs.mkdirSync(out, { recursive: true })
const fx = JSON.parse(fs.readFileSync('tools/cabinet-visual-check/fixtures/admin-node-panels.json', 'utf8'))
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
await new Promise((r) => server.listen(5602, r))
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
  await page.goto(`http://localhost:5602/cabinet/admin/nodes?node=${node}`, { waitUntil: 'networkidle' })
  await page.waitForTimeout(1500)
  return page
}

// Панель «Статистика использования»: календарь диапазона (дни / месяцы / годы), десктоп и телефон.
for (const theme of ['dark', 'light']) {
  for (const [tag, w, h] of [['desk', 1440, 900], ['mob', 390, 800]]) {
    const p = await open(theme, w, h)
    await p.getByRole('button', { name: 'Статистика использования' }).first().click()
    await p.waitForTimeout(800)
    await p.screenshot({ path: `${out}/${theme}-${tag}-1-panel.png` })
    await p.getByRole('button', { name: 'Период' }).click()
    await p.waitForTimeout(300)
    await p.screenshot({ path: `${out}/${theme}-${tag}-2-days.png` })
    const hdr = p.locator('[role=dialog][aria-label=Период] .mb-2 > button:nth-child(2)').first()
    console.log('hdr', await hdr.innerText())
    await hdr.click()
    await p.waitForTimeout(200)
    console.log('dialogs after', await p.locator('[role=dialog][aria-label=Период]').count())
    await p.screenshot({ path: `${out}/${theme}-${tag}-3-months.png` })
    await p.locator('[role=dialog][aria-label=Период] .mb-2 > button:nth-child(2)').first().click()
    await p.waitForTimeout(200)
    await p.screenshot({ path: `${out}/${theme}-${tag}-4-years.png` })
    await p.keyboard.press('Escape')
    await p.waitForTimeout(300)
    console.log(theme, tag, 'после Esc календарь:', await p.locator('[role=dialog][aria-label=Период]').count(), 'панелей:', await p.getByText('Всего трафика').count())
    await p.getByRole('button', { name: 'Период' }).click()
    await p.getByRole('button', { name: '30 дней' }).click()
    await p.waitForTimeout(500)
    await p.screenshot({ path: `${out}/${theme}-${tag}-5-after-preset.png` })
    await p.close()
  }
}
{
  const p = await open('light', 1440, 900)
  await p.getByRole('button', { name: 'Активные сессии' }).first().click()
  await p.waitForTimeout(1500)
  await p.getByRole('button', { name: 'Меньше часа назад' }).hover()
  await p.waitForTimeout(300)
  await p.screenshot({ path: `${out}/sessions-tip.png`, clip: { x: 940, y: 0, width: 500, height: 400 } })
}
await browser.close()
server.close()
