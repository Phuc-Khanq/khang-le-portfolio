// The scroll story (FACE-04, FACE-08): one camera key per stop; scrolling moves between keys,
// holding still around each key while its label is on screen.
import * as THREE from 'three';

const CENTRE = new THREE.Vector3(0, 0.5, 0);    // the camera orbits around this between stops
const UP = new THREE.Vector3(0, 1, 0);
const HOLD = 0.17;                              // fraction of each gap spent holding at either end

export function layoutOf(w, h) { return w / h > 1.02 ? 'wide' : 'tall'; }

export function fovFor(layout) { return layout === 'wide' ? 26 : 32; }

export function heroPose(layout) {
  return layout === 'wide'
    ? { pos: new THREE.Vector3(-0.5, 0.55, 5.0), target: new THREE.Vector3(-0.5, 0.34, 0) }
    : { pos: new THREE.Vector3(0, 0.04, 5.2), target: new THREE.Vector3(0, -0.06, 0) };   // the hoodie fills the bottom, under the light title
}

export function outroPose(layout) {
  return layout === 'wide'
    ? { pos: new THREE.Vector3(2.15, 0.78, 4.05), target: new THREE.Vector3(-0.62, 0.36, 0) }
    : { pos: new THREE.Vector3(-1.9, 0.9, 4.6), target: new THREE.Vector3(-0.1, 0.75, 0) };
}

const FACE = new THREE.Vector3(0, 0.36, 0.3);    // where "the face" is, for stops framed with it

export function stopPose(pl, layout, camera) {
  if (pl.st.frameWith === 'face') return withFacePose(pl, layout, camera);
  const p = pl.restPoint, n = pl.restNormal;
  const tanH = Math.tan(THREE.MathUtils.degToRad(camera.fov / 2));
  const size = Math.max(pl.width, pl.height);
  const frac = (layout === 'wide' ? 0.3 : 0.27) * (Math.abs(n.x) > 0.7 ? 0.8 : 1) * (Number(pl.st.zoom) || 1) * (pl.zoomScale || 1);
  const dist = size / (frac * 2 * tanH);
  // mostly along the surface normal, pulled toward the front and a little from above
  const dir = n.clone().add(new THREE.Vector3(0, 0.1, 0.75)).normalize();
  const pos = p.clone().addScaledVector(dir, dist);
  const fwd = p.clone().sub(pos).normalize();
  const right = fwd.clone().cross(UP).normalize();
  const camUp = right.clone().cross(fwd).normalize();
  const viewH = 2 * dist * tanH, viewW = viewH * camera.aspect;
  const shift = layout === 'wide' ? right.multiplyScalar(viewW * 0.17) : camUp.multiplyScalar(-viewH * 0.19);
  return { pos: pos.add(shift), target: p.clone().add(shift) };
}

function sph(v) {
  const d = v.clone().sub(CENTRE);
  const r = d.length();
  return { r, th: Math.atan2(d.x, d.z), ph: Math.asin(THREE.MathUtils.clamp(d.y / r, -1, 1)) };
}
function unsph(s, out) {
  return out.set(
    CENTRE.x + s.r * Math.cos(s.ph) * Math.sin(s.th),
    CENTRE.y + s.r * Math.sin(s.ph),
    CENTRE.z + s.r * Math.cos(s.ph) * Math.cos(s.th),
  );
}
function easeIO(t) { return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2; }
export function holdEase(u) { return easeIO(THREE.MathUtils.clamp((u - HOLD) / (1 - 2 * HOLD), 0, 1)); }

// keys: [{ y, pose }] sorted by scroll position. Writes the camera; returns the eased position
// along the story (key index + fraction) so the page can fade labels.
export function applyStory(keys, scrollY, camera) {
  if (!keys.length) return 0;
  let k = 0;
  while (k < keys.length - 2 && scrollY > keys[k + 1].y) k++;
  const a = keys[k], b = keys[Math.min(k + 1, keys.length - 1)];
  const span = Math.max(1, b.y - a.y);
  const u = THREE.MathUtils.clamp((scrollY - a.y) / span, 0, 1);
  const e = a === b ? 0 : holdEase(u);
  const sa = sph(a.pose.pos), sb = sph(b.pose.pos);
  let dth = sb.th - sa.th;
  if (dth > Math.PI) dth -= Math.PI * 2;
  if (dth < -Math.PI) dth += Math.PI * 2;
  // a little extra distance mid-move, so the camera breathes out between close-ups
  const breathe = Math.sin(Math.PI * e) * 0.12 * Math.min(sa.r, sb.r);
  unsph({ r: THREE.MathUtils.lerp(sa.r, sb.r, e) + breathe, th: sa.th + dth * e, ph: THREE.MathUtils.lerp(sa.ph, sb.ph, e) }, camera.position);
  const target = a.pose.target.clone().lerp(b.pose.target, e);
  camera.lookAt(target);
  return k + u;
}

// a sticker below the face (the chest) is framed together with the face, so the shot is a
// portrait with the sticker in it rather than a close-up of a black shirt
function withFacePose(pl, layout, camera) {
  const p = pl.restPoint;
  const tanH = Math.tan(THREE.MathUtils.degToRad(camera.fov / 2));
  const span = FACE.distanceTo(p) + 0.32;
  const dist = span / ((layout === 'wide' ? 0.8 : 0.62) * 2 * tanH);
  const mid = p.clone().lerp(FACE, 0.5);
  const dir = new THREE.Vector3(-0.28, 0.12, 1).normalize();
  const pos = mid.clone().addScaledVector(dir, dist);
  const fwd = mid.clone().sub(pos).normalize();
  const right = fwd.clone().cross(UP).normalize();
  const camUp = right.clone().cross(fwd).normalize();
  const viewH = 2 * dist * tanH, viewW = viewH * camera.aspect;
  const shift = layout === 'wide' ? right.multiplyScalar(viewW * 0.17) : camUp.multiplyScalar(-viewH * 0.16);
  return { pos: pos.add(shift), target: mid.add(shift) };
}
