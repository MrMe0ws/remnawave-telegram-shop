// Кадры «было → стало» к релизу 5.34.0: node tools/cabinet-visual-check/release-shots-5-34.mjs <old-dist> <new-dist> <out>
import http from 'node:http'
import fs from 'node:fs'
import path from 'node:path'
import { chromium } from 'playwright'

const [, , oldDist, newDist, outDir] = process.argv
const FX = path.resolve('tools/cabinet-visual-check/fixtures')
const load = (n) => JSON.parse(fs.readFileSync(path.join(FX, n), 'utf8'))
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.png': 'image/png', '.webp': 'image/webp' }
const serve = (dist, port) => new Promise((r) => {
  const s = http.createServer((req, res) => {
    const url = (req.url ?? '/').split('?')[0]
    let file = path.join(dist, decodeURIComponent(url).replace(/^\/cabinet/, ''))
    if (!fs.existsSync(file) || fs.statSync(file).isDirectory()) file = path.join(dist, 'index.html')
    res.writeHead(200, { 'Content-Type': MIME[path.extname(file)] ?? 'application/octet-stream' })
    res.end(fs.readFileSync(file))
  })
  s.listen(port, () => r(s))
})
const servers = [await serve(oldDist, 5641), await serve(newDist, 5642)]
fs.mkdirSync(outDir, { recursive: true })
const ME = { id: 1, email: 'user@example.com', email_verified: true, language: 'ru', providers: ['telegram'], has_telegram_link: true, has_password: false, google_oauth_enabled: false, is_admin: false, customer_id: 1 }
const AUTH = { '/auth/refresh': { access_token: 'stub', token_type: 'Bearer', expires_in: 3600 }, '/me': ME, '/admin/bootstrap': { providers: {}, features: {} } }

async function shot(name, port, fx, route, vp) {
  const browser = await chromium.launch()
  const ctx = await browser.newContext({ viewport: vp, deviceScaleFactor: 2, locale: 'ru-RU', timezoneId: 'Europe/Moscow', colorScheme: 'dark' })
  await ctx.addInitScript(() => { try { localStorage.setItem('theme', 'dark'); localStorage.setItem('cabinet-theme', 'dark') } catch {} })
  const map = { ...AUTH, ...fx }
  await ctx.route('**/cabinet/api/**', (r) => {
    const p = new URL(r.request().url()).pathname.replace('/cabinet/api', '')
    r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(map[p] ?? {}) })
  })
  const page = await ctx.newPage()
  await page.goto(`http://localhost:${port}${route}`, { waitUntil: 'networkidle' })
  await page.waitForTimeout(2000)
  await page.screenshot({ path: path.join(outDir, name) })
  await browser.close()
  console.log('ok', name)
}
const co = load('checkout-methods-last.json')
const home = load('home-warn.json')
home['/me/subscription'].expire_at = new Date(Date.now() + 2 * 86400e3).toISOString()
const fortune = load('fortune.json')
for (const [tag, port] of [['old', 5641], ['new', 5642]]) {
  await shot(`checkout-pc-${tag}.png`, port, co, '/cabinet/checkout?tariff=premium&months=1', { width: 1440, height: 900 })
  await shot(`home-phone-${tag}.png`, port, home, '/cabinet/dashboard', { width: 390, height: 844 })
  await shot(`home-pc-${tag}.png`, port, home, '/cabinet/dashboard', { width: 1440, height: 900 })
  await shot(`fortune-pc-${tag}.png`, port, fortune, '/cabinet/fortune', { width: 1440, height: 900 })
}
servers.forEach((s) => s.close())
