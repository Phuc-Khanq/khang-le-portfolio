// Stills at any scroll position, to check the camera between the stops:
//   node tools/scroll.mjs <outdir> [--w 1280 --h 720] --at 0,0.25,0.5      (screens scrolled down from the top)
import { createRequire } from 'node:module'
import { mkdirSync } from 'node:fs'
const { chromium } = createRequire(import.meta.url)('playwright')
const args = process.argv.slice(2)
const opt = (k, d) => { const i = args.indexOf('--' + k); return i >= 0 ? args[i + 1] : d }
const out = args[0], H = Number(opt('h', 720))
mkdirSync(out, { recursive: true })
const b = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] })
const page = await b.newPage({ viewport: { width: Number(opt('w', 1280)), height: H } })
await page.goto('http://localhost:4173/', { waitUntil: 'networkidle' })
await page.waitForSelector('.loading-screen', { state: 'detached', timeout: 60000 })
await page.waitForTimeout(2000)
const at = opt('at', '0').split(',').map(Number)
for (const [i, s] of at.entries()) {
  await page.evaluate((y) => window.scrollTo(0, y), s * H)
  await page.waitForTimeout(3500)
  await page.screenshot({ path: `${out}/at-${i}.png` })
}
await b.close()
console.log('scroll stills:', at.length)
