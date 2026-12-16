// Снимки полного редактора хоста: опции, меню «Добавить», сквады, JSON маппера.
// Запуск: CAB_CHROME=... node tools/cabinet-visual-check/shot-host-editor.mjs [.tmp/host-editor]
import { chromium } from 'playwright'
import http from 'node:http'
import path from 'node:path'
import fs from 'node:fs'

const dist = path.resolve(process.env.CAB_DIST || 'internal/cabinet/web/dist')
const out = path.resolve(process.argv[2] || '.tmp/host-editor')
fs.mkdirSync(out, { recursive: true })
const fx = JSON.parse(fs.readFileSync('tools/cabinet-visual-check/fixtures/admin-node-panels.json', 'utf8'))
const MIME = { '.js': 'text/javascript', '.css': 'text/css', '.html': 'text/html', '.svg': 'image/svg+xml', '.json': 'application/json', '.woff2': 'font/woff2' }
const fixtures = {
  '/auth/refresh': { access_token: 'stub', token_type: 'Bearer', expires_in: 3600 },
  '/me': { id: 1, email: 'a@example.com', email_verified: true, language: 'ru', providers: ['password'], has_telegram_link: true, has_password: true, google_oauth_enabled: false, is_admin: true, customer_id: 1 },
  '/admin/bootstrap': { providers: {}, features: {} },
  ...fx,
}
const h = fixtures['/admin/nodes/n3/hosts'].hosts
const base = h[0]
const mk = (uuid, remark, address, port, node_uuids, features, extra = {}) => ({ ...base, uuid, remark, address, port, node_uuids, features, sni: 'x.example.com', host: null, path: null, fingerprint: 'firefox', ...extra })
fixtures['/admin/nodes/n3/hosts'] = { hosts: [
  mk('h1', '🏴 Обход LTE #2 (Я) - только мобильный', '188.72.112.1', 443, ['n3', 'n1'], ['xray_template', 'mux', 'final_mask', 'sockopt']),
  mk('h2', '🇩🇪 Германия 2 Растян', 'meeple.me0ws.store', 443, ['n3'], ['shuffle_host', 'override_sni', 'vless_route']),
  mk('h3', '🇸🇪 Швеция', 'very-long-subdomain-name.cdn-edge-network.example.com', 8443, ['n1', 'n2', 'n3', 'n6'], ['xray_template', 'mux', 'sockopt', 'final_mask', 'xhttp_extra', 'shuffle_host', 'mihomo_x25519', 'override_sni'], { is_hidden: true }),
  mk('h4', 'Резерв без нод', '203.0.113.9', 443, [], [], { is_disabled: true }),
] }
for (const x of fixtures['/admin/nodes/n3/hosts'].hosts) fixtures['/admin/hosts/' + x.uuid] = x
fixtures['/admin/hosts/h9'] = mk('h9', '🇸🇪 Швеция (другая нода)', '198.51.100.20', 443, ['n1'], ['mux'])
fixtures['/admin/config-profiles'] = { profiles: [
  { uuid: 'p1', name: 'Germany4_Rastyan', inbounds: [{ uuid: 'i1', tag: 'vless-reality', type: 'vless', port: 443 }, { uuid: 'i2', tag: 'vless-xhttp', type: 'vless', port: 8443 }] },
  { uuid: 'p2', name: 'Sweden_Main', inbounds: [{ uuid: 'i3', tag: 'trojan-tls', type: 'trojan', port: 2053 }, { uuid: 'i4', tag: 'vless-grpc', type: 'vless', port: 0 }] },
  { uuid: 'p3', name: 'Empty_Profile', inbounds: [] },
] }
const server = http.createServer((req, res) => {
  const u = (req.url ?? '/').split('?')[0]
  let f = path.join(dist, u.replace(/^\/cabinet/, ''))
  if (!fs.existsSync(f) || fs.statSync(f).isDirectory()) f = path.join(dist, 'index.html')
  res.writeHead(200, { 'Content-Type': MIME[path.extname(f)] ?? 'application/octet-stream' })
  res.end(fs.readFileSync(f))
})
fixtures['/admin/squads'] = { items: [{ uuid: 'sq1', name: 'Default-Squad' }, { uuid: 'sq2', name: 'Premium' }, { uuid: 'sq3', name: 'Trial users' }, { uuid: 'sq4', name: 'Partners' }, { uuid: 'sq5', name: 'Internal staff with a very long squad name' }] }
Object.assign(fixtures['/admin/hosts/h2'], {
  tags: ['RU_MOBILE', 'VIP:1'],
  internal_squads: { mode: 'ALLOW_ONLY', squads: ['sq1', 'sq2', 'sq5'] },
  sni: 'cdn.example.com', override_sni_from_address: true, keep_sni_blank: false,
  security_layer: 'TLS', fingerprint: 'chrome', vless_route_id: 7, host: 'front.example.com', path: '/ws',
  alpn: 'h2,http/1.1', server_description: 'Основной узел для обхода LTE', exclude_from_subscription_types: ['CLASH', 'STASH'],
  is_hidden: false, shuffle_host: true, xray_json_template_uuid: 'tpl1',
  mapper: [{ match: 'x', set: { y: 1 } }], mux_params: { enabled: true, concurrency: 8 },
  pinned_peer_cert_sha256: ['aa11bb22cc33dd44'], verify_peer_cert_by_name: ['example.com', 'cdn.example.com'],
  mihomo_x25519: true, mihomo_ip_version: 'ipv4', is_disabled: false,
})
const patches = []
await new Promise((r) => server.listen(5603, r))
const browser = await chromium.launch(process.env.CAB_CHROME ? { executablePath: process.env.CAB_CHROME } : {})

