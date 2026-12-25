// Stickers (FACE-03): drawn on canvases from content.json, projected onto the head as decals.
import * as THREE from 'three';
import { DecalGeometry } from 'three/addons/geometries/DecalGeometry.js';

const TEX = 768;                       // canvas size per sticker
const BASE = 0.17;                     // sticker width in head units at size 1
const WHITE = '#fbfaf6';
const INK = '#161616';
const RED = '#c4212b';

// Named spots in head units (chin at 0, crown at 1.07, facing +z). Each is a point near the
// surface and the centre it is seen from; the decal lands where the ray from outside hits.
export const SPOTS = {
  forehead: { p: [0, 0.715, 0.4], c: [0, 0.5, 0.05] },
  'forehead-left': { p: [-0.2, 0.7, 0.34], c: [0, 0.5, 0.05] },
  'forehead-right': { p: [0.2, 0.7, 0.34], c: [0, 0.5, 0.05] },
  'temple-left': { p: [-0.37, 0.66, 0.12], c: [0, 0.5, 0.05] },
  'temple-right': { p: [0.37, 0.66, 0.12], c: [0, 0.5, 0.05] },
  'cheekbone-left': { p: [-0.25, 0.4, 0.33], c: [0, 0.5, 0.05] },
  'cheekbone-right': { p: [0.25, 0.4, 0.33], c: [0, 0.5, 0.05] },
  'cheek-left': { p: [-0.215, 0.3, 0.37], c: [0, 0.5, 0.05] },
  'cheek-right': { p: [0.215, 0.3, 0.37], c: [0, 0.5, 0.05] },
  nose: { p: [0, 0.42, 0.47], c: [0, 0.5, 0.05] },
  chin: { p: [0, 0.08, 0.31], c: [0, 0.5, 0.05] },
  'jaw-left': { p: [-0.3, 0.13, 0.17], c: [0, 0.5, 0.05] },
  'jaw-right': { p: [0.3, 0.13, 0.17], c: [0, 0.5, 0.05] },
  'ear-left': { p: [-0.44, 0.47, -0.03], c: [0, 0.5, 0.0] },
  'ear-right': { p: [0.44, 0.47, -0.03], c: [0, 0.5, 0.0] },
  neck: { p: [0.06, -0.035, 0.12], c: [0, -0.035, -0.08] },
  chest: { p: [-0.25, -0.42, 0.22], c: [0, -0.45, -0.1], on: 'shirt' },
};

// The same spot names on the mascot (his figure from the 518 art), in its own units, turned into
// head units below. The face is mostly eyes, so the forehead and temples sit on the hair and the
// nose (he has none) moves to the hoodie's pocket; there are a few new spots on the hoodie too.
import { HEAD_HEIGHT, MASCOT_HEAD } from './head.js';
const MS = HEAD_HEIGHT / (MASCOT_HEAD.crown - MASCOT_HEAD.chin);
const M = (x, y, z) => [x * MS, (y - MASCOT_HEAD.chin) * MS, z * MS];
const HEADC = M(0, 1.6, 0), BODYC = M(0, 1.05, -0.02);
export const MASCOT_SPOTS = {
  forehead: { p: M(0.02, 1.84, 0.17), c: M(0, 1.66, 0), on: 'hair' },
  'forehead-left': { p: M(-0.16, 1.85, 0.12), c: M(0, 1.66, 0), on: 'hair' },
  'forehead-right': { p: M(0.16, 1.85, 0.12), c: M(0, 1.66, 0), on: 'hair' },
  'temple-left': { p: M(-0.29, 1.75, 0.05), c: M(0, 1.72, 0), on: 'hair' },
  'temple-right': { p: M(0.29, 1.75, 0.05), c: M(0, 1.72, 0), on: 'hair' },
  'cheekbone-left': { p: M(-0.24, 1.575, 0.09), c: HEADC },
  'cheekbone-right': { p: M(0.24, 1.575, 0.09), c: HEADC },
  'cheek-left': { p: M(-0.135, 1.492, 0.15), c: M(0, 1.55, 0) },
  'cheek-right': { p: M(0.135, 1.492, 0.15), c: M(0, 1.55, 0) },
  chin: { p: M(0, 1.418, 0.12), c: M(0, 1.6, 0) },
  'jaw-left': { p: M(-0.215, 1.445, 0.05), c: M(0, 1.55, 0) },
  'jaw-right': { p: M(0.215, 1.445, 0.05), c: M(0, 1.55, 0) },
  'ear-left': { p: M(-0.3, 1.575, -0.01), c: M(0, 1.575, 0) },
  'ear-right': { p: M(0.3, 1.575, -0.01), c: M(0, 1.575, 0) },
  neck: { p: M(0.11, 1.22, 0.16), c: BODYC, on: 'shirt' },
  chest: { p: M(-0.11, 1.07, 0.17), c: BODYC, on: 'shirt' },
  'chest-right': { p: M(0.11, 1.07, 0.17), c: BODYC, on: 'shirt' },
  'sleeve-left': { p: M(-0.29, 1.05, 0.08), c: M(-0.2, 1.05, -0.02), on: 'shirt' },
  'sleeve-right': { p: M(0.29, 1.05, 0.08), c: M(0.2, 1.05, -0.02), on: 'shirt' },
  nose: { p: M(-0.3, 1.0, 0.07), c: M(-0.2, 1.0, -0.02), on: 'shirt' },   // on his sleeve: the pocket sits under the phone title
  pocket: { p: M(0, 0.91, 0.18), c: M(0, 0.91, 0), on: 'shirt' },
  hood: { p: M(0, 1.3, -0.22), c: M(0, 1.3, 0), on: 'shirt' },
};

