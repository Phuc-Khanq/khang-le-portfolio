// The head (FACE-01, FACE-02, FACE-06): load, normalise, dress in clay, follow the pointer.
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { loadMascot, DEFAULT_COLORS, addDetail } from '../mascot.js';

export const STANDIN = 'media/head/standin.glb';
export const HEAD_HEIGHT = 1.07;     // chin to crown, in head units; every head is scaled to this
// the mascot figure, in its own units: the bottom of the face and the top of the hair (not the spikes)
export const MASCOT_HEAD = { chin: 1.405, crown: 1.928 };
const EYE_REACH = 0.32;              // radians the eyes may turn
const HEAD_REACH = 0.16;             // radians the head may turn when it has no eyes of its own
const FOLLOW = 5;                    // how quickly the gaze catches up (per second)
const REST_YAW = -0.15;              // the head rests turned a little toward the title
const REST_TILT = 0.035;

// Soft clay skin: wrapped diffuse light with a warm band where light scatters under the
// surface near the shadow edge (a cheap stand-in for subsurface scattering).
const DIFFUSE_LINE = 'reflectedLight.directDiffuse += irradiance * diffuseBRDF * ( 1.0 - F );';
const CLAY_DIFFUSE = `
  #ifdef CLAY_SSS
    float clayNL = dot( geometryNormal, directLight.direction );
    float clayWrap = saturate( ( clayNL + 0.45 ) / 1.45 );
    vec3 clayScatter = vec3( 1.0, 0.34, 0.22 ) * max( clayWrap - saturate( clayNL ), 0.0 ) * 0.95;
    vec3 clayIrr = ( saturate( clayNL ) * 0.6 + clayWrap * 0.4 + clayScatter ) * directLight.color;
    reflectedLight.directDiffuse += clayIrr * diffuseBRDF * ( 1.0 - F );
  #else
    ${DIFFUSE_LINE}
  #endif`;
function claySkin(params) {
  const m = new THREE.MeshPhysicalMaterial(params);
  m.defines = { CLAY_SSS: '' };
  m.onBeforeCompile = (shader) => {
    const chunk = THREE.ShaderChunk.lights_physical_pars_fragment;
    if (chunk.includes(DIFFUSE_LINE)) {
      shader.fragmentShader = shader.fragmentShader.replace('#include <lights_physical_pars_fragment>', chunk.replace(DIFFUSE_LINE, CLAY_DIFFUSE));
    }
  };
  m.customProgramCacheKey = () => 'clay-sss';
  return m;
}

function clayMaterials(tier) {
  const sheen = new THREE.Color('#ffc9b3');
  return {
    skin: claySkin({
      vertexColors: true, roughness: 0.58, metalness: 0,
      sheen: 0.5, sheenRoughness: 0.5, sheenColor: sheen,
      specularIntensity: 0.4, envMapIntensity: 0.5,
    }),
    hair: new THREE.MeshPhysicalMaterial({
      vertexColors: true, roughness: 0.62, metalness: 0,
      sheen: 0.35, sheenRoughness: 0.5, sheenColor: new THREE.Color('#6b5d57'),
      specularIntensity: 0.3, envMapIntensity: 0.5,
    }),
    shirt: new THREE.MeshPhysicalMaterial({
      vertexColors: true, roughness: 0.92, metalness: 0, envMapIntensity: 0.45,
      sheen: 0.6, sheenRoughness: 0.8, sheenColor: new THREE.Color('#9a9aa3'),
    }),
    eye: new THREE.MeshPhysicalMaterial({
      vertexColors: true, roughness: 0.25, metalness: 0,
      clearcoat: 1, clearcoatRoughness: 0.04, envMapIntensity: 0.9,
    }),
    frame: new THREE.MeshPhysicalMaterial({
      color: '#161312', roughness: 0.34, metalness: 0,
      clearcoat: 1, clearcoatRoughness: 0.06, envMapIntensity: 1.1,
    }),
    lens: new THREE.MeshPhysicalMaterial({
      color: '#eef3f8', roughness: 0.03, metalness: 0, transparent: true, opacity: 0.1,
      envMapIntensity: 1.4, depthWrite: false, specularIntensity: 1,
    }),
  };
}

const ROLE = { skin: 'skin', hair: 'hair', shirt: 'shirt', eye_L: 'eye', eye_R: 'eye', glasses: 'frame', lenses: 'lens' };

