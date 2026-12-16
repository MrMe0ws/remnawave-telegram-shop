// Скриншоты к посту релиза 5.32.0: страница «Промокоды» в админке «как было → как стало»
// (ПК и телефон) и новые окна промокода. «Было» снимается со сборки прошлого релиза,
// «стало» — с текущей, на одной и той же фикстуре:
//
//   node tools/cabinet-visual-check/release-shots-5-32.mjs <dist> <out> before|after
//
// Фикстура — fixtures/admin-promos.json (выдуманные данные). RAW=1 — без рамок.
import http from 'node:http'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { chromium } from 'playwright'

const here = path.dirname(fileURLToPath(import.meta.url))
const [, , distDir, outDir, mode = 'after'] = process.argv
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.png': 'image/png', '.webp': 'image/webp' }
const server = http.createServer((req, res) => {
  const url = (req.url ?? '/').split('?')[0]
  let file = path.join(distDir, decodeURIComponent(url).replace(/^\/cabinet/, ''))
  if (!fs.existsSync(file) || fs.statSync(file).isDirectory()) file = path.join(distDir, 'index.html')
  res.writeHead(200, { 'Content-Type': MIME[path.extname(file)] ?? 'application/octet-stream' })
  res.end(fs.readFileSync(file))
})
const PORT = 5612
await new Promise((r) => server.listen(PORT, r))

const fx = {
  '/auth/refresh': { access_token: 'stub', token_type: 'Bearer', expires_in: 3600 },
  '/me': { id: 1, email: 'admin@example.com', email_verified: true, language: 'ru', providers: ['password'], has_telegram_link: true, has_password: true, google_oauth_enabled: false, is_admin: true, customer_id: 1 },
  ...JSON.parse(fs.readFileSync(path.join(here, 'fixtures/admin-promos.json'), 'utf8')),
}
fs.mkdirSync(outDir, { recursive: true })
const RAW = process.env.RAW === '1'
const b = await chromium.launch()

async function open(w, h) {
  const ctx = await b.newContext({ viewport: { width: w, height: h }, deviceScaleFactor: 2, colorScheme: 'dark', locale: 'ru-RU', timezoneId: 'Europe/Moscow' })
  await ctx.addInitScript(() => {
    localStorage.setItem('onboarding_completed', 'true')
    localStorage.setItem('cab_theme', 'dark')
  })
  await ctx.route('**/cabinet/api/**', (route) => {
    const p = new URL(route.request().url()).pathname.replace('/cabinet/api', '')
    route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(fx[p] ?? {}) })
  })
  const page = await ctx.newPage()
  const errors = []
  page.on('pageerror', (e) => errors.push(String(e)))
  await page.goto(`http://localhost:${PORT}/cabinet/admin/promos`, { waitUntil: 'networkidle' })
  await page.waitForTimeout(1800)
  return { ctx, page, errors }
}

// Жёлтая рамка вокруг элемента и подпись над ним (или под ним, если сверху нет места).
async function mark(locator, label, side = 'top') {
  if (RAW) return
  await locator.first().evaluate((el, [text, where]) => {
    const r = el.getBoundingClientRect()
    const pad = 6
    const box = document.createElement('div')
    Object.assign(box.style, {
      position: 'fixed', left: `${r.left - pad}px`, top: `${r.top - pad}px`, width: `${r.width + pad * 2}px`, height: `${r.height + pad * 2}px`,
      border: '3px solid #FFB020', borderRadius: '14px', boxShadow: '0 0 0 5px rgba(255,176,32,.22)', pointerEvents: 'none', zIndex: 2147483646,
    })
    document.body.appendChild(box)
    const tag = document.createElement('div')
    tag.textContent = text
    Object.assign(tag.style, {
      position: 'fixed', background: '#FFB020', color: '#1d1400', font: '800 15px/1.2 Manrope, Inter, system-ui, sans-serif',
      padding: '7px 12px', borderRadius: '10px', zIndex: 2147483647, whiteSpace: 'nowrap', boxShadow: '0 6px 18px rgba(0,0,0,.35)',
    })
    document.body.appendChild(tag)
    const th = tag.offsetHeight
    const tw = tag.offsetWidth
    const top = where === 'bottom' || r.top - pad - th - 8 < 4 ? r.bottom + pad + 8 : r.top - pad - th - 8
    const left = where === 'right' ? r.right - tw : Math.min(Math.max(4, r.left - pad), window.innerWidth - tw - 8)
    tag.style.top = `${top}px`
    tag.style.left = `${left}px`
  }, [label, side])
}

const shot = async (page, name) => {
  await page.mouse.move(2, 2)
  await page.waitForTimeout(300)
  const file = path.join(outDir, name)
  await page.screenshot({ path: file })
  console.log(file)
}

// Список на ПК
{
  const { ctx, page, errors } = await open(1440, 1000)
  await shot(page, `${mode}-promos-pc.png`)
  if (mode === 'after') {
    // Окно промокода: клик по строке
    await page.getByRole('row').filter({ hasText: 'CRYPTO' }).getByText('Скидка 15%').click()
    await page.waitForTimeout(900)
    await mark(page.locator('.admin-modal-panel .grid').first(), 'Оплаты и выручка с кода', 'top')
    await shot(page, 'after-promos-detail-pc.png')
    await page.keyboard.press('Escape')
    await page.waitForTimeout(500)
    // Новая форма создания
    await page.getByRole('button', { name: 'Создать' }).first().click()
    await page.waitForTimeout(900)
    await shot(page, 'after-promos-create-pc.png')
  }
  console.log('pc', errors)
  await ctx.close()
}
// «Кто использовал»: у HELL26 в фикстуре 64 активации, а строк истории 6 — окно
// написало бы «ещё 58 от удалённых аккаунтов». Для кадра сводим активации к строкам.
if (mode === 'after') {
  // Подмена только на этот кадр: потом вернуть, иначе телефон покажет «6 из 100».
  const saved = JSON.stringify(fx)
  const h = fx['/admin/promos'].items.find((x) => x.code === 'HELL26')
  h.uses_count = 6
  fx[`/admin/promos/${h.id}`].promo.uses_count = 6
  fx[`/admin/promos/${h.id}`].payback ={ paid_customers: 3, payments: 3, revenue_rub: 2070, revenue_stars: 0 }
  const { ctx, page, errors } = await open(1440, 1000)
  await page.getByRole('row').filter({ hasText: 'HELL26' }).getByRole('button', { name: 'Кто использовал' }).click()
  await page.waitForTimeout(1200)
  await mark(page.locator('.admin-modal-panel .grid').first(), 'Сколько купили после кода', 'top')
  await shot(page, 'after-promos-used-pc.png')
  console.log('used', errors)
  await ctx.close()
  Object.assign(fx, JSON.parse(saved))
}
// Список на телефоне
{
  const { ctx, page, errors } = await open(390, 844)
  await shot(page, `${mode}-promos-m.png`)
  console.log('m', errors)
  await ctx.close()
}

await b.close()
server.close()