/* ---------- drawing ---------- */

function canvas(w = TEX, h = TEX) { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; }

function releaseColour(st, content) {
  const r = st.release && content.byRelease.get(st.release);
  if (st.color === 'release' && r && r.color) return r.color;
  if (st.color === 'red') return RED;
  if (st.color === 'white') return WHITE;
  if (st.color && st.color.startsWith('#')) return st.color;
  return INK;
}

// a white die-cut border that follows the shape of whatever is on `art`
function dieCut(art, border = 20) {
  const out = canvas(art.width, art.height);
  const sil = canvas(art.width, art.height);
  const s = sil.getContext('2d');
  for (const r of [border, border * 0.66, border * 0.33]) {
    for (let i = 0; i < 40; i++) { const a = (i / 40) * Math.PI * 2; s.drawImage(art, Math.cos(a) * r, Math.sin(a) * r); }
  }
  s.globalCompositeOperation = 'source-in';
  s.fillStyle = WHITE; s.fillRect(0, 0, sil.width, sil.height);
  const o = out.getContext('2d');
  // the sticker's own thickness: a crisp dark edge right at the cut, then a soft drop shadow, so a
  // pale sticker (a white border, a pale sky in a cover) still reads against pale skin
  o.save(); o.shadowColor = 'rgba(30, 16, 10, 0.5)'; o.shadowBlur = 2.5; o.drawImage(sil, 0, 0); o.restore();
  o.save(); o.shadowColor = 'rgba(40, 20, 10, 0.3)'; o.shadowBlur = 9; o.shadowOffsetY = 3; o.drawImage(sil, 0, 0); o.restore();
  o.drawImage(sil, 0, 0);
  o.drawImage(art, 0, 0);
  return out;
}

function fitText(ctx, text, maxW, font, startPx) {
  let px = startPx;
  do { ctx.font = font.replace('{px}', px + 'px'); px -= 2; } while (ctx.measureText(text).width > maxW && px > 10);
  return px + 2;
}

