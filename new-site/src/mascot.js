// The mascot figure (media/mascot/mascot.glb, made by tools/make-mascot.mjs): the statue in the
// middle of the museum, and the portrait on the home page. Each part is its own mesh; the colours
// come from content.json (mascot.colors), so they change without a rebuild.
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

// black and white, plus red and blue (Khang, Dec 6)
export const DEFAULT_COLORS = {
  skin: '#f1e9df', hair: '#151414', hoodie: '#1c1c1e', bow: '#c41e2a', shorts: '#efede8', prosthetic: '#2448d8',
  socks: '#f3f1ec', shoes: '#c41e2a', metal: '#d8dce2', pendant: '#c41e2a', star: '#fbfbfa', eye: '#ffffff',
  lens: '#1f3cc9', pupil: '#0b0b0c', mouth: '#2a1714',
};
// which colour each mesh of the model takes
const PART = { skin: 'skin', leg: 'skin', hair: 'hair', hoodie: 'hoodie', bow: 'bow', shorts: 'shorts', prosthetic: 'prosthetic',
  socks: 'socks', shoes: 'shoes', chain: 'metal', earrings: 'metal', pendant: 'pendant', star: 'star', eye_open: 'eye',
  eye_lens: 'lens', pupil: 'pupil', mouth: 'mouth' };

function fabric(c) {
  // the sheen is a lighter tint of the cloth's own colour, so black cloth stays black
  const sc = c.clone().lerp(new THREE.Color('#ffffff'), c.getHSL({}).l < 0.3 ? 0.18 : 0.6);
  return new THREE.MeshPhysicalMaterial({ color: c, vertexColors: true, roughness: 0.92, sheen: 1, sheenColor: sc, sheenRoughness: 0.55 });
}
function materialFor(name, colors) {
  const key = PART[name] || 'skin';
  const c = new THREE.Color(colors[key] || DEFAULT_COLORS[key] || '#ffffff');
  const base = { color: c, vertexColors: true };
  switch (key) {
    case 'skin': return new THREE.MeshPhysicalMaterial({ ...base, roughness: 0.52, sheen: 0.35, sheenColor: new THREE.Color('#ffd9c9'), sheenRoughness: 0.6 });
    case 'hair': return new THREE.MeshPhysicalMaterial({ ...base, roughness: 0.42, clearcoat: 0.25, clearcoatRoughness: 0.5, sheen: 0.4, sheenColor: new THREE.Color('#6b6b78'), sheenRoughness: 0.35 });
    case 'hoodie': case 'shorts': case 'socks': return fabric(c);
    case 'bow': return new THREE.MeshPhysicalMaterial({ ...base, roughness: 0.6, sheen: 0.8, sheenColor: c.clone().lerp(new THREE.Color('#ffffff'), 0.4), sheenRoughness: 0.5 });
    case 'shoes': return new THREE.MeshPhysicalMaterial({ ...base, roughness: 0.42, clearcoat: 0.5, clearcoatRoughness: 0.3 });
    case 'prosthetic': return new THREE.MeshPhysicalMaterial({ ...base, metalness: 0.75, roughness: 0.28, clearcoat: 0.6 });
    case 'metal': return new THREE.MeshPhysicalMaterial({ ...base, metalness: 1, roughness: 0.22 });
    case 'pendant': return new THREE.MeshPhysicalMaterial({ ...base, roughness: 0.25, clearcoat: 1, clearcoatRoughness: 0.08 });
    case 'eye': case 'lens': case 'pupil': return new THREE.MeshPhysicalMaterial({ ...base, roughness: 0.1, clearcoat: 1, clearcoatRoughness: 0.04 });
    case 'star': return new THREE.MeshPhysicalMaterial({ ...base, roughness: 0.35, clearcoat: 0.6 });
    default: return new THREE.MeshPhysicalMaterial({ ...base, roughness: 0.6 });
  }
}

