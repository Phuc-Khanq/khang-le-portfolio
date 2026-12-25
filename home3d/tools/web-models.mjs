// The copies of the model that visitors download, made from public/models/me.glb (which stays at home):
//   me-laptop.glb   the same triangles and pictures, only packed tight
//   me-phone.glb    also fewer triangles and smaller pictures, where a small screen cannot show them
// Packed means meshopt, which the page's loader unpacks by itself. Names, places and the camera clip stay the same.
//   node tools/web-models.mjs [-v] [--if-older]     (npm run build does it by itself when me.glb is newer)
import { createRequire } from 'node:module'
import { existsSync, statSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const src = join(root, 'public/models/me.glb'), outOf = (k) => join(root, `public/models/me-${k}.glb`)
const newest = Math.max(statSync(src).mtimeMs, statSync(fileURLToPath(import.meta.url)).mtimeMs)
if (process.argv.includes('--if-older') && ['laptop', 'phone'].every((k) => existsSync(outOf(k)) && statSync(outOf(k)).mtimeMs > newest)) process.exit(0)
const require = createRequire(new URL('../../new-site/package.json', import.meta.url)) // the tools live there
const { NodeIO } = require('@gltf-transform/core')
const { ALL_EXTENSIONS, EXTMeshoptCompression } = require('@gltf-transform/extensions')
const { weld, prune, dedup, quantize, reorder, compactPrimitive } = require('@gltf-transform/functions')
const { MeshoptSimplifier, MeshoptEncoder, MeshoptDecoder } = require('meshoptimizer')
const sharp = require('sharp')

// share of the triangles that stays, and how far a surface may move (model units; the whole face is about .5 wide)
const KEEP = {
  hair: [0.46, 0.0022], body: [0.5, 0.0005], cloth: [0.45, 0.001], 'cloth-low': [0.35, 0.0015], silver: [0.25, 0.0007], frame: [0.22, 0.0004],
  teeth: [0.4, 0.0004], 'grill-bright': [0.4, 0.00025], 'grill-brushed': [0.4, 0.0003], lace: [0.42, 0.0005], eyelet: [0.5, 0.0004],
  gum: [0.4, 0.0006], Accessory_Polished_Silver: [0.3, 0.0006], eye: [0.5, 0.0004], 'skin-patch': [0.6, 0.0004],
}
// widest side of each picture, webp quality
const PICTURE = { 'hair-base': [2048, 80], 'hair-normal': [1024, 78], 'body-basecolor': [2048, 86], 'body-normal': [1024, 82], 'body-orm': [512, 80], 'cloth-normal': [1024, 78], teeth: [1024, 84], lace: [256, 82], 'lace-normal': [256, 82], eye: [512, 88] }

await Promise.all([MeshoptSimplifier.ready, MeshoptEncoder.ready, MeshoptDecoder.ready])
MeshoptSimplifier.useExperimentalFeatures = true
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.encoder': MeshoptEncoder, 'meshopt.decoder': MeshoptDecoder })
const mb = (f) => (statSync(f).size / 1e6).toFixed(1) + ' MB'
for (const kind of ['laptop', 'phone']) {
const light = kind === 'phone', out = outOf(kind)
const doc = await io.read(src)
await doc.transform(weld())
let was = 0, now = 0
for (const mesh of doc.getRoot().listMeshes()) for (const prim of mesh.listPrimitives()) {
  const name = prim.getMaterial()?.getName().replace(/\.\d+$/, '') || ''
  const n = prim.getIndices().getCount()
  was += n / 3
  const plan = light && KEEP[name]
  if (plan) {
    const pos = new Float32Array(prim.getAttribute('POSITION').getArray()), count = pos.length / 3
    const nor = prim.getAttribute('NORMAL').getArray(), col = prim.getAttribute('COLOR_0')
    const extra = new Float32Array(count * 4), e = []
    for (let i = 0; i < count; i++) { extra.set(nor.subarray(i * 3, i * 3 + 3), i * 4); extra[i * 4 + 3] = col ? col.getElement(i, e)[0] : 1 }
    // the shading counts too, so soft shadows and rounded edges keep their place
    const [idx] = MeshoptSimplifier.simplifyWithAttributes(new Uint32Array(prim.getIndices().getArray()), pos, 3, extra, 4, name === 'hair' ? [0.05, 0.05, 0.05, 0.1] : [0.35, 0.35, 0.35, 0.5], null, Math.floor((n * plan[0]) / 3) * 3, plan[1], name === 'hair' ? ['ErrorAbsolute'] : ['LockBorder', 'ErrorAbsolute'])
    prim.setIndices(prim.getIndices().clone().setArray(idx))
    compactPrimitive(prim)
    if (process.argv.includes('-v')) console.log(' ', name, Math.round(n / 3), '->', idx.length / 3)
  }
  now += prim.getIndices().getCount() / 3
}
for (const t of doc.getRoot().listTextures()) {
  const plan = light && PICTURE[t.getName()]
  if (!plan) continue
  const im = sharp(Buffer.from(t.getImage())).resize(plan[0], plan[0], { fit: 'inside', withoutEnlargement: true })
  t.setImage(new Uint8Array(await im.webp({ quality: plan[1], effort: 6 }).toBuffer())).setMimeType('image/webp')
}
// places are rounded (phone: to 1/16384 of a unit, laptop: 1/65536; they stay plain numbers: the page reads them); the rest fits in small ones
const grid = light ? 16384 : 65536
for (const mesh of doc.getRoot().listMeshes()) for (const prim of mesh.listPrimitives()) {
  const a = prim.getAttribute('POSITION')
  if (!a.done) a.setArray(Float32Array.from(a.getArray(), (v) => Math.round(v * grid) / grid))
}
await doc.transform(
  prune({ keepLeaves: true, keepAttributes: true }), dedup(), // the leaves are the camera's marker points
  quantize({ pattern: /^(NORMAL|TEXCOORD_0|COLOR_0)$/, quantizeNormal: light ? 10 : 12, quantizeTexcoord: light ? 14 : 16, quantizeColor: light ? 8 : 12 }),
  reorder({ encoder: MeshoptEncoder, target: 'size' }),
)
doc.createExtension(EXTMeshoptCompression).setRequired(true).setEncoderOptions({ method: EXTMeshoptCompression.EncoderMethod.QUANTIZE })
await io.write(out, doc)
console.log(`${kind}: triangles ${Math.round(was)} -> ${Math.round(now)}; ${mb(src)} -> ${mb(out)}`)
}
