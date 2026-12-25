// A CD in its jewel case, at four times real size (a real case is 142 x 125 x 10 mm).
// The case can come off the wall, open on its hinge and hand out its disc (CD-01, CD-03).
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';

export const CASE = { w: 0.568, h: 0.5, tray: 0.026, lid: 0.009, spine: 0.03 };
export const DISC = { r: 0.24, hole: 0.03, t: 0.0048 };

let shared = null;
function sharedParts() {
  if (shared) return shared;
  const trayGeo = new RoundedBoxGeometry(CASE.w, CASE.h, CASE.tray, 3, 0.006);
  const spineGeo = new RoundedBoxGeometry(CASE.spine, CASE.h, CASE.tray + CASE.lid + 0.006, 2, 0.005);
  const lidW = CASE.w - CASE.spine;
  const lidGeo = new RoundedBoxGeometry(lidW, CASE.h, CASE.lid, 3, 0.0042);
  lidGeo.translate(lidW / 2, 0, 0);                       // hinge at the lid's left edge
  const coverGeo = new THREE.PlaneGeometry(lidW - 0.03, CASE.h - 0.03);
  coverGeo.translate(lidW / 2, 0, -CASE.lid / 2 - 0.0012); // just behind the clear lid
  // the booklet's inside page: the back of the cover, facing out of the lid's back
  const insideGeo = coverGeo.clone().rotateY(Math.PI);
  insideGeo.translate(lidW, 0, -(CASE.lid + 0.0024) - 0.0004);
  const hubGeo = new THREE.CylinderGeometry(0.07, 0.07, 0.006, 40).rotateX(Math.PI / 2);
  // the disc well: the tray's floor, a shade lighter than its black frame
  const wellGeo = new THREE.PlaneGeometry(CASE.w - CASE.spine - 0.05, CASE.h - 0.05);
  const ridges = new THREE.TorusGeometry(0.05, 0.004, 8, 40);
  shared = {
    trayGeo, spineGeo, lidGeo, coverGeo, insideGeo, hubGeo, ridges, wellGeo,
    wellMat: new THREE.MeshStandardMaterial({ color: '#2c2926', roughness: 0.55, metalness: 0 }),
    trayMat: new THREE.MeshPhysicalMaterial({ color: '#141414', roughness: 0.3, metalness: 0, clearcoat: 1, clearcoatRoughness: 0.12, envMapIntensity: 1.3 }),
    lidMat: new THREE.MeshPhysicalMaterial({
      color: '#ffffff', roughness: 0.03, metalness: 0, transparent: true, opacity: 0.2,
      clearcoat: 1, clearcoatRoughness: 0.02, envMapIntensity: 2.4, depthWrite: false, specularIntensity: 1,
    }),
    sheenTex: sheenTexture(),
    sheenGeo: new THREE.PlaneGeometry(lidW - 0.004, CASE.h - 0.004).translate(lidW / 2, 0, CASE.lid / 2 + 0.0006),
  };
  return shared;
}

