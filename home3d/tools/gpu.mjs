// The home page on the real graphics card (installed Chrome, hidden, temporary profile): frame rate, memory, and a long drag/scroll session.
//   node tools/gpu.mjs [rounds=8]        (home page served on port 4173)
import { createRequire } from 'node:module'
import { execSync } from 'node:child_process'
const { chromium } = createRequire(import.meta.url)('playwright')
const rounds = Number(process.argv[2] || 8)
const b = await chromium.launch({ channel: 'chrome', args: ['--use-angle=d3d11', '--ignore-gpu-blocklist', '--enable-gpu'] })
const cdp = await b.newBrowserCDPSession()
const page = await b.newPage({ viewport: { width: 1440, height: 900 } })
let died = false
const errs = []
page.on('crash', () => { died = true }); page.on('pageerror', (e) => errs.push(e.message))
await page.goto('http://localhost:4173/', { waitUntil: 'networkidle' })
await page.waitForSelector('.loading-screen', { state: 'detached', timeout: 60000 }); await page.waitForTimeout(1500)
console.log('renderer:', await page.evaluate(() => { const g = document.createElement('canvas').getContext('webgl2'); const e = g.getExtension('WEBGL_debug_renderer_info'); return e ? g.getParameter(e.UNMASKED_RENDERER_WEBGL) : '?' }))
const mem = async () => { const ids = (await cdp.send('SystemInfo.getProcessInfo')).processInfo.map((p) => p.id).join(','); return execSync(`powershell -NoProfile -Command "(Get-Process -Id ${ids} -ErrorAction SilentlyContinue | Measure-Object PrivateMemorySize64 -Sum).Sum/1MB"`).toString().trim().split('.')[0] }
const fps = (ms) => page.evaluate((ms) => new Promise((r) => { const t = []; let p = performance.now(); const s = p; const f = (n) => { t.push(n - p); p = n; if (n - s < ms) requestAnimationFrame(f); else { t.sort((a, b) => a - b); r(`${Math.round((1000 * t.length) / (n - s))} fps, slowest 5% ${t[Math.floor(t.length * 0.95)].toFixed(1)} ms`) } }; requestAnimationFrame(f) }), ms)
console.log('resting:', await fps(2500), '| memory', await mem(), 'MB')
const log = []
for (let i = 0; i < rounds && !died; i++) {
  await page.mouse.move(720, 380); await page.mouse.down()
  const run = i === 0 ? fps(1500) : null
  for (let k = 0; k < 24; k++) { await page.mouse.move(720 - k * 22, 380 + k * 5); await page.waitForTimeout(30) }
  if (run) console.log('dragging:', await run)
  await page.mouse.up(); await page.waitForTimeout(500)
  await page.evaluate(() => window.scrollTo(0, innerHeight * 1.2)); await page.waitForTimeout(700)
  await page.evaluate(() => window.scrollTo(0, 0)); await page.waitForTimeout(700)
  await page.screenshot()
  if (!died) log.push(await mem())
}
console.log(died ? 'CRASHED' : 'no crash', '| rounds', log.length, '| memory MB', log.join(' '), '| page errors', errs.length)
await b.close().catch(() => {})
