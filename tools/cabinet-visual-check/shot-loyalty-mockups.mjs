// Снимки макетов редизайна страницы «Лояльность»: каждый кадр в PNG рядом с mockups/loyalty-redesign.html.
import { chromium } from 'playwright'
import { pathToFileURL, fileURLToPath } from 'node:url'
import path from 'node:path'
const here = path.dirname(fileURLToPath(import.meta.url))
const file = path.resolve(here, '../../mockups/loyalty-redesign.html')
const outDir = path.resolve(here, '../../mockups/loyalty-shots')
const browser = await chromium.launch(process.env.CAB_CHROME ? { executablePath: process.env.CAB_CHROME } : {})
const page = await browser.newPage({ viewport: { width: 1800, height: 1000 }, deviceScaleFactor: 1.5 })
await page.goto(pathToFileURL(file).href, { waitUntil: 'networkidle' })
await page.evaluate(() => document.fonts.ready)
await page.waitForTimeout(400)
for (const id of ['a-desk', 'a-mob', 'b-desk', 'b-mob', 'c-desk', 'c-mob-1', 'c-mob-2', 'c-mob-3', 'modal']) {
  const out = path.join(outDir, `${id}.png`)
  await page.locator('#' + id).screenshot({ path: out })
  console.log(out)
}
await browser.close()
