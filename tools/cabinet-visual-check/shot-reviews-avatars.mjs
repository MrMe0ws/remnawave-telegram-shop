// Снимки макета аватарок в отзывах: mockups/reviews-avatars.html → mockups/reviews-avatars-shots/.
import { chromium } from 'playwright'
import { pathToFileURL, fileURLToPath } from 'node:url'
import path from 'node:path'
import fs from 'node:fs'
const here = path.dirname(fileURLToPath(import.meta.url))
const file = path.resolve(here, '../../mockups/reviews-avatars.html')
const outDir = path.resolve(here, '../../mockups/reviews-avatars-shots')
fs.mkdirSync(outDir, { recursive: true })
const browser = await chromium.launch(process.env.CAB_CHROME ? { executablePath: process.env.CAB_CHROME } : {})
const page = await browser.newPage({ viewport: { width: 1200, height: 1000 }, deviceScaleFactor: 1.5 })
await page.goto(pathToFileURL(file).href, { waitUntil: 'networkidle' })
await page.waitForTimeout(300)
for (const id of ['desk-a', 'mob-a', 'mob-b']) {
  const out = path.join(outDir, `${id}.png`)
  await page.locator('#' + id).screenshot({ path: out })
  console.log(out)
}
await browser.close()
