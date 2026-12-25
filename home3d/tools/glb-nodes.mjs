// List what the page cares about in a built me.glb: the eyes, every sticker (with its size, so a torn or
// clipped sticker shows up as a box smaller than it should be), the focus points and the camera.
//   node tools/glb-nodes.mjs public/models/me.glb
// Uses glTF Transform from new-site's node_modules (npm install in new-site first).
import { createRequire } from 'node:module';
const require = createRequire(new URL('../../new-site/package.json', import.meta.url));
const { NodeIO } = require('@gltf-transform/core');
const { ALL_EXTENSIONS } = require('@gltf-transform/extensions');

const file = process.argv[2] || 'public/models/me.glb';
const doc = await new NodeIO().registerExtensions(ALL_EXTENSIONS).read(file);
const f = (v) => v.toFixed(3);
for (const n of doc.getRoot().listNodes()) {
  const name = n.getName();
  if (!/eye|sticker|focus|^man$|socket|Camera/i.test(name)) continue;
  let box = '';
  const mesh = n.getMesh();
  if (mesh) {
    const mn = [Infinity, Infinity, Infinity], mx = [-Infinity, -Infinity, -Infinity], t = [0, 0, 0];
    for (const p of mesh.listPrimitives()) {
      const a = p.getAttribute('POSITION');
      for (let i = 0; i < a.getCount(); i++) {
        a.getElement(i, t);
        for (let k = 0; k < 3; k++) { mn[k] = Math.min(mn[k], t[k]); mx[k] = Math.max(mx[k], t[k]); }
      }
    }
    box = `  size ${mx.map((v, k) => f(v - mn[k])).join(' x ')}  from ${mn.map(f).join(',')}`;
  }
  const extras = n.getExtras() && Object.keys(n.getExtras()).length ? '  ' + JSON.stringify(n.getExtras()) : '';
  console.log(name.padEnd(34), 'at', n.getWorldTranslation().map(f).join(', ') + extras + box);
}