// Fine surface detail without textures or UVs: a height pattern computed in the shader from the
// object-space position (knit for cloth, pores for skin, strands for hair) bends the normal, so the
// figure reads like an animated character with a real surface up close.
const DETAIL_GLSL = `
varying vec3 vObjPos;
float dHash(vec3 p) { p = fract(p * 0.3183099 + 0.1); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
float dNoise(vec3 x) {
  vec3 i = floor(x), f = fract(x); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(mix(dHash(i), dHash(i + vec3(1,0,0)), f.x), mix(dHash(i + vec3(0,1,0)), dHash(i + vec3(1,1,0)), f.x), f.y),
             mix(mix(dHash(i + vec3(0,0,1)), dHash(i + vec3(1,0,1)), f.x), mix(dHash(i + vec3(0,1,1)), dHash(i + vec3(1,1,1)), f.x), f.y), f.z);
}
float detailHeight(vec3 p) {
  #if DETAIL_KIND == 1
    // knit: rows of soft stitches with a little fleece fuzz
    float rows = sin(p.y * 820.0 + sin(p.x * 820.0) * 1.2) * 0.5 + 0.5;
    float cols = sin((p.x + p.z) * 410.0) * 0.5 + 0.5;
    return rows * 0.6 + cols * 0.25 + dNoise(p * 900.0) * 0.35;
  #elif DETAIL_KIND == 2
    // skin: very fine pores and a soft unevenness
    return dNoise(p * 1400.0) * 0.6 + dNoise(p * 380.0) * 0.4;
  #else
    // hair: strands running from the crown
    float a = atan(p.z, p.x);
    return sin(a * 190.0 + dNoise(p * 60.0) * 7.0 + p.y * 40.0) * 0.5 + 0.5;
  #endif
}
vec3 detailPerturb(vec3 surfPos, vec3 surfNorm, vec2 dHdxy, float faceDir) {
  vec3 sx = normalize(dFdx(surfPos)), sy = normalize(dFdy(surfPos));
  vec3 r1 = cross(sy, surfNorm), r2 = cross(surfNorm, sx);
  float det = dot(sx, r1) * faceDir;
  vec3 grad = sign(det) * (dHdxy.x * r1 + dHdxy.y * r2);
  return normalize(abs(det) * surfNorm - grad);
}`;
const KINDS = { knit: 1, skin: 2, hair: 3 };
export function addDetail(material, kind, strength = 1) {
  const prev = material.onBeforeCompile, prevKey = material.customProgramCacheKey ? material.customProgramCacheKey() : '';
  material.defines = { ...(material.defines || {}), DETAIL_KIND: KINDS[kind] || 1 };
  material.onBeforeCompile = (shader, renderer) => {
    if (prev) prev(shader, renderer);
    shader.uniforms.detailStrength = { value: strength };
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vObjPos;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvObjPos = position;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform float detailStrength;' + DETAIL_GLSL)
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
        {
          float h = detailHeight(vObjPos);
          vec2 dh = vec2(dFdx(h), dFdy(h)) * detailStrength * 0.5;
          normal = detailPerturb(-vViewPosition, normal, dh, faceDirection);
        }`);
  };
  material.customProgramCacheKey = () => prevKey + '|detail-' + kind;
  material.needsUpdate = true;
  return material;
}

// plain float copies of a (possibly quantised) attribute
function toFloat(attr, size) {
  const out = new Float32Array(attr.count * size);
  for (let i = 0; i < attr.count; i++) for (let k = 0; k < size; k++) out[i * size + k] = attr.getComponent(i, k);
  return new THREE.BufferAttribute(out, size);
}
// a distant figure in three draw calls: the colours are baked into the vertices, parts grouped by finish
function mergedFigure(src, pal) {
  const groups = { matte: [], metal: [], gloss: [] };
  src.updateMatrixWorld(true);
  src.traverse((o) => {
    if (!o.isMesh) return;
    const key = PART[o.name] || 'skin';
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', toFloat(o.geometry.attributes.position, 3));
    g.setAttribute('normal', toFloat(o.geometry.attributes.normal, 3));
    const ao = o.geometry.attributes.color, c = new THREE.Color(pal[key] || '#ffffff');
    const col = new Float32Array(g.attributes.position.count * 3);
    for (let i = 0; i < ao.count; i++) { const a = ao.getX(i); col[i * 3] = c.r * a; col[i * 3 + 1] = c.g * ao.getY(i); col[i * 3 + 2] = c.b * ao.getZ(i); }
    g.setAttribute('color', new THREE.BufferAttribute(col, 3));
    g.setIndex(Array.from(o.geometry.index.array));
    g.applyMatrix4(o.matrixWorld);
    (key === 'metal' || key === 'prosthetic' ? groups.metal : key === 'eye' || key === 'lens' || key === 'pupil' || key === 'pendant' ? groups.gloss : groups.matte).push(g);
  });
  const fig = new THREE.Group();
  const mats = {
    matte: new THREE.MeshPhysicalMaterial({ vertexColors: true, roughness: 0.74, sheen: 0.12, sheenColor: new THREE.Color('#9a9a9a'), sheenRoughness: 0.6 }),   // a light sheen only: more would grey the black cloth
    metal: new THREE.MeshPhysicalMaterial({ vertexColors: true, metalness: 0.85, roughness: 0.25 }),
    gloss: new THREE.MeshPhysicalMaterial({ vertexColors: true, roughness: 0.1, clearcoat: 1, clearcoatRoughness: 0.04 }),
  };
  for (const [k, list] of Object.entries(groups)) if (list.length) fig.add(new THREE.Mesh(mergeGeometries(list), mats[k]));
  return fig;
}

let cache = null;
// merged: true for a figure seen from across a room (3 draw calls instead of 17)
export function loadMascot(colors = {}, { merged = false } = {}) {
  const pal = { ...DEFAULT_COLORS, ...colors };
  cache = cache || new GLTFLoader().setMeshoptDecoder(MeshoptDecoder).loadAsync('media/mascot/mascot.glb');
  return cache.then((gltf) => {
    let fig;
    if (merged) fig = mergedFigure(gltf.scene, pal);
    else {
      fig = gltf.scene.clone(true);
      fig.traverse((o) => { if (o.isMesh) { o.material = materialFor(o.name, pal); o.castShadow = false; o.receiveShadow = false; } });
    }
    fig.userData.height = 2.05;    // soles at 0, hair tips at about 2.05 model units
    return fig;
  });
}
