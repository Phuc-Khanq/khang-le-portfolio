// The museum's room (Khang's pick, round 39: the listening room). A round charcoal hall: a niche behind every piece with
// light in its release's own colour coming from behind it, a lamp on a round track aimed at each piece, a floor of
// polished concrete that mirrors the wall a little. All of it is painted into textures (no live lamps), so it stays
// light on phones.
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { speckle } from './speckle.js';

export const HALL = { height: 3.4, lamp: 3.12 };   // metres
const AIM = 1.24, LAMP_OUT = (HALL.lamp - AIM) * Math.tan(Math.PI / 6);   // lamps shine down at 30 degrees, the museum angle

// paint: the wall in full light. dim: what is left of it between the lamps. lamp: the colour of the light.
const LOOK = {
  paint: '#85868b', dim: [0.25, 0.25, 0.265], lamp: [255, 232, 202], power: 0.62,
  niche: 'rgba(0,0,0,0.26)', edge: 'rgba(255,255,255,0.12)', skirt: '#121212', glow: 1,
  floor: '#77746f', floorDim: 0.34, gloss: 0.52, ceiling: '#0c0c0d', bench: '#1b1a1a',
};
// what the rest of the museum takes over from the room: the dark around it (also --air in site.css and the doorway in
// home3d/src/styles.css), card and labels as they look under the lamps, the live light on the CD cases
export const AIR = '#0c0c0d', PAPER_LIT = '#efe4d2', LIGHT = { env: 0.38, hemi: 0.65, sun: 0.6 };

const canvas = (w, h) => { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; };
// a light strip is purer than ink of the same colour
const vivid = (c) => { const h = {}; new THREE.Color(c).getHSL(h); return '#' + new THREE.Color().setHSL(h.h, 1, 0.46).getHexString(); };
const smooth = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
const rnd = (() => { let s = 7; return () => (s = (s * 16807) % 2147483647) / 2147483647; })();   // the same room every time

// The pool a lamp throws on the wall, worked out point by point: its cone, its distance, the angle it lands at.
function poolSprite([r, g, b]) {
  const W = 160, H = 208, wide = 3.2, c = canvas(W, H), x = c.getContext('2d'), img = x.createImageData(W, H), d = img.data;
  const axis = new THREE.Vector3(0, AIM - HALL.lamp, -LAMP_OUT).normalize(), v = new THREE.Vector3();
  const at = (px, y) => {
    v.set(px, y - HALL.lamp, -LAMP_OUT);
    const len = v.length(), ang = Math.acos(Math.min(1, v.dot(axis) / len));
    return (1 - smooth(0.06, 0.52, ang)) ** 1.25 * (LAMP_OUT / len) / (len * len);
  };
  const top = at(0, AIM);
  for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) {
    const k = Math.min(1, at(((i + 0.5) / W - 0.5) * wide, HALL.height * (1 - (j + 0.5) / H)) / top), q = (j * W + i) * 4;
    const over = 1 - 0.62 * smooth(1.62, 2.15, HALL.height * (1 - (j + 0.5) / H));   // barn doors: little goes over the arch
    d[q] = r; d[q + 1] = g; d[q + 2] = b; d[q + 3] = 255 * Math.pow(k, 0.92) * over;
  }
  x.putImageData(img, 0, 0);
  return { image: c, wide };
}

function concreteTile(tone) {  // poured and polished: 1024 px = 4 m, with a joint
  const S = 1024, c = canvas(S, S), x = c.getContext('2d');
  x.fillStyle = tone; x.fillRect(0, 0, S, S);
  for (let i = 0; i < 260; i++) {
    const r = 40 + rnd() * 190, px = rnd() * S, py = rnd() * S, a = 0.02 + rnd() * 0.05, dark = rnd() < 0.5 ? '20,20,22' : '236,232,226';
    for (const dx of [0, S, -S]) for (const dy of [0, S, -S]) {
      if (px + dx < -r || px + dx > S + r || py + dy < -r || py + dy > S + r) continue;
      const g = x.createRadialGradient(px + dx, py + dy, 0, px + dx, py + dy, r); g.addColorStop(0, `rgba(${dark},${a})`); g.addColorStop(1, `rgba(${dark},0)`);
      x.fillStyle = g; x.fillRect(px + dx - r, py + dy - r, r * 2, r * 2);
    }
  }
  speckle(x, S, S, 16);
  x.fillStyle = 'rgba(12,12,13,0.65)'; x.fillRect(0, 0, S, 3); x.fillRect(0, 0, 3, S);
  return { image: c, size: 4 };
}

