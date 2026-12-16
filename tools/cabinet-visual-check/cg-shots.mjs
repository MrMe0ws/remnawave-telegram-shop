// Временный: полноэкранные макеты «Обязательная подписка на канал» поверх настоящего кабинета.
// Берёт собранный dist с подставным API и встраивает новую секцию/блок/окно клонами живых элементов.
// node cg-shots.mjs  → .cursor/work-in-progress/channel-gate/shots/*.png
import http from 'node:http'
import fs from 'node:fs'
import path from 'node:path'
import { chromium } from 'playwright'

const root = path.resolve('../..')
const dist = path.join(root, 'internal/cabinet/web/dist')
const outDir = path.join(root, '.cursor/work-in-progress/channel-gate/shots')
fs.mkdirSync(outDir, { recursive: true })
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.webp': 'image/webp', '.woff2': 'font/woff2', '.woff': 'font/woff', '.json': 'application/json' }
const server = http.createServer((req, res) => {
  const url = (req.url ?? '/').split('?')[0]
  let f = path.join(dist, decodeURIComponent(url.replace(/^\/cabinet/, '')))
  if (!fs.existsSync(f) || fs.statSync(f).isDirectory()) f = path.join(dist, 'index.html')
  res.writeHead(200, { 'Content-Type': MIME[path.extname(f)] ?? 'application/octet-stream' })
  res.end(fs.readFileSync(f))
})
await new Promise((r) => server.listen(5612, r))

const AUTH = {
  '/auth/refresh': { access_token: 'stub', token_type: 'Bearer', expires_in: 3600 },
  '/me': { id: 1, email: 'admin@example.com', email_verified: true, language: 'ru', providers: ['password', 'telegram'], has_telegram_link: true, has_password: true, is_admin: true, customer_id: 1 },
  '/admin/bootstrap': { providers: {}, features: {} },
}
const fixture = (name) => ({ ...AUTH, ...JSON.parse(fs.readFileSync(path.join(root, 'tools/cabinet-visual-check/fixtures', name), 'utf8')) })

function matchKey(map, p, params) {
  let best = null, score = -1
  for (const key of Object.keys(map)) {
    const [kp, kq] = key.split('?')
    if (kp !== p) continue
    const want = new URLSearchParams(kq ?? '')
    let ok = true, s = 0
    for (const [k, v] of want) { if (params.get(k) !== v) ok = false; s++ }
    if (ok && s > score) { best = key; score = s }
  }
  return best
}

const MEGA = '<path d="m3 11 18-5v12L3 14v-3z"></path><path d="M11.6 16.8a3 3 0 1 1-5.8-1.6"></path>'
const VIOLET = '#7C5CE0'

