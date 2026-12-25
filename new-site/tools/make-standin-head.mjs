#!/usr/bin/env node
/* ============================================================
   Stand-in head
   ------------------------------------------------------------
   Writes media/head/standin.glb: a stylised clay head that
   stands in for Khang's own head until he makes one (see
   "HOW TO MAKE YOUR 3D HEAD.md"). Short black hair with faded
   sides, dark rectangular glasses, black top, from his stage
   photo. Not a likeness, just the right silhouette.

   How: every part is a signed distance function (the sculpt),
   meshed with surface nets, snapped onto the surface, ambient
   occlusion baked into the vertex colours, then written as a
   GLB with meshopt compression.

   Units: head units. Chin at y = 0, crown near y = 1.06,
   face toward +z. The site rescales whatever it loads.

   Run:  node tools/make-standin-head.mjs        (about a minute)
   ============================================================ */

import { Document, NodeIO } from '@gltf-transform/core';
import { EXTMeshoptCompression, KHRMeshQuantization } from '@gltf-transform/extensions';
import { reorder, quantize } from '@gltf-transform/functions';
import { MeshoptEncoder, MeshoptSimplifier } from 'meshoptimizer';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const OUT = path.join(ROOT, 'media/head/standin.glb');
const FINE = Number(process.env.HEAD_RES || 1);   // 1 = normal, 0.7 = quick draft