// items: [{ angle, width, height, y, kind, color, art: { image, angle, width, height, y } }]
export function buildHall(R, items, renderer, { phone = false } = {}) {
  const group = new THREE.Group(), trash = [];
  const keep = (o) => { trash.push(o); return o; };
  const H = HALL.height, aniso = renderer.capabilities.getMaxAnisotropy();
  const W = phone ? 4096 : 8192, TH = phone ? 512 : 1024;
  const pxM = W / (2 * Math.PI * R), pyM = TH / H;
  const X = (a) => (((a / (Math.PI * 2)) % 1) + 1) % 1 * W, Y = (y) => TH - y * pyM;
  const each = (fn) => { for (const dx of [0, -W, W]) fn(dx); };

  /* ---- the paint ---- */
  const c = canvas(W, TH), ctx = c.getContext('2d', { willReadFrequently: true });
  ctx.fillStyle = LOOK.paint; ctx.fillRect(0, 0, W, TH);
  // rolled and a little uneven, as a painted wall is
  for (let i = 0; i < 420; i++) {
    const r = (0.25 + rnd() * 0.9) * pxM, px = rnd() * W, py = rnd() * TH, g = ctx.createRadialGradient(px, py, 0, px, py, r), k = rnd() < 0.5 ? '0,0,0' : '255,255,255', a = 0.012 + rnd() * 0.03;
    g.addColorStop(0, `rgba(${k},${a})`); g.addColorStop(1, `rgba(${k},0)`); ctx.fillStyle = g; ctx.fillRect(px - r, py - r, r * 2, r * 2);
  }
  // the niches: an arch set back into the wall, dark under its upper left edge, a light lip on the other side
  const AW = 256, AH = 640, sprite = canvas(AW, AH), sc = sprite.getContext('2d');
  const arch = (g, x0, y0, w, h) => { const r = w / 2; g.beginPath(); g.moveTo(x0, y0 + h); g.lineTo(x0, y0 + r); g.arc(x0 + r, y0 + r, r, Math.PI, 0); g.lineTo(x0 + w, y0 + h); g.closePath(); };
  const IN = 34, IW = AW - IN * 2;
  sc.save(); arch(sc, IN, IN, IW, AH); sc.clip();
  sc.fillStyle = LOOK.niche; sc.fillRect(0, 0, AW, AH);
  sc.filter = 'blur(9px)'; sc.strokeStyle = 'rgba(0,0,0,0.62)'; sc.lineWidth = 22; sc.translate(5, 8); arch(sc, IN - 6, IN - 6, IW + 6, AH + 40); sc.stroke(); sc.restore();
  sc.strokeStyle = LOOK.edge; sc.lineWidth = 2.4; arch(sc, IN - 1, IN - 1, IW + 2, AH + 40); sc.stroke();
  const archBox = (it) => { const w = (it.width * 1.16 + 0.24) * pxM, top = Y(it.y + it.height / 2 + 0.44), k = w / IW; return { x: X(it.angle), k, w, top }; };
  for (const it of items) {
    const { x, k, top } = archBox(it), ky = (TH - top) / (AH - IN);
    each((dx) => ctx.drawImage(sprite, x + dx - (AW / 2) * k, top - IN * Math.min(k, ky), AW * k, TH - top + IN * Math.min(k, ky)));
  }

  /* ---- the light on it: dim everywhere, a pool per lamp, a glow in the release's colour ---- */
  const l = canvas(W / 2, TH / 2), lx = l.getContext('2d');
  lx.scale(0.5, 0.5);
  const [dr, dg, db] = LOOK.dim.map((v) => Math.round(v * 255));
  const amb = lx.createLinearGradient(0, 0, 0, TH);
  const tone = (k) => `rgb(${Math.round(dr * k)},${Math.round(dg * k)},${Math.round(db * k)})`;
  amb.addColorStop(0, tone(0.62)); amb.addColorStop(0.35, tone(0.95)); amb.addColorStop(0.7, tone(1)); amb.addColorStop(1, tone(0.72));
  lx.fillStyle = amb; lx.fillRect(0, 0, W, TH);
  lx.globalCompositeOperation = 'lighter';
  for (const it of items) {
    const { x, w, top } = archBox(it);
    lx.save(); lx.filter = `blur(${Math.round(0.055 * pxM)}px)`; lx.strokeStyle = vivid(it.color); lx.globalAlpha = LOOK.glow; lx.lineWidth = 0.085 * pxM;
    each((dx) => { arch(lx, x + dx - w / 2, top, w, TH); lx.stroke(); }); lx.restore();
  }
  const pool = poolSprite(LOOK.lamp);
  for (const it of items) {
    const w = pool.wide * pxM * (it.kind === 'card' ? 1.15 : 1);
    lx.globalAlpha = LOOK.power;
    each((dx) => lx.drawImage(pool.image, X(it.angle) + dx - w / 2, 0, w, TH));
  }
  ctx.globalCompositeOperation = 'multiply'; ctx.drawImage(l, 0, 0, W, TH); ctx.globalCompositeOperation = 'source-over';

  // each piece shades the wall below itself: the lamp is above it
  for (const it of items) each((dx) => {
    const a = it.art; ctx.save(); ctx.filter = `blur(${Math.round(0.03 * pxM)}px)`; ctx.fillStyle = 'rgba(0,0,0,0.55)';
    ctx.fillRect(X(a.angle) + dx - (a.width / 2) * pxM * 0.97, Y(a.y + a.height / 2) + 0.07 * pyM, a.width * pxM * 0.97, a.height * pyM); ctx.restore();
  });
  // woodwork: a skirting board with a shadow gap
  ctx.fillStyle = LOOK.skirt; ctx.fillRect(0, Y(0.13), W, 0.13 * pyM); ctx.fillStyle = 'rgba(255,255,255,0.10)'; ctx.fillRect(0, Y(0.13), W, Math.max(1, 0.006 * pyM)); ctx.fillStyle = 'rgba(0,0,0,0.6)'; ctx.fillRect(0, Y(0.02), W, 0.02 * pyM);
  speckle(ctx, W, TH, 5);
  const tex = (cv, repeat) => { const t = keep(new THREE.CanvasTexture(cv)); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = aniso; if (repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping; else t.wrapS = THREE.RepeatWrapping; return t; };
  const wallTex = tex(c);

  const SEG = 256;
  const band = (y0, y1, v0, v1) => {
    const pos = [], uv = [], idx = [];
    for (let i = 0; i <= SEG; i++) { const a = (i / SEG) * Math.PI * 2; pos.push(R * Math.cos(a), y0, R * Math.sin(a), R * Math.cos(a), y1, R * Math.sin(a)); uv.push(i / SEG, v0, i / SEG, v1); }
    for (let i = 0; i < SEG; i++) { const a = i * 2; idx.push(a, a + 2, a + 1, a + 1, a + 2, a + 3); }
    const g = keep(new THREE.BufferGeometry()); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setIndex(idx); return g;
  };

  /* ---- the floor, and what it mirrors: the lit wall with its pieces, upside down under it ---- */
  const m = canvas(W / 4, TH / 4), mx = m.getContext('2d'); mx.scale(0.25, 0.25); mx.filter = 'blur(2px)';
  each((dx) => mx.drawImage(c, dx, 0));      // three times, so the blur runs on across the join
  for (const it of items) if (it.art.image) each((dx) => mx.drawImage(it.art.image, X(it.art.angle) + dx - (it.art.width / 2) * pxM, Y(it.art.y + it.art.height / 2), it.art.width * pxM, it.art.height * pyM));
  const walls = new THREE.Mesh(keep(mergeGeometries([band(0, H, 0, 1), band(-H, 0, 1, 0)])), keep(new THREE.ShaderMaterial({      // both in one draw
    side: THREE.DoubleSide, uniforms: { wall: { value: wallTex }, mirror: { value: tex(m) } },
    vertexShader: 'varying vec2 u; varying float y; void main() { u = uv; y = position.y; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: `uniform sampler2D wall, mirror; varying vec2 u; varying float y;
      void main() { vec4 a = texture2D(wall, u), b = texture2D(mirror, u); gl_FragColor = vec4(y > 0.0 ? a.rgb : b.rgb, 1.0);   // solid: the blur leaves the mirror's ends see-through
        #include <colorspace_fragment>
      }`,
  })));
  walls.renderOrder = -3; group.add(walls);

  const spill = canvas(1024, 1), sx = spill.getContext('2d'); sx.fillStyle = '#000'; sx.fillRect(0, 0, 1024, 1); sx.globalCompositeOperation = 'lighter';
  for (const it of items) for (const dx of [0, -1024, 1024]) { const x = X(it.angle) / W * 1024 + dx, r = 1.15 * pxM / W * 1024, g = sx.createLinearGradient(x - r, 0, x + r, 0); g.addColorStop(0, '#000'); g.addColorStop(0.5, '#8a8a8a'); g.addColorStop(1, '#000'); sx.fillStyle = g; sx.fillRect(x - r, 0, r * 2, 1); }
  const spillTex = keep(new THREE.CanvasTexture(spill)); spillTex.wrapS = THREE.RepeatWrapping; spillTex.generateMipmaps = false; spillTex.minFilter = THREE.LinearFilter;   // no seam where the angle wraps
  const tile = concreteTile(LOOK.floor);
  const floor = new THREE.Mesh(keep(new THREE.CircleGeometry(R, 128).rotateX(-Math.PI / 2)), keep(new THREE.ShaderMaterial({
    transparent: true, depthWrite: false,
    uniforms: { tile: { value: tex(tile.image, true) }, size: { value: tile.size }, R: { value: R }, dim: { value: LOOK.floorDim }, gloss: { value: LOOK.gloss }, spill: { value: spillTex }, lamp: { value: new THREE.Color(...LOOK.lamp.map((v) => (v / 255) ** 2.2)) } },
    vertexShader: 'varying vec3 p; void main() { p = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: `uniform sampler2D tile, spill; uniform float size, R, dim, gloss; uniform vec3 lamp; varying vec3 p;
      void main() {
        float r = length(p.xz), wall = R - r;
        float pool = texture2D(spill, vec2(atan(p.z, p.x) / 6.2831853, 0.5)).r * exp(-pow((wall - 0.55) / 0.75, 2.0)) * 1.5;
        float light = dim * dim * mix(0.45, 1.0, smoothstep(R * 0.2, R * 0.95, r)) * (1.0 - 0.45 * exp(-wall / 0.10));
        vec3 c = texture2D(tile, p.xz / size).rgb * (vec3(light) + lamp * pool * 0.62);
        float up = normalize(cameraPosition - p).y;
        float shine = gloss * (0.18 + 0.82 * pow(1.0 - up, 3.0));
        gl_FragColor = vec4(c, 1.0 - shine);
        #include <colorspace_fragment>
      }`,
  })));
  floor.renderOrder = -2; group.add(floor);

  /* ---- overhead: a dark ceiling, a round track, a lamp for every piece ---- */
  const tr = R - LAMP_OUT, n = items.length;
  const tint = (g, color) => { const k = new THREE.Color(color), arr = new Float32Array(g.attributes.position.count * 3); for (let i = 0; i < arr.length; i += 3) k.toArray(arr, i); g.setAttribute('color', new THREE.BufferAttribute(arr, 3)); return g.index ? g.toNonIndexed() : g; };
  const over = [tint(new THREE.CircleGeometry(R, 96).rotateX(Math.PI / 2).translate(0, H, 0), LOOK.ceiling), tint(new THREE.TorusGeometry(tr, 0.02, 6, 180).rotateX(Math.PI / 2).translate(0, HALL.lamp + 0.13, 0), '#050505')];
  const BL = 1.5, cone = keep(new THREE.CylinderGeometry(0.045, 0.40, BL, 24, 1, true).translate(0, -BL / 2, 0).rotateX(-Math.PI / 2));
  const beam = new THREE.InstancedMesh(cone, keep(new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, uniforms: { lamp: { value: new THREE.Color(...LOOK.lamp.map((v) => (v / 255) ** 2.2)) } },
    vertexShader: 'varying float along; varying vec3 n, v; void main() { along = position.z / 1.5; mat4 m = modelViewMatrix * instanceMatrix; vec4 q = m * vec4(position, 1.0); n = normalize(mat3(m) * normal); v = normalize(-q.xyz); gl_Position = projectionMatrix * q; }',
    fragmentShader: 'uniform vec3 lamp; varying float along; varying vec3 n, v; void main() { float f = pow(abs(dot(normalize(n), normalize(v))), 1.6) * pow(1.0 - clamp(along, 0.0, 1.0), 1.7); gl_FragColor = vec4(lamp * f * 0.075, 1.0); }',
  })), n);
  const o = new THREE.Object3D();
  items.forEach((it, i) => {
    const a = it.art.angle, from = new THREE.Vector3(tr * Math.cos(a), HALL.lamp, tr * Math.sin(a)), to = new THREE.Vector3(R * Math.cos(a), AIM, R * Math.sin(a));
    o.position.copy(from); o.lookAt(to); o.updateMatrix(); beam.setMatrixAt(i, o.matrix);
    over.push(tint(new THREE.CylinderGeometry(0.052, 0.052, 0.17, 14).rotateX(Math.PI / 2).applyMatrix4(o.matrix), '#0a0a0a'));
    // the lit lens; not on phones, where one would sit in the menu and look like a stray mark
    o.translateZ(0.088); o.updateMatrix(); if (!phone) over.push(tint(new THREE.CircleGeometry(0.042, 16).applyMatrix4(o.matrix), '#fff3dc'));
  });
  beam.frustumCulled = false;
  group.add(new THREE.Mesh(keep(mergeGeometries(over)), keep(new THREE.MeshBasicMaterial({ vertexColors: true, toneMapped: false, side: THREE.DoubleSide }))), beam);

  /* ---- benches: dark, low, upholstered ---- */
  if (!phone) {
    const nb = Math.max(3, Math.round((2 * Math.PI * R * 0.52) / 6.5)), mat = new THREE.Matrix4(), q = new THREE.Quaternion(), one = new THREE.Vector3(1, 1, 1), up = new THREE.Vector3(0, 1, 0);
    const seat = new RoundedBoxGeometry(2.0, 0.16, 0.52, 4, 0.05), leg = new THREE.BoxGeometry(0.05, 0.28, 0.44), shade = new THREE.PlaneGeometry(2.9, 1.3).rotateX(-Math.PI / 2);
    const seats = [], legs = [], shades = [];
    for (let i = 0; i < nb; i++) {
      const a = ((i + 0.5) / nb) * Math.PI * 2, r = R * 0.52; q.setFromAxisAngle(up, -a + Math.PI / 2);
      const put = (g, x, y) => g.clone().translate(x, y, 0).applyMatrix4(mat.compose(new THREE.Vector3(r * Math.cos(a), 0, r * Math.sin(a)), q, one));
      seats.push(put(seat, 0, 0.36)); legs.push(put(leg, -0.8, 0.14), put(leg, 0.8, 0.14)); shades.push(put(shade, 0, 0.004));
    }
    const sh = canvas(256, 128), s2 = sh.getContext('2d'); s2.filter = 'blur(12px)'; s2.fillStyle = 'rgba(0,0,0,0.75)'; s2.fillRect(40, 34, 176, 60);
    const sm = new THREE.Mesh(keep(mergeGeometries(shades)), keep(new THREE.MeshBasicMaterial({ map: tex(sh), transparent: true, depthWrite: false, toneMapped: false }))); sm.renderOrder = -1;
    group.add(sm, new THREE.Mesh(keep(mergeGeometries([...seats.map((g) => tint(g, LOOK.bench)), ...legs.map((g) => tint(g, '#0c0c0c'))])), keep(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.6 }))));
  }
  return { group, dispose() { trash.forEach((x) => x.dispose()); } };
}
