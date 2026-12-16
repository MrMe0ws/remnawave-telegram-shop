// Снимки макета окна ноды (mockups/admin-nodes-fill-and-modal.html): состояния, панели, мобилка.
import { chromium } from 'playwright'
import { pathToFileURL } from 'node:url'
import path from 'node:path'
import fs from 'node:fs'

const file = path.resolve(process.cwd(), '../../mockups/admin-nodes-fill-and-modal.html')
const out = path.resolve(process.cwd(), '../../mockups/node-modal-shots')
fs.mkdirSync(out, { recursive: true })

const browser = await chromium.launch({ channel: process.env.CAB_CHANNEL || 'msedge' })
async function page(w, h) {
  const p = await (await browser.newContext({ viewport: { width: w, height: h } })).newPage()
  await p.goto(pathToFileURL(file).href)
  return p
}

const d = await page(1440, 900)
await d.screenshot({ path: `${out}/01-list.png` })
await d.evaluate(() => document.getElementById('ov').classList.add('on'))
for (const st of ['online', 'offline', 'connecting', 'disabled']) {
  await d.evaluate((s) => setS(s), st)
  await d.screenshot({ path: `${out}/02-modal-${st}.png` })
}
await d.evaluate(() => setS('online'))
await d.evaluate(() => openD('d-hosts'))
await d.screenshot({ path: `${out}/03-hosts.png` })
await d.evaluate(() => openD('d-host'))
await d.screenshot({ path: `${out}/04-host-edit.png` })
await d.evaluate(() => openD('d-tree'))
await d.screenshot({ path: `${out}/05-tree.png` })
await d.evaluate(() => openD('d-sess'))
await d.screenshot({ path: `${out}/06-sessions.png` })
await d.evaluate(() => { closeD(); tg('dd-c') })
await d.screenshot({ path: `${out}/07-country.png` })

const m = await page(390, 844)
await m.evaluate(() => document.getElementById('ov').classList.add('on'))
await m.screenshot({ path: `${out}/08-mobile.png` })
await m.evaluate(() => { document.querySelector('.mb').scrollTop = 700 })
await m.screenshot({ path: `${out}/09-mobile-scrolled.png` })
await m.evaluate(() => { document.querySelector('.mb').scrollTop = 0; setS('offline') })
await m.screenshot({ path: `${out}/10-mobile-offline.png` })
await m.evaluate(() => openD('d-host'))
await m.screenshot({ path: `${out}/11-mobile-host.png` })
await browser.close()
console.log('done')
