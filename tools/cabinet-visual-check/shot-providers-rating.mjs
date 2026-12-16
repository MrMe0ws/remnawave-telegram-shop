// Снимки макета mockups/infra-providers-rating.html: кадры ПК и телефонов, 3 уровня оценки, оценка необязательна.
// CAB_CHROME=<путь к chrome.exe> node tools/cabinet-visual-check/shot-providers-rating.mjs
import { chromium } from 'playwright'
import { pathToFileURL, fileURLToPath } from 'node:url'
import path from 'node:path'
import { mkdirSync } from 'node:fs'

const here = path.dirname(fileURLToPath(import.meta.url))
const root = path.resolve(here, '../..')
const out = path.join(root, 'mockups/providers-rating-shots')
mkdirSync(out, { recursive: true })
const browser = await chromium.launch({ executablePath: process.env.CAB_CHROME || undefined })
const page = await browser.newPage({ viewport: { width: 1540, height: 1000 }, deviceScaleFactor: 1.25 })
await page.goto(pathToFileURL(path.join(root, 'mockups/infra-providers-rating.html')).href)
await page.addStyleTag({ content: '.mk-bar{position:static}' })
await page.waitForTimeout(400)
// подсказка по флагу на ПК: наводим на флаг Германии у xorek
await page.hover('#pc-list .flag[data-p="2"][data-f="1"]')
await page.waitForTimeout(300)
for (const id of ['pc-list', 'pc-sort', 'pc-edit']) await page.locator('#' + id).screenshot({ path: path.join(out, id + '.png') })
await page.locator('.phones').screenshot({ path: path.join(out, 'mobile.png') })
await browser.close()
console.log('ok')
