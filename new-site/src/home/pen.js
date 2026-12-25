// Red pen (FACE-05): a hand-drawn circle around the sticker in view, a short arrow from its
// label, and the sticker's note in handwriting. Drawn in an SVG over the canvas.
import * as THREE from 'three';

const NS = 'http://www.w3.org/2000/svg';
const DRAW_TIME = 0.7;   // seconds to draw a mark

function el(name, attrs) { const e = document.createElementNS(NS, name); for (const k in attrs) e.setAttribute(k, attrs[k]); return e; }

// a pen circle: an ellipse drawn in one stroke that overshoots its start a little
function circlePath(cx, cy, rx, ry, seed) {
  let s = seed;
  const rnd = () => { s = (s * 9301 + 49297) % 233280; return s / 233280; };
  const pts = [];
  const start = -2.2 + rnd() * 0.6, turn = Math.PI * 2 * 1.08;
  const N = 28;
  for (let i = 0; i <= N; i++) {
    const t = i / N, a = start + turn * t;
    const wob = 1 + (rnd() - 0.5) * 0.06 + t * 0.07;
    pts.push([cx + Math.cos(a) * rx * wob, cy + Math.sin(a) * ry * wob]);
  }
  let d = `M${pts[0][0].toFixed(1)},${pts[0][1].toFixed(1)}`;
  for (let i = 1; i < pts.length - 1; i++) {
    const mx = (pts[i][0] + pts[i + 1][0]) / 2, my = (pts[i][1] + pts[i + 1][1]) / 2;
    d += ` Q${pts[i][0].toFixed(1)},${pts[i][1].toFixed(1)} ${mx.toFixed(1)},${my.toFixed(1)}`;
  }
  return d;
}

export function createPen(svg, { calm = false } = {}) {
  const ring = el('path', { d: '' });
  const arrow = el('path', { d: '' });
  const head = el('path', { d: '' });
  const note = el('text', {});
  svg.append(ring, arrow, head, note);
  let current = null, drawn = 0;
  const v = new THREE.Vector3();

  function project(p, camera, w, h) {
    v.copy(p).project(camera);
    return [(v.x * 0.5 + 0.5) * w, (-v.y * 0.5 + 0.5) * h, v.z];
  }

  function update(dt, pl, camera, labelRect, show, frozen) {
    const w = window.innerWidth, h = window.innerHeight;
    if (!pl || show < 0.5) {
      if (current) { current = null; drawn = 0; }
      svg.style.opacity = '0';
      return false;
    }
    if (current !== pl) { current = pl; drawn = calm || frozen ? 1 : 0; }
    drawn = Math.min(1, drawn + dt / DRAW_TIME);
    svg.style.opacity = String(Math.min(1, (show - 0.5) * 4));
    const c = project(pl.point(), camera, w, h);
    // screen radius from the sticker's size
    const camRight = new THREE.Vector3().setFromMatrixColumn(camera.matrixWorld, 0);
    const edge = project(pl.point().addScaledVector(camRight, Math.max(pl.width, pl.height) * 0.62), camera, w, h);
    const r = Math.max(24, Math.hypot(edge[0] - c[0], edge[1] - c[1]));
    const seed = pl.st.id.length * 131 + 7;
    ring.setAttribute('d', circlePath(c[0], c[1], r * 1.08, r * 0.94, seed));
    // arrow from the label toward the ring (wide layout, label to the right)
    if (labelRect && labelRect.left > c[0] + r) {
      const sx = labelRect.left - 14, sy = labelRect.top + Math.min(64, labelRect.height * 0.3);
      const ang = Math.atan2(sy - c[1], sx - c[0]);
      const ex = c[0] + Math.cos(ang) * r * 1.2, ey = c[1] + Math.sin(ang) * r * 1.12;
      const mx = (sx + ex) / 2, my = Math.min(sy, ey) - 40;
      arrow.setAttribute('d', `M${sx.toFixed(1)},${sy.toFixed(1)} Q${mx.toFixed(1)},${my.toFixed(1)} ${ex.toFixed(1)},${ey.toFixed(1)}`);
      const back = Math.atan2(my - ey, mx - ex);
      const L = 14;
      head.setAttribute('d', `M${(ex + Math.cos(back + 0.5) * L).toFixed(1)},${(ey + Math.sin(back + 0.5) * L).toFixed(1)} L${ex.toFixed(1)},${ey.toFixed(1)} L${(ex + Math.cos(back - 0.5) * L).toFixed(1)},${(ey + Math.sin(back - 0.5) * L).toFixed(1)}`);
    } else { arrow.setAttribute('d', ''); head.setAttribute('d', ''); }
    // the note sits above the ring, written at a slant
    note.textContent = pl.st.note || '';
    const nx = c[0] - r * 0.9, ny = c[1] - r * 1.2;
    note.setAttribute('x', nx.toFixed(1)); note.setAttribute('y', Math.max(70, ny).toFixed(1));
    note.setAttribute('transform', `rotate(-6 ${nx.toFixed(1)} ${ny.toFixed(1)})`);
    // draw-on
    for (const p of [ring, arrow, head]) {
      const len = p.getTotalLength ? p.getTotalLength() : 0;
      if (!len) continue;
      p.style.strokeDasharray = `${len}`;
      p.style.strokeDashoffset = `${len * (1 - drawn)}`;
    }
    note.style.opacity = String(Math.max(0, drawn * 1.6 - 0.6));
    return drawn < 1;
  }

  return { update };
}