const DRAW = {
  word(st, content) {
    const art = canvas(); const ctx = art.getContext('2d');
    ctx.fillStyle = releaseColour(st, content);
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    fitText(ctx, st.text, TEX * 0.82, '700 {px} "Playfair Display", Georgia, serif', 220);
    ctx.fillText(st.text, TEX / 2, TEX / 2);
    return { img: dieCut(art, 22), aspect: 2.2 };
  },
  label(st) {
    const art = canvas(); const ctx = art.getContext('2d');
    const w = TEX * 0.92, h = TEX * 0.64, x = (TEX - w) / 2, y = (TEX - h) / 2, r = 26;
    ctx.fillStyle = RED; roundRect(ctx, x, y, w, h, r); ctx.fill();
    ctx.fillStyle = WHITE; roundRect(ctx, x + 14, y + h * 0.36, w - 28, h * 0.52, 8); ctx.fill();
    ctx.fillStyle = WHITE; ctx.textAlign = 'center'; ctx.textBaseline = 'alphabetic';
    ctx.font = '800 92px Archivo, Arial, sans-serif'; if ('fontStretch' in ctx) ctx.fontStretch = 'expanded';
    ctx.fillText('HELLO', TEX / 2, y + h * 0.2);
    if ('fontStretch' in ctx) ctx.fontStretch = 'normal';
    ctx.font = '600 38px Archivo, Arial, sans-serif'; ctx.fillText('my name is', TEX / 2, y + h * 0.31);
    // the name, written in marker
    ctx.fillStyle = INK; ctx.strokeStyle = INK; ctx.lineJoin = 'round';
    const px = fitText(ctx, st.text, w * 0.84, '400 {px} "Grape Nuts", cursive', 120);
    ctx.lineWidth = Math.max(4, px * 0.09);
    ctx.save(); ctx.translate(TEX / 2, y + h * 0.69); ctx.rotate(-0.04);
    ctx.strokeText(st.text, 0, 0); ctx.fillText(st.text, 0, 0); ctx.restore();
    return { img: dieCut(art, 10), aspect: w / h };
  },
  cover(st, content, images) {
    const art = canvas(); const ctx = art.getContext('2d');
    const img = images.get(st.id);
    const s = TEX * 0.8, x = (TEX - s) / 2, y = (TEX - s) / 2;
    ctx.save(); roundRect(ctx, x, y, s, s, 16); ctx.clip();
    if (img) ctx.drawImage(img, x, y, s, s); else { ctx.fillStyle = releaseColour(st, content); ctx.fillRect(x, y, s, s); }
    ctx.restore();
    if (st.tag === false) return { img: dieCut(art, 30), aspect: 1 };
    // the release's colour as a printed tag in the corner, with its title
    const col = releaseColour(st, content);
    ctx.font = '800 58px Archivo, Arial, sans-serif';
    const tw = Math.min(s * 0.9, ctx.measureText(st.text).width + 44);
    ctx.fillStyle = col; roundRect(ctx, x + 18, y + s - 94, tw, 74, 10); ctx.fill();
    ctx.fillStyle = WHITE; ctx.textBaseline = 'middle'; ctx.textAlign = 'left';
    fitText(ctx, st.text, tw - 40, '800 {px} Archivo, Arial, sans-serif', 58);
    ctx.fillText(st.text, x + 40, y + s - 56);
    return { img: dieCut(art, 26), aspect: 1 };
  },
  badge(st, content) {
    const art = canvas(); const ctx = art.getContext('2d');
    const cx = TEX / 2, cy = TEX / 2, R = TEX * 0.42;
    ctx.fillStyle = releaseColour(st, content); ctx.beginPath(); ctx.arc(cx, cy, R, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = WHITE; ctx.lineWidth = 6; ctx.beginPath(); ctx.arc(cx, cy, R * 0.66, 0, Math.PI * 2); ctx.stroke();
    // text around the ring
    const words = (st.text || '').toUpperCase();
    const ring = (words + '  ·  ').repeat(2);
    ctx.fillStyle = WHITE; ctx.font = '800 44px Archivo, Arial, sans-serif'; ctx.textBaseline = 'middle'; ctx.textAlign = 'center';
    const total = ctx.measureText(ring).width; const rr = R * 0.83; let a = -Math.PI / 2 - (total / rr) / 2;
    for (const ch of ring) {
      const cw = ctx.measureText(ch).width; a += cw / 2 / rr;
      ctx.save(); ctx.translate(cx + Math.cos(a) * rr, cy + Math.sin(a) * rr); ctx.rotate(a + Math.PI / 2); ctx.fillText(ch, 0, 0); ctx.restore();
      a += cw / 2 / rr;
    }
    // a mixing desk in the middle: three faders
    ctx.strokeStyle = WHITE; ctx.lineCap = 'round';
    [-1, 0, 1].forEach((i, k) => {
      const fx = cx + i * R * 0.24; ctx.lineWidth = 7; ctx.beginPath(); ctx.moveTo(fx, cy - R * 0.38); ctx.lineTo(fx, cy + R * 0.38); ctx.stroke();
      const fy = cy + [0.12, -0.2, 0.05][k] * R; ctx.fillStyle = k === 1 ? RED : WHITE; roundRect(ctx, fx - 26, fy - 15, 52, 30, 6); ctx.fill();
    });
    return { img: dieCut(art, 18), aspect: 1 };
  },
  stamp(st) {
    const art = canvas(); const ctx = art.getContext('2d');
    const w = TEX * 0.9, h = TEX * 0.5, x = (TEX - w) / 2, y = (TEX - h) / 2;
    ctx.fillStyle = WHITE; roundRect(ctx, x, y, w, h, 12); ctx.fill();
    ctx.strokeStyle = INK; ctx.lineWidth = 9; roundRect(ctx, x + 22, y + 22, w - 44, h - 44, 6); ctx.stroke();
    ctx.lineWidth = 3; roundRect(ctx, x + 38, y + 38, w - 76, h - 76, 4); ctx.stroke();
    const words = (st.text || '').split(' ');
    const mid = Math.ceil(words.length / 2);
    const l1 = words.slice(0, mid).join(' ').toUpperCase(), l2 = words.slice(mid).join(' ').toUpperCase();
    ctx.fillStyle = INK; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    fitText(ctx, l1.length > l2.length ? l1 : l2, w - 130, '800 {px} Archivo, Arial, sans-serif', 84);
    ctx.fillText(l1, TEX / 2, TEX / 2 - h * 0.13); ctx.fillText(l2, TEX / 2, TEX / 2 + h * 0.15);
    // stamp ink never lands evenly
    ctx.globalCompositeOperation = 'destination-out';
    for (let i = 0; i < 2600; i++) { ctx.fillStyle = `rgba(0,0,0,${Math.random() * 0.5})`; ctx.fillRect(x + Math.random() * w, y + Math.random() * h, 2 + Math.random() * 4, 2 + Math.random() * 3); }
    ctx.globalCompositeOperation = 'destination-over'; ctx.fillStyle = WHITE; roundRect(ctx, x, y, w, h, 12); ctx.fill();
    return { img: dieCut(art, 10), aspect: w / h };
  },
  tape(st) {
    const art = canvas(); const ctx = art.getContext('2d');
    const w = TEX * 0.96, h = TEX * 0.3, x = (TEX - w) / 2, y = (TEX - h) / 2;
    ctx.fillStyle = 'rgba(246, 245, 240, 0.96)';
    ctx.beginPath(); ctx.moveTo(x, y);
    for (let i = 0; i <= 10; i++) ctx.lineTo(x + (i % 2 ? 14 : 0), y + (h * i) / 10);
    ctx.lineTo(x + w, y + h);
    for (let i = 10; i >= 0; i--) ctx.lineTo(x + w - (i % 2 ? 14 : 0), y + (h * i) / 10);
    ctx.closePath(); ctx.fill();
    ctx.fillStyle = 'rgba(0,0,0,0.035)'; for (let i = 0; i < 40; i++) ctx.fillRect(x, y + Math.random() * h, w, 1);
    ctx.fillStyle = INK; ctx.strokeStyle = INK; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    const px = fitText(ctx, st.text, w * 0.82, '400 {px} "Grape Nuts", cursive', 120);
    ctx.lineWidth = Math.max(3, px * 0.07); ctx.lineJoin = 'round';
    ctx.strokeText(st.text, TEX / 2, TEX / 2 + 4); ctx.fillText(st.text, TEX / 2, TEX / 2 + 4);
    return { img: art, aspect: w / h };
  },
  icon(st, content) {
    const art = canvas(); const ctx = art.getContext('2d');
    const col = releaseColour(st, content);
    const cx = TEX / 2, top = TEX * 0.1;
    // microphone: grille head, collar, handle
    ctx.fillStyle = col; roundRect(ctx, cx - 120, top, 240, 270, 120); ctx.fill();
    ctx.strokeStyle = 'rgba(255,255,255,0.55)'; ctx.lineWidth = 5;
    for (let i = 1; i < 6; i++) { ctx.beginPath(); ctx.moveTo(cx - 120, top + i * 45); ctx.lineTo(cx + 120, top + i * 45); ctx.stroke(); }
    for (let i = -2; i <= 2; i++) { ctx.beginPath(); ctx.moveTo(cx + i * 45, top + 8); ctx.lineTo(cx + i * 45, top + 262); ctx.stroke(); }
    ctx.fillStyle = INK; roundRect(ctx, cx - 88, top + 262, 176, 34, 8); ctx.fill();
    ctx.beginPath(); ctx.moveTo(cx - 70, top + 296); ctx.lineTo(cx + 70, top + 296); ctx.lineTo(cx + 40, top + 470); ctx.lineTo(cx - 40, top + 470); ctx.closePath(); ctx.fill();
    // banner
    ctx.fillStyle = INK; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    fitText(ctx, st.text, TEX * 0.86, '800 {px} Archivo, Arial, sans-serif', 70);
    const bw = Math.min(TEX * 0.94, ctx.measureText(st.text).width + 60);
    ctx.fillStyle = WHITE; roundRect(ctx, cx - bw / 2, TEX * 0.72, bw, 96, 12); ctx.fill();
    ctx.strokeStyle = INK; ctx.lineWidth = 6; roundRect(ctx, cx - bw / 2, TEX * 0.72, bw, 96, 12); ctx.stroke();
    ctx.fillStyle = INK; ctx.fillText(st.text, cx, TEX * 0.72 + 50);
    return { img: dieCut(art, 20), aspect: 1 };
  },
};

function roundRect(ctx, x, y, w, h, r) {
  ctx.beginPath(); ctx.moveTo(x + r, y); ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r); ctx.closePath();
}