/* ---------- настройки: секция клоном «Поведение и доступ» ---------- */
async function injectSettings(page, variant) {
  await page.getByRole('tab', { name: 'Бот и доступ' }).or(page.getByRole('button', { name: 'Бот и доступ' })).first().click()
  await page.waitForTimeout(600)
  await page.getByRole('button', { name: 'Поведение и доступ' }).first().click()
  await page.waitForTimeout(700)
  await page.evaluate(({ MEGA, VIOLET, variant }) => {
    const acc = document.getElementById('settings-group-access')
    const card = acc.cloneNode(true)
    card.id = 'settings-group-channel_gate'
    // шапка
    const head = card.querySelector('button[aria-expanded]')
    const title = [...head.querySelectorAll('*')].find((n) => n.childElementCount === 0 && n.textContent.trim() === 'Поведение и доступ')
    title.textContent = 'Подписка на канал'
    const tile = head.querySelector('div > div')
    tile.className = 'flex size-8 shrink-0 items-center justify-center rounded-lg'
    tile.style.backgroundColor = 'rgba(124,92,224,.18)'
    const ic = tile.querySelector('svg')
    ic.innerHTML = MEGA
    ic.style.color = VIOLET
    ic.setAttribute('class', ic.getAttribute('class').replace(/text-\S+/g, ''))

    const h3s = [...card.querySelectorAll('h3')]
    // ---- блок 1: «Канал»
    const h1 = h3s[0]
    h1.lastChild.textContent = 'Канал'
    const setIc = (h, inner) => { const sv = h.querySelector('svg'); if (sv) sv.innerHTML = inner }
    setIc(h1, '<circle cx="12" cy="12" r="4"></circle><path d="M16 8v5a3 3 0 0 0 6 0v-1a10 10 0 1 0-4 8"></path>')
    const box1 = h1.nextElementSibling
    const rows = [...box1.children]
    const tRow = rows[0]
    const leaf = (root, txt) => [...root.querySelectorAll('*')].find((n) => n.childElementCount === 0 && n.textContent.trim().startsWith(txt))
    leaf(tRow, 'Пересылать').textContent = 'Требовать подписку на канал'
    leaf(tRow, 'Текст и').textContent = 'Пока юзер не подпишется, бот и кабинет показывают ему только экран подписки. Админа не касается'
    if (variant === 'error') {
      const sw = tRow.querySelector('button[role="switch"]')
      const sw2 = sw ?? tRow.querySelector('button')
      if (sw2) {
        sw2.setAttribute('class', sw2.getAttribute('class').replace(/bg-primary/g, 'bg-muted'))
        sw2.style.background = 'hsl(var(--muted-foreground)/.3)'
        const knob = sw2.querySelector('span') ?? sw2.firstElementChild
        if (knob) { knob.setAttribute('class', knob.getAttribute('class').replace(/translate-x-\S+/g, 'translate-x-0')); knob.style.transform = 'translateX(0)'; knob.style.background = 'hsl(var(--muted-foreground))' }
      }
    }
    rows.slice(1).forEach((r) => r.remove())

    // строка «Канал»: метка, поле + кнопка, результат, подсказка
    const listRow = h3s[1].nextElementSibling.children[0].cloneNode(true)
    listRow.querySelector('label').textContent = 'Публичный канал'
    const ta = listRow.querySelector('textarea')
    const line = document.createElement('div')
    line.style.cssText = 'display:flex;gap:8px;align-items:stretch'
    const inp = document.createElement('div')
    inp.className = ta.className.replace('resize-y', '').replace('font-mono', '')
    inp.style.cssText = 'flex:1;display:flex;align-items:center;min-height:40px' + (variant === 'error' ? ';border-color:rgba(239,68,68,.65)' : '')
    inp.textContent = '@meows_vpn_news'
    const btn = card.querySelector('button.cabinet-btn').cloneNode(true)
    btn.className = btn.className.replace('cabinet-btn-primary', '').replace('bg-primary', 'bg-transparent border border-border').replace('text-primary-foreground', 'text-foreground').replace('h-8', 'h-auto').replace('min-w-[140px]', '')
    btn.style.cssText = 'padding:0 14px;font-size:13px'
    btn.innerHTML = '<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M20 6 9 17l-5-5"></path></svg>Проверить'
    line.append(inp, btn)
    ta.replaceWith(line)
    const note = listRow.querySelector('p')
    note.textContent = '@имя канала или ссылка t.me/имя. Бот должен быть в канале администратором'
    const res = document.createElement('div')
    res.style.cssText = 'display:flex;align-items:flex-start;gap:10px;border-radius:10px;padding:10px 12px;margin-top:4px;font-size:13px;line-height:1.4'
    const badge = (st) => `<span style="display:inline-flex;align-items:center;gap:5px;color:#34d399;font-weight:600;white-space:nowrap;font-size:12.5px;${st}"><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round"><path d="M20 6 9 17l-5-5"/></svg>Бот — админ</span>`
    if (variant === 'error') {
      res.style.cssText += ';background:rgba(239,68,68,.08);border:1px solid rgba(239,68,68,.35)'
      res.innerHTML = '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="#f87171" stroke-width="2" stroke-linecap="round" style="margin-top:2px;flex:none"><circle cx="12" cy="12" r="10"/><path d="m15 9-6 6M9 9l6 6"/></svg><div><div style="font-weight:600;color:#fca5a5">Бот не админ в этом канале</div><div class="text-muted-foreground" style="font-size:12px;margin-top:2px">Добавьте бота администратором и нажмите «Проверить» ещё раз. Пока проверка не пройдёт, требование не включится.</div></div>'
    } else {
      res.style.cssText += ';background:rgba(25,158,112,.09);border:1px solid rgba(25,158,112,.35);align-items:center'
      res.innerHTML = '<span style="width:32px;height:32px;border-radius:50%;flex:none;display:flex;align-items:center;justify-content:center;font-weight:800;color:#fff;background:linear-gradient(135deg,#0EADF1,#7C5CE0)">М</span><div style="flex:1;min-width:0"><div style="font-weight:600" class="text-foreground">Мяу-ус ВПН — новости</div><div class="text-muted-foreground" style="font-size:12px">t.me/meows_vpn_news · 2 418 подписчиков</div>' + (innerWidth < 600 ? badge('margin-top:4px') + '</div>' : '</div>' + badge(''))
    }
    note.before(res)
    box1.append(listRow)

    // ---- блок 2: «Как подключить»
    const h2 = h3s[1]
    h2.lastChild.textContent = 'Как подключить'
    setIc(h2, '<circle cx="12" cy="12" r="10"></circle><path d="M12 16v-4"></path><path d="M12 8h.01"></path>')
    const box2 = h2.nextElementSibling
    box2.innerHTML = '<ol class="text-muted-foreground" style="list-style:decimal;padding:12px 4px 12px 22px;margin:0;line-height:1.55;font-size:13px">' +
      '<li>Откройте канал в Telegram → «Управление каналом» → «Администраторы» → «Добавить администратора».</li>' +
      '<li style="margin-top:4px">Найдите своего бота и добавьте. Права можно снять все — нужен только сам статус админа.</li>' +
      '<li style="margin-top:4px">Впишите выше <span class="text-foreground">@имя_канала</span> или ссылку <span class="text-foreground">t.me/…</span> и нажмите «Проверить».</li>' +
      '<li style="margin-top:4px">Включите «Требовать подписку» и нажмите «Сохранить секцию». Перезапуск не нужен.</li></ol>'

    // свернуть оригинал и вставить клон перед «Теги»
    acc.querySelector('button[aria-expanded]').click()
    const tags = document.getElementById('settings-group-tags')
    ;(tags ?? acc).parentElement.insertBefore(card, tags ?? acc.nextSibling)
    window.__cg = card
  }, { MEGA, VIOLET, variant })
  await page.waitForTimeout(700)
}

