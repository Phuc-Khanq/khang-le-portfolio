// The page as a phone gets it (touch, small screen, 3 dots per point) on the real graphics card, page on port 4173:
// what it downloads, how it looks at the first screen and every stop, the drawn size, speed and errors.
//   node tools/phone.mjs <outdir> [--model me.glb]   --model: load another file from models/ instead, to compare
import { createRequire } from 'node:module'
import { mkdirSync, readFileSync } from 'node:fs'
const { chromium } = createRequire(import.meta.url)('playwright')
const args = process.argv.slice(2), out = args[0], swap = args.includes('--model') ? args[args.indexOf('--model') + 1] : ''
mkdirSync(out, { recursive: true })
const b = await chromium.launch({ channel: 'chrome', args: ['--use-angle=d3d11', '--ignore-gpu-blocklist', '--enable-gpu', '--enable-precise-memory-info'] })
const ctx = await b.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 3, isMobile: true, hasTouch: true, userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1' })
const p = await ctx.newPage()
let errors = 0, total = 0
const files = []
p.on('pageerror', (e) => { errors++; console.log('page error', e.message) })
p.on('console', (m) => { if (m.type() === 'error' && !/404/.test(m.text())) { errors++; console.log('console error', m.text().slice(0, 300)) } })
p.on('requestfinished', async (r) => { if (!r.url().startsWith('http')) return; const n = (await r.sizes().catch(() => ({ responseBodySize: 0 }))).responseBodySize; total += n; files.push([n, new URL(r.url()).pathname]) })
if (swap) await p.route('**/models/*.glb', (r) => r.fulfill({ body: readFileSync(`public/models/${swap}`), contentType: 'model/gltf-binary' }))
const t0 = Date.now()
await p.goto('http://localhost:4173/', { waitUntil: 'networkidle' }); await p.waitForSelector('.loading-screen', { state: 'detached', timeout: 60000 })
console.log(`ready in ${((Date.now() - t0) / 1000).toFixed(1)} s on this PC; downloads ${(total / 1e6).toFixed(1)} MB:`, files.sort((a, b) => b[0] - a[0]).slice(0, 9).map(([n, u]) => `${Math.round(n / 1024)} KB ${u.split('/').pop() || '/'}`).join(', '))
await p.waitForTimeout(1500)
const fps = () => p.evaluate(() => new Promise((ok) => { const t = []; let l = performance.now(); const f = (n) => { t.push(n - l); l = n; t.length < 90 ? requestAnimationFrame(f) : ok(Math.round(1000 / t.slice(5).sort((a, b) => a - b)[42])) }; requestAnimationFrame(f) }))
console.log('drawn', await p.evaluate(() => { const c = document.querySelector('.scene-bg canvas'); return `${c.width}x${c.height}` }), 'at', await fps(), 'fps; coarse pointer:', await p.evaluate(() => matchMedia('(pointer: coarse)').matches))
await p.screenshot({ path: `${out}/hero.png` })
const n = await p.evaluate(() => document.querySelectorAll('[data-point]').length)
for (let i = 0; i < n; i++) {
  await p.evaluate((i) => { const e = document.querySelectorAll('[data-point]')[i]; scrollTo(0, e.getBoundingClientRect().top + scrollY - innerHeight * 0.5) }, i)
  await p.waitForTimeout(i ? 2200 : 4000); await p.screenshot({ path: `${out}/stop-${i + 1}.png` })
}
console.log('stops', n, '| errors', errors)
await b.close()
