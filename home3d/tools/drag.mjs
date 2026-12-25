// Drives the first screen like a visitor and prints/saves what happens: moves the pointer, drags, lets go, scrolls.
//   node tools/drag.mjs <outdir> [--w 1280 --h 720] [--touch] [--cpu]   (home page served on port 4173)
// Uses the installed Chrome and the real graphics card; the software renderer (--cpu) dies after many screenshots.
import { createRequire } from 'node:module'
import { mkdirSync } from 'node:fs'
const { chromium } = createRequire(import.meta.url)('playwright')
const args = process.argv.slice(2)
const opt = (k, d) => { const i = args.indexOf('--' + k); return i >= 0 ? args[i + 1] : d }
const touch = args.includes('--touch'), out = args[0], W = Number(opt('w', 1280)), H = Number(opt('h', 720))
mkdirSync(out, { recursive: true })
const b = await chromium.launch(args.includes('--cpu') ? { args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] } : { channel: 'chrome', args: ['--use-angle=d3d11', '--ignore-gpu-blocklist', '--enable-gpu'] })
const ctx = await b.newContext({ viewport: { width: W, height: H }, hasTouch: touch, isMobile: touch })
const page = await ctx.newPage()
const errs = []
page.on('pageerror', (e) => errs.push(e.message))
await page.goto('http://localhost:4173/', { waitUntil: 'networkidle' })
await page.waitForSelector('.loading-screen', { state: 'detached', timeout: 60000 })
await page.waitForTimeout(1500)
const snap = async (n, wait = 1800) => { await page.waitForTimeout(wait); await page.screenshot({ path: `${out}/${n}.png` }) }
const cx = W / 2, cy = H * 0.42
if (!touch) {
  await page.mouse.move(W * 0.1, H * 0.3); await snap('1-look-left')
  await page.mouse.move(W * 0.92, H * 0.75); await snap('2-look-right-down')
  const drag = async (dx, dy) => { await page.mouse.move(cx, cy); await page.mouse.down(); await page.mouse.move(cx + dx, cy + dy, { steps: 6 }); await page.waitForTimeout(250); await page.mouse.up() }
  await drag(-190, 0); await snap('3-dragged-left')
  await drag(-310, 0); await snap('4-dragged-to-the-back')
  await drag(0, 170); await snap('5-seen-from-above')
  await page.mouse.wheel(0, H * 0.12); await snap('6-scrolled-a-little', 3000)
  await page.evaluate(() => window.scrollTo(0, 0)); await snap('7-back-at-the-top')
} else {
  const cdp = await ctx.newCDPSession(page)
  const swipe = async (dx, dy) => {
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: cx, y: cy }] })
    for (let i = 1; i <= 8; i++) { await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: cx + (dx * i) / 8, y: cy + (dy * i) / 8 }] }); await page.waitForTimeout(40) }
    await page.waitForTimeout(200)
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
  }
  await snap('1-rest'); await swipe(-110, 0); await snap('2-swiped-sideways')
  console.log('scroll after a sideways swipe:', await page.evaluate(() => Math.round(window.scrollY)))
  await swipe(0, -200); await snap('3-swiped-up', 2500)
  console.log('scroll after an upward swipe:', await page.evaluate(() => Math.round(window.scrollY)))
}
console.log('page errors:', errs.length, errs[0] || '')
await b.close()
