// Скриншоты к посту релиза 5.31.0: приз «Бесплатный спин» на колесе фортуны (ПК и телефон)
// и значок «РКН» у серверов в админке. Запуск после `cd web/cabinet && npm run build`:
//
//   node tools/cabinet-visual-check/release-shots-5-31.mjs internal/cabinet/web/dist //     tools/cabinet-visual-check/fixtures release-screenshots
//
// Фикстуры: fortune-5-30.json, status-admin-registry.json. RAW=1 — без рамок, ONLY=1,3 — только эти сцены.

import http from 'node:http'
import fs from 'node:fs'
import path from 'node:path'
import { chromium } from 'playwright'

const [, , distDir, fxDir, outDir] = process.argv
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.png': 'image/png', '.webp': 'image/webp' }
const server = http.createServer((req, res) => {
  const url = (req.url ?? '/').split('?')[0]
  let file = path.join(distDir, decodeURIComponent(url).replace(/^\/cabinet/, ''))
  if (!fs.existsSync(file) || fs.statSync(file).isDirectory()) file = path.join(distDir, 'index.html')
  res.writeHead(200, { 'Content-Type': MIME[path.extname(file)] ?? 'application/octet-stream' })
  res.end(fs.readFileSync(file))
})
await new Promise((r) => server.listen(5605, r))

const base = {
  '/auth/refresh': { access_token: 'stub', token_type: 'Bearer', expires_in: 3600 },
  '/me': { id: 1, email: 'admin@example.com', email_verified: true, language: 'ru', providers: ['password'], has_telegram_link: true, has_password: true, google_oauth_enabled: false, is_admin: true, customer_id: 1 },
  '/admin/bootstrap': { providers: {}, features: {} },
}
const loadFx = (name) => JSON.parse(fs.readFileSync(path.join(fxDir, name), 'utf8'))
const scene = (name, extra = {}) => ({ ...base, ...loadFx(name), ...extra })
fs.mkdirSync(outDir, { recursive: true })

const b = await chromium.launch()
const images = {}


async function open(w, h, fx, route, prefix = '/cabinet') {
  const ctx = await b.newContext({ viewport: { width: w, height: h }, deviceScaleFactor: 2, colorScheme: 'dark', locale: 'ru-RU', timezoneId: 'Europe/Moscow' })
  await ctx.addInitScript(() => {
    localStorage.setItem('onboarding_completed', 'true')
    localStorage.setItem('cab_theme', 'dark')
  })
  await ctx.route('**/cabinet/api/**', (route) => {
    const p = new URL(route.request().url()).pathname.replace('/cabinet/api', '')
    const img = p.match(/^\/support\/attachments\/(\d+)$/)
    if (img && images[img[1]]) {
      route.fulfill({ status: 200, contentType: 'image/png', body: images[img[1]] })
      return
    }
    route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(fx[p] ?? {}) })
  })
  const page = await ctx.newPage()
  const errors = []
  page.on('pageerror', (e) => errors.push(String(e)))
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text().slice(0, 300)) })
  await page.goto(`http://localhost:5605${prefix}${route}`, { waitUntil: 'networkidle' })
  await page.waitForTimeout(2200)
  return { ctx, page, errors }
}

// Жёлтая рамка вокруг элемента и подпись рядом. Пустая подпись — только рамка:
// подпись тогда ставится caption() туда, где она не закроет текст.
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
    if (side === 'inside') {
      top = r.top + 14
      left = r.right - tw - 64
    }
    if (side === 'inside-low') {
      top = r.top + 40
      left = r.right - tw - 24
    }
    if (side === 'inside-bottom') {
      top = r.bottom - th - 5
      left = r.right - tw - 16
    }
    if (side === 'inline-right') {
      top = r.top + (r.height - th) / 2
      left = r.right - tw - 16
    }
    if (side === 'above-right') {
      top = r.top - pad - th - 10
      left = r.right - tw - 96
    }
    if (side === 'left') {
      top = r.top + (r.height - th) / 2
      left = r.left - pad - tw - 14
    }
    tag.style.top = `${top}px`
    tag.style.left = `${left}px`
  }, [label, where])
}
// Подпись без рамки — когда изменился весь экран (тема, сцена) и обводить нечего.
async function caption(page, label, top = 128) {
  await page.evaluate(([text, y]) => {
    const tag = document.createElement('div')
    tag.textContent = text
    Object.assign(tag.style, {
      position: 'fixed', top: `${y}px`, left: '50%', transform: 'translateX(-50%)',
      background: '#FFB020', color: '#1d1400', font: '800 17px/1.2 Manrope, Inter, system-ui, sans-serif',
      padding: '8px 14px', borderRadius: '10px', zIndex: 2147483647, whiteSpace: 'nowrap',
      boxShadow: '0 6px 18px rgba(0,0,0,.35)',
    })
    document.body.appendChild(tag)
  }, [label, top])
}
// Прокрутить так, чтобы блок оказался под шапкой, и обвести его.
async function scrollToBlock(page, locator, offset = 120) {
  await locator.first().evaluate((el, off) => {
    const y = el.getBoundingClientRect().top + window.scrollY - off
    window.scrollTo(0, y)
  }, offset)
  await page.waitForTimeout(500)
}
// RAW=1 — снимки без рамок и подписей: посмотреть, что вообще в кадре.
const RAW = process.env.RAW === '1'
const ONLY = (process.env.ONLY ?? '').split(',').filter(Boolean)
const want = (n) => ONLY.length === 0 || ONLY.includes(String(n))
// Имя вида '1/05-…': подпапка — номер альбома, альбом N уходит ответом на N-е сообщение поста.
const shot = (page, name) => {
  const file = path.join(outDir, name.replace('.png', '.jpg'))
  fs.mkdirSync(path.dirname(file), { recursive: true })
  return page.screenshot({ path: file, type: 'jpeg', quality: 86 })
}
const M = RAW ? async () => {} : mark
const C = RAW ? async () => {} : caption
const minutesAgo = (m) => new Date(Date.now() - m * 60 * 1000).toISOString()


if (want(1)) {
  const fx = scene("fortune-5-30.json")
  const { ctx, page, errors } = await open(1440, 1000, fx, "/fortune")
  await M(page.getByRole("button", { name: /Крутить БЕСПЛАТНО/ }), "Кнопка — в центре колеса", "bottom")
  await shot(page, "01-fortune-pc.png")
  console.log("1", errors)
  await ctx.close()
}
if (want(2)) {
  const fx = scene("fortune-5-30.json")
  const { ctx, page, errors } = await open(390, 844, fx, "/fortune")
  await M(page.getByRole("button", { name: /Крутить БЕСПЛАТНО/ }), "Кнопка на колесе", "top")
  await shot(page, "02-fortune-phone.png")
  console.log("2", errors)
  await ctx.close()
}
if (want(3)) {
  const fx = scene("status-admin-cheburcheck.json")
  const { ctx, page, errors } = await open(1440, 1100, fx, "/admin/status")
  await M(page.getByText("Автоматически", { exact: true }).first().locator("xpath=.."), "Источник «России» — на выбор", "above-right")
  await shot(page, "03-admin-status-source.png")
  console.log("3", errors)
  await ctx.close()
}

await b.close()
server.close()
