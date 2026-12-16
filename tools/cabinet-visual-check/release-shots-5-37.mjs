// Кадры к релизу 5.37.0 («Требует внимания» бейджем, тема «Чёрная пятница»):
// node tools/cabinet-visual-check/release-shots-5-37.mjs <dist> <out>
// Данные выдуманные, настоящих пользователей здесь нет.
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
  s.listen(5653, () => r(s))
})
fs.mkdirSync(outDir, { recursive: true })
const fxDir = path.resolve('tools/cabinet-visual-check/fixtures')
const load = (n) => JSON.parse(fs.readFileSync(path.join(fxDir, n), 'utf8'))
const AUTH = { '/auth/refresh': { access_token: 'stub', token_type: 'Bearer', expires_in: 3600 } }
const HOME = load('home-regular.json')
const ATT = {
  '/me': { id: 1, email: 'admin@example.com', email_verified: true, language: 'ru', providers: ['password'], has_telegram_link: true, has_password: true, google_oauth_enabled: false, is_admin: true, customer_id: 1 },
  '/admin/bootstrap': { providers: {}, features: {} },
  ...load('admin-attention.json'),
}
HOME['/me/traffic'] = { packs: [] }
HOME['/me/notifications/unread'] = { count: 0, items: [] }
HOME['/auth/bootstrap'] = { ...(HOME['/auth/bootstrap'] ?? {}), decor_theme: 'off' }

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

async function shot(name, route, vp, fx, { pref, prep } = {}) {
  const browser = await chromium.launch({ channel: process.env.PW_CHANNEL || undefined })
  const ctx = await browser.newContext({ viewport: vp, deviceScaleFactor: 2, locale: 'ru-RU', timezoneId: 'Europe/Moscow', colorScheme: 'dark' })
  await ctx.addInitScript((p) => { try { localStorage.setItem('theme', 'dark'); localStorage.setItem('cab_theme', 'dark'); localStorage.setItem('onboarding_completed', 'true'); if (p) localStorage.setItem('cab_decor_pref', p) } catch {} }, pref ?? null)
  const map = { ...AUTH, ...fx }
  await ctx.route('**/cabinet/api/**', (r) => {
    const u = new URL(r.request().url())
    const p = u.pathname.replace('/cabinet/api', '')
    if (!(p in map) && !(p + u.search in map)) console.log('UNMAPPED', name, p)
    r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(map[p + u.search] ?? map[p] ?? {}) })
  })
  const page = await ctx.newPage()
  page.on('pageerror', (e) => console.log('PAGEERR', name, e.message.slice(0,200)))
  page.on('console', (m) => { if (m.type() === 'error') console.log('CONSOLE', name, m.text().slice(0, 300)) })
  await page.goto(`http://localhost:5653${route}`, { waitUntil: 'networkidle' })
  await page.waitForTimeout(1800)
  if (prep) await prep(page)
  await page.screenshot({ path: path.join(outDir, name) })
  await browser.close()
  console.log('ok', name)
}

const openAttention = async (page) => {
  await page.locator('button[aria-haspopup=dialog]').first().click()
  await page.waitForTimeout(900)
}
const badge = (page) => page.locator('button[aria-haspopup=dialog]')

await shot('01-trebuet-vnimaniya-pk.png', '/cabinet/admin', { width: 1440, height: 900 }, ATT, {
  prep: async (page) => { await openAttention(page); await mark(page.locator('[role=dialog][aria-label]').first(), 'Прочитал — скрыл крестиком', 'bottom') },
})
await shot('02-trebuet-vnimaniya-telefon.png', '/cabinet/admin', { width: 390, height: 844 }, ATT, {
  prep: async (page) => { await openAttention(page) },
})
await shot('03-monitoring-telefon.png', '/cabinet/admin/monitoring', { width: 390, height: 844 }, ATT, {
  prep: async (page) => { await mark(badge(page), 'Бейдж в шапке', 'bottom') },
})
await shot('04-tema-chernaya-pyatnitsa-pk.png', '/cabinet/dashboard', { width: 1440, height: 900 }, { ...HOME, '/auth/bootstrap': { ...HOME['/auth/bootstrap'], decor_theme: 'black_friday' } })
server.close()
