// Zooms like a visitor and checks the hand-over to scrolling (real graphics card, installed Chrome, page on port 4173):
//   node tools/zoom.mjs <outdir>
import { createRequire } from 'node:module'
import { mkdirSync } from 'node:fs'
const { chromium } = createRequire(import.meta.url)('playwright')
const out = process.argv[2]
mkdirSync(out, { recursive: true })
const b = await chromium.launch({ channel: 'chrome', args: ['--use-angle=d3d11', '--ignore-gpu-blocklist', '--enable-gpu'] })
let failed = 0
const check = (name, ok, info = '') => { if (!ok) failed++; console.log((ok ? 'PASS  ' : 'FAIL  ') + name + (info !== '' ? `  (${info})` : '')) }
const open = async (opt) => {
  const ctx = await b.newContext(opt), p = await ctx.newPage()
  p.on('pageerror', (e) => check('no page error', false, e.message))
  await p.goto('http://localhost:4173/', { waitUntil: 'networkidle' })
  await p.waitForSelector('.loading-screen', { state: 'detached', timeout: 60000 }); await p.waitForTimeout(1200)
  return [ctx, p]
}
const state = (p) => p.evaluate(() => ({ y: Math.round(scrollY), zoomed: document.documentElement.classList.contains('is-zoomed'), near: getComputedStyle(document.documentElement).getPropertyValue('--near') }))
{
  const [ctx, p] = await open({ viewport: { width: 1280, height: 720 } })
  await p.mouse.move(735, 245)
  for (let i = 0; i < 3; i++) { await p.mouse.wheel(0, -120); await p.waitForTimeout(120) }
  await p.waitForTimeout(1200); await p.screenshot({ path: `${out}/1-closer.png` })
  check('scrolling up zooms in, the page does not move', (await state(p)).zoomed && (await state(p)).y === 0)
  for (let i = 0; i < 6; i++) { await p.mouse.wheel(0, -120); await p.waitForTimeout(80) }
  await p.waitForTimeout(1200); await p.screenshot({ path: `${out}/2-closest.png` })
  await p.mouse.move(640, 300); await p.mouse.down(); await p.mouse.move(500, 310, { steps: 8 }); await p.waitForTimeout(200); await p.mouse.up(); await p.waitForTimeout(900)
  await p.screenshot({ path: `${out}/3-turned-while-close.png` })
  // wheel down notch by notch: the page must stay put until he is back at normal size
  let n = 0, moved = false
  while ((await state(p)).zoomed && n < 30) { await p.mouse.wheel(0, 120); await p.waitForTimeout(90); if ((await state(p)).y !== 0) moved = true; n++ }
  check('scrolling down zooms out first, the page stays', !moved, `${n} notches to normal size`)
  // the same push goes on, as a trackpad does: nothing may jump
  for (let i = 0; i < 14; i++) { await p.mouse.wheel(0, 40); await p.waitForTimeout(25) }
  check('what is left of that push is swallowed', (await state(p)).y === 0, `scroll ${(await state(p)).y}`)
  await p.waitForTimeout(1200); await p.screenshot({ path: `${out}/4-back-to-normal.png` })
  await p.mouse.wheel(0, 240); await p.waitForTimeout(700)
  check('the next scroll moves the page', (await state(p)).y > 100, `scroll ${(await state(p)).y}`)
  await p.mouse.wheel(0, -2000); await p.waitForTimeout(700)
  check('scrolling back up reaches the top without zooming at once', (await state(p)).y === 0)
  // a trackpad flick from further down: it arrives at the top and keeps pushing for a moment
  await p.mouse.wheel(0, 300); await p.waitForTimeout(500)
  for (let i = 0; i < 25; i++) { await p.mouse.wheel(0, -40); await p.waitForTimeout(25) }
  check('a flick back up stops at the top, no sudden zoom', (await state(p)).y === 0 && !(await state(p)).zoomed)
  await p.waitForTimeout(400); await p.mouse.wheel(0, -120); await p.waitForTimeout(200)
  check('a new scroll up zooms again', (await state(p)).zoomed); await p.keyboard.press('Escape'); await p.waitForTimeout(500)
  await p.keyboard.press('+'); await p.keyboard.press('+'); await p.waitForTimeout(500); const k = (await state(p)).zoomed; await p.keyboard.press('Escape'); await p.waitForTimeout(500)
  check('keyboard: + zooms, Escape goes back', k && !(await state(p)).zoomed)
  await ctx.close()
}
{
  const [ctx, p] = await open({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, deviceScaleFactor: 2 })
  const c = await ctx.newCDPSession(p)
  const touch = (type, pts) => c.send('Input.dispatchTouchEvent', { type, touchPoints: pts.map(([x, y], id) => ({ x, y, id })) })
  const move = async (f, n = 10) => { for (let i = 1; i <= n; i++) { await touch('touchMove', f(i / n)); await p.waitForTimeout(25) } }
  await touch('touchStart', [[170, 300]]); await touch('touchStart', [[170, 300], [220, 300]]); await move((t) => [[170 - 90 * t, 300], [220 + 90 * t, 300]]); await touch('touchEnd', []); await p.waitForTimeout(1200)
  check('phone: pinching out zooms in, the page does not move', (await state(p)).zoomed && (await state(p)).y === 0); await p.screenshot({ path: `${out}/5-phone-pinched.png` })
  let swipes = 0, moved = false
  while ((await state(p)).zoomed && swipes < 8) { await touch('touchStart', [[195, 520]]); await move((t) => [[195, 520 - 220 * t]]); await touch('touchEnd', []); await p.waitForTimeout(250); if ((await state(p)).y !== 0) moved = true; swipes++ }
  check('phone: swiping up zooms out first, the page stays', !moved, `${swipes} swipes`)
  await p.waitForTimeout(900); await touch('touchStart', [[195, 560]]); await move((t) => [[195, 560 - 300 * t]]); await touch('touchEnd', []); await p.waitForTimeout(900)
  check('phone: the next swipe scrolls the page', (await state(p)).y > 80, `scroll ${(await state(p)).y}`)
  await ctx.close()
}
await b.close()
console.log(failed ? `${failed} FAILED` : 'all pass')
process.exit(failed ? 1 : 0)