export async function loadHead(content, tier) {
  const want = (content.head && content.head.file) || '';
  // no head file of his own: the portrait is his mascot, from the chest up (Khang, Dec 6)
  if (!want || want === 'mascot') return loadMascotHead(content, tier);
  const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
  let gltf = null, isStandin = !want;
  if (want) {
    try { gltf = await loader.loadAsync(want); }
    catch (e) { console.warn('Head file failed to load, using the stand-in:', want, e); isStandin = true; }
  }
  if (!gltf) gltf = await loader.loadAsync(STANDIN);

  const model = gltf.scene;
  const mats = clayMaterials(tier);
  const parts = { skin: null, shirt: null, eyes: [], meshes: [] };
  model.traverse((o) => {
    if (!o.isMesh) return;
    parts.meshes.push(o);
    o.castShadow = tier.shadows; o.receiveShadow = tier.shadows;
    const role = ROLE[o.name] || ROLE[o.parent && o.parent.name];
    if (isStandin && role) {
      o.material = mats[role];
      if (role === 'lens') { o.castShadow = false; o.renderOrder = 2; }
      if (o.name === 'skin') parts.skin = o;
      if (o.name === 'shirt') parts.shirt = o;
      if (role === 'eye') parts.eyes.push(o);
    } else {
      // someone's own head: keep its textures, make it read as clay under our light
      const m = o.material;
      if (m && m.isMeshStandardMaterial) { m.roughness = Math.max(m.roughness, 0.6); m.metalness = 0; m.envMapIntensity = 0.55; }
    }
  });
  if (!parts.skin) parts.skin = parts.meshes.reduce((a, b) => (count(b) > count(a) ? b : a), parts.meshes[0]);

  // normalise: chin at y 0, crown at HEAD_HEIGHT, facing +z (stand-in is authored that way)
  const group = new THREE.Group();
  const pivot = new THREE.Group();     // turns for "follow" and the idle sway
  group.add(pivot);
  pivot.add(model);
  if (!isStandin) normalise(model, content.head || {});
  const lift = Number((content.head || {}).lift) || 0;
  group.position.y = lift * HEAD_HEIGHT;
  group.rotation.set(0, REST_YAW, REST_TILT);
  pivot.position.set(0, 0.45, 0);     // rotate around the middle of the head, not the chin
  model.position.y -= 0.45;

  const eyesRest = parts.eyes.map((e) => e.quaternion.clone());
  const gaze = { x: 0, y: 0, tx: 0, ty: 0 };
  let idle = 0;

  function update(dt, pointer, calm) {
    idle += dt;
    gaze.tx = pointer ? pointer.x : 0;
    gaze.ty = pointer ? pointer.y : 0;
    const k = 1 - Math.exp(-FOLLOW * dt);
    gaze.x += (gaze.tx - gaze.x) * k;
    gaze.y += (gaze.ty - gaze.y) * k;
    if (parts.eyes.length) {
      parts.eyes.forEach((e, i) => {
        e.quaternion.copy(eyesRest[i]);
        e.rotateY(gaze.x * EYE_REACH);
        e.rotateX(-gaze.y * EYE_REACH * 0.7);
      });
      pivot.rotation.y = gaze.x * HEAD_REACH * 0.35;
      pivot.rotation.x = -gaze.y * HEAD_REACH * 0.2;
    } else {
      pivot.rotation.y = gaze.x * HEAD_REACH;
      pivot.rotation.x = -gaze.y * HEAD_REACH * 0.6;
    }
    if (!calm) {
      pivot.rotation.z = Math.sin(idle * 0.6) * 0.012;
      pivot.position.y = 0.45 + Math.sin(idle * 1.1) * 0.003;
    }
    return Math.abs(gaze.tx - gaze.x) + Math.abs(gaze.ty - gaze.y) > 0.0005 || !calm;
  }

  return { group, pivot, model, parts, isStandin, update };
}

async function loadMascotHead(content, tier) {
  const colors = { ...DEFAULT_COLORS, ...((content.mascot || {}).colors || {}) };
  const model = await loadMascot(colors);
  const parts = { skin: null, shirt: null, hair: null, eyes: [], meshes: [] };
  model.traverse((o) => {
    if (!o.isMesh) return;
    parts.meshes.push(o);
    o.castShadow = tier.shadows; o.receiveShadow = tier.shadows;
    if (o.name === 'skin') parts.skin = o;
    if (o.name === 'hoodie') parts.shirt = o;
    if (o.name === 'hair') parts.hair = o;
  });
  // the face in soft clay, so it reads like an animated character with a real surface
  const skinMat = claySkin({
    color: new THREE.Color(colors.skin), vertexColors: true, roughness: 0.55, metalness: 0,
    sheen: 0.45, sheenRoughness: 0.5, sheenColor: new THREE.Color('#ffc9b3'), specularIntensity: 0.45, envMapIntensity: 0.55,
  });
  addDetail(skinMat, 'skin', 0.3);
  for (const o of parts.meshes) {
    if (o.name === 'skin' || o.name === 'leg') o.material = skinMat;
    // close up, cloth shows its knit and hair its strands
    else if (o.name === 'hoodie' || o.name === 'shorts' || o.name === 'socks') addDetail(o.material, 'knit', 1.2);
    else if (o.name === 'bow') addDetail(o.material, 'knit', 0.9);
    else if (o.name === 'hair') addDetail(o.material, 'hair', 0.38);
  }
  const S = HEAD_HEIGHT / (MASCOT_HEAD.crown - MASCOT_HEAD.chin);
  model.scale.setScalar(S);
  model.position.y = -MASCOT_HEAD.chin * S;
  const group = new THREE.Group(), pivot = new THREE.Group();
  group.add(pivot); pivot.add(model);
  group.rotation.set(0, REST_YAW * 0.6, REST_TILT * 0.5);
  pivot.position.set(0, 0.45, 0);
  model.position.y -= 0.45;
  const gaze = { x: 0, y: 0, tx: 0, ty: 0 };
  let idle = 0;
  function update(dt, pointer, calm) {
    idle += dt;
    gaze.tx = pointer ? pointer.x : 0; gaze.ty = pointer ? pointer.y : 0;
    const k = 1 - Math.exp(-FOLLOW * dt);
    gaze.x += (gaze.tx - gaze.x) * k; gaze.y += (gaze.ty - gaze.y) * k;
    pivot.rotation.y = gaze.x * HEAD_REACH;
    pivot.rotation.x = -gaze.y * HEAD_REACH * 0.5;
    if (!calm) { pivot.rotation.z = Math.sin(idle * 0.6) * 0.01; pivot.position.y = 0.45 + Math.sin(idle * 1.1) * 0.004; }
    return Math.abs(gaze.tx - gaze.x) + Math.abs(gaze.ty - gaze.y) > 0.0005 || !calm;
  }
  return { group, pivot, model, parts, isStandin: false, kind: 'mascot', update };
}

