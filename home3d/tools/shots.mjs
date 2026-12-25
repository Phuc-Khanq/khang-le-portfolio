// Stills of the home page for review: first screen, every résumé stop, the works gallery.
//   node tools/shots.mjs <outdir> [--bg slate] [--w 1280 --h 720] [--only hero,2,works]
import { createRequire } from 'node:module'
const { chromium } = createRequire(import.meta.url)('playwright')
import { mkdirSync, writeFileSync } from 'node:fs'

const args = process.argv.slice(2)
const out = args[0] || 'shots'
const opt = (k, d) => { const i = args.indexOf('--' + k); return i >= 0 ? args[i + 1] : d }
const W = Number(opt('w', 1280)), H = Number(opt('h', 720))
const bg = opt('bg', 'slate')
const only = opt('only', '')
const line = Number(opt('line', W <= 640 ? 0.5 : 0.3)) // where a résumé entry locks in (NODE_LINE in Scene.tsx)
const url = opt('url', 'http://localhost:4173/')
mkdirSync(out, { recursive: true })

// --gpu: the installed Chrome on the real graphics card (much faster); default: the software renderer, the same on any PC
const browser = await chromium.launch(args.includes('--gpu') ? { channel: 'chrome', args: ['--use-angle=d3d11', '--ignore-gpu-blocklist', '--enable-gpu'] } : { args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] })
const page = await browser.newPage({ viewport: { width: W, height: H }, deviceScaleFactor: 1 })
const logs = []
page.on('console', (m) => { if (['error', 'warning'].includes(m.type())) logs.push(`${m.type()}: ${m.text()}`) })
page.on('pageerror', (e) => logs.push('pageerror: ' + e.message))
await page.goto(`${url}?bg=${bg}`, { waitUntil: 'networkidle' })
await page.waitForSelector('.loading-screen', { state: 'detached', timeout: 120000 })
await page.waitForFunction(() => document.querySelectorAll('[data-point]').length > 0, null, { timeout: 60000 })
await page.waitForTimeout(2500)

const settle = async () => {
  // let the eased camera land: wait until two frames' worth of screenshots stop changing much
  await page.waitForTimeout(4000)
}
const shots = []
const want = (k) => !only || only.split(',').includes(String(k))
if (want('hero')) {
  await page.evaluate(() => window.scrollTo(0, 0)); await settle()
  await page.screenshot({ path: `${out}/hero.png` }); shots.push('hero')
}
const n = await page.evaluate(() => document.querySelectorAll('[data-point]').length)
for (let k = 1; k <= n; k++) {
  if (!want(k)) continue
  await page.evaluate(([k, line]) => {
    const el = document.querySelector(`[data-point="focus-${k}"]`)
    const top = el.getBoundingClientRect().top + window.scrollY
    window.scrollTo(0, top - innerHeight * line + 4)
  }, [k, line])
  await settle()
  await page.screenshot({ path: `${out}/stop-${k}.png` }); shots.push('stop-' + k)
}
if (want('works')) {
  await page.evaluate(() => { const g = document.querySelector('.wk-gallery'); window.scrollTo(0, g.getBoundingClientRect().top + window.scrollY + 10) })
  await settle()
  await page.screenshot({ path: `${out}/works.png` }); shots.push('works')
}
if (want('cards')) {
  await page.evaluate(() => { const g = document.querySelector('.wk-gallery'); window.scrollTo(0, g.getBoundingClientRect().top + window.scrollY + innerWidth * 1.25) })
  await settle()
  await page.screenshot({ path: `${out}/cards.png` }); shots.push('cards')
}
writeFileSync(`${out}/console.txt`, logs.join('\n'))
console.log('shots:', shots.join(' '), '| console problems:', logs.length)
await browser.close()
