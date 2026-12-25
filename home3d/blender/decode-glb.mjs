// Write a plain copy of a GLB: meshopt and quantization removed, so Blender's importer can read it.
//   node blender/decode-glb.mjs <in.glb> <out.glb>
import { createRequire } from 'node:module';
const require = createRequire(new URL('../../new-site/package.json', import.meta.url));
const { NodeIO } = require('@gltf-transform/core');
const { ALL_EXTENSIONS } = require('@gltf-transform/extensions');
const { dequantize } = require('@gltf-transform/functions');
const { MeshoptDecoder } = require('meshoptimizer');

const [, , src, dst] = process.argv;
await MeshoptDecoder.ready;
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.decoder': MeshoptDecoder });
const doc = await io.read(src);
for (const ext of doc.getRoot().listExtensionsUsed()) {
  if (['EXT_meshopt_compression', 'KHR_mesh_quantization'].includes(ext.extensionName)) ext.dispose();
}
await doc.transform(dequantize());
await io.write(dst, doc);
console.log('wrote', dst);
