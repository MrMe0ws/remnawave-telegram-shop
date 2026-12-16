// Скриншоты к релизу 5.33.0 (без рамок): экран подписки на канал, настройки, Meows в гайде,
// свёрнутое меню админки, способы оплаты плитками. Подставной API, данные выдуманные.
// node tools/cabinet-visual-check/release-shots-5-33.mjs internal/cabinet/web/dist <conn.json> release-screenshots
import http from 'node:http'
import fs from 'node:fs'
import path from 'node:path'
import { chromium } from 'playwright'

const [, , distDir, connFile, outDir] = process.argv
const FX = path.resolve('tools/cabinet-visual-check/fixtures')
const load = (n) => JSON.parse(fs.readFileSync(path.join(FX, n), 'utf8'))
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.png': 'image/png', '.webp': 'image/webp' }
const server = http.createServer((req, res) => {
  const url = (req.url ?? '/').split('?')[0]
  let file = path.join(distDir, decodeURIComponent(url).replace(/^\/cabinet/, ''))
  if (!fs.existsSync(file) || fs.statSync(file).isDirectory()) file = path.join(distDir, 'index.html')
  res.writeHead(200, { 'Content-Type': MIME[path.extname(file)] ?? 'application/octet-stream' })
  res.end(fs.readFileSync(file))
})
await new Promise((r) => server.listen(5633, r))
fs.mkdirSync(outDir, { recursive: true })

const ME = { id: 1, email: 'user@example.com', email_verified: true, language: 'ru', providers: ['telegram'], has_telegram_link: true, has_password: false, google_oauth_enabled: false, is_admin: false, customer_id: 1 }
const AUTH = { '/auth/refresh': { access_token: 'stub', token_type: 'Bearer', expires_in: 3600 }, '/me': ME, '/admin/bootstrap': { providers: {}, features: {} } }

const gateSettings = (() => {
  const f = load('admin-settings-full.json')
  const s = f['/admin/settings']
  s.groups = s.groups.filter((g) => g.id !== 'channel_gate')
  s.groups.push({
    id: 'channel_gate',
    fields: [
      { key: 'CHANNEL_GATE_ENABLED', type: 'bool', value: 'false', source: 'default', instant: false },
      { key: 'CHANNEL_GATE_CHANNEL', type: 'text', value: '@example_news', source: 'db', instant: false },
    ],
  })
  return s
})()

// Жёлтая рамка вокруг элемента и подпись над ним (или под ним, если сверху нет места).
async function mark(locator, label, side = 'top') {
  await locator.first().evaluate((el, [text, where]) => {
    const r = el.getBoundingClientRect()
    const pad = 6
    const box = document.createElement('div')
    Object.assign(box.style, { position: 'fixed', left: `${r.left - pad}px`, top: `${r.top - pad}px`, width: `${r.width + pad * 2}px`, height: `${r.height + pad * 2}px`, border: '3px solid #FFB020', borderRadius: '14px', boxShadow: '0 0 0 5px rgba(255,176,32,.22)', pointerEvents: 'none', zIndex: 2147483646 })
    document.body.appendChild(box)
    const tag = document.createElement('div')
    tag.textContent = text
    Object.assign(tag.style, { position: 'fixed', background: '#FFB020', color: '#1d1400', font: '800 15px/1.2 Manrope, Inter, system-ui, sans-serif', padding: '7px 12px', borderRadius: '10px', zIndex: 2147483647, whiteSpace: 'nowrap', boxShadow: '0 6px 18px rgba(0,0,0,.35)' })
    document.body.appendChild(tag)
    const th = tag.offsetHeight, tw = tag.offsetWidth
    const top = where === 'bottom' || r.top - pad - th - 8 < 4 ? r.bottom + pad + 8 : r.top - pad - th - 8
    const left = where === 'right' ? r.right - tw : Math.min(Math.max(4, r.left - pad), window.innerWidth - tw - 8)
    tag.style.top = `${top}px`
    tag.style.left = `${left}px`
  }, [label, side])
}

