// The still pictures of him that stand in when a visitor's device cannot show the 3D or it is late:
// public/models/still-laptop.webp and still-phone.webp. Run it after a change to his looks, with the page on
// port 4173, then build again:   node tools/still.mjs
import { createRequire } from 'node:module'
import { statSync } from 'node:fs'
const { chromium } = createRequire(import.meta.url)('playwright')
const sharp = createRequire(new URL('../../new-site/package.json', import.meta.url))('sharp')
const b = await chromium.launch({ channel: 'chrome', args: ['--use-angle=d3d11', '--ignore-gpu-blocklist', '--enable-gpu'] })
for (const [name, ctx] of [['laptop', { viewport: { width: 1920, height: 1080 } }], ['phone', { viewport: { width: 412, height: 892 }, deviceScaleFactor: 2.25, isMobile: true, hasTouch: true }]]) {
  const c = await b.newContext(ctx), p = await c.newPage()
  await p.goto('http://localhost:4173/', { waitUntil: 'networkidle' }); await p.waitForSelector('.loading-screen', { state: 'detached', timeout: 60000 })
  await p.addStyleTag({ content: 'body > *:not(#root), #root > *:not(.scene-bg) { visibility: hidden !important }' })
  await p.mouse.move(ctx.viewport.width / 2, ctx.viewport.height * 0.42); await p.waitForTimeout(3500)
  const out = `public/models/still-${name}.webp`
  await sharp(await p.screenshot()).webp({ quality: 82, effort: 6 }).toFile(out)
  console.log(out, Math.round(statSync(out).size / 1024), 'KB')
  await c.close()
}
await b.close()
