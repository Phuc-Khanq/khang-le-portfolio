#!/usr/bin/env node
/* ============================================================
   Mascot figure
   ------------------------------------------------------------
   Writes media/mascot/mascot.glb: Khang's mascot (the boy from
   the 518 album art and his character sheet) as a figure:
   spiky hair, big round eyes (one behind a lens with a star),
   oversized hoodie with a bow collar, shorts, one prosthetic
   leg, thick socks, big round shoes, a chain with a pendant.

   The museum uses the whole figure as the statue in the middle
   of the room; the home page frames it from the chest up.

   Every part is its own mesh with plain (white) vertex colours
   carrying baked ambient occlusion, so the site paints each
   part from content.json (mascot.colors) without a rebuild.
   Only the open eye carries its pupil in vertex colours.

   How: signed distance functions (the sculpt), meshed with
   surface nets, snapped onto the surface, AO baked, written
   as a GLB with meshopt compression.

   Units: soles at y = 0, hair tips near y = 2.05, facing +z.
   Run:  node tools/make-mascot.mjs        (about a minute)
   ============================================================ */

import { Document, NodeIO } from '@gltf-transform/core';
import { EXTMeshoptCompression, KHRMeshQuantization } from '@gltf-transform/extensions';
import { reorder, quantize } from '@gltf-transform/functions';
import { MeshoptEncoder, MeshoptSimplifier } from 'meshoptimizer';
import { mkdirSync, statSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const OUT = path.join(ROOT, 'media/mascot/mascot.glb');
const FINE = Number(process.env.MASCOT_RES || 1);   // 1 = normal, 0.6 = quick draft

const { abs, sqrt, min, max, sin, cos, atan2, floor, PI } = Math;
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const lerp = (a, b, t) => a + (b - a) * t;
const smooth = (a, b, v) => { const t = clamp((v - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };

/* ---------- distance helpers ---------- */

function sph(x, y, z, cx, cy, cz, r) { const dx = x - cx, dy = y - cy, dz = z - cz; return sqrt(dx * dx + dy * dy + dz * dz) - r; }
function ell(x, y, z, cx, cy, cz, rx, ry, rz) {
  const dx = x - cx, dy = y - cy, dz = z - cz;
  const k0 = sqrt((dx / rx) ** 2 + (dy / ry) ** 2 + (dz / rz) ** 2);
  const k1 = sqrt((dx / (rx * rx)) ** 2 + (dy / (ry * ry)) ** 2 + (dz / (rz * rz)) ** 2);
  return k1 === 0 ? -min(rx, ry, rz) : (k0 * (k0 - 1)) / k1;
}
function cap(x, y, z, ax, ay, az, bx, by, bz, r) {
  const pax = x - ax, pay = y - ay, paz = z - az, bax = bx - ax, bay = by - ay, baz = bz - az;
  const h = clamp((pax * bax + pay * bay + paz * baz) / (bax * bax + bay * bay + baz * baz), 0, 1);
  const dx = pax - bax * h, dy = pay - bay * h, dz = paz - baz * h;
  return sqrt(dx * dx + dy * dy + dz * dz) - r;
}
function rcone(x, y, z, ax, ay, az, bx, by, bz, r1, r2) {
  const bax = bx - ax, bay = by - ay, baz = bz - az;
  const l2 = bax * bax + bay * bay + baz * baz, rr = r1 - r2, a2 = l2 - rr * rr, il2 = 1 / l2;
  const pax = x - ax, pay = y - ay, paz = z - az;
  const yv = pax * bax + pay * bay + paz * baz, zv = yv - l2;
  const cx = pax * l2 - bax * yv, cy = pay * l2 - bay * yv, cz = paz * l2 - baz * yv;
  const x2 = cx * cx + cy * cy + cz * cz, y2 = yv * yv * l2, z2 = zv * zv * l2;
  const k = Math.sign(rr) * rr * rr * x2;
  if (Math.sign(zv) * a2 * z2 > k) return sqrt(x2 + z2) * il2 - r2;
  if (Math.sign(yv) * a2 * y2 < k) return sqrt(x2 + y2) * il2 - r1;
  return (sqrt(x2 * a2 * il2) + yv * rr) * il2 - r1;
}
function rbox(x, y, z, bx, by, bz, r) {
  const qx = abs(x) - bx + r, qy = abs(y) - by + r, qz = abs(z) - bz + r;
  return sqrt(max(qx, 0) ** 2 + max(qy, 0) ** 2 + max(qz, 0) ** 2) + min(max(qx, max(qy, qz)), 0) - r;
}
function smin(a, b, k) { const h = max(k - abs(a - b), 0) / k; return min(a, b) - h * h * k * 0.25; }
function smax(a, b, k) { return -smin(-a, -b, k); }
// 2D five-point star (Inigo Quilez), radius r, inner ratio rf
function star2(px, py, r, rf) {
  const k1x = 0.809016994375, k1y = -0.587785252292, k2x = -k1x, k2y = k1y;
  px = abs(px);
  let d = k1x * px + k1y * py; let t = 2 * max(d, 0); px -= t * k1x; py -= t * k1y;
  d = k2x * px + k2y * py; t = 2 * max(d, 0); px -= t * k2x; py -= t * k2y;
  px = abs(px); py -= r;
  const bax = rf * -k1y, bay = rf * k1x - 1;   // ba = rf*(-k1.y, k1.x) - (0, 1)
  const h = clamp((px * bax + py * bay) / (bax * bax + bay * bay), 0, r);
  const dx = px - bax * h, dy = py - bay * h;
  return sqrt(dx * dx + dy * dy) * Math.sign(py * bax - px * bay);
}
function hash3(x, y, z) { let h = (x * 374761393 + y * 668265263 + z * 2147483647) | 0; h = (h ^ (h >>> 13)) * 1274126177; return ((h ^ (h >>> 16)) >>> 0) / 4294967295; }
function vnoise(x, y, z) {
  const xi = floor(x), yi = floor(y), zi = floor(z), xf = x - xi, yf = y - yi, zf = z - zi;
  const u = xf * xf * (3 - 2 * xf), v = yf * yf * (3 - 2 * yf), w = zf * zf * (3 - 2 * zf);
  const c = (a, b, c2) => hash3(xi + a, yi + b, zi + c2);
  return lerp(lerp(lerp(c(0, 0, 0), c(1, 0, 0), u), lerp(c(0, 1, 0), c(1, 1, 0), u), v),
              lerp(lerp(c(0, 0, 1), c(1, 0, 1), u), lerp(c(0, 1, 1), c(1, 1, 1), u), v), w);
}

/* ---------- the sculpt ---------- */

// the big round eyes sit half out of the face; the open eye is on the figure's right (viewer's left)
export const EYE = { x: 0.1, y: 1.648, z: 0.138, r: 0.1 };
export const LENS_SIDE = 1;    // +x: the eye behind the blue lens with the star

export function skin(x, y, z) {
  const ax = abs(x);
  // a wide soft head, fuller at the cheeks, a small chin
  let d = ell(x, y, z, 0, 1.62, -0.01, 0.262, 0.216, 0.205);
  // a full lower face: one soft round under the eyes (two cheeks would crease in the middle)
  d = smin(d, ell(x, y, z, 0, 1.522, 0.045, 0.205, 0.105, 0.135), 0.08);
  // ears: small round shells low on the sides
  d = smin(d, ell(ax, y, z, 0.266, 1.572, -0.012, 0.034, 0.06, 0.05), 0.03);
  d = smax(d, -ell(ax, y, z, 0.296, 1.572, -0.002, 0.012, 0.032, 0.026), 0.01);
  // neck, down into the collar
  d = smin(d, cap(x, y, z, 0, 1.24, -0.015, 0, 1.43, -0.015, 0.043), 0.04);
  // the hollows the eyes sit in, so their edges sink into the face
  d = smax(d, -sph(ax, y, z, EYE.x, EYE.y, EYE.z + 0.004, EYE.r - 0.006), 0.012);
  return d;
}

// hair: a big mop with spikes on top, at the sides and the back, and a jagged fringe
const SPIKES = [
  // [base x,y,z, tip x,y,z, r base, r tip]
  [0.0, 1.88, -0.02, 0.015, 2.045, -0.03, 0.062, 0.008],
  [-0.1, 1.87, -0.0, -0.17, 1.995, -0.015, 0.052, 0.007],
  [0.11, 1.86, -0.03, 0.195, 1.975, -0.045, 0.05, 0.007],
  [-0.05, 1.86, 0.09, -0.06, 1.975, 0.13, 0.045, 0.007],
  [0.06, 1.85, 0.1, 0.09, 1.95, 0.15, 0.04, 0.007],
  [-0.265, 1.73, 0.03, -0.37, 1.695, 0.04, 0.056, 0.008],
  [0.27, 1.75, 0.01, 0.38, 1.735, 0.0, 0.054, 0.008],
  [-0.262, 1.63, -0.05, -0.34, 1.555, -0.065, 0.05, 0.007],
  [0.266, 1.64, -0.06, 0.335, 1.565, -0.08, 0.048, 0.007],
  [0.0, 1.71, -0.24, 0.0, 1.62, -0.335, 0.06, 0.008],
  [-0.14, 1.68, -0.21, -0.2, 1.59, -0.29, 0.052, 0.007],
  [0.14, 1.68, -0.21, 0.205, 1.6, -0.285, 0.052, 0.007],
  [-0.1, 1.8, -0.2, -0.15, 1.87, -0.3, 0.05, 0.007],
  [0.08, 1.82, -0.2, 0.12, 1.9, -0.3, 0.05, 0.007],
  // the fringe: a few uneven points over the forehead, down to the tops of the eyes
  [-0.17, 1.8, 0.16, -0.2, 1.73, 0.2, 0.04, 0.005],
  [-0.045, 1.81, 0.19, -0.03, 1.745, 0.228, 0.036, 0.005],
  [0.1, 1.8, 0.18, 0.135, 1.738, 0.218, 0.038, 0.005],
];
export function hair(x, y, z) {
  let d = ell(x, y, z, 0, 1.738, -0.035, 0.292, 0.19, 0.262);
  // the back of the mop comes down to the nape
  d = smin(d, ell(x, y, z, 0, 1.6, -0.1, 0.282, 0.2, 0.18), 0.06);
  // keep it off the face: the hairline is low at the back, at the brow in front
  const front = smooth(-0.06, 0.2, z);
  const line = lerp(1.43, 1.752, front) + 0.035 * smooth(0.16, 0.27, abs(x)) * front;
  d = smax(d, line - y, 0.035);
  for (const s of SPIKES) d = smin(d, rcone(x, y, z, s[0], s[1], s[2], s[3], s[4], s[5], s[6], s[7]), 0.032);
  // clumps: soft grooves so it reads as hair, not a helmet (none at the crown, where they'd pinch)
  const rad = smooth(0.03, 0.1, sqrt(x * x + z * z));
  const ang = atan2(z, x);
  const g = 0.006 * (vnoise(x * 24, y * 9, z * 24) - 0.5) + rad * (0.0035 * sin(ang * 14 + y * 6) + 0.0016 * sin(ang * 47 + y * 21 + 2.0 * vnoise(x * 9, y * 4, z * 9)));
  return d + g;
}

export function hoodie(x, y, z) {
  const ax = abs(x);
  // the body: a soft box, a touch fuller toward the hem
  const t = clamp((1.3 - y) / 0.55, 0, 1);
  let d = rbox(x, y - 1.03, z, lerp(0.2, 0.222, t), 0.29, lerp(0.15, 0.158, t), 0.08);
  // round shoulders
  d = smin(d, ell(ax, y, z, 0.165, 1.235, -0.005, 0.095, 0.085, 0.135), 0.05);
  // the sleeves: wide bells hanging from the shoulders past the hips, hands hidden inside
  d = smin(d, rcone(ax, y, z, 0.2, 1.225, 0.0, 0.312, 0.865, 0.03, 0.088, 0.122), 0.045);
  // ribbed cuffs and the opening at the end of each sleeve
  d = smin(d, rcone(ax, y, z, 0.318, 0.845, 0.032, 0.326, 0.81, 0.034, 0.112, 0.108), 0.012);
  d = smax(d, -ell(ax, y, z, 0.33, 0.79, 0.036, 0.083, 0.04, 0.083), 0.012);
  // the ribbed hem band
  d = smin(d, rbox(x, y - 0.772, z, 0.214, 0.034, 0.152, 0.032), 0.012);
  d -= 0.0022 * smooth(0.74, 0.75, y) * (1 - smooth(0.8, 0.81, y)) * sin(x * 260);
  // the front pocket: a low raised panel with a soft edge
  d = smin(d, rbox(x, y - 0.9, z - 0.15, 0.13, 0.07, 0.012, 0.01), 0.014);
  // the hood lying on the shoulders at the back
  d = smin(d, ell(x, y, z, 0, 1.3, -0.105, 0.168, 0.08, 0.11), 0.04);
  // the neck hole
  d = smax(d, -cap(x, y, z, 0, 1.18, -0.015, 0, 1.5, -0.015, 0.05), 0.02);
  // soft fabric folds
  d += 0.003 * (vnoise(x * 18, y * 30, z * 18) - 0.5);
  return d;
}

function bowLobe(ax, y, z) {
  // a flattened lobe tilted up and out, like the points of a big collar bow
  const dx = ax - 0.07, dy = y - 1.322, c = cos(0.45), s = sin(0.45);
  const u = c * dx + s * dy, v = -s * dx + c * dy;
  return ell(u, v, z, 0, 0, 0.118, 0.074, 0.044, 0.03);
}
export function bow(x, y, z) {
  const ax = abs(x);
  return smin(bowLobe(ax, y, z), ell(x, y, z, 0, 1.31, 0.135, 0.03, 0.03, 0.024), 0.016);
}

export function shorts(x, y, z) {
  const t = clamp((0.8 - y) / 0.3, 0, 1);    // 0 at the waist, 1 at the hem
  let d = rbox(x, y - 0.655, z, lerp(0.198, 0.245, t), 0.15, lerp(0.142, 0.165, t), 0.05);
  d = smax(d, -rbox(x, y - 0.5, z, 0.016, 0.07, 0.3, 0.01), 0.02);     // split between the legs
  d += 0.0025 * (vnoise(x * 22, y * 22, z * 22) - 0.5);
  return d;
}

export function leg(x, y, z) {                 // the figure's right leg (viewer's left)
  return cap(x, y, z, -0.088, 0.26, 0.0, -0.088, 0.56, 0.0, 0.031);
}
export function prosthetic(x, y, z) {          // the other leg: a metal shin with a knee ring and a socket
  const px = x - 0.088;
  let d = cap(px, y, z, 0, 0.26, 0.0, 0, 0.52, 0.0, 0.023);
  const q = sqrt(px * px + z * z) - 0.027, ky = y - 0.425;
  d = min(d, sqrt(q * q + ky * ky) - 0.009);
  d = min(d, cap(px, y, z, 0, 0.47, 0, 0, 0.56, 0, 0.037));
  d = min(d, cap(px, y, z, 0, 0.28, 0, 0, 0.31, 0, 0.032));
  return d;
}
export function socks(x, y, z) {
  const ax = abs(x);
  let d = cap(ax, y, z, 0.092, 0.17, 0.012, 0.092, 0.285, 0.0, 0.058);
  d -= 0.0016 * sin(atan2(z, ax - 0.092) * 26) * smooth(0.2, 0.22, y);   // ribbing
  return d;
}
export function shoes(x, y, z) {
  const ax = abs(x);
  // fat round shoes, toes forward and a little out, flat soles
  let d = ell(ax, y, z, 0.108, 0.085, 0.075, 0.102, 0.09, 0.172);
  d = smin(d, ell(ax, y, z, 0.098, 0.1, -0.025, 0.088, 0.09, 0.1), 0.04);
  d = smax(d, -y, 0.012);
  // a line where the sole meets the upper
  d -= 0.0028 * smooth(0.035, 0.03, y) * smooth(0.012, 0.02, y);
  return d;
}

// the chain: hangs from the neck behind the bow, down the chest to the pendant
const CHAIN = [];
for (let i = 0; i <= 40; i++) {
  const s = -1 + (2 * i) / 40;
  CHAIN.push([0.078 * s, 1.15 + 0.17 * s * s, 0.164 - 0.085 * smooth(0.62, 1, abs(s))]);
}
export function chain(x, y, z) {
  let d = 1e9;
  for (let i = 0; i < CHAIN.length - 1; i++) {
    const a = CHAIN[i], b = CHAIN[i + 1];
    d = min(d, cap(x, y, z, a[0], a[1], a[2], b[0], b[1], b[2], 0.0048));
  }
  // links: a slight bead along it
  return d - 0.0012 * (0.5 + 0.5 * sin((y * 900 + x * 700)));
}
export function pendant(x, y, z) {
  // a diamond with a zigzag cut, like the bolt on the sheet; thick enough to catch the light
  const px = x, py = y - 1.115, pz = z - 0.174;
  const rh = abs(px) / 0.027 + abs(py) / 0.036 - 1;          // rhombus, scaled
  let d2 = rh * 0.02;
  const zig = abs(py + 0.35 * px - 0.002) - 0.003;           // the slanted cut through it
  d2 = max(d2, -zig);
  return max(d2, abs(pz) - 0.006) - 0.0015;
}
export function star(x, y, z) {
  // a raised white star on the lens, following the eye's curve
  const ex = x - EYE.x * LENS_SIDE, ey = y - EYE.y - 0.002, ez = z - EYE.z;
  const shell = abs(sqrt(ex * ex + ey * ey + ez * ez) - (EYE.r + 0.0035)) - 0.0042;
  const s = star2(ex + 0.004, ey + 0.002, 0.052, 0.44) - 0.002;
  return max(max(shell, s), -ez);
}
const GAZE = (() => { const lx = -0.2, ly = -0.06; return [lx, ly, sqrt(1 - lx * lx - ly * ly)]; })();
export function pupil(x, y, z) {
  const ex = x + EYE.x * LENS_SIDE, ey = y - EYE.y, ez = z - EYE.z;
  const l = sqrt(ex * ex + ey * ey + ez * ez) || 1;
  const shell = abs(l - (EYE.r + 0.0022)) - 0.0028;
  const ang = Math.acos(clamp((ex * GAZE[0] + ey * GAZE[1] + ez * GAZE[2]) / l, -1, 1));
  return max(shell, (ang - 0.37) * EYE.r);
}
export function earrings(x, y, z) {
  const ax = abs(x) - 0.283, py = y - 1.5, pz = z - 0.0;
  const q = sqrt(py * py + pz * pz) - 0.021;
  return sqrt(q * q + ax * ax) - 0.0042;
}

// the mouth: a small smirk (the right corner, as people see him, lifts), sunk half into the face
const MOUTH = [];
function surfaceZ(x, y) { let z = 0.3; for (let i = 0; i < 60; i++) { const d = skin(x, y, z); z -= d; if (abs(d) < 1e-5) break; } return z; }
for (let i = 0; i <= 24; i++) {
  const x = -0.038 + (0.086 * i) / 24;
  const y = 1.468 + 5.5 * (x - 0.002) * (x - 0.002) + 0.16 * max(x - 0.01, 0);
  MOUTH.push([x, y, surfaceZ(x, y) - 0.0012]);
}
export function mouth(x, y, z) {
  let d = 1e9;
  for (let i = 0; i < MOUTH.length - 1; i++) {
    const a = MOUTH[i], b = MOUTH[i + 1], t = i / (MOUTH.length - 1);
    const r = 0.0042 * (0.55 + 0.45 * sin(PI * t));     // thinner at the corners
    d = min(d, cap(x, y, z, a[0], a[1], a[2], b[0], b[1], b[2], r));
  }
  return d;
}

function eyesSDF(x, y, z) { return sph(abs(x), y, z, EYE.x, EYE.y, EYE.z, EYE.r); }
function sceneAll(x, y, z) {
  return min(skin(x, y, z), hair(x, y, z), hoodie(x, y, z), bow(x, y, z), shorts(x, y, z), leg(x, y, z),
    prosthetic(x, y, z), socks(x, y, z), shoes(x, y, z), eyesSDF(x, y, z));
}

function skinTint(x, y, z) {
  const ax = abs(x);
  const cheek = Math.exp(-(((ax - 0.15) / 0.065) ** 2 + ((y - 1.49) / 0.045) ** 2)) * smooth(0, 0.1, z);
  const ear = Math.exp(-(((ax - 0.272) / 0.035) ** 2 + ((y - 1.572) / 0.06) ** 2));
  const w = clamp(cheek * 0.85 + ear * 0.6, 0, 1);
  const mott = 1 + 0.025 * (vnoise(x * 60, y * 60, z * 60) - 0.5);
  return [mott, mott * lerp(1, 0.86, w), mott * lerp(1, 0.84, w)];
}

/* ---------- meshing: surface nets ---------- */

function mesh(sdf, b0, b1, res) {
  const nx = Math.ceil((b1[0] - b0[0]) / res) + 1, ny = Math.ceil((b1[1] - b0[1]) / res) + 1, nz = Math.ceil((b1[2] - b0[2]) / res) + 1;
  const F = new Float32Array(nx * ny * nz);
  for (let k = 0; k < nz; k++) for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++)
    F[i + nx * (j + ny * k)] = sdf(b0[0] + i * res, b0[1] + j * res, b0[2] + k * res);
  const cx = nx - 1, cy = ny - 1, cz = nz - 1;
  const cell = new Int32Array(cx * cy * cz).fill(-1);
  const pos = [];
  const EDGES = [[0, 1], [2, 3], [4, 5], [6, 7], [0, 2], [1, 3], [4, 6], [5, 7], [0, 4], [1, 5], [2, 6], [3, 7]];
  const CO = [...Array(8).keys()].map((c) => [c & 1, (c >> 1) & 1, (c >> 2) & 1]);
  const v = new Float32Array(8);
  for (let k = 0; k < cz; k++) for (let j = 0; j < cy; j++) for (let i = 0; i < cx; i++) {
    let mask = 0;
    for (let c = 0; c < 8; c++) { const o = CO[c]; v[c] = F[(i + o[0]) + nx * ((j + o[1]) + ny * (k + o[2]))]; if (v[c] < 0) mask |= 1 << c; }
    if (mask === 0 || mask === 255) continue;
    let sx = 0, sy = 0, sz = 0, n = 0;
    for (const [a, b] of EDGES) {
      if ((v[a] < 0) === (v[b] < 0)) continue;
      const t = v[a] / (v[a] - v[b]); const A = CO[a], B = CO[b];
      sx += A[0] + (B[0] - A[0]) * t; sy += A[1] + (B[1] - A[1]) * t; sz += A[2] + (B[2] - A[2]) * t; n++;
    }
    cell[i + cx * (j + cy * k)] = pos.length / 3;
    pos.push(b0[0] + (i + sx / n) * res, b0[1] + (j + sy / n) * res, b0[2] + (k + sz / n) * res);
  }
  const idx = [];
  const C = (i, j, k) => cell[i + cx * (j + cy * k)];
  const quad = (a, b, c, d, flip) => { if (a < 0 || b < 0 || c < 0 || d < 0) return; if (flip) idx.push(a, c, b, a, d, c); else idx.push(a, b, c, a, c, d); };
  for (let k = 1; k < cz; k++) for (let j = 1; j < cy; j++) for (let i = 0; i < cx; i++) {
    const f0 = F[i + nx * (j + ny * k)], f1 = F[i + 1 + nx * (j + ny * k)];
    if ((f0 < 0) !== (f1 < 0)) quad(C(i, j - 1, k - 1), C(i, j, k - 1), C(i, j, k), C(i, j - 1, k), !(f0 < 0));
  }
  for (let k = 1; k < cz; k++) for (let j = 0; j < cy; j++) for (let i = 1; i < cx; i++) {
    const f0 = F[i + nx * (j + ny * k)], f1 = F[i + nx * (j + 1 + ny * k)];
    if ((f0 < 0) !== (f1 < 0)) quad(C(i - 1, j, k - 1), C(i - 1, j, k), C(i, j, k), C(i, j, k - 1), !(f0 < 0));
  }
  for (let k = 0; k < cz; k++) for (let j = 1; j < cy; j++) for (let i = 1; i < cx; i++) {
    const f0 = F[i + nx * (j + ny * k)], f1 = F[i + nx * (j + ny * (k + 1))];
    if ((f0 < 0) !== (f1 < 0)) quad(C(i - 1, j - 1, k), C(i, j - 1, k), C(i, j, k), C(i - 1, j, k), !(f0 < 0));
  }
  return { pos: new Float32Array(pos), idx: new Uint32Array(idx) };
}
function grad(sdf, x, y, z, h = 0.0008) {
  const gx = sdf(x + h, y, z) - sdf(x - h, y, z), gy = sdf(x, y + h, z) - sdf(x, y - h, z), gz = sdf(x, y, z + h) - sdf(x, y, z - h);
  const l = sqrt(gx * gx + gy * gy + gz * gz) || 1;
  return [gx / l, gy / l, gz / l];
}
function finish(name, sdf, m, { simplifyTo = 0, aoScale = 1, tint = null } = {}) {
  let { pos, idx } = m;
  for (let i = 0; i < pos.length; i += 3) for (let it = 0; it < 2; it++) {
    const x = pos[i], y = pos[i + 1], z = pos[i + 2];
    const d = sdf(x, y, z), g = grad(sdf, x, y, z);
    pos[i] -= d * g[0]; pos[i + 1] -= d * g[1]; pos[i + 2] -= d * g[2];
  }
  if (simplifyTo && idx.length / 3 > simplifyTo) {
    const [out] = MeshoptSimplifier.simplify(idx, pos, 3, simplifyTo * 3, 0.0008, ['LockBorder']);
    const remap = new Int32Array(pos.length / 3).fill(-1), np = [], ni = new Uint32Array(out.length);
    for (let i = 0; i < out.length; i++) { const v = out[i]; if (remap[v] < 0) { remap[v] = np.length / 3; np.push(pos[v * 3], pos[v * 3 + 1], pos[v * 3 + 2]); } ni[i] = remap[v]; }
    pos = new Float32Array(np); idx = ni;
  }
  const nrm = new Float32Array(pos.length), col = new Float32Array((pos.length / 3) * 4);
  for (let i = 0, c = 0; i < pos.length; i += 3, c += 4) {
    const x = pos[i], y = pos[i + 1], z = pos[i + 2];
    const g = grad(sdf, x, y, z);
    nrm[i] = g[0]; nrm[i + 1] = g[1]; nrm[i + 2] = g[2];
    // ambient occlusion against the whole figure (normal-march AO)
    let occ = 0, sca = 1;
    for (let s = 1; s <= 6; s++) { const h = (0.004 + 0.016 * s) * aoScale; occ += (h - sceneAll(x + g[0] * h, y + g[1] * h, z + g[2] * h)) * sca; sca *= 0.78; }
    const ao = clamp(1 - 2.4 * occ / aoScale, 0.28, 1);
    const t = tint ? tint(x, y, z) : [1, 1, 1];
    col[c] = ao * t[0]; col[c + 1] = ao * t[1]; col[c + 2] = ao * t[2]; col[c + 3] = 1;
  }
  console.log(`  ${name}: ${pos.length / 3} vertices, ${idx.length / 3} triangles`);
  return { name, pos, nrm, col, idx };
}

// UV-sphere eyeballs: the open one with its pupil painted in, the lens one plain (the site colours it)
function eyeball(name, pupil) {
  const W = 96, H = 64, r = EYE.r;
  const pos = [], nrm = [], col = [], idx = [];
  // the pupil looks a little toward the viewer's left and down, like the sheet
  for (let j = 0; j <= H; j++) {
    const th = (j / H) * PI;
    for (let i = 0; i <= W; i++) {
      const ph = (i / W) * 2 * PI;
      const nx = sin(th) * sin(ph), ny = cos(th), nz = sin(th) * cos(ph);
      pos.push(nx * r, ny * r, nz * r); nrm.push(nx, ny, nz);
      // a soft shade toward the back so the eye sits in the face (the pupil is its own mesh)
      const c = lerp(0.8, 1, smooth(-0.3, 0.4, nz));
      col.push(c, c, c, 1);
    }
  }
  for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) { const a = j * (W + 1) + i, b = a + W + 1; idx.push(a, b, a + 1, b, b + 1, a + 1); }
  return { name, pos: new Float32Array(pos), nrm: new Float32Array(nrm), col: new Float32Array(col), idx: new Uint32Array(idx) };
}

/* ---------- write the GLB ---------- */

async function main() {
  const t0 = Date.now();
  await MeshoptSimplifier.ready;
  const R = (v) => v / FINE;
  console.log('Sculpting the mascot...');
  const parts = [
    finish('skin', skin, mesh(skin, [-0.34, 1.18, -0.25], [0.34, 1.86, 0.25], R(0.0042)), { simplifyTo: 60000, tint: skinTint }),
    finish('mouth', mouth, mesh(mouth, [-0.05, 1.45, 0.1], [0.06, 1.5, 0.24], R(0.0009)), { simplifyTo: 2500 }),
    finish('hair', hair, mesh(hair, [-0.4, 1.38, -0.37], [0.4, 2.07, 0.27], R(0.0045)), { simplifyTo: 55000 }),
    finish('hoodie', hoodie, mesh(hoodie, [-0.47, 0.69, -0.24], [0.47, 1.4, 0.22], R(0.0055)), { simplifyTo: 40000, aoScale: 1.6 }),
    finish('bow', bow, mesh(bow, [-0.16, 1.25, 0.06], [0.16, 1.4, 0.18], R(0.0028)), { simplifyTo: 6000 }),
    finish('shorts', shorts, mesh(shorts, [-0.3, 0.46, -0.21], [0.3, 0.84, 0.21], R(0.0055)), { simplifyTo: 14000, aoScale: 1.4 }),
    finish('leg', leg, mesh(leg, [-0.13, 0.22, -0.045], [-0.045, 0.6, 0.045], R(0.003)), { simplifyTo: 3000 }),
    finish('prosthetic', prosthetic, mesh(prosthetic, [0.04, 0.22, -0.05], [0.136, 0.6, 0.05], R(0.0022)), { simplifyTo: 6000 }),
    finish('socks', socks, mesh(socks, [-0.16, 0.1, -0.07], [0.16, 0.35, 0.08], R(0.0035)), { simplifyTo: 8000 }),
    finish('shoes', shoes, mesh(shoes, [-0.23, -0.01, -0.14], [0.23, 0.2, 0.26], R(0.0045)), { simplifyTo: 16000 }),
    finish('chain', chain, mesh(chain, [-0.09, 1.13, 0.06], [0.09, 1.33, 0.175], R(0.0016)), { simplifyTo: 8000 }),
    finish('pendant', pendant, mesh(pendant, [-0.035, 1.07, 0.16], [0.035, 1.16, 0.19], R(0.0009)), { simplifyTo: 2000 }),
    finish('star', star, mesh(star, [EYE.x - 0.065, EYE.y - 0.065, EYE.z], [EYE.x + 0.065, EYE.y + 0.065, EYE.z + 0.115], R(0.0011)), { simplifyTo: 4000 }),
    finish('earrings', earrings, mesh(earrings, [-0.296, 1.468, -0.03], [0.296, 1.532, 0.03], R(0.0013)), { simplifyTo: 3000 }),
    finish('pupil', pupil, mesh(pupil, [-EYE.x - 0.07, EYE.y - 0.06, EYE.z + 0.04], [-EYE.x + 0.04, EYE.y + 0.05, EYE.z + 0.11], R(0.0009)), { simplifyTo: 3000 }),
  ];
  const eyeOpen = eyeball('eye_open', true), eyeLens = eyeball('eye_lens', false);

  const doc = new Document();
  const buffer = doc.createBuffer();
  const sceneNode = doc.createScene('mascot');
  const root = doc.createNode('mascot');
  sceneNode.addChild(root);
  const mats = {};
  const matFor = (name) => (mats[name] = mats[name] || doc.createMaterial(name).setBaseColorFactor([1, 1, 1, 1]).setRoughnessFactor(0.6).setMetallicFactor(0));
  const add = (p, t = [0, 0, 0]) => {
    const prim = doc.createPrimitive()
      .setAttribute('POSITION', doc.createAccessor().setType('VEC3').setArray(p.pos).setBuffer(buffer))
      .setAttribute('NORMAL', doc.createAccessor().setType('VEC3').setArray(p.nrm).setBuffer(buffer))
      .setAttribute('COLOR_0', doc.createAccessor().setType('VEC4').setArray(p.col).setBuffer(buffer))
      .setIndices(doc.createAccessor().setType('SCALAR').setArray(p.idx).setBuffer(buffer))
      .setMaterial(matFor(p.name));
    root.addChild(doc.createNode(p.name).setMesh(doc.createMesh(p.name).addPrimitive(prim)).setTranslation(t));
  };
  for (const p of parts) add(p);
  add(eyeOpen, [-EYE.x * LENS_SIDE, EYE.y, EYE.z]);
  add(eyeLens, [EYE.x * LENS_SIDE, EYE.y, EYE.z]);

  await MeshoptEncoder.ready;
  await doc.transform(reorder({ encoder: MeshoptEncoder }), quantize({ quantizePosition: 14, quantizeNormal: 10, quantizeColor: 8 }));
  doc.createExtension(EXTMeshoptCompression).setRequired(true).setEncoderOptions({ method: EXTMeshoptCompression.EncoderMethod.QUANTIZE });
  const io = new NodeIO().registerExtensions([EXTMeshoptCompression, KHRMeshQuantization]).registerDependencies({ 'meshopt.encoder': MeshoptEncoder });
  mkdirSync(path.dirname(OUT), { recursive: true });
  await io.write(OUT, doc);
  console.log(`Wrote ${path.relative(ROOT, OUT)} (${(statSync(OUT).size / 1024).toFixed(0)} KB) in ${((Date.now() - t0) / 1000).toFixed(1)} s`);
}

if (import.meta.url === `file://${process.argv[1]}`) main().catch((e) => { console.error(e); process.exit(1); });
