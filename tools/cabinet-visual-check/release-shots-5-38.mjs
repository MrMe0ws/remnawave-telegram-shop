// Кадры к релизу 5.38.0 (окно ноды, инфра, лояльность, отзывы, настройки, промокоды):
// node tools/cabinet-visual-check/release-shots-5-38.mjs <dist> <out>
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
  s.listen(5654, () => r(s))
})
fs.mkdirSync(outDir, { recursive: true })
const fxDir = path.resolve('tools/cabinet-visual-check/fixtures')
const load = (n) => JSON.parse(fs.readFileSync(path.join(fxDir, n), 'utf8'))
const AUTH = { '/auth/refresh': { access_token: 'stub', token_type: 'Bearer', expires_in: 3600 } }
const HOME = load('home-regular.json')
const ADMIN = {
  '/me': { id: 1, email: 'admin@example.com', email_verified: true, language: 'ru', providers: ['password'], has_telegram_link: true, has_password: true, google_oauth_enabled: false, is_admin: true, customer_id: 1 },
  '/admin/bootstrap': { providers: {}, features: {} },
  '/admin/reviews': { enabled: true, items: [], total: 0, counts: { all: 0, pending: 0, published: 0, hidden: 0 } },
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
  await page.goto(`http://localhost:5654${route}`, { waitUntil: 'networkidle' })
  await page.waitForTimeout(1800)
  if (prep) await prep(page)
  await page.screenshot({ path: path.join(outDir, name) })
  await browser.close()
  console.log('ok', name)
}


// Имена из старых фикстур обезличиваем.
const clean = (o) => JSON.parse(JSON.stringify(o).replace(/Germany4_Rastyan/g, 'Germany_Main').replace(/Rastyan/g, 'Main').replace(/Растян/g, 'резерв'))
const tmp = (n) => JSON.parse(fs.readFileSync(path.resolve('.tmp', n), 'utf8'))

// --- Окно ноды: фикстура как в shot-host-panels.mjs
const NODE = { ...ADMIN, ...clean(load('admin-node-panels.json')) }
{
  const base = NODE['/admin/nodes/n3/hosts'].hosts[0]
  const mk = (uuid, remark, address, port, node_uuids, features, extra = {}) => ({ ...base, uuid, remark, address, port, node_uuids, features, sni: 'x.example.com', host: null, path: null, fingerprint: 'firefox', ...extra })
  NODE['/admin/nodes/n3/hosts'] = { hosts: [
    mk('h1', '🇩🇪 Германия — основной', 'de1.example.com', 443, ['n3', 'n1'], ['xray_template', 'mux', 'sockopt']),
    mk('h2', '🇩🇪 Германия — резерв', 'de2.example.com', 443, ['n3'], ['shuffle_host', 'override_sni', 'vless_route']),
    mk('h3', '🇸🇪 Швеция', 'se.example.com', 8443, ['n1', 'n2', 'n3'], ['xray_template', 'mux', 'final_mask'], { is_hidden: true }),
  ] }
  for (const x of NODE['/admin/nodes/n3/hosts'].hosts) NODE['/admin/hosts/' + x.uuid] = x
  NODE['/admin/config-profiles'] = { profiles: [
    { uuid: 'p1', name: 'Germany_Main', inbounds: [{ uuid: 'i1', tag: 'vless-reality', type: 'vless', port: 443 }, { uuid: 'i2', tag: 'vless-xhttp', type: 'vless', port: 8443 }] },
  ] }
}

// --- Лояльность
const LOYAL = { ...ADMIN, ...tmp('loyalty-fixture.json') }
LOYAL['/admin/loyalty/tiers'] = [
  { id: 1, sort_order: 1, xp_min: 0, discount_percent: 0, display_name: 'Новичок' },
  { id: 2, sort_order: 2, xp_min: 500, discount_percent: 3, display_name: 'Свой' },
  { id: 3, sort_order: 3, xp_min: 2000, discount_percent: 5, display_name: 'Постоянный' },
  { id: 4, sort_order: 4, xp_min: 7000, discount_percent: 10, display_name: 'Легенда' },
]
LOYAL['/admin/stats/loyalty'] = { captured_at: '2026-11-26T10:00:00Z', enabled: true, tiers: [
  { sort_order: 1, xp_min: 0, discount_percent: 0, display_name: 'Новичок', user_count: 1180 },
  { sort_order: 2, xp_min: 500, discount_percent: 3, display_name: 'Свой', user_count: 312 },
  { sort_order: 3, xp_min: 2000, discount_percent: 5, display_name: 'Постоянный', user_count: 121 },
  { sort_order: 4, xp_min: 7000, discount_percent: 10, display_name: 'Легенда', user_count: 25 },
] }
LOYAL['/admin/reviews'] = ADMIN['/admin/reviews']