export function makeCase(song, coverTex, insideTex) {
  const p = sharedParts();
  const root = new THREE.Group();           // sits on the wall; moves when the CD comes off it
  const body = new THREE.Group();           // tilts and turns as one
  root.add(body);
  const tray = new THREE.Mesh(p.trayGeo, p.trayMat);
  tray.position.z = CASE.tray / 2;
  const spine = new THREE.Mesh(p.spineGeo, p.trayMat);
  spine.position.set(-CASE.w / 2 + CASE.spine / 2, 0, (CASE.tray + CASE.lid) / 2);
  const hub = new THREE.Mesh(p.hubGeo, p.trayMat);
  hub.position.set(CASE.spine / 2, 0, CASE.tray + 0.002);
  const well = new THREE.Mesh(p.wellGeo, p.wellMat);
  well.position.set(CASE.spine / 2, 0, CASE.tray + 0.0008);
  const ring = new THREE.Mesh(p.ridges, p.trayMat);
  ring.position.set(CASE.spine / 2, 0, CASE.tray + 0.005);
  const hinge = new THREE.Group();          // the lid swings around this
  hinge.position.set(-CASE.w / 2 + CASE.spine, 0, CASE.tray + CASE.lid / 2 + 0.002);
  // lit, but with its own colour added back so the art reads as printed, not as a dark screen
  const coverMat = new THREE.MeshStandardMaterial({ map: coverTex, roughness: 0.55, metalness: 0, emissive: '#ffffff', emissiveMap: coverTex, emissiveIntensity: 0.4 });
  const cover = new THREE.Mesh(p.coverGeo, coverMat);
  // the insert is shown as printed (unlit), so its paper keeps the warm cream of the photo
  const inside = new THREE.Mesh(p.insideGeo, new THREE.MeshBasicMaterial({ map: insideTex, color: '#f6f4f0', toneMapped: false }));
  inside.visible = false;                   // only seen when the lid is open
  const lid = new THREE.Mesh(p.lidGeo, p.lidMat);
  lid.renderOrder = 3;
  // light caught on the clear lid: a soft diagonal streak and bright edges, shifted per case
  const sheenMap = p.sheenTex.clone();
  sheenMap.offset.set(((song.track || 1) * 0.137) % 0.3 - 0.15, 0);
  sheenMap.needsUpdate = true;
  const sheen = new THREE.Mesh(p.sheenGeo, new THREE.MeshBasicMaterial({ map: sheenMap, transparent: true, depthWrite: false, toneMapped: false }));
  sheen.renderOrder = 4;
  hinge.add(cover, inside, lid, sheen);
  body.add(tray, spine, well, hub, ring, hinge);
  for (const m of [tray, spine, cover]) { m.castShadow = false; m.receiveShadow = false; }
  // hit target for the pointer: the whole case, a little larger than it looks
  const hit = new THREE.Mesh(new THREE.BoxGeometry(CASE.w + 0.04, CASE.h + 0.04, 0.06), new THREE.MeshBasicMaterial({ visible: false }));
  hit.position.z = 0.03;
  root.add(hit);
  hit.userData.song = song;
  // the tray's inside (well, spindle) only shows once the lid is open; closed, it would fight the cover for depth
  well.visible = hub.visible = ring.visible = false;
  return { root, body, hinge, cover, inside, lid, sheen, hit, song, well, hub, ring, open: 0 };
}

// set the open amount 0..1 on a case (lid angle, booklet inside showing)
export function setOpen(c, t) {
  c.open = t;
  // opens flat, like a book on a table; slow off the latch, quick past upright, soft as it lands
  c.hinge.rotation.y = -Math.PI * easeInOut(t);
  c.inside.visible = t > 0.02;
  c.well.visible = c.hub.visible = c.ring.visible = t > 0.02;
}

function easeOut(t) { return 1 - Math.pow(1 - t, 3); }
function easeInOut(t) { return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2; }

// a ring whose uvs map the whole disc, so one face texture lines up across separate rings
function discRing(inner, outer, seg = 128) {
  const g = new THREE.RingGeometry(inner, outer, seg, 1);
  const pos = g.attributes.position, uv = g.attributes.uv;
  for (let i = 0; i < pos.count; i++) uv.setXY(i, pos.getX(i) / DISC.r / 2 + 0.5, pos.getY(i) / DISC.r / 2 + 0.5);
  return g;
}