async function open(theme, w, h, node = 'n3') {
  const ctx = await browser.newContext({ viewport: { width: w, height: h }, deviceScaleFactor: 1.5, colorScheme: theme, locale: 'ru-RU' })
  await ctx.addInitScript((m) => { localStorage.setItem('onboarding_completed', 'true'); localStorage.setItem('cab_theme', m) }, theme)
  await ctx.route('**/cabinet/api/**', (route) => {
    if (route.request().method() === 'PATCH') {
      patches.push(route.request().postData())
      return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(fixtures['/admin/hosts/h2']) })
    }
    const p = new URL(route.request().url()).pathname.replace('/cabinet/api', '')
    route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(fixtures[p] ?? {}) })
  })
  const page = await ctx.newPage()
  page.on('pageerror', (e) => console.warn('pageerror', String(e)))
  await page.goto(`http://localhost:5603/cabinet/admin/nodes?node=${node}`, { waitUntil: 'networkidle' })
  await page.waitForTimeout(1500)
  return page
}



const sh = async (p, n) => { await p.waitForTimeout(600); await p.screenshot({ path: `${out}/${n}.png` }) }
const scrollPanel = (p, y) => p.evaluate((yy) => {
  const h = [...document.querySelectorAll('div')].find((d) => d.textContent?.trim() === 'Опции')
  let el = h
  while (el && !(el.scrollHeight > el.clientHeight + 4 && /auto|scroll/.test(getComputedStyle(el).overflowY))) el = el.parentElement
  if (el) el.scrollTop = yy < 0 ? el.scrollHeight : yy
  return !!el
}, y)
for (const theme of ['dark', 'light']) {
  for (const [tag, w, ht] of [['desk', 1440, 900], ['mob', 390, 800]]) {
    const k = `${theme}-${tag}`
    let p = await open(theme, w, ht)
    await p.getByRole('button', { name: 'Назначенные хосты' }).first().click()
    await p.getByText('🇩🇪 Германия 2 Растян').first().click()
    await sh(p, `${k}-1-edit-top`)
    await scrollPanel(p, 560); await sh(p, `${k}-2-edit-mid`)
    await scrollPanel(p, -1); await sh(p, `${k}-3-edit-bottom`)
    // squads multiselect
    await scrollPanel(p, 0)
    await p.getByRole('button', { name: 'Внутренние сквады' }).click()
    await sh(p, `${k}-4-squads-open`)
    await p.keyboard.press('Escape'); await p.waitForTimeout(300)
    console.log(k, 'после Esc список закрыт:', await p.getByPlaceholder('Поиск').count() === 0, 'панель на месте:', await p.getByRole('button', { name: 'Выбрать инбаунд' }).count())
    // mapper dialog
    await scrollPanel(p, -1)
    await p.getByRole('button', { name: /Настроено/ }).first().click()
    await p.waitForTimeout(500)
    await p.getByRole('textbox').last().fill('{ bad')
    await sh(p, `${k}-5-json-invalid`)
    await p.keyboard.press('Escape'); await p.waitForTimeout(400)
    await p.close()

    // меню «Добавить» на хосте с пустыми опциями
    p = await open(theme, w, ht)
    await p.getByRole('button', { name: 'Назначенные хосты' }).first().click()
    await p.getByText('Резерв без нод').first().click()
    await p.getByRole('button', { name: 'Добавить' }).click()
    await sh(p, `${k}-6-menu`)
    await p.getByRole('menu').evaluate((m) => { const s = m.querySelector('div.overflow-y-auto'); s.scrollTop = s.scrollHeight })
    await sh(p, `${k}-7-menu-bottom`)
    await p.keyboard.press('Escape'); await p.waitForTimeout(300)
    console.log(k, 'после Esc меню закрыто:', await p.getByRole('menu').count() === 0, 'панель на месте:', await p.getByRole('button', { name: 'Выбрать инбаунд' }).count())
    await p.getByRole('button', { name: 'Добавить' }).click()
    await p.getByPlaceholder('Поиск').fill('sni')
    await sh(p, `${k}-8-menu-search`)
    await p.getByRole('menuitem', { name: 'Брать SNI из адреса' }).click()
    await p.getByRole('button', { name: 'Добавить' }).click()
    await p.getByRole('menuitem', { name: 'Теги' }).click()
    await p.getByPlaceholder('Введите тег и нажмите Enter').fill('abc def')
    await p.keyboard.press('Enter')
    await sh(p, `${k}-9-tags-error`)
    await p.getByPlaceholder('Введите тег и нажмите Enter').fill('vip_1')
    await p.keyboard.press('Enter')
    await p.getByRole('button', { name: 'Добавить' }).click()
    await p.getByRole('menuitem', { name: 'Внутренние сквады' }).click()
    await sh(p, `${k}-10-added`)
    // выключить хост + сохранить
    await p.getByRole('switch', { name: 'Видимость хоста' }).click()
    await p.getByRole('button', { name: 'Сохранить' }).last().click()
    await p.waitForTimeout(500)
    console.log(k, 'PATCH:', patches.splice(0).join(' | '))
    await p.close()
  }
}
await browser.close()
server.close()
