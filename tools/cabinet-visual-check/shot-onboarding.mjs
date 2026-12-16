// Снимки макета онбординга админа (mockups/admin-onboarding.html), по секциям.
// Запуск из корня: node tools/cabinet-visual-check/shot-onboarding.mjs
import { chromium } from 'playwright'
import path from 'node:path'
import fs from 'node:fs'

const out = path.resolve('mockups/onboarding-shots')
fs.mkdirSync(out, { recursive: true })
const b = await chromium.launch({ executablePath: process.env.CAB_CHROME || 'C:/Program Files/Google/Chrome/Application/chrome.exe' })
const p = await b.newPage({ viewport: { width: 1360, height: 900 } })
await p.goto('file:///' + path.resolve('mockups/admin-onboarding.html').replace(/\\/g, '/'))
const secs = await p.$$('section')
for (let i = 0; i < secs.length; i++) await secs[i].screenshot({ path: path.join(out, `${i + 1}.png`) })
await b.close()
console.log('ok', secs.length)