// crop the transparent margin so the decal is exactly the sticker's size
function trim(c) {
  const ctx = c.getContext('2d');
  const { data, width, height } = ctx.getImageData(0, 0, c.width, c.height);
  let x0 = width, y0 = height, x1 = 0, y1 = 0;
  for (let y = 0; y < height; y += 2) for (let x = 0; x < width; x += 2) {
    if (data[(y * width + x) * 4 + 3] > 8) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
  }
  const pad = 6;
  x0 = Math.max(0, x0 - pad); y0 = Math.max(0, y0 - pad); x1 = Math.min(width, x1 + pad); y1 = Math.min(height, y1 + pad);
  const w = x1 - x0, h = y1 - y0, side = Math.max(w, h);
  // keep it square-padded so mipmaps stay clean; the decal box uses the real aspect
  const out = canvas(side, side);
  out.getContext('2d').drawImage(c, x0, y0, w, h, (side - w) / 2, (side - h) / 2, w, h);
  return { canvas: out, aspect: w / h };
}

export async function loadStickerImages(content) {
  const images = new Map();
  await Promise.all(content.stickers.filter((s) => s.style === 'cover').map(async (s) => {
    const src = s.image || coverFor(s, content);
    if (!src) return;
    const img = new Image(); img.decoding = 'async'; img.src = src;
    try { await img.decode(); images.set(s.id, img); } catch (e) { console.warn('Sticker image missing', src); }
  }));
  return images;
}