const { abs, sqrt, min, max, sin, cos, floor, PI } = Math;
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const lerp = (a, b, t) => a + (b - a) * t;
const smooth = (a, b, v) => { const t = clamp((v - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };

/* ---------- distance helpers (scalar, no allocation) ---------- */

function sph(x, y, z, cx, cy, cz, r) {
  const dx = x - cx, dy = y - cy, dz = z - cz;
  return sqrt(dx * dx + dy * dy + dz * dz) - r;
}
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
// round cone, a to b, radius r1 at a and r2 at b (Inigo Quilez)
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
function rrect(px, py, bx, by, r) {
  const qx = abs(px) - bx + r, qy = abs(py) - by + r;
  return min(max(qx, qy), 0) + sqrt(max(qx, 0) ** 2 + max(qy, 0) ** 2) - r;
}
function torusY(x, y, z, R, r) { const q = sqrt(x * x + z * z) - R; return sqrt(q * q + y * y) - r; }
function smin(a, b, k) { const h = max(k - abs(a - b), 0) / k; return min(a, b) - h * h * k * 0.25; }
function smax(a, b, k) { return -smin(-a, -b, k); }

// cheap value noise for clay surface variation and colour mottling
function hash3(x, y, z) { let h = (x * 374761393 + y * 668265263 + z * 2147483647) | 0; h = (h ^ (h >>> 13)) * 1274126177; return ((h ^ (h >>> 16)) >>> 0) / 4294967295; }
function vnoise(x, y, z) {
  const xi = floor(x), yi = floor(y), zi = floor(z), xf = x - xi, yf = y - yi, zf = z - zi;
  const u = xf * xf * (3 - 2 * xf), v = yf * yf * (3 - 2 * yf), w = zf * zf * (3 - 2 * zf);
  const c = (a, b, c2) => hash3(xi + a, yi + b, zi + c2);
  return lerp(lerp(lerp(c(0, 0, 0), c(1, 0, 0), u), lerp(c(0, 1, 0), c(1, 1, 0), u), v),
              lerp(lerp(c(0, 0, 1), c(1, 0, 1), u), lerp(c(0, 1, 1), c(1, 1, 1), u), v), w);
}

/* ---------- the sculpt ---------- */

export const EYE = { x: 0.148, y: 0.516, z: 0.318, r: 0.083 };
const LID_UP = 0.021;   // where the upper lid's edge sits above the eye's centre
const LENS = { x: 0.158, y: 0.527, z: 0.468, hw: 0.114, hh: 0.077, rad: 0.032, wrap: 0.13 };

function ear(ax, y, z) {
  // ear-local frame: flares backwards, tilts a touch
  const cx = 0.41, cy = 0.47, cz = -0.03, a = 0.4;
  const px = ax - cx, pz = z - cz, py = y - cy;
  const lx = px * cos(a) - pz * sin(a), lz = px * sin(a) + pz * cos(a), ly = py;
  let d = ell(lx, ly, lz, 0, 0, 0, 0.04, 0.142, 0.094);
  d = smin(d, sph(lx, ly, lz, 0.004, -0.106, 0.008, 0.042), 0.03);            // lobe
  d = smax(d, -ell(lx, ly, lz, 0.03, 0.006, 0.008, 0.026, 0.092, 0.06), 0.012);  // bowl
  d = smin(d, ell(lx, ly, lz, 0.012, -0.012, -0.012, 0.016, 0.03, 0.02), 0.012);  // tragus ridge
  return d;
}

export function skin(x, y, z) {
  const ax = abs(x);
  let d = ell(x, y, z, 0, 0.608, -0.045, 0.405, 0.405, 0.455);                // cranium
  d = smin(d, ell(x, y, z, 0, 0.4, 0.085, 0.378, 0.37, 0.355), 0.12);         // face mass
  d = smin(d, ell(x, y, z, 0, 0.205, 0.092, 0.318, 0.21, 0.27), 0.11);        // jaw, round like his
  d = smin(d, sph(x, y, z, 0, 0.088, 0.222, 0.098), 0.09);                    // chin
  d = smin(d, ell(ax, y, z, 0.19, 0.318, 0.215, 0.168, 0.142, 0.15), 0.08);   // cheeks, lifted a little by the smile
  d = smin(d, ell(ax, y, z, 0.242, 0.447, 0.205, 0.10, 0.065, 0.11), 0.06);   // cheekbones
  d = smin(d, cap(ax, y, z, 0.0, 0.62, 0.318, 0.212, 0.613, 0.283, 0.05), 0.07); // brow ridge
  // eye sockets, then lids wrapped around the eyeballs
  d = smax(d, -ell(ax, y, z, EYE.x, EYE.y, EYE.z + 0.032, 0.104, 0.084, 0.09), 0.03);
  const ed = sph(ax, y, z, EYE.x, EYE.y, EYE.z, EYE.r + 0.0075);
  let upper = smax(abs(ed) - 0.0085, EYE.y + LID_UP + (ax - EYE.x) * 0.14 - y, 0.012);
  upper = smax(upper, EYE.z - 0.012 - z, 0.012);
  let lower = smax(abs(ed) - 0.0058, y - (EYE.y - 0.05 + (ax - EYE.x) * 0.05), 0.012);
  lower = smax(lower, EYE.z - 0.004 - z, 0.012);
  d = smin(d, upper, 0.02);
  d = smin(d, lower, 0.016);
  // nose
  d = smin(d, cap(x, y, z, 0, 0.565, 0.388, 0, 0.385, 0.447, 0.035), 0.05);
  d = smin(d, sph(x, y, z, 0, 0.345, 0.45, 0.058), 0.04);
  d = smin(d, sph(ax, y, z, 0.055, 0.322, 0.408, 0.042), 0.03);
  d = smax(d, -sph(ax, y, z, 0.029, 0.298, 0.447, 0.0165), 0.012);            // nostrils
  // mouth: calm, closed, a hint of a smile at the corners
  d = smin(d, ell(x, y, z, 0, 0.219, 0.37, 0.1, 0.029, 0.05), 0.03);
  d = smin(d, ell(x, y, z, 0, 0.171, 0.36, 0.087, 0.033, 0.05), 0.03);
  const smile = 0.02 * (ax / 0.1) * (ax / 0.1);
  d = smax(d, -ell(x, y - smile, z, 0, 0.196, 0.402, 0.106, 0.0052, 0.06), 0.006);
  d = smax(d, -sph(ax, y, z, 0.104, 0.214, 0.358, 0.012), 0.01);               // corners, turned up
  d = smax(d, -cap(x, y, z, 0, 0.292, 0.43, 0, 0.245, 0.418, 0.011), 0.02);    // philtrum
  d = smin(d, ear(ax, y, z), 0.035);
  d = smin(d, cap(x, y, z, 0, 0.14, -0.07, 0, -0.32, -0.085, 0.19), 0.09);   // neck
  // clay: the faintest unevenness, so it never reads as plastic
  d += (vnoise(x * 34, y * 34, z * 34) - 0.5) * 0.0013;
  return d;
}

// hair: a sculpted top with clumps swept forward; the sides are a fade (painted on skin)
const CLUMPS = [];
(function makeClumps() {
  const C = [0, 0.622, -0.04];
  let seed = 7;
  const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
  for (let row = 0; row < 3; row++) {
    const n = 11 + row;
    for (let i = 0; i < n; i++) {
      const s = (i / (n - 1)) * 2 - 1;
      const beta0 = s * 0.66 + (rnd() - 0.5) * 0.08;
      const a0 = -0.75 + row * 0.32 + (rnd() - 0.5) * 0.1;          // start behind the crown
      const a1 = 1.0 + (1 - abs(s)) * 0.1 + (rnd() - 0.5) * 0.12;    // end at the hairline, unevenly
      const sweep = 0.16 + (rnd() - 0.5) * 0.05;                      // forward and a bit to one side
      const pts = [];
      const K = 4;
      for (let k = 0; k <= K; k++) {
        const t = k / K;
        const a = lerp(a0, a1, t);
        const b = beta0 + sweep * t * t * (abs(s) < 0.7 ? 1 : 0.4);
        const lift = 0.47 + 0.04 * sin(PI * t) + 0.012 * (1 - abs(s)) + 0.03 * t * t;   // tips lift off the forehead
        const R = lift * (1 - 0.06 * abs(s));
        pts.push([C[0] + R * sin(b), C[1] + R * cos(a) * cos(b), C[2] + R * sin(a) * cos(b)]);
      }
      const r0 = 0.05 - row * 0.006 + (rnd() - 0.5) * 0.008;
      const segs = [];
      for (let k = 0; k < K; k++) {
        const ta = k / K, tb = (k + 1) / K;
        const ra = lerp(r0, 0.005, ta ** 1.25), rb = lerp(r0, 0.005, tb ** 1.25);
        segs.push([...pts[k], ...pts[k + 1], ra, rb]);
      }
      let bx0 = 9, by0 = 9, bz0 = 9, bx1 = -9, by1 = -9, bz1 = -9;
      for (const p of pts) { bx0 = min(bx0, p[0]); by0 = min(by0, p[1]); bz0 = min(bz0, p[2]); bx1 = max(bx1, p[0]); by1 = max(by1, p[1]); bz1 = max(bz1, p[2]); }
      const pad = r0 + 0.03;
      CLUMPS.push({ segs, box: [bx0 - pad, by0 - pad, bz0 - pad, bx1 + pad, by1 + pad, bz1 + pad] });
    }
  }
})();

function boxDist(x, y, z, b) {
  const dx = max(b[0] - x, 0, x - b[3]), dy = max(b[1] - y, 0, y - b[4]), dz = max(b[2] - z, 0, z - b[5]);
  return sqrt(dx * dx + dy * dy + dz * dz);
}

function brows(ax, y, z) {
  let d = rcone(ax, y, z, 0.058, 0.627, 0.392, 0.15, 0.647, 0.386, 0.019, 0.021);
  d = smin(d, rcone(ax, y, z, 0.15, 0.647, 0.386, 0.246, 0.631, 0.336, 0.021, 0.012), 0.02);
  return d;
}

// where the longer hair on top meets the fade: low over the forehead, higher at the sides, lower at the back
export function hairLine(x, z) {
  return 0.79 + 0.012 * smooth(0.3, 0.05, z) - 0.06 * smooth(-0.05, -0.42, z) - 0.012 * (x * x) / 0.16;
}

export function hair(x, y, z) {
  const above = y - hairLine(x, z);
  // a skull-hugging layer that thickens away from the line: no hat brim
  const t = 0.005 + 0.042 * smooth(0.0, 0.2, above);
  let d = ell(x, y, z, 0, 0.608, -0.045, 0.405 + t, 0.405 + t, 0.455 + t);
  // a rounder crown and a fuller front
  d = smin(d, ell(x, y, z, 0, 0.95, -0.02, 0.25, 0.13, 0.33), 0.12);
  d = smin(d, ell(x, y, z, 0.03, 0.9, 0.23, 0.24, 0.1, 0.17), 0.09);
  d = smax(d, -above, 0.01);
  // clumps give the sculpted strands and the uneven fringe
  let c = 1e9;
  for (const cl of CLUMPS) {
    if (boxDist(x, y, z, cl.box) > c + 0.03) continue;
    for (const s of cl.segs) c = smin(c, rcone(x, y, z, s[0], s[1], s[2], s[3], s[4], s[5], s[6], s[7]), 0.012);
  }
  d = smin(d + 0.008, c, 0.022);
  const comb = sin(x * 190 + vnoise(x * 9, y * 9, z * 9) * 7) * 0.0015;
  d += comb + (vnoise(x * 60, y * 60, z * 60) - 0.5) * 0.003;
  return min(d, brows(abs(x), y, z));
}

export function glasses(x, y, z) {
  const ax = abs(x);
  // front: two rounded-rectangle rims, wrapped a little around the face
  const px = ax - LENS.x, pz = z - LENS.z, py = y - LENS.y;
  const lx = px * cos(LENS.wrap) + pz * sin(LENS.wrap), lz = -px * sin(LENS.wrap) + pz * cos(LENS.wrap);
  const ring = abs(rrect(lx, py, LENS.hw, LENS.hh, LENS.rad)) - 0.0115;
  let d = smax(ring, abs(lz) - 0.0115, 0.004);
  // brow bar: thicker top edge, like his frames
  const top = smax(abs(py - LENS.hh + 0.006) - 0.012, abs(lx) - LENS.hw + 0.012, 0.004);
  d = smin(d, smax(top, abs(lz) - 0.013, 0.004), 0.006);
  d = smin(d, cap(x, y, z, -0.05, 0.548, 0.47, 0.05, 0.548, 0.47, 0.0085), 0.008); // bridge
  // hinges and arms back over the ears
  d = smin(d, cap(ax, y, z, 0.27, 0.565, 0.442, 0.282, 0.565, 0.41, 0.012), 0.006);
  d = smin(d, cap(ax, y, z, 0.282, 0.565, 0.41, 0.405, 0.556, 0.07, 0.0085), 0.006);
  d = smin(d, cap(ax, y, z, 0.405, 0.556, 0.07, 0.41, 0.5, -0.03, 0.0085), 0.01);
  return d;
}

export function lenses(x, y, z) {
  const ax = abs(x);
  const px = ax - LENS.x, pz = z - LENS.z, py = y - LENS.y;
  const lx = px * cos(LENS.wrap) + pz * sin(LENS.wrap), lz = -px * sin(LENS.wrap) + pz * cos(LENS.wrap);
  return smax(rrect(lx, py, LENS.hw - 0.006, LENS.hh - 0.006, LENS.rad - 0.004), abs(lz + 0.001) - 0.0028, 0.002);
}

export function shirt(x, y, z) {
  const ax = abs(x);
  let d = ell(x, y, z, 0, -0.54, -0.08, 0.8, 0.33, 0.34);
  // shoulders sloping off the neck, not puffed sleeves
  d = smin(d, ell(ax, y, z, 0.5, -0.45, -0.085, 0.27, 0.16, 0.25), 0.18);
  // the body below: an upright elliptic column that runs off the bottom of the screen
  const ex = x / 0.79, ez = (z + 0.085) / 0.36;
  const col = (sqrt(ex * ex + ez * ez) - 1) * 0.36;
  d = smin(d, smax(col, y + 0.62, 0.1), 0.16);
  d = smax(d, -cap(x, y, z, 0, -0.02, -0.066, 0, -0.36, -0.076, 0.2), 0.035);
  d = smin(d, torusY(x, y + 0.245, z + 0.072, 0.204, 0.031), 0.025);             // ribbed collar, hugging the neck
  d = smax(d, -1.66 - y, 0.02);
  // cloth: soft folds across the chest
  const fold = sin(x * 7.5 + y * 3.2 + vnoise(x * 3, y * 3, z * 3) * 4) * 0.007 + sin(x * 15 - y * 9) * 0.0025;
  d += fold * smooth(-0.22, -0.4, y) + (vnoise(x * 22, y * 22, z * 22) - 0.5) * 0.005 + (vnoise(x * 140, y * 140, z * 140) - 0.5) * 0.0012;
  return d;
}

function eyesSDF(x, y, z) { return sph(abs(x), y, z, EYE.x, EYE.y, EYE.z, EYE.r); }

function scene(x, y, z) {
  return min(skin(x, y, z), hair(x, y, z), glasses(x, y, z), shirt(x, y, z), eyesSDF(x, y, z));
}

/* ---------- colour ---------- */

const SKIN = [0.93, 0.69, 0.54], BLUSH = [0.9, 0.52, 0.44], LIP = [0.8, 0.44, 0.4], HAIR = [0.11, 0.095, 0.09], FADE = [0.25, 0.23, 0.23];
const SHIRT = [0.17, 0.165, 0.17], FRAME = [0.06, 0.055, 0.055];
const mix3 = (a, b, t) => [lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t)];
const lin = (c) => c.map((v) => Math.pow(clamp(v, 0, 1), 2.2));

export function skinColour(x, y, z) {
  const ax = abs(x);
  let c = SKIN;
  const mottle = (vnoise(x * 20, y * 20, z * 20) - 0.5) * 0.05;
  c = [c[0] + mottle, c[1] + mottle * 0.8, c[2] + mottle * 0.7];
  // warmth where clay is thin or blood is close: cheeks, nose tip, ears, lips
  const cheek = max(0, 1 - sph(ax, y, z, 0.2, 0.33, 0.33, 0) / 0.12);
  const nose = max(0, 1 - sph(x, y, z, 0, 0.35, 0.49, 0) / 0.07);
  const earW = max(0, 1 - sph(ax, y, z, 0.42, 0.47, -0.03, 0) / 0.13);
  c = mix3(c, BLUSH, clamp(cheek * 0.4 + nose * 0.45 + earW * 0.5, 0, 0.55));
  const lip = ell(x, y, z, 0, 0.195, 0.37, 0.1, 0.05, 0.07);
  c = mix3(c, LIP, smooth(0.012, -0.012, lip) * 0.9);
  // lash line: the upper lid's edge reads darker
  const lid = abs(sph(ax, y, z, EYE.x, EYE.y, EYE.z, EYE.r + 0.0085));
  const lidEdge = smooth(0.012, 0.0, abs(y - (EYE.y + LID_UP + (ax - EYE.x) * 0.14))) * smooth(0.02, 0.006, lid) * smooth(EYE.z - 0.02, EYE.z + 0.03, z);
  c = mix3(c, HAIR, clamp(lidEdge * 0.85, 0, 0.85));
  // the fade: short dark hair on the sides and back, darkest where it meets the top
  const line = hairLine(x, z);
  const side = clamp(smooth(0.2, 0.33, ax) * smooth(0.28, 0.12, z) + smooth(0.02, -0.2, z), 0, 1);
  const rise = smooth(0.52, line - 0.05, y);
  const behindEar = clamp(ell(ax, y, z, 0.425, 0.45, -0.03, 0.07, 0.125, 0.1) / 0.015, 0, 1);
  let fade = side * rise * behindEar;
  fade *= 0.85 + 0.3 * (vnoise(x * 110, y * 110, z * 110) - 0.5);
  c = mix3(c, mix3(FADE, HAIR, smooth(0.55, 1, rise)), clamp(fade * 1.15, 0, 0.94));
  return c;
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
  const corner = (c) => [c & 1, (c >> 1) & 1, (c >> 2) & 1];
  const CO = [...Array(8).keys()].map(corner);
  const v = new Float32Array(8);
  for (let k = 0; k < cz; k++) for (let j = 0; j < cy; j++) for (let i = 0; i < cx; i++) {
    let mask = 0;
    for (let c = 0; c < 8; c++) {
      const o = CO[c];
      v[c] = F[(i + o[0]) + nx * ((j + o[1]) + ny * (k + o[2]))];
      if (v[c] < 0) mask |= 1 << c;
    }
    if (mask === 0 || mask === 255) continue;
    let sx = 0, sy = 0, sz = 0, n = 0;
    for (const [a, b] of EDGES) {
      if ((v[a] < 0) === (v[b] < 0)) continue;
      const t = v[a] / (v[a] - v[b]);
      const A = CO[a], B = CO[b];
      sx += A[0] + (B[0] - A[0]) * t; sy += A[1] + (B[1] - A[1]) * t; sz += A[2] + (B[2] - A[2]) * t; n++;
    }
    cell[i + cx * (j + cy * k)] = pos.length / 3;
    pos.push(b0[0] + (i + sx / n) * res, b0[1] + (j + sy / n) * res, b0[2] + (k + sz / n) * res);
  }
  const idx = [];
  const C = (i, j, k) => cell[i + cx * (j + cy * k)];
  const quad = (a, b, c, d, flip) => {
    if (a < 0 || b < 0 || c < 0 || d < 0) return;
    if (flip) idx.push(a, c, b, a, d, c); else idx.push(a, b, c, a, c, d);
  };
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

function grad(sdf, x, y, z, h = 0.0012) {
  const gx = sdf(x + h, y, z) - sdf(x - h, y, z), gy = sdf(x, y + h, z) - sdf(x, y - h, z), gz = sdf(x, y, z + h) - sdf(x, y, z - h);
  const l = sqrt(gx * gx + gy * gy + gz * gz) || 1;
  return [gx / l, gy / l, gz / l];
}

function finish(name, sdf, m, colourFn, { simplifyTo = 0 } = {}) {
  let { pos, idx } = m;
  // snap vertices onto the surface (two Newton steps)
  for (let i = 0; i < pos.length; i += 3) {
    for (let it = 0; it < 2; it++) {
      const x = pos[i], y = pos[i + 1], z = pos[i + 2];
      const d = sdf(x, y, z), g = grad(sdf, x, y, z);
      pos[i] -= d * g[0]; pos[i + 1] -= d * g[1]; pos[i + 2] -= d * g[2];
    }
  }
  if (simplifyTo && idx.length / 3 > simplifyTo) {
    const target = simplifyTo * 3;
    const [out] = MeshoptSimplifier.simplify(idx, pos, 3, target, 0.001, ['LockBorder']);
    // compact the vertex buffer
    const remap = new Int32Array(pos.length / 3).fill(-1);
    const np = [];
    const ni = new Uint32Array(out.length);
    for (let i = 0; i < out.length; i++) {
      const v = out[i];
      if (remap[v] < 0) { remap[v] = np.length / 3; np.push(pos[v * 3], pos[v * 3 + 1], pos[v * 3 + 2]); }
      ni[i] = remap[v];
    }
    pos = new Float32Array(np); idx = ni;
  }
  const nrm = new Float32Array(pos.length), col = new Float32Array((pos.length / 3) * 4);
  for (let i = 0, c = 0; i < pos.length; i += 3, c += 4) {
    const x = pos[i], y = pos[i + 1], z = pos[i + 2];
    const g = grad(sdf, x, y, z);
    nrm[i] = g[0]; nrm[i + 1] = g[1]; nrm[i + 2] = g[2];
    // baked ambient occlusion against the whole scene (Inigo Quilez's normal-march AO)
    let occ = 0, sca = 1;
    for (let s = 1; s <= 6; s++) {
      const h = 0.006 + 0.022 * s;
      const dd = scene(x + g[0] * h, y + g[1] * h, z + g[2] * h);
      occ += (h - dd) * sca; sca *= 0.78;
    }
    const ao = clamp(1 - 2.1 * occ, 0.32, 1);
    const base = lin(colourFn(x, y, z));
    col[c] = base[0] * ao; col[c + 1] = base[1] * ao; col[c + 2] = base[2] * ao; col[c + 3] = ao; // alpha keeps raw AO
  }
  console.log(`  ${name}: ${pos.length / 3} vertices, ${idx.length / 3} triangles`);
  return { name, pos, nrm, col, idx };
}

function eyeball(side) {
  // a UV sphere with sclera, a large dark iris and a pupil painted in vertex colours
  const W = 48, H = 32, r = EYE.r;
  const pos = [], nrm = [], col = [], idx = [];
  for (let j = 0; j <= H; j++) {
    const th = (j / H) * PI;
    for (let i = 0; i <= W; i++) {
      const ph = (i / W) * 2 * PI;
      const nx = sin(th) * sin(ph), ny = cos(th), nz = sin(th) * cos(ph);
      pos.push(nx * r, ny * r, nz * r); nrm.push(nx, ny, nz);
      const ang = Math.acos(clamp(nz, -1, 1));          // angle from looking forward
      let c;
      if (ang < 0.17) c = [0.015, 0.012, 0.012];
      else if (ang < 0.43) {
        const t = (ang - 0.19) / 0.24;
        const fib = 0.5 + 0.5 * sin(Math.atan2(ny, nx) * 23);
        c = [lerp(0.2, 0.08, t) + fib * 0.035, lerp(0.12, 0.05, t) + fib * 0.022, lerp(0.08, 0.035, t) + fib * 0.012];
      } else {
        const limb = smooth(0.43, 0.52, ang);
        const vein = 0.02 * smooth(1.2, 1.7, ang);
        c = mix3([0.07, 0.05, 0.045], [0.9 - vein, 0.87 - vein * 2, 0.84 - vein * 2], limb);
      }
      const L = lin(c); col.push(L[0], L[1], L[2], 1);
    }
  }
  for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) {
    const a = j * (W + 1) + i, b = a + W + 1;
    idx.push(a, b, a + 1, b, b + 1, a + 1);
  }
  return { name: side, pos: new Float32Array(pos), nrm: new Float32Array(nrm), col: new Float32Array(col), idx: new Uint32Array(idx) };
}

/* ---------- write the GLB ---------- */

async function main() {
  const t0 = Date.now();
  await MeshoptSimplifier.ready;
  const R = (v) => v / FINE;
  console.log('Sculpting the stand-in head...');
  const parts = [];
  parts.push(finish('skin', skin, mesh(skin, [-0.5, -0.36, -0.54], [0.5, 1.09, 0.56], R(0.0062)), skinColour, { simplifyTo: 70000 }));
  parts.push(finish('hair', hair, mesh(hair, [-0.47, 0.57, -0.56], [0.47, 1.13, 0.52], R(0.0055)), () => HAIR, { simplifyTo: 45000 }));
  parts.push(finish('glasses', glasses, mesh(glasses, [-0.45, 0.44, -0.06], [0.45, 0.63, 0.5], R(0.0022)), () => FRAME, { simplifyTo: 26000 }));
  parts.push(finish('lenses', lenses, mesh(lenses, [-0.3, 0.43, 0.42], [0.3, 0.62, 0.51], R(0.0028)), () => [0.85, 0.9, 0.95], { simplifyTo: 3000 }));
  parts.push(finish('shirt', shirt, mesh(shirt, [-1.02, -1.7, -0.56], [1.02, -0.1, 0.4], R(0.012)), () => SHIRT, { simplifyTo: 18000 }));
  const eyeL = eyeball('eye_L'), eyeR = eyeball('eye_R');

  const doc = new Document();
  const buffer = doc.createBuffer();
  const scene = doc.createScene('standin');
  const root = doc.createNode('head');
  scene.addChild(root);
  const mats = {
    skin: doc.createMaterial('clay_skin').setBaseColorFactor([1, 1, 1, 1]).setRoughnessFactor(0.62).setMetallicFactor(0),
    hair: doc.createMaterial('clay_hair').setBaseColorFactor([1, 1, 1, 1]).setRoughnessFactor(0.55).setMetallicFactor(0),
    glasses: doc.createMaterial('frame').setBaseColorFactor([1, 1, 1, 1]).setRoughnessFactor(0.25).setMetallicFactor(0),
    lenses: doc.createMaterial('lens').setBaseColorFactor([1, 1, 1, 0.12]).setAlphaMode('BLEND').setRoughnessFactor(0.04).setMetallicFactor(0),
    shirt: doc.createMaterial('cloth').setBaseColorFactor([1, 1, 1, 1]).setRoughnessFactor(0.9).setMetallicFactor(0),
    eye: doc.createMaterial('eye').setBaseColorFactor([1, 1, 1, 1]).setRoughnessFactor(0.12).setMetallicFactor(0),
  };
  const add = (p, mat, t = [0, 0, 0]) => {
    const prim = doc.createPrimitive()
      .setAttribute('POSITION', doc.createAccessor().setType('VEC3').setArray(p.pos).setBuffer(buffer))
      .setAttribute('NORMAL', doc.createAccessor().setType('VEC3').setArray(p.nrm).setBuffer(buffer))
      .setAttribute('COLOR_0', doc.createAccessor().setType('VEC4').setArray(p.col).setBuffer(buffer))
      .setIndices(doc.createAccessor().setType('SCALAR').setArray(p.idx).setBuffer(buffer))
      .setMaterial(mat);
    const node = doc.createNode(p.name).setMesh(doc.createMesh(p.name).addPrimitive(prim)).setTranslation(t);
    root.addChild(node);
  };
  for (const p of parts) add(p, mats[p.name === 'skin' ? 'skin' : p.name]);
  add(eyeL, mats.eye, [-EYE.x, EYE.y, EYE.z]);
  add(eyeR, mats.eye, [EYE.x, EYE.y, EYE.z]);

  await MeshoptEncoder.ready;
  await doc.transform(reorder({ encoder: MeshoptEncoder }), quantize({ quantizePosition: 14, quantizeNormal: 10, quantizeColor: 8 }));
  doc.createExtension(EXTMeshoptCompression).setRequired(true).setEncoderOptions({ method: EXTMeshoptCompression.EncoderMethod.QUANTIZE });
  const io = new NodeIO().registerExtensions([EXTMeshoptCompression, KHRMeshQuantization]).registerDependencies({ 'meshopt.encoder': MeshoptEncoder });
  await io.write(OUT, doc);
  const { statSync } = await import('node:fs');
  console.log(`Wrote ${path.relative(ROOT, OUT)} (${(statSync(OUT).size / 1024).toFixed(0)} KB) in ${((Date.now() - t0) / 1000).toFixed(1)} s`);
}

if (import.meta.url === `file://${process.argv[1]}`) main().catch((e) => { console.error(e); process.exit(1); });
