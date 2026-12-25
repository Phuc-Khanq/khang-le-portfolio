// Where things hang and from where they are seen, and the surface an open CD lies on. The room itself is hall.js.
import * as THREE from 'three';

export const ROOM = { eye: 1.32, hang: 1.18 };   // metres

function canvas(w, h) { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; }

// The surface the open CD lies on, like the photo: warm brown with a faint fibre running across it.
// Drawn on a sheet that fills the view, so the canvas maps to the screen.
export function backdropTexture() {
  const W = 1024, H = 640;
  const c = canvas(W, H), ctx = c.getContext('2d');
  const img = ctx.createImageData(W, H), d = img.data;
  const base = [81, 54, 35];
  // coarse random values along x per row, so the fibre runs sideways
  const cols = 48, coarse = new Float32Array((cols + 1) * H);
  for (let i = 0; i < coarse.length; i++) coarse[i] = Math.random() - 0.5;
  for (let y = 0; y < H; y++) {
    const band = (Math.random() - 0.5) * 2.2;
    for (let x = 0; x < W; x++) {
      const u = (x / W) * cols, i0 = Math.floor(u), f = u - i0;
      const fib = coarse[y * (cols + 1) + i0] * (1 - f) + coarse[y * (cols + 1) + i0 + 1] * f;
      const nx = x / W - 0.5, ny = y / H - 0.5;
      const vig = 1 - 0.16 * (nx * nx + ny * ny) * 2;
      const n = fib * 8 + band * 1.4 + (Math.random() - 0.5) * 3;
      const k = (y * W + x) * 4;
      d[k] = base[0] * vig + n; d[k + 1] = base[1] * vig + n * 0.8; d[k + 2] = base[2] * vig + n * 0.6; d[k + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.minFilter = THREE.LinearFilter; t.generateMipmaps = false;
  return t;
}

// A soft shadow for something lying on that surface: a blurred dark rectangle on a clear sheet.
// The rectangle fills the middle INSET of the canvas; the rest is blur.
export const SHADOW_INSET = { x: 0.84, y: 0.74 };
export function shadowTexture() {
  const W = 512, H = 256;
  const c = canvas(W, H), ctx = c.getContext('2d');
  ctx.filter = 'blur(16px)';
  ctx.fillStyle = '#000';
  const w = W * SHADOW_INSET.x, h = H * SHADOW_INSET.y;
  ctx.fillRect((W - w) / 2, (H - h) / 2, w, h);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

// The disc's own shadow on the tray floor: a soft dark round.
export function roundShadowTexture() {
  const S = 256;
  const c = canvas(S, S), ctx = c.getContext('2d');
  ctx.filter = 'blur(10px)';
  ctx.fillStyle = '#000';
  ctx.beginPath(); ctx.arc(S / 2, S / 2, S * 0.4, 0, Math.PI * 2); ctx.fill();
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}