function coverFor(st, content) {
  if (st.song && content.bySlug.get(st.song)) return 'media/covers/' + st.song + '.jpg';
  const g = content.groups.find((x) => x.release.id === st.release);
  if (!g) return '';
  const pick = g.release.coverSong || g.songs[0].slug;
  return 'media/covers/' + pick + '.jpg';
}

export function drawSticker(st, content, images) {
  const fn = DRAW[st.style] || DRAW.word;
  const { img } = fn(st, content, images);
  return trim(img);
}

/* ---------- placing ---------- */

export function placeStickers(content, head, renderer) {
  const ray = new THREE.Raycaster();
  const group = new THREE.Group();
  const placed = [];
  const aniso = renderer.capabilities.getMaxAnisotropy();
  head.group.updateMatrixWorld(true);
  const skin = head.parts.skin, shirt = head.parts.shirt || head.parts.skin;
  const spots = head.kind === 'mascot' ? MASCOT_SPOTS : SPOTS;
  // spots are in head units (chin at 0): the stand-in's own space; the mascot is scaled into it, so
  // use the turning pivot (less the lift it adds) instead of the model's own matrix
  const toWorld = head.kind === 'mascot' ? head.pivot.matrixWorld.clone().multiply(new THREE.Matrix4().makeTranslation(0, -0.45, 0)) : head.model.matrixWorld;
  const images = content._stickerImages || new Map();

  for (const st of content.stickers) {
    const spot = spots[st.spot];
    if (!spot) { console.warn('Unknown sticker spot', st.spot); continue; }
    const target = spot.on === 'shirt' ? shirt : spot.on === 'hair' && head.parts.hair ? head.parts.hair : skin;
    const p = new THREE.Vector3(...spot.p).applyMatrix4(toWorld);
    const c = new THREE.Vector3(...spot.c).applyMatrix4(toWorld);
    const dir = p.clone().sub(c).normalize();
    ray.set(p.clone().addScaledVector(dir, 1.2), dir.clone().negate());
    const hits = ray.intersectObject(target, false);
    if (!hits.length) { console.warn('Sticker spot missed the head', st.spot); continue; }
    const hit = hits[0];
    const normal = hit.face.normal.clone().transformDirection(target.matrixWorld).normalize();
    const { canvas: art, aspect } = drawSticker(st, content, images);
    const tex = new THREE.CanvasTexture(art);
    tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = aniso;
    // on the mascot the stickers run a little bigger: his cheeks and hoodie have room for them
    const grow = head.kind === 'mascot' ? (spot.on === 'shirt' ? 1.3 : 1.15) : 1;
    const width = BASE * grow * (Number(st.size) || 1) * Math.sqrt(Math.max(aspect, 0.5));
    const height = width / aspect;
    // decal frame: z along the surface normal, y as close to "up the head" as the surface allows
    const up = new THREE.Vector3(0, 1, 0);
    const m = new THREE.Matrix4().lookAt(hit.point.clone().add(normal), hit.point, up);
    const orient = new THREE.Euler().setFromRotationMatrix(m);
    const q = new THREE.Quaternion().setFromEuler(orient)
      .multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), THREE.MathUtils.degToRad(-(Number(st.angle) || 0))));
    orient.setFromQuaternion(q);
    const square = Math.max(width, height);
    const geo = new DecalGeometry(target, hit.point, orient, new THREE.Vector3(square, square, square * 0.75));
    const mat = new THREE.MeshPhysicalMaterial({
      map: tex, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4,
      roughness: 0.32, metalness: 0, clearcoat: 0.55, clearcoatRoughness: 0.22, envMapIntensity: 0.75,
    });
    // DecalGeometry builds in world space; move it into the head's own space so the
    // sticker turns with the head when it follows the pointer
    const inv = new THREE.Matrix4().copy(target.matrixWorld).invert();
    geo.applyMatrix4(inv);
    const mesh = new THREE.Mesh(geo, mat);
    mesh.receiveShadow = true;
    mesh.renderOrder = 1;
    mesh.name = 'sticker:' + st.id;
    target.add(mesh);
    const local = hit.point.clone().applyMatrix4(inv);
    const localN = normal.clone().transformDirection(inv).normalize();
    placed.push({
      st, mesh, width, height, target,
      // where the sticker is right now, in world space
      point: () => target.localToWorld(local.clone()),
      normal: () => localN.clone().transformDirection(target.matrixWorld).normalize(),
      restPoint: hit.point.clone(), restNormal: normal.clone(),
      // the mascot's face is big and its stickers small: its stops stand further back so the face stays in view
      zoomScale: head.kind === 'mascot' ? (spot.on === 'shirt' ? 0.8 : 0.5) : 1,
    });
  }
  return { group, placed };
}
