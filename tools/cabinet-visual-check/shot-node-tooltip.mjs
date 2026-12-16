// Подсказки значков проверок на карточках нод (телефон): не должны обрезаться соседней карточкой.
// Запуск из корня репозитория: CAB_CHROME=... node tools/cabinet-visual-check/shot-node-tooltip.mjs [.tmp/tip]
import { chromium } from 'playwright'
import http from 'node:http'
import path from 'node:path'
import fs from 'node:fs'

const dist = path.resolve('internal/cabinet/web/dist')
const out = path.resolve(process.argv[2] || '.tmp/tip')
fs.mkdirSync(out, { recursive: true })
const fx = JSON.parse(fs.readFileSync('tools/cabinet-visual-check/fixtures/admin-nodes-checks.json', 'utf8'))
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
await new Promise((r) => server.listen(5603, r))
const browser = await chromium.launch(process.env.CAB_CHROME ? { executablePath: process.env.CAB_CHROME } : {})
const ctx = await browser.newContext({ viewport: { width: 390, height: 900 }, deviceScaleFactor: 2, hasTouch: true, isMobile: true, locale: 'ru-RU' })
await ctx.addInitScript(() => { localStorage.setItem('onboarding_completed', 'true'); localStorage.setItem('cab_theme', 'dark') })
await ctx.route('**/cabinet/api/**', (route) => {
  const p = new URL(route.request().url()).pathname.replace('/cabinet/api', '')
  route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(fixtures[p] ?? {}) })
})
const page = await ctx.newPage()
await page.goto('http://localhost:5603/cabinet/admin/nodes', { waitUntil: 'networkidle' })
await page.waitForTimeout(1500)
const btn = page.locator("button[aria-label^='Россия']").first()
await btn.scrollIntoViewIfNeeded()
await btn.tap()
await page.waitForTimeout(400)
const tip = page.locator('[role=tooltip]:visible').first()
console.log('tooltip visible:', await tip.isVisible())
// Что лежит в точке нижней части подсказки: сама подсказка (значит, не перекрыта) или чужая карточка.
const box = await tip.boundingBox()
const hit = await page.evaluate(({ x, y }) => {
  const el = document.elementFromPoint(x, y)
  return el ? (el.closest('[role=tooltip]') ? 'tooltip' : el.tagName + '.' + String(el.className).slice(0, 40)) : 'none'
}, { x: box.x + box.width / 2, y: box.y + box.height - 6 })
console.log('нижний край подсказки перекрыт:', hit === 'tooltip' ? 'нет' : 'ДА (' + hit + ')')
const chain = await page.evaluate(() => {
  let el = document.querySelector('[role=tooltip]:not(.hidden)'); const r = []
  while (el && el !== document.body) {
    const c = getComputedStyle(el)
    const flags = []
    if (c.position !== 'static' && c.zIndex !== 'auto') flags.push('z=' + c.zIndex)
    if (c.filter !== 'none') flags.push('filter')
    if (c.transform !== 'none') flags.push('transform')
    if (c.opacity !== '1') flags.push('opacity')
    if (c.isolation === 'isolate') flags.push('isolate')
    if (c.contain !== 'none') flags.push('contain:' + c.contain)
    if (c.backdropFilter && c.backdropFilter !== 'none') flags.push('backdrop')
    if (c.willChange !== 'auto') flags.push('will-change:' + c.willChange)
    if (c.mixBlendMode !== 'normal') flags.push('blend')
    if (flags.length) r.push(el.tagName + '.' + String(el.className).slice(0, 50) + ' -> ' + flags.join(','))
    el = el.parentElement
  }
  return r
})
console.log(chain.join(String.fromCharCode(10)))
await page.screenshot({ path: path.join(out, 'tooltip-mobile.png') })
await browser.close()
server.close()
