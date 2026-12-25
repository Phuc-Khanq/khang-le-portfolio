// Stills of the museum (merged site on 4173): the walk, further on, an open CD, the list; laptop and phone.
//   node tools/museum.mjs <outdir>
import { createRequire } from 'node:module'
import { mkdirSync } from 'node:fs'
const { chromium } = createRequire(import.meta.url)('playwright')
const out = process.argv[2], URL = 'http://localhost:4173/works.html?stats'
mkdirSync(out, { recursive: true })
const b = await chromium.launch({ channel: 'chrome', args: ['--use-angle=d3d11', '--ignore-gpu-blocklist', '--enable-gpu'] })
const sizes = { laptop: { viewport: { width: 1280, height: 720 }, deviceScaleFactor: 1.5 }, phone: { viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true } }
await Promise.all(Object.entries(sizes).map(async ([n, size]) => {
  const p = await (await b.newContext(size)).newPage(), shot = (s) => p.screenshot({ path: `${out}/${n}-${s}.png` })
  p.on('pageerror', (e) => console.log(n, 'page error', e.message))
  const open = async (hash) => { await p.goto('about:blank'); await p.goto(URL + hash, { waitUntil: 'load' }); await p.waitForFunction(() => document.documentElement.classList.contains('is-ready'), null, { timeout: 40000 }); await p.waitForTimeout(1500) }
  await open('#/works'); await shot('walk'); console.log(n, 'draw calls', await p.evaluate(() => window.__stats().calls))
  for (let i = 0; i < 3; i++) { await p.keyboard.press('ArrowRight'); await p.waitForTimeout(250) }
  await p.waitForTimeout(1500); await shot('walk-2')
  await open('#/works/gia-di'); await p.waitForTimeout(2500); await shot('cd')
  await open('#/works/list'); await shot('list')
}))
await b.close()
