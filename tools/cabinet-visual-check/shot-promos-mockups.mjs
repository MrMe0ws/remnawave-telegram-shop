// Снимки макетов редизайна «Промокодов»: каждый кадр (#pc-*, #m-*) в отдельный PNG рядом с mockups.html.
// node shot-promos-mockups.mjs [масштаб]
import { chromium } from 'playwright'
import { pathToFileURL, fileURLToPath } from 'node:url'
import path from 'node:path'
import { readFileSync, writeFileSync } from 'node:fs'

const scale = Number(process.argv[2] ?? '1')
const here = path.dirname(fileURLToPath(import.meta.url))
const dir = path.resolve(here, '../../.cursor/work-in-progress/promos-redesign')
const ids = ['pc-list', 'pc-sort', 'pc-menu', 'pc-create', 'pc-used', 'pc-edit', 'pc-delete', 'm-list', 'm-detail', 'm-create', 'm-edit', 'm-used', 'm-filter']

// Сначала вписываем актуальный SPEC.md в блок <pre id="spec-md"> макета — копия спеки внутри HTML не устаревает.
const htmlPath = path.join(dir, 'mockups.html')
const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/'/g, '&#x27;')
const spec = readFileSync(path.join(dir, 'SPEC.md'), 'utf8').replace(/\r\n/g, '\n')
const html = readFileSync(htmlPath, 'utf8')
const synced = html.replace(/(<pre id="spec-md">)[\s\S]*?(<\/pre>)/, (_, a, b) => a + esc(spec).replace(/\n/g, '\r\n') + b)
if (synced !== html) writeFileSync(htmlPath, synced)

const browser = await chromium.launch()
const page = await browser.newPage({ viewport: { width: 1300, height: 900 }, deviceScaleFactor: scale })
await page.goto(pathToFileURL(path.join(dir, 'mockups.html')).href)
await page.evaluate(() => document.fonts.ready)
await page.waitForTimeout(500)
for (const id of ids) {
  const out = path.join(dir, `${id}.png`)
  await page.locator(`#${id} > .screen`).first().screenshot({ path: out })
  console.log(out)
}
await browser.close()