// one disc, reused by whichever CD is open: the song's cover printed edge to edge (a picture
// disc), a thin bright rim, the clear stacking ring round the hole, the rainbow side underneath
export function makeDisc(renderer) {
  const group = new THREE.Group();
  const metal = new THREE.MeshPhysicalMaterial({
    color: '#e3e6ea', metalness: 1, roughness: 0.14,
    iridescence: 1, iridescenceIOR: 1.6, iridescenceThicknessRange: [180, 640],
    anisotropy: 0.85, anisotropyMap: grooveMap(), envMapIntensity: 2, side: THREE.DoubleSide,
  });
  const top = new THREE.Mesh(discRing(DISC.hole + 0.004, DISC.r - 0.0035), new THREE.MeshPhysicalMaterial({
    roughness: 0.38, metalness: 0, clearcoat: 0.8, clearcoatRoughness: 0.18, envMapIntensity: 0.9,
  }));
  top.position.z = DISC.t / 2;
  const band = new THREE.Mesh(discRing(DISC.r - 0.0035, DISC.r - 0.0005), metal);
  band.position.z = DISC.t / 2;
  const clear = new THREE.MeshPhysicalMaterial({ color: '#f4f6f8', transparent: true, opacity: 0.45, roughness: 0.04, metalness: 0, clearcoat: 1, envMapIntensity: 2 });
  const stack = new THREE.Mesh(new THREE.TorusGeometry(0.052, 0.0016, 8, 72), clear);
  stack.position.z = DISC.t / 2 + 0.0008;
  const bottom = new THREE.Mesh(discRing(DISC.hole, DISC.r).rotateY(Math.PI), metal);
  bottom.position.z = -DISC.t / 2;
  const rim = new THREE.Mesh(new THREE.CylinderGeometry(DISC.r, DISC.r, DISC.t, 128, 1, true).rotateX(Math.PI / 2),
    new THREE.MeshStandardMaterial({ color: '#cfd2d6', metalness: 1, roughness: 0.2 }));
  const innerRim = new THREE.Mesh(new THREE.CylinderGeometry(DISC.hole, DISC.hole, DISC.t, 48, 1, true).rotateX(Math.PI / 2), clear);
  group.add(top, band, stack, bottom, rim, innerRim);
  group.userData.face = top;
  return group;
}

// the streak of light on a clear lid
function sheenTexture() {
  const S = 512;
  const c = document.createElement('canvas'); c.width = S; c.height = S;
  const ctx = c.getContext('2d');
  ctx.save(); ctx.translate(S / 2, S / 2); ctx.rotate(-0.62);
  const g = ctx.createLinearGradient(-S * 0.12, 0, S * 0.12, 0);
  g.addColorStop(0, 'rgba(255,255,255,0)'); g.addColorStop(0.45, 'rgba(255,255,255,0.2)'); g.addColorStop(0.55, 'rgba(255,255,255,0.2)'); g.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = g; ctx.fillRect(-S * 0.12 - S * 0.18, -S, S * 0.24, S * 2);
  const g2 = ctx.createLinearGradient(-S * 0.05, 0, S * 0.05, 0);
  g2.addColorStop(0, 'rgba(255,255,255,0)'); g2.addColorStop(0.5, 'rgba(255,255,255,0.1)'); g2.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = g2; ctx.fillRect(S * 0.12, -S, S * 0.1, S * 2);
  ctx.restore();
  // edges catch the most light
  ctx.strokeStyle = 'rgba(255,255,255,0.45)'; ctx.lineWidth = 3;
  ctx.beginPath(); ctx.moveTo(4, 3); ctx.lineTo(S - 3, 3); ctx.lineTo(S - 3, S - 4); ctx.stroke();
  ctx.strokeStyle = 'rgba(255,255,255,0.16)';
  ctx.beginPath(); ctx.moveTo(3, 4); ctx.lineTo(3, S - 3); ctx.lineTo(S - 4, S - 3); ctx.stroke();
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = THREE.ClampToEdgeWrapping;
  return t;
}

// grooves run in circles: the anisotropy direction is tangential everywhere
function grooveMap() {
  const S = 256;
  const c = document.createElement('canvas'); c.width = S; c.height = S;
  const ctx = c.getContext('2d');
  const img = ctx.createImageData(S, S);
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
    const u = (x + 0.5) / S - 0.5, v = 0.5 - (y + 0.5) / S;
    const l = Math.hypot(u, v) || 1;
    const tx = -v / l, ty = u / l;
    const i = (y * S + x) * 4;
    img.data[i] = (tx * 0.5 + 0.5) * 255; img.data[i + 1] = (ty * 0.5 + 0.5) * 255; img.data[i + 2] = 255; img.data[i + 3] = 255;
  }
  ctx.putImageData(img, 0, 0);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.NoColorSpace;
  return t;
}