async function shot(name, fx, route, vp, fn, { theme = 'dark', pre } = {}) {
  const browser = await chromium.launch()
  const ctx = await browser.newContext({ viewport: vp, deviceScaleFactor: 1.5, locale: 'ru-RU', timezoneId: 'Europe/Moscow', colorScheme: theme })
  await ctx.addInitScript(([t, p]) => { try { localStorage.setItem('theme', t); localStorage.setItem('cabinet-theme', t); if (p) for (const [k, v] of Object.entries(p)) localStorage.setItem(k, v) } catch {} }, [theme, pre ?? null])
  const map = { ...AUTH, ...fx }
  await ctx.route('**/cabinet/api/**', (r) => {
    const p = new URL(r.request().url()).pathname.replace('/cabinet/api', '')
    r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(map[p] ?? {}) })
  })
  const page = await ctx.newPage()
  await page.goto(`http://localhost:5633${route}`, { waitUntil: 'networkidle' })
  await page.waitForTimeout(1500)
  if (fn) await fn(page)
  await page.waitForTimeout(800)
  await page.screenshot({ path: path.join(outDir, name) })
  await browser.close()
  console.log('ok', name)
}

const gateMe = { ...ME, channel_gate: { required: true, channel_url: 'https://t.me/example_news' } }
const home = JSON.parse(fs.readFileSync(connFile, 'utf8'))
await shot('01-podpiska-na-kanal-kabinet.png', { ...home, '/me': gateMe }, '/cabinet/connections', { width: 1440, height: 900 }, async (page) => { await mark(page.locator('[role=dialog]'), 'Экран подписки на канал — виден только пользователям Telegram', 'top') })
await shot('02-podpiska-na-kanal-telefon.png', { ...home, '/me': gateMe }, '/cabinet/connections', { width: 390, height: 844 }, async (page) => { await mark(page.locator('[role=dialog]'), 'То же на телефоне', 'top') })

const adm = { ...ME, is_admin: true }
await shot('03-podpiska-na-kanal-nastroyki.png', { '/me': adm, '/admin/settings': gateSettings, '/admin/channel-gate/check': { ok: true, title: 'Новости сервиса', username: 'example_news', members: 1240, bot_admin: true } }, '/cabinet/admin/settings', { width: 1440, height: 1000 }, async (page) => {
  await page.getByText('Бот и доступ', { exact: false }).first().click().catch(() => {})
  await page.waitForTimeout(600)
  await page.getByText('Подписка на канал', { exact: true }).first().click().catch(() => {})
  await page.waitForTimeout(600)
  await page.getByRole('button', { name: /Проверить/ }).first().click().catch(() => {})
  await page.waitForTimeout(900)
  await mark(page.locator('div').filter({ hasText: 'Подписка на канал' }).filter({ hasText: 'Сохранить секцию' }).filter({ hasNotText: 'Remnawave-теги' }), 'Новая настройка — по умолчанию выключена', 'top')
})

const stats = load('admin-stats.json')
await shot('04-menu-admin-svernuto.png', { ...stats, '/me': adm }, '/cabinet/admin/stats', { width: 1440, height: 900 }, async (page) => { await mark(page.locator('aside:visible').first(), 'Новое: меню сворачивается до иконок', 'top') }, { pre: { 'admin.sidebar.collapsed': '1' } })
await shot('05-menu-admin-razvernuto.png', { ...stats, '/me': adm }, '/cabinet/admin/stats', { width: 1440, height: 900 }, async (page) => { await mark(page.locator('aside:visible button').first(), 'Кнопка свёртывания (или Ctrl+B)', 'bottom') })

const conn = JSON.parse(fs.readFileSync(connFile, 'utf8'))
await shot('06-meows-v-gaide.png', conn, '/cabinet/connections', { width: 1440, height: 900 }, async (page) => { await page.getByText('Windows', { exact: true }).first().click().catch(() => {}); await page.waitForTimeout(500); await mark(page.locator('button').filter({ hasText: 'Meows' }).filter({ hasText: 'Рекомендуем' }), 'Новое приложение Meows с иконкой', 'top') })
await shot('07-sposoby-oplaty-plitkami.png', load('checkout-methods-new.json'), '/cabinet/checkout?tariff=premium&months=1', { width: 1440, height: 1100 }, async (page) => { await mark(page.getByText('Другие способы', { exact: true }).locator('xpath=..'), 'Фирменные знаки, способы плитками, Alfa Pay', 'top') })
server.close()
