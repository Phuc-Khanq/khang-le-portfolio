// Draw every sticker in content.json with the site's own sticker code (in headless Chromium) and save
// each one as a transparent PNG plus its aspect ratio. The Blender build reads these to size the
// sticker planes; the site redraws them live from content.json, so text edits need no rebuild.
//   node blender/sticker-art.mjs            -> blender/stickers/<id>.png, blender/stickers/stickers.json
import { createRequire } from 'node:module';
import { readFileSync, writeFileSync, mkdirSync, existsSync } from 'node:fs';
import { dirname, join, extname } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const site = join(here, '../../new-site');
const out = join(here, 'stickers');
const require = createRequire(join(site, 'package.json'));
const esbuild = require('esbuild');
const { chromium } = require('playwright');

const entry = `
  import { loadContent } from './src/content.js';
  import { loadStickerImages, drawSticker } from './src/home/stickers.js';
  window.drawAll = async () => {
    await document.fonts.ready;
    for (const f of ['700 40px "Playfair Display"', '800 40px Archivo', '600 40px Archivo', '400 40px "Grape Nuts"']) await document.fonts.load(f);
    const content = await loadContent();
    const images = await loadStickerImages(content);
    return content.stickers.map((st) => {
      const { canvas, aspect } = drawSticker(st, content, images);
      return { id: st.id, aspect, png: canvas.toDataURL('image/png') };
    });
  };`;
const bundle = await esbuild.build({ stdin: { contents: entry, resolveDir: site, loader: 'js' }, bundle: true, format: 'esm', write: false, logLevel: 'error' });
const fontsLink = readFileSync(join(site, 'index.html'), 'utf8').match(/<link href="https:\/\/fonts\.googleapis\.com[^>]+>/)[0];
const html = `<!doctype html><html><head><meta charset="utf-8">${fontsLink}</head><body><script type="module" src="/_bundle.js"></script></body></html>`;

const TYPES = { '.json': 'application/json', '.jpg': 'image/jpeg', '.png': 'image/png', '.webp': 'image/webp' };
const browser = await chromium.launch();
const page = await browser.newPage();
await page.route('http://local/**', (route) => {
  const path = decodeURIComponent(new URL(route.request().url()).pathname);
  if (path === '/_page.html') return route.fulfill({ body: html, contentType: 'text/html' });
  if (path === '/_bundle.js') return route.fulfill({ body: bundle.outputFiles[0].text, contentType: 'text/javascript' });
  const file = join(site, path);
  if (!existsSync(file)) return route.fulfill({ status: 404, body: '' });
  return route.fulfill({ body: readFileSync(file), contentType: TYPES[extname(file)] || 'application/octet-stream' });
});
await page.goto('http://local/_page.html');
await page.waitForFunction(() => typeof window.drawAll === 'function');
const stickers = await page.evaluate(() => window.drawAll());
await browser.close();

mkdirSync(out, { recursive: true });
const meta = {};
for (const s of stickers) {
  writeFileSync(join(out, `${s.id}.png`), Buffer.from(s.png.split(',')[1], 'base64'));
  meta[s.id] = { aspect: Number(s.aspect.toFixed(4)) };
}
writeFileSync(join(out, 'stickers.json'), JSON.stringify(meta, null, 2));
console.log('drew', stickers.length, 'stickers:', Object.entries(meta).map(([k, v]) => `${k} ${v.aspect}`).join(', '));
