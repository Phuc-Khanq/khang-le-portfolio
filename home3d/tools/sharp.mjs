// How many dots the 3D is really drawn with, and how fast, at rest, dragging, close up and at a stop
// (page on port 4173):   node tools/sharp.mjs [w h dpr] [--cpu]   --cpu: the slow software renderer, to see it step down
import { createRequire } from 'node:module'
const { chromium } = createRequire(import.meta.url)('playwright')
const cpu = process.argv.includes('--cpu'), [w = 1920, h = 1080, dpr = 1] = process.argv.slice(2).filter((a) => !a.startsWith('--')).map(Number)
const b = await chromium.launch(cpu ? { args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] } : { channel: 'chrome', args: ['--use-angle=d3d11', '--ignore-gpu-blocklist', '--enable-gpu'] })
const p = await b.newPage({ viewport: { width: w, height: h }, deviceScaleFactor: dpr })
let errors = 0
p.on('pageerror', (e) => { errors++; console.log('page error', e.message) })
p.on('console', (m) => { if (m.type() === 'error' && !/404/.test(m.text())) { errors++; console.log('console error', m.text().slice(0, 200)) } })
await p.goto('http://localhost:4173/', { waitUntil: 'load' }); await p.waitForSelector('.loading-screen', { state: 'detached', timeout: 60000 })
const canvas = () => p.evaluate(() => { const c = document.querySelector('.scene-bg canvas'); return `${c.width}x${c.height}` })
const fps = async (name, act) => {
  await p.evaluate(() => { window.__t = []; let l = performance.now(); const f = (n) => { window.__t.push(n - l); l = n; window.__r = requestAnimationFrame(f) }; window.__r = requestAnimationFrame(f) })
  await act()
  const t = await p.evaluate(() => { cancelAnimationFrame(window.__r); return window.__t.slice(3).sort((a, b) => a - b) })
  console.log(`${name}: ${Math.round(1000 / t[t.length >> 1])} fps, slowest 5% ${t[Math.floor(t.length * 0.95)]?.toFixed(1)} ms, drawn ${await canvas()}`)
}
if (cpu) {
  for (const s of [2, 8, 10, 12]) { await p.waitForTimeout(s * 1000); console.log(`after ${s} s more: drawn ${await canvas()}`) }
} else {
  await p.waitForTimeout(2500)
  await fps('at rest', () => p.waitForTimeout(3000))
  await fps('dragging', async () => { await p.mouse.move(w / 2, h * 0.4); await p.mouse.down(); for (let i = 0; i < 90; i++) { await p.mouse.move(w / 2 + Math.sin(i / 9) * w * 0.25, h * 0.4); await p.waitForTimeout(25) } await p.mouse.up() })
  await p.waitForTimeout(800); await p.mouse.move(w / 2, h * 0.4); for (let i = 0; i < 9; i++) { await p.mouse.wheel(0, -120); await p.waitForTimeout(40) }
  await fps('close up', () => p.waitForTimeout(3000))
  await p.keyboard.press('Escape'); await p.waitForTimeout(700)
  await p.setViewportSize({ width: w - 200, height: h - 120 }); await p.waitForTimeout(900)
  await fps('window resized', () => p.waitForTimeout(1500))
  await fps('scrolling the stops', async () => { for (let i = 0; i < 70; i++) { await p.mouse.wheel(0, 90); await p.waitForTimeout(40) } })
}
console.log('errors', errors)
await b.close()
