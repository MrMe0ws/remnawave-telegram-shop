// Кадры к релизу 5.41.0: редактор гайда подключения (ПК и телефон), рассылка «Истекающие»,
// тарифы списком на телефоне, «Пригласил» в карточке клиента.
// node tools/cabinet-visual-check/release-shots-5-41.mjs <dist> <out>   (ONLY=01,03 — выборочно)
// Данные выдуманные: названия хостингов и домены подменены, настоящих пользователей нет.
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
  s.listen(5657, () => r(s))
})
fs.mkdirSync(outDir, { recursive: true })
const fxDir = path.resolve('tools/cabinet-visual-check/fixtures')
const load = (n) => JSON.parse(fs.readFileSync(path.join(fxDir, n), 'utf8'))
const tmp = (n) => JSON.parse(fs.readFileSync(path.resolve('.tmp', n), 'utf8'))

// Настоящие хостинги и домены из старых фикстур -> выдуманные.
const FAKE = [
  [/https?:\/\/[a-z0-9.-]+\/login/g, 'https://example.com/login'],
  [/([a-z0-9-]+)\.dodo-vpn\.net/g, '$1.example.com'],
  [/Wcloud Обход/g, 'Lumen Обход'], [/Wcloud/g, 'Lumen'],
  [/FreakHosting/g, 'PixelVPS'], [/HipHosting/g, 'HillHost'], [/Hostup/g, 'Fjord Cloud'],
  [/UpCloud/g, 'SkyRack'], [/Aeza/g, 'NordHost'], [/Dasabo/g, 'Basalt'], [/intezio/g, 'intera'],
  [/qwins\.co/g, 'quark.host'], [/xorek/g, 'orbis'], [/TEST Remnawave/g, 'Тестовая панель'],
  [/Germany4_Rastyan/g, 'Germany_Main'], [/Rastyan/g, 'Main'], [/Растян/g, 'резерв'],
]
const anon = (o) => { let s = JSON.stringify(o); for (const [re, to] of FAKE) s = s.replace(re, to); return JSON.parse(s) }

const AUTH = { '/auth/refresh': { access_token: 'stub', token_type: 'Bearer', expires_in: 3600 } }
const ADMIN = {
  '/me': { id: 1, email: 'admin@example.com', email_verified: true, language: 'ru', providers: ['password'], has_telegram_link: true, has_password: true, google_oauth_enabled: false, is_admin: true, customer_id: 1 },
  '/admin/bootstrap': { providers: {}, features: {} },
  '/admin/reviews': { enabled: true, items: [], total: 0, counts: { all: 0, pending: 0, published: 0, hidden: 0 } },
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
    if (side === 'left') {
      top = r.top + (r.height - th) / 2
      left = Math.max(4, r.left - pad - tw - 12)
    }
    tag.style.top = `${top}px`
    tag.style.left = `${left}px`
  }, [label, where], { timeout: 4000 }).catch((e) => console.log('MARK MISS', label, String(e).split('\n')[0].slice(0, 120)))
}

async function shot(name, route, vp, fx, prep) {
  const browser = await chromium.launch(process.env.CAB_CHROME ? { executablePath: process.env.CAB_CHROME } : {})
  const mobile = vp.width < 640
  const ctx = await browser.newContext({ viewport: vp, deviceScaleFactor: 2, locale: 'ru-RU', timezoneId: 'Europe/Moscow', colorScheme: 'dark', hasTouch: mobile, isMobile: mobile })
  await ctx.addInitScript(() => { try { localStorage.setItem('theme', 'dark'); localStorage.setItem('cab_theme', 'dark'); localStorage.setItem('onboarding_completed', 'true') } catch {} })
  const map = { ...AUTH, ...fx }
  await ctx.route('**/cabinet/api/**', (r) => {
    const u = new URL(r.request().url())
    const p = u.pathname.replace('/cabinet/api', '')
    const hit = map[p + u.search] ?? map[p]
    if (hit === undefined) console.log('UNMAPPED', name, p + u.search)
    r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(hit ?? {}) })
  })
  const page = await ctx.newPage()
  page.on('pageerror', (e) => console.log('PAGEERR', name, e.message.slice(0, 200)))
  await page.goto(`http://localhost:5657${route}`, { waitUntil: 'networkidle' })
  await page.waitForTimeout(1600)
  if (process.env.NOPREP) prep = null
  if (prep) await prep(page)
  await page.screenshot({ path: path.join(outDir, name) })
  await browser.close()
  console.log('ok', name)
}



const only = process.env.ONLY ? process.env.ONLY.split(',') : null
const want = (n) => !only || only.some((o) => n.startsWith(o))
const PC = { width: 1440, height: 900 }
const PHONE = { width: 390, height: 844 }
const BOOT = { '/admin/bootstrap': { providers: {}, features: {}, sales_mode: 'tariffs', version: '5.41.0' } }
const GUIDE = { ...ADMIN, ...load('admin-guide.json'), ...BOOT }

if (want('01')) await shot('01-redaktor-gaida-pk.png', '/cabinet/admin/guide', PC, GUIDE, async (page) => {
})
if (want('02')) await shot('02-redaktor-gaida-telefon.png', '/cabinet/admin/guide', PHONE, GUIDE, async (page) => {
  await page.getByText('INCY', { exact: true }).first().click()
  await page.waitForTimeout(900)
})
const BC = JSON.parse(JSON.stringify(load('admin-broadcast.json')).replaceAll('"status":"running"', '"status":"done"'))
BC['/admin/broadcast/preview'] = { audiences: ['expiring'], recipient_count: 23 }
if (want('03')) await shot('03-rassylka-istekayushchie-pk.png', '/cabinet/admin/broadcast', PC, { ...ADMIN, ...BC, ...BOOT }, async (page) => {
  await page.getByText('Аудитория', { exact: true }).first().click()
  await page.waitForTimeout(600)
  await page.locator('li button').filter({ hasText: 'Все активные' }).first().click()
  await page.waitForTimeout(300)
  await page.getByText('Истекающие', { exact: true }).first().click()
  await page.waitForTimeout(400)
  await page.mouse.wheel(0, 220)
  await page.waitForTimeout(700)
  await mark(page.getByText('Подписка закончится не позднее чем через').first().locator('xpath=..'), 'Кому скоро продлевать', 'bottom')
})
if (want('04')) {
  const fx = JSON.parse(JSON.stringify(load('tariffs-popular.json')).replaceAll('e2e-bypass', 'Обход').replaceAll('e2e-main', 'Стандарт').replaceAll('e2e-both', 'Всё включено'))
  fx['/tariffs'] = { ...fx['/tariffs'], mobile_layout: 'list' }
  await shot('04-tarify-spiskom-telefon.png', '/cabinet/tariffs', PHONE, { ...fx, '/me/notifications/unread': { count: 0, items: [] } })
}
if (want('05')) {
  const fx = load('admin-user.json')
  const u = fx['/admin/users/1560']
  fx['/admin/users/1560'] = { ...u, referred_by: { customer_id: 1203, telegram_username: 'alex_ref', bonus_granted: true, bonus_days: 7 } }
  await shot('05-priglasil-pk.png', '/cabinet/admin/users/1560', PC, { ...ADMIN, ...fx, ...BOOT }, async (page) => {
    await mark(page.getByText('Пригласил', { exact: true }).first().locator('xpath=..'), 'Кто привёл клиента', 'bottom')
  })
}
server.close()
