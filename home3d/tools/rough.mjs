// Breaks the page on purpose and looks whether a visitor still gets something: no 3D support, the model never
// arrives, it fails once, it is very late, the graphics card drops out, the texts or the fonts do not come, less
// motion is asked for. 'stage' is what stands behind the text; 'words' and 'links' what is left to read and press.
//   node tools/rough.mjs <outdir> [url]     (default: the home page on port 4173)
import { createRequire } from 'node:module'
import { mkdirSync } from 'node:fs'
const { chromium } = createRequire(import.meta.url)('playwright')
const [, , out, url = 'http://localhost:4173/'] = process.argv
mkdirSync(out, { recursive: true })
const gpu = ['--use-angle=d3d11', '--ignore-gpu-blocklist', '--enable-gpu']
const b = await chromium.launch({ channel: 'chrome', args: gpu })
const run = async (name, { ctx = {}, before, after, wait = 7000 }) => {
  const c = await b.newContext({ viewport: { width: 1280, height: 720 }, ...ctx }), p = await c.newPage(), errs = []
  p.on('pageerror', (e) => errs.push(e.message.slice(0, 110)))
  if (before) await before(p)
  await p.goto(url, { waitUntil: 'load' }).catch((e) => errs.push('goto ' + e.message.slice(0, 80)))
  await p.waitForTimeout(wait)
  if (after) await after(p)
  const s = await p.evaluate(() => {
    const cover = document.querySelector('.loading-screen'), cs = cover && getComputedStyle(cover)
    const c = document.querySelector('canvas')
    return { stage: document.querySelector('.stage-live.is-on') ? 'live 3D' : document.querySelector('.stage-still') ? 'still picture' : c ? 'canvas' : 'NOTHING', stuck: !!cover && cs.opacity !== '0' && cs.visibility !== 'hidden', words: document.body.innerText.split(/\s+/).length, links: document.querySelectorAll('a[href^="http"]').length }
  }).catch((e) => ({ dead: e.message.slice(0, 80) }))
  await p.screenshot({ path: `${out}/${name}.png`, timeout: 8000 }).catch(() => errs.push('no screenshot'))
  console.log(name.padEnd(16), JSON.stringify(s), errs.length ? '| errors: ' + [...new Set(errs)].slice(0, 2).join(' / ') : '| no errors')
  await c.close()
}
const no3d = (p) => p.addInitScript(() => { const g = HTMLCanvasElement.prototype.getContext; HTMLCanvasElement.prototype.getContext = function (k, ...a) { return /webgl/i.test(k) ? null : g.call(this, k, ...a) } })
let hits = 0
await Promise.all([
  run('normal', {}),
  run('no-3d', { before: no3d }),
  run('model-late', { before: (p) => p.route('**/*.glb', async (r) => { await new Promise((ok) => setTimeout(ok, 25000)); await r.continue().catch(() => {}) }), wait: 13000 }),
  run('model-missing', { before: (p) => p.route('**/*.glb', (r) => r.abort()), wait: 14000 }),
])
await Promise.all([
  run('model-once', { before: (p) => p.route('**/*.glb', (r) => (hits++ === 0 ? r.abort() : r.continue())), wait: 14000 }),
  run('card-drops', { wait: 5000, after: async (p) => { await p.evaluate(() => { const c = document.querySelector('canvas'); const g = c && (c.getContext('webgl2') || c.getContext('webgl')); const x = g && g.getExtension('WEBGL_lose_context'); if (x) { x.loseContext(); setTimeout(() => x.restoreContext(), 1200) } }); await p.waitForTimeout(6000) } }),
  run('texts-missing', { before: (p) => p.route('**/content.json', (r) => r.abort()), wait: 9000 }),
  run('fonts-blocked', { before: (p) => p.route(/fonts\.(googleapis|gstatic)\.com/, (r) => r.abort()) }),
  run('less-motion', { ctx: { reducedMotion: 'reduce' } }),
])
// and further down the page without any 3D: the résumé must read
await run('no-3d-below', { before: no3d, wait: 3000, after: async (p) => { await p.evaluate(() => { const e = document.querySelectorAll('[data-point]')[1]; if (e) scrollTo(0, e.getBoundingClientRect().top + scrollY - innerHeight * 0.3) }); await p.waitForTimeout(1500) } })
await run('late-then-here', { before: (p) => p.route('**/*.glb', async (r) => { await new Promise((ok) => setTimeout(ok, 11000)); await r.continue().catch(() => {}) }), wait: 16000 })
await b.close()
