// Clicks through the merged site like a visitor, on a laptop and on a phone (real graphics card, installed Chrome):
//   node tools/serve.mjs 4173 --site     (keep it running)
//   node tools/walk.mjs <outdir>
import { createRequire } from 'node:module'
import { mkdirSync } from 'node:fs'
const { chromium } = createRequire(import.meta.url)('playwright')
const out = process.argv[2], BASE = process.argv[3] || 'http://localhost:4173/'
mkdirSync(out, { recursive: true })
const b = await chromium.launch({ channel: 'chrome', args: ['--use-angle=d3d11', '--ignore-gpu-blocklist', '--enable-gpu'] })
let failed = 0
const run = async (name, ctxOpt) => {
  const check = (what, ok, info = '') => { if (!ok) failed++; console.log((ok ? 'PASS  ' : 'FAIL  ') + name + ': ' + what + (info ? `  (${info})` : '')) }
  const c = await b.newContext(ctxOpt), p = await c.newPage(), errs = [], gone = []
  p.on('pageerror', (e) => errs.push(e.message.slice(0, 120)))
  p.on('response', (r) => { if (r.status() >= 400 && r.url().startsWith(BASE)) gone.push(r.url().slice(BASE.length)) })
  const at = () => p.evaluate(() => location.pathname.split('/').pop() + location.hash)
  const home = async () => { await p.waitForSelector('.stage-live.is-on', { timeout: 30000 }); await p.waitForTimeout(900) }
  const museum = async () => { await p.waitForFunction(() => document.documentElement.classList.contains('is-ready'), null, { timeout: 30000 }); await p.waitForTimeout(1300) }
  const shot = (k) => p.screenshot({ path: `${out}/${name}-${k}.png` })
  await p.goto(BASE, { waitUntil: 'load' }); await home(); check('the 3D home page opens', true); await shot('1-home')
  await p.click('.site-nav-links a >> nth=1'); await museum(); check('"Works" leads into the museum', (await at()).startsWith('works.html#/works'), await at()); await shot('2-museum')
  check('no grain over the museum', !(await p.$('.grain')))
  await p.click('.view-list'); await p.waitForTimeout(900); check('the list opens', (await at()).endsWith('#/works/list')); await shot('3-list')
  const n = await p.$$eval('.list-row', (l) => l.length); await p.click('.list-row >> nth=1'); await p.waitForTimeout(2600)
  check('a song in the list opens its CD', await p.evaluate(() => document.body.classList.contains('cd-open')), `${n} songs, now ${await at()}`); await shot('4-cd')
  await p.goBack(); await p.waitForTimeout(1200); check('Back closes the CD', await p.evaluate(() => !document.body.classList.contains('cd-open')))
  await p.click('.nav-links a >> nth=0'); await home(); check('"About" leads back to the 3D home page', !(await at()).includes('works'), await at() || '/')
  // down to the works on the home page and from a card straight to that song's CD
  await p.evaluate(() => scrollTo(0, document.body.scrollHeight)); await p.waitForTimeout(1500)
  const song = await p.evaluate(() => { const l = document.querySelectorAll('.wk-line-btn')[2]; l.click(); return l.querySelector('.wk-line-name').textContent })
  await p.waitForSelector('.wk-detail-links a'); await p.waitForTimeout(700); await shot('5-song-on-home')
  await p.click('.wk-detail-links a >> nth=0'); await museum(); await p.waitForTimeout(1800)
  check('a song on the home page opens its CD in the museum', await p.evaluate((t) => document.body.classList.contains('cd-open') && document.body.innerText.toLowerCase().includes(t.toLowerCase()), song), `${song}, ${await at()}`)
  await p.goto(BASE + 'works.html', { waitUntil: 'load' }); await museum(); check('works.html alone opens the museum', (await at()) === 'works.html#/works', await at())
  await p.click('.nav-mark'); await home(); check('his name in the museum leads home', !(await at()).includes('works'))
  // the two pages must look like one: the same name and menu in the same place
  const menu = (sel) => p.$$eval(sel, (l) => l.map((e) => { const r = e.getBoundingClientRect(), c = getComputedStyle(e); return [e.textContent.trim(), Math.round(r.left), Math.round(r.top), Math.round(r.width), c.fontFamily.split(',')[0].replace(/["']/g, ''), c.fontSize].join(' ') }).join(' | '))
  const m1 = await menu('.site-nav a'); await p.click('.site-nav-links a >> nth=1'); await museum(); await p.waitForTimeout(700); const m2 = await menu('.nav a')
  check('name and menu are the same on both pages', m1 === m2, m1 === m2 ? m1 : `home ${m1} / museum ${m2}`)
  check('no door is left standing', !(await p.$('.door')))
  await p.goBack(); await home(); check('the browser\'s Back shows the home page, no door left', !(await p.$('.door')) && !(await at()).includes('works'))
  check('nothing missing on the site', !gone.filter((g) => g !== 'favicon.ico').length, gone.join(', '))
  check('no page errors', !errs.length, errs.join(' / '))
  await c.close()
}
await Promise.all([run('less-motion', { viewport: { width: 1100, height: 700 }, reducedMotion: 'reduce' }), run('laptop', { viewport: { width: 1280, height: 720 } }), run('phone', { viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true })])
await b.close()
console.log(failed ? `${failed} FAILED` : 'all pass')
process.exit(failed ? 1 : 0)
