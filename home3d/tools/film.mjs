// Films the doorway between the two pages of the merged site, both ways, as numbered pictures with their time:
//   node tools/film.mjs <outdir> [--phone]      (page on port 4173, serve.mjs --site)
import { createRequire } from 'node:module'
import { mkdirSync, rmSync, writeFileSync } from 'node:fs'
const { chromium } = createRequire(import.meta.url)('playwright')
const out = process.argv[2], phone = process.argv.includes('--phone')
const b = await chromium.launch({ channel: 'chrome', args: ['--use-angle=d3d11', '--ignore-gpu-blocklist', '--enable-gpu'] })
const c = await b.newContext(phone ? { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true } : { viewport: { width: 1280, height: 720 } }), p = await c.newPage(), s = await c.newCDPSession(p)
const errs = []; p.on('pageerror', (e) => errs.push(e.message))
let frames = null, t0 = 0
s.on('Page.screencastFrame', (f) => { if (frames) frames.push([f.metadata.timestamp, f.data]); s.send('Page.screencastFrameAck', { sessionId: f.sessionId }).catch(() => {}) })
const film = async (name, act, until) => {
  rmSync(`${out}/${name}`, { recursive: true, force: true }); mkdirSync(`${out}/${name}`, { recursive: true })
  frames = []; await s.send('Page.startScreencast', { format: 'jpeg', quality: 70, everyNthFrame: 1, maxWidth: 960, maxHeight: 960 }); await p.waitForTimeout(150)
  t0 = Date.now() / 1000; await act(); await until(); await p.waitForTimeout(2600); await s.send('Page.stopScreencast')
  const got = frames.filter(([t]) => t >= t0 - 0.05); frames = null
  got.forEach(([t, d]) => writeFileSync(`${out}/${name}/${String(Math.max(0, Math.round((t - t0) * 1000))).padStart(5, '0')}.jpg`, Buffer.from(d, 'base64')))
  console.log(name, got.length, 'pictures over', (got.at(-1)[0] - t0).toFixed(1), 's')
}
await p.goto('http://localhost:4173/', { waitUntil: 'load' }); await p.waitForSelector('.stage-live.is-on'); await p.waitForTimeout(4500)
console.log('museum fetched ahead:', await p.evaluate(() => performance.getEntriesByType('resource').some((r) => /works\.js/.test(r.name))))
await film('in', () => p.click('.site-nav-links a >> nth=1'), () => p.waitForFunction(() => document.documentElement.classList.contains('is-ready')))
await film('out', () => p.click('.nav-links a >> nth=0'), () => p.waitForSelector('.stage-live.is-on', { timeout: 30000 }))
console.log('errors', errs.length, errs.join(' / ')); await b.close()