/* ---------- статистика: панель клоном «Состав базы» ---------- */
async function injectStats(page) {
  await page.getByRole('tab', { name: 'Пользователи' }).or(page.getByRole('button', { name: 'Пользователи' })).first().click()
  await page.waitForTimeout(1200)
  await page.evaluate(({ MEGA, VIOLET }) => {
    const h = [...document.querySelectorAll('h2')].find((x) => x.textContent.trim() === 'Состав базы')
    const panel = h.closest('.stats-ring')
    const grid = panel.parentElement
    const card = panel.cloneNode(true)
    card.querySelector('h2').textContent = 'Подписка на канал'
    const sub = card.querySelector('h2 + p')
    if (sub) sub.textContent = 'Новые клиенты за период · @meows_vpn_news'
    const chip = card.querySelector('span[style]')
    chip.style.backgroundColor = 'rgba(124,92,224,.16)'
    const svg = chip.querySelector('svg')
    svg.innerHTML = MEGA
    svg.style.color = VIOLET
    const headRow = card.querySelector('h2').closest('.mb-4') ?? card.firstElementChild
    while (headRow.nextSibling) headRow.nextSibling.remove()
    const wide = innerWidth >= 900
    const body = document.createElement('div')
    body.style.cssText = `display:grid;grid-template-columns:${wide ? 'minmax(0,1.15fr) minmax(0,1fr)' : '1fr'};gap:${wide ? 36 : 18}px;align-items:start`
    const step = (label, value, pct, w, c) => `<div style="display:flex;flex-direction:column;gap:6px"><div style="display:flex;justify-content:space-between;align-items:baseline;gap:12px;font-size:13px"><span>${label}</span><span><span style="font-weight:600;font-variant-numeric:tabular-nums">${value}</span>${pct ? `<span class="text-muted-foreground" style="margin-left:6px;font-variant-numeric:tabular-nums">${pct}</span>` : ''}</span></div><div style="height:8px;border-radius:999px;background:hsl(var(--muted)/.7);overflow:hidden"><div style="height:100%;width:${w}%;border-radius:999px;background:${c}"></div></div></div>`
    const row = (label, hint, value, last) => `<div style="display:flex;justify-content:space-between;align-items:baseline;gap:12px;padding:10px 0;font-size:13px;${last ? '' : 'border-bottom:1px solid hsl(var(--border)/.4)'}"><span>${label}${hint ? ` <span class="text-muted-foreground">${hint}</span>` : ''}</span><span style="font-weight:600;font-variant-numeric:tabular-nums;white-space:nowrap">${value}</span></div>`
    body.innerHTML =
      `<div style="display:flex;flex-direction:column;gap:14px">${step('Увидели экран подписки', '412', '', 100, '#3987E5')}${step('Подписались', '301', '73% от увидевших', 73, '#199E70')}${step('Не подписались и ушли', '96', '23%', 23, '#D03B3B')}</div>` +
      `<div><div style="margin-top:${wide ? -10 : 0}px">${row('Из ушедших нажимали «Я подписался»', '', '38')}${row('Ещё думают', '(экран меньше суток)', '15')}${row('Старые клиенты без подписки', '(VPN работает)', '1 240', true)}</div></div>`
    card.append(body)
    const foot = document.createElement('p')
    foot.className = 'text-xs text-muted-foreground'
    foot.style.cssText = 'margin-top:16px'
    foot.textContent = 'Новые — пришли и сразу увидели экран подписки. «Ушли» — не подписались за сутки; если вернутся и подпишутся, перейдут в «Подписались». Считается с момента включения функции.'
    card.append(foot)
    grid.after(card)
    window.__cg = card
  }, { MEGA, VIOLET })
  await page.waitForTimeout(2500)
}