// --- Отзывы: выдуманные авторы, «фото» — нарисованные SVG
const face = (bg, skin, hair) => 'data:image/svg+xml;utf8,' + encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 40 40"><rect width="40" height="40" fill="${bg}"/><circle cx="20" cy="17" r="8" fill="${skin}"/><path d="M12 15a8 8 0 0 1 16 0z" fill="${hair}"/><circle cx="20" cy="41" r="15" fill="#1f2a44"/></svg>`)
const rv = (id, name, status, vis, rating, body, av, by) => ({ id, rating, body, author_name: vis === 'anonymous' ? null : name, author_avatar_url: null, client_since: null, tariff_label: '', is_trial: false, created_at: `2026-11-${String(26 - id * 3).padStart(2, '0')}T12:00:00Z`, status, visibility: vis, display_name: name, by_admin: !!by, customer_id: id, telegram_id: id, updated_at: '2026-11-20T12:00:00Z', published_at: null, avatar_url: av })
const REV = { ...ADMIN, '/admin/reviews': { enabled: true, total: 5, counts: { all: 5, pending: 1, published: 3, hidden: 1 }, items: [
  rv(1, 'nightowl', 'pending', 'anonymous', 4, 'Скорость хорошая, иногда отваливается на мобильном интернете, но поддержка помогла.', face('#7c3aed', '#f1c9a5', '#3b2416')),
  rv(2, 'alex_k', 'published', 'name_avatar', 5, 'Пользуюсь полгода: всё стабильно, видео в 4К без подвисаний.', face('#0ea5e9', '#e8b996', '#1f1f1f'), 1),
  rv(3, 'Марина', 'published', 'name', 5, 'Подключила всю семью, на телевизоре тоже работает.', undefined),
  rv(4, 'pixel_cat', 'hidden', 'name_avatar', 3, 'Нормально, но хотелось бы больше стран.', face('#0f766e', '#d7a985', '#8b5a2b')),
  rv(5, 'Дмитрий', 'published', 'name', 5, 'Техподдержка отвечает быстро, всё по делу.', undefined, 1),
] } }

// --- Пользовательская страница промокодов
const PROMO = { ...HOME, ...load('promocodes-history.json') }

const only = process.env.ONLY ? process.env.ONLY.split(',') : null
const want = (n) => !only || only.some((o) => n.startsWith(o))

if (want('01')) await shot('01-okno-nody-pk.png', '/cabinet/admin/nodes?node=n3', { width: 1440, height: 900 }, NODE, {
  prep: async (page) => {
    await page.getByRole('button', { name: 'Назначенные хосты' }).first().click()
    await page.waitForTimeout(700)
    await page.getByText('🇩🇪 Германия — резерв').first().click()
    await page.waitForTimeout(900)
  },
})
if (want('02')) await shot('02-nody-spisok-pk.png', '/cabinet/admin/nodes', { width: 1440, height: 900 }, { ...ADMIN, ...clean(load('admin-nodes-checks.json')) }, {
  prep: async (page) => {
    await mark(page.getByText('Как в панели').first(), 'Сортировка как в панели', 'bottom')
    await mark(page.locator('button.cursor-grab').nth(1), 'Перетащите — порядок уйдёт в панель', 'bottom')
  },
})
if (want('03')) await shot('03-infra-pk.png', '/cabinet/admin/infra', { width: 1440, height: 900 }, { ...ADMIN, ...tmp('infra-release.json') })
if (want('04')) await shot('04-infra-telefon.png', '/cabinet/admin/infra', { width: 390, height: 844 }, { ...ADMIN, ...tmp('infra-release.json') })
if (want('05')) await shot('05-loyalnost-pk.png', '/cabinet/admin/loyalty', { width: 1440, height: 900 }, LOYAL)
if (want('06')) await shot('06-otzyvy-pk.png', '/cabinet/admin/reviews', { width: 1440, height: 900 }, REV, {
  prep: async (page) => { await page.getByRole('tab', { name: /Все/ }).click(); await page.waitForTimeout(600); await mark(page.locator('tbody tr td:first-child').last(), 'Фото автора, кольцо — статус', 'bottom') },
})
if (want('07')) await shot('07-nastroiki-lending-pk.png', '/cabinet/admin/settings', { width: 1440, height: 900 }, { ...ADMIN, ...load('admin-settings-landing.json') }, {
  prep: async (page) => {
    await page.getByRole('tab', { name: /Кабинет/ }).first().click().catch(() => console.log('нет вкладки Кабинет'))
    await page.waitForTimeout(600)
    await page.getByText('Лендинг', { exact: true }).first().click().catch(() => console.log('нет группы Лендинг'))
    await page.waitForTimeout(900)
    await page.locator('input').nth(1).fill('Мой заголовок').catch(() => {})
    await page.waitForTimeout(500)
    await mark(page.getByText('Лендинг', { exact: true }).first(), 'Тексты и блоки лендинга', 'right')
    await mark(page.getByRole('button', { name: /Сохранить секцию/ }).first(), 'Кнопка всегда внизу экрана', 'top')
  },
})
if (want('08')) await shot('08-promokody-istoriya-telefon.png', '/cabinet/promocodes', { width: 390, height: 844 }, PROMO)
server.close()
