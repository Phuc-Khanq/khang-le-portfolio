// Turns him on the first screen in even steps and saves each view (real graphics card, installed Chrome):
//   node tools/turn.mjs <outdir> [--w 1280 --h 720] [--at 0,45,90,...]      (home page served on port 4173)
import { createRequire } from 'node:module'
import { mkdirSync } from 'node:fs'
const { chromium } = createRequire(import.meta.url)('playwright')
const args = process.argv.slice(2)
const opt = (k, d) => { const i = args.indexOf('--' + k); return i >= 0 ? args[i + 1] : d }
const W = Number(opt('w', 1280)), H = Number(opt('h', 720)), out = args[0]
mkdirSync(out, { recursive: true })
const b = await chromium.launch({ channel: 'chrome', args: ['--use-angle=d3d11', '--ignore-gpu-blocklist', '--enable-gpu'] })
const p = await b.newPage({ viewport: { width: W, height: H } })
await p.goto('http://localhost:4173/', { waitUntil: 'networkidle' })
await p.waitForSelector('.loading-screen', { state: 'detached', timeout: 60000 })
await p.addStyleTag({ content: '.content,.hero-chrome,.site-nav{opacity:0!important}' })
await p.waitForTimeout(1200)
let now = 0
for (const deg of opt('at', '0,45,90,135,180,225,270,315').split(',').map(Number)) {
  // one pixel is 0.36 degrees; dragging left walks the camera to the right
  const px = (deg - now) / 0.36, steps = Math.max(1, Math.ceil(Math.abs(px) / 500))
  for (let i = 0; i < steps; i++) {
    await p.mouse.move(W / 2 + (px > 0 ? 250 : -250), H * 0.45); await p.mouse.down()
    await p.mouse.move(W / 2 + (px > 0 ? 250 : -250) - px / steps, H * 0.45, { steps: 8 }); await p.waitForTimeout(160); await p.mouse.up()
  }
  now = deg
  await p.mouse.move(W / 2, H * 0.4); await p.waitForTimeout(900)
  await p.screenshot({ path: `${out}/${String(deg).padStart(3, '0')}.png` })
}
await b.close(); console.log('turned')