/* ---------- кабинет юзера: окно поверх главной ---------- */
async function injectUserModal(page, state) {
  await page.evaluate(({ MEGA, state }) => {
    const wide = innerWidth >= 768
    const ov = document.createElement('div')
    ov.style.cssText = 'position:fixed;inset:0;z-index:9999;background:rgba(3,6,14,.55);backdrop-filter:blur(1.5px)'
    const sheet = document.createElement('div')
    sheet.className = 'bg-card text-card-foreground border border-border'
    sheet.style.cssText = wide
      ? 'position:absolute;left:50%;top:50%;transform:translate(-50%,-50%);width:440px;border-radius:24px;padding:30px 28px 26px;box-shadow:0 30px 80px rgba(0,0,0,.55)'
      : 'position:absolute;left:0;right:0;bottom:0;border-radius:24px 24px 0 0;border-bottom:0;padding:12px 20px 28px;box-shadow:0 -20px 60px rgba(0,0,0,.5)'
    sheet.style.backgroundColor = 'hsl(var(--card))'
    sheet.style.backdropFilter = 'none'
    const isOk = state === 'ok'
    const icon = isOk
      ? '<svg width="30" height="30" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M20 6 9 17l-5-5"/></svg>'
      : `<svg width="30" height="30" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${MEGA}</svg>`
    const tone = isOk ? '#34d399' : 'hsl(var(--primary))'
    const toneBg = isOk ? 'rgba(25,158,112,.16)' : 'hsl(var(--primary)/.14)'
    const btnP = 'display:flex;align-items:center;justify-content:center;gap:9px;height:50px;border-radius:999px;font-weight:600;font-size:15px;width:100%'
    const ext = '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M15 3h6v6"/><path d="M10 14 21 3"/><path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"/></svg>'
    const chk = '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M20 6 9 17l-5-5"/></svg>'
    const spin = '<span style="width:17px;height:17px;border-radius:50%;border:2.4px solid rgba(110,231,183,.3);border-top-color:#6ee7b7;display:inline-block"></span>'
    sheet.innerHTML =
      (wide ? '' : '<div style="width:40px;height:5px;border-radius:9px;background:hsl(var(--muted-foreground)/.35);margin:0 auto 18px"></div>') +
      `<div style="display:flex;flex-direction:column;gap:14px;text-align:center">` +
      `<div style="width:64px;height:64px;border-radius:20px;margin:0 auto;display:flex;align-items:center;justify-content:center;color:${tone};background:${toneBg}">${icon}</div>` +
      (isOk
        ? `<div class="font-heading" style="font-size:22px;font-weight:700">Готово, спасибо!</div><div class="text-muted-foreground" style="font-size:14.5px">Подписку видим. Окно закроется само.</div>`
        : `<div class="font-heading" style="font-size:22px;font-weight:700">Подпишитесь на канал</div><div class="text-muted-foreground" style="font-size:14.5px;line-height:1.5">Чтобы пользоваться кабинетом, подпишитесь на наш Telegram-канал: новости, статус серверов и акции.</div>` +
          (state === 'fail' ? '<div style="text-align:left;border-radius:14px;padding:10px 12px;font-size:13.5px;color:#fbbf24;background:rgba(245,158,11,.1);border:1px solid rgba(245,158,11,.4)">Пока не вижу подписки. Подпишитесь на канал и нажмите кнопку ещё раз.</div>' : '') +
          `<div style="${btnP};background:hsl(var(--primary));color:hsl(var(--primary-foreground))">${ext}Открыть канал</div>` +
          `<div style="${btnP};background:rgba(25,158,112,.16);border:1px solid rgba(52,211,153,.45);color:#6ee7b7${state === 'checking' ? ';opacity:.85' : ''}">${state === 'checking' ? spin + 'Проверяю…' : chk + 'Да, я подписался'}</div>`) +
      `</div>`
    ov.append(sheet)
    document.body.append(ov)
  }, { MEGA, state })
  await page.waitForTimeout(300)
}

