// Снимки «Статистики использования»: строки юзеров со ссылкой на карточку клиента и без неё.
// Запуск: CAB_CHROME=... node tools/cabinet-visual-check/shot-usage-links.mjs [.tmp/usage-links]
import { chromium } from 'playwright'
import http from 'node:http'
import path from 'node:path'
import fs from 'node:fs'

const dist = path.resolve('internal/cabinet/web/dist')
const out = path.resolve(process.argv[2] || '.tmp/usage-links')
fs.mkdirSync(out, { recursive: true })
const fx = JSON.parse(fs.readFileSync('tools/cabinet-visual-check/fixtures/admin-node-panels.json', 'utf8'))
const usage = structuredClone(fx['/admin/nodes/n3/usage'])
// Каждая четвёртая строка без клиента — как имя, заведённое в панели вручную.
usage.top_users = usage.top_users.map((u, i) => ({ ...u, customer_id: i % 4 === 3 ? null : 100 + i }))
const MIME = { '.js': 'text/javascript', '.css': 'text/css', '.html': 'text/html', '.svg': 'image/svg+xml', '.json': 'application/json', '.woff2': 'font/woff2' }
const fixtures = {
  '/auth/refresh': { access_token: 'stub', token_type: 'Bearer', expires_in: 3600 },
  '/me': { id: 1, email: 'a@example.com', email_verified: true, language: 'ru', providers: ['password'], has_telegram_link: true, has_password: true, google_oauth_enabled: false, is_admin: true, customer_id: 1 },
  '/admin/bootstrap': { providers: {}, features: {} },
  ...fx,
  '/admin/nodes/n3/usage': usage,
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

for (const theme of ['dark', 'light']) {
  for (const [tag, w, h] of [['desk', 1440, 900], ['mob', 390, 844]]) {
    const ctx = await browser.newContext({ viewport: { width: w, height: h }, deviceScaleFactor: 1.5, colorScheme: theme, locale: 'ru-RU' })
    await ctx.addInitScript((m) => { localStorage.setItem('onboarding_completed', 'true'); localStorage.setItem('cab_theme', m) }, theme)
    await ctx.route('**/cabinet/api/**', (route) => {
      const p = new URL(route.request().url()).pathname.replace('/cabinet/api', '')
      route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(fixtures[p] ?? {}) })
    })
    const p = await ctx.newPage()
    p.on('pageerror', (e) => console.warn('pageerror', String(e)))
    await p.goto('http://localhost:5603/cabinet/admin/nodes?node=n3', { waitUntil: 'networkidle' })
    await p.waitForTimeout(1500)
    await p.getByRole('button', { name: 'Статистика использования' }).first().click()
    await p.waitForTimeout(900)
    const links = p.locator('a[href*="/admin/users/"]')
    console.log(theme, tag, 'ссылок:', await links.count(), 'первая:', await links.first().getAttribute('href'))
    await links.nth(1).scrollIntoViewIfNeeded()
    await links.nth(1).hover()
    await p.waitForTimeout(250)
    await p.screenshot({ path: `${out}/${theme}-${tag}.png` })
    if (theme === 'dark' && tag === 'desk') {
      await links.first().click()
      await p.waitForTimeout(800)
      console.log('после клика:', new URL(p.url()).pathname)
    }
    await ctx.close()
  }
}
await browser.close()
server.close()
