// Stills of a model from several angles, through tools/viewer.html. No server needed: files are read from disk.
//   node tools/view.mjs <model path under home3d> <outdir> [w h] [views: a .json file or a JSON string] [extra]
//   node tools/view.mjs public/models/me.glb ../cook/stills/r27/model 900 900 tools/views-audit.json
//   node tools/view.mjs public/models/me.glb ../cook/stills/r27/clay 900 900 tools/views-audit.json clay=1
// A view is a query string: yaw, pitch (degrees), dist, tx/ty/tz (look-at point), fov, ortho=1&h=,
// gx/gy (turn the eyes, degrees). `extra` is for the whole run: clay=1 (shape only; clay=2 keeps the
// normal map), albedo=1 (texture colour only), grid=1.
import { createRequire } from 'node:module';
import { mkdirSync, readFileSync, existsSync } from 'node:fs';
import { dirname, join, extname } from 'node:path';
import { fileURLToPath } from 'node:url';
const { chromium } = createRequire(import.meta.url)('playwright');
const root = dirname(dirname(fileURLToPath(import.meta.url)));
const [, , model, out, w = 900, h = 900, viewsJson, extra = ''] = process.argv;
const views = !viewsJson ? { front: 'yaw=0&ty=0.25&dist=2.6', q34: 'yaw=35&ty=0.25&dist=2.6', side: 'yaw=90&ty=0.25&dist=2.6', back: 'yaw=180&ty=0.25&dist=2.6' }
  : JSON.parse(existsSync(viewsJson) ? readFileSync(viewsJson, 'utf8') : viewsJson);
if (!existsSync(join(root, model))) { console.error('no such model:', join(root, model)); process.exit(1); }
mkdirSync(out, { recursive: true });
const types = { '.html': 'text/html', '.js': 'text/javascript', '.glb': 'model/gltf-binary', '.png': 'image/png' };
const b = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const list = Object.entries(views), pages = Math.min(3, list.length);
let bad = 0;
await Promise.all(Array.from({ length: pages }, async (_, k) => {
  const p = await b.newPage({ viewport: { width: +w, height: +h } });
  p.on('console', (m) => { if (m.type() === 'error') { console.log('console:', m.text()); process.exit(1); } });
  await p.route('http://viewer.local/**', (r) => {
    const f = join(root, decodeURIComponent(new URL(r.request().url()).pathname));
    return existsSync(f) ? r.fulfill({ body: readFileSync(f), contentType: types[extname(f)] || 'application/octet-stream' }) : r.fulfill({ status: 404 });
  });
  await p.goto(`http://viewer.local/tools/viewer.html?model=/${encodeURIComponent(model).replaceAll('%2F', '/')}&${extra}`);
  await p.waitForFunction(() => window.__done, null, { timeout: 45000 });
  for (const [name, qs] of list.filter((_, i) => i % pages === k)) {
    await p.evaluate((qs) => window.__view(qs), qs);
    await p.screenshot({ path: `${out}/${name}.png` });
  }
}));
await b.close();
console.log(`shots: ${list.length} in ${out}${bad ? ` | ERRORS: ${bad}` : ''}`);
process.exit(bad ? 1 : 0);