function count(mesh) { return mesh.geometry.index ? mesh.geometry.index.count : mesh.geometry.attributes.position.count; }

// Fit an arbitrary head: find the neck (narrowest slice under the widest part of the skull),
// put the chin at y = 0 and scale chin-to-crown to HEAD_HEIGHT.
function normalise(model, opts) {
  model.rotation.y = THREE.MathUtils.degToRad(Number(opts.turn) || 0);
  model.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(model);
  const size = box.getSize(new THREE.Vector3());
  const slices = 40, widths = new Array(slices).fill(0);
  const v = new THREE.Vector3();
  model.traverse((o) => {
    if (!o.isMesh) return;
    const pos = o.geometry.attributes.position;
    for (let i = 0; i < pos.count; i += 3) {
      v.fromBufferAttribute(pos, i).applyMatrix4(o.matrixWorld);
      const s = Math.min(slices - 1, Math.floor(((v.y - box.min.y) / size.y) * slices));
      widths[s] = Math.max(widths[s], Math.abs(v.x - (box.min.x + box.max.x) / 2));
    }
  });
  // widest slice in the top half is the skull; the narrowest below it is the neck
  let skull = Math.floor(slices * 0.5);
  for (let s = skull; s < slices; s++) if (widths[s] > widths[skull]) skull = s;
  let neck = skull;
  for (let s = skull; s >= 0; s--) if (widths[s] > 0 && widths[s] < widths[neck]) neck = s;
  const neckY = box.min.y + (neck / slices) * size.y;
  // the chin sits a little above the neck's narrowest point
  const chinY = neckY + (box.max.y - neckY) * 0.06;
  const scale = (HEAD_HEIGHT / (box.max.y - chinY)) * (Number(opts.scale) || 1);
  model.scale.setScalar(scale);
  model.position.set(-((box.min.x + box.max.x) / 2) * scale, -chinY * scale, -((box.min.z + box.max.z) / 2) * scale);
}

export function setupLights(scene, renderer, tier) {
  const { RoomEnvironment } = THREE_ROOM;
  const pmrem = new THREE.PMREMGenerator(renderer);
  const env = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
  scene.environment = env;
  scene.environmentIntensity = 0.2;   // less flat fill, so the key and rim shape the face

  const hemi = new THREE.HemisphereLight('#fff8f1', '#a89f96', 0.2);
  scene.add(hemi);

  const key = new THREE.DirectionalLight('#ffead8', 4.3);
  key.position.set(-1.7, 2.3, 2.5);
  key.target.position.set(0, 0.45, 0);
  key.castShadow = tier.shadows;
  key.shadow.mapSize.set(tier.shadowSize, tier.shadowSize);
  const sc = key.shadow.camera;
  sc.left = -1.1; sc.right = 1.1; sc.top = 1.4; sc.bottom = -1.1; sc.near = 0.5; sc.far = 8;
  key.shadow.bias = -0.0006; key.shadow.normalBias = 0.012; key.shadow.radius = 3;
  scene.add(key, key.target);

  const fill = new THREE.DirectionalLight('#e9effa', 0.2);
  fill.position.set(2.2, 0.5, 2.0);
  scene.add(fill);

  const rim = new THREE.DirectionalLight('#dfe8ff', 4.0);
  rim.position.set(1.6, 1.7, -2.4);
  rim.target.position.set(0, 0.5, 0);
  scene.add(rim, rim.target);

  const rim2 = new THREE.DirectionalLight('#fff4ea', 1.7);
  rim2.position.set(-1.9, 0.9, -1.8);
  rim2.target.position.set(0, 0.5, 0);
  scene.add(rim2, rim2.target);

  return { env, key, fill, rim, hemi, dispose() { env.dispose(); pmrem.dispose(); } };
}

// RoomEnvironment comes from three's addons; imported here to keep setupLights synchronous.
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
const THREE_ROOM = { RoomEnvironment };