const shots = [
  { name: 'admin-settings-pc', route: '/cabinet/admin/settings', fx: 'admin-settings-full.json', vp: [1440, 1000], run: (p) => injectSettings(p, 'ok'), full: true },
  { name: 'admin-settings-pc-error', route: '/cabinet/admin/settings', fx: 'admin-settings-full.json', vp: [1440, 1000], run: (p) => injectSettings(p, 'error'), full: true },
  { name: 'admin-settings-phone', route: '/cabinet/admin/settings', fx: 'admin-settings-full.json', vp: [390, 860], run: (p) => injectSettings(p, 'ok'), full: true },
  { name: 'admin-stats-pc', route: '/cabinet/admin/stats', fx: 'admin-stats.json', vp: [1440, 1000], run: injectStats, full: true },
  { name: 'admin-stats-phone', route: '/cabinet/admin/stats', fx: 'admin-stats.json', vp: [390, 860], run: injectStats, full: true },
  { name: 'user-pc', route: '/cabinet/dashboard', fx: 'split-ok.json', vp: [1440, 900], run: (p) => injectUserModal(p, 'idle') },
  { name: 'user-phone', route: '/cabinet/dashboard', fx: 'split-ok.json', vp: [390, 844], run: (p) => injectUserModal(p, 'idle') },
  { name: 'user-phone-fail', route: '/cabinet/dashboard', fx: 'split-ok.json', vp: [390, 844], run: (p) => injectUserModal(p, 'fail') },
  { name: 'user-phone-checking', route: '/cabinet/dashboard', fx: 'split-ok.json', vp: [390, 844], run: (p) => injectUserModal(p, 'checking') },
  { name: 'user-phone-ok', route: '/cabinet/dashboard', fx: 'split-ok.json', vp: [390, 844], run: (p) => injectUserModal(p, 'ok') },
]
const only = process.argv[2]
const browser = await chromium.launch()
for (const s of shots) {
  if (only && !s.name.startsWith(only)) continue
  const fx = fixture(s.fx)
  const ctx = await browser.newContext({ viewport: { width: s.vp[0], height: s.vp[1] }, deviceScaleFactor: 2, colorScheme: 'dark', locale: 'ru-RU', timezoneId: 'Europe/Moscow' })
  await ctx.addInitScript(() => { try { localStorage.setItem('onboarding_completed', 'true'); localStorage.setItem('cab_theme', 'dark') } catch {} })
  await ctx.route('**/cabinet/api/**', (r) => {
    const u = new URL(r.request().url())
    const p = u.pathname.replace('/cabinet/api', '')
    const k = matchKey(fx, p, u.searchParams)
    r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(k != null ? fx[k] : {}) }).catch(() => {})
  })
  const page = await ctx.newPage()
  const errs = []
  page.on('pageerror', (e) => errs.push(String(e)))
  await page.goto(`http://localhost:5612${s.route}`, { waitUntil: 'networkidle' })
  await page.waitForTimeout(1500)
  try { await s.run(page) } catch (e) { console.error(s.name, e.message) }
  if (process.env.DBG) console.log(await page.evaluate(() => [...document.querySelectorAll('.recharts-curve')].map((c) => (c.getAttribute('d') || '').length + ':' + c.getAttribute('class')).join(' ')))
  await page.mouse.move(2, 2)
  await page.evaluate(() => window.scrollTo(0, 0))
  await page.waitForTimeout(400)
  const file = path.join(outDir, `${s.name}.png`)
  if (s.full) {
    const h = await page.evaluate(() => document.documentElement.scrollHeight)
    await page.setViewportSize({ width: s.vp[0], height: h })
    await page.waitForTimeout(2500)
  }
  await page.screenshot({ path: file })
  console.log(file, errs.length ? `errors: ${errs.slice(0, 2).join(' | ')}` : '')
  await ctx.close()
}
await browser.close()
server.close()
