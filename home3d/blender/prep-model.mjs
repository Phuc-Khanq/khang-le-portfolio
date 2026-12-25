// Shrink a generated character GLB to web size before the Blender build: weld, then simplify each
// mesh to its own budget with meshoptimizer (UV seams kept), textures untouched (Blender resizes them).
//   node blender/prep-model.mjs <in.glb> <out.glb> [mainTriangles=60000]
import { createRequire } from 'node:module';
const require = createRequire(new URL('../../new-site/package.json', import.meta.url));
const { NodeIO } = require('@gltf-transform/core');
const { weld, simplifyPrimitive, prune, dedup } = require('@gltf-transform/functions');
const { MeshoptSimplifier } = require('meshoptimizer');

const [, , src, dst, mainArg] = process.argv;
const MAIN = Number(mainArg || 60000);
const BUDGET = { Glasses_Cross_Left: 1500, Glasses_Cross_Right: 1500, Grill_Right_Upper_Tooth: 4000 };
await MeshoptSimplifier.ready;
const io = new NodeIO();
const doc = await io.read(src);
await doc.transform(weld());
const tris = (prim) => (prim.getIndices() ? prim.getIndices().getCount() : prim.getAttribute('POSITION').getCount()) / 3;
for (const mesh of doc.getRoot().listMeshes()) {
  const name = mesh.getName() || 'main';
  const total = mesh.listPrimitives().reduce((s, p) => s + tris(p), 0);
  const target = name === 'main' ? MAIN : BUDGET[name];
  if (!target || total <= target) { console.log(name, total, 'kept'); continue; }
  for (const prim of mesh.listPrimitives()) {
    const ratio = target / total;
    simplifyPrimitive(prim, { simplifier: MeshoptSimplifier, ratio, error: name === 'main' ? 0.0008 : 0.002 });
  }
  console.log(name, total, '->', mesh.listPrimitives().reduce((s, p) => s + tris(p), 0));
}
await doc.transform(prune(), dedup());
await io.write(dst, doc);
console.log('wrote', dst);
