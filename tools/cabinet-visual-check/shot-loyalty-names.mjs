// Снимки макетов редизайна страницы «Лояльность»: каждый кадр в PNG рядом с mockups/loyalty-names.html.
import { chromium } from 'playwright'
import { pathToFileURL, fileURLToPath } from 'node:url'
import path from 'node:path'
const here = path.dirname(fileURLToPath(import.meta.url))
const file = path.resolve(here, '../../mockups/loyalty-names.html')
const outDir = path.resolve(here, '../../mockups/loyalty-names-shots')
const browser = await chromium.launch(process.env.CAB_CHROME ? { executablePath: process.env.CAB_CHROME } : {})
const page = await browser.newPage({ viewport: { width: 1500, height: 1000 }, deviceScaleFactor: 1.5 })
await page.goto(pathToFileURL(file).href, { waitUntil: 'networkidle' })
await page.evaluate(() => document.fonts.ready)
await page.waitForTimeout(400)
for (const id of ['f-inv','f-cab','f-page','f-bot','f-icons']) {
  const out = path.join(outDir, `${id}.png`)
  await page.locator('#' + id).screenshot({ path: out })
  console.log(out)
}
await browser.close()
