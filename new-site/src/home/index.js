// Home: the head, its stickers and the scroll story (spec/SPEC-face.md).
import * as THREE from 'three';
import Lenis from 'lenis';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { BokehPass } from 'three/addons/postprocessing/BokehPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { loadHead, setupLights } from './head.js';
import { placeStickers, loadStickerImages } from './stickers.js';
import { layoutOf, fovFor, heroPose, outroPose, stopPose, applyStory } from './story.js';
import { createPen } from './pen.js';
import { esc } from '../content.js';
import { markReady } from '../shots.js';

const PAPER = '#e7e5e2';
const FACE_POINT = new THREE.Vector3(0, 0.5, 0.35);

// The same paper as the page behind it, lit a little from the upper right and darker at the
// edges. Everything the renderer draws goes through ACES tone mapping, so the paper is stored
// "before" tone mapping: each colour is run backwards through the curve, and the screen ends
// up showing exactly the CSS paper.
const ACES_IN = [[0.59719, 0.076, 0.0284], [0.35458, 0.90834, 0.13383], [0.04823, 0.01566, 0.83777]];
const ACES_OUT = [[1.60475, -0.10208, -0.00327], [-0.53108, 1.10813, -0.07276], [-0.07367, -0.00605, 1.07602]];
const mul3 = (M, v) => [0, 1, 2].map((i) => M[0][i] * v[0] + M[1][i] * v[1] + M[2][i] * v[2]);
function aces(c) {
  let v = mul3(ACES_IN, c.map((x) => x / 0.6));
  v = v.map((x) => (x * (x + 0.0245786) - 0.000090537) / (x * (0.983729 * x + 0.432951) + 0.238081));
  return mul3(ACES_OUT, v).map((x) => Math.min(1, Math.max(0, x)));
}
function unAces(target) {
  const x = target.slice();
  for (let i = 0; i < 40; i++) { const y = aces(x); for (let k = 0; k < 3; k++) x[k] *= target[k] / Math.max(1e-5, y[k]); }
  return x;
}
const toLinear = (c) => (c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4));

function paperTexture() {
  const W = 160, H = 100;
  const data = new Uint16Array(W * H * 4);
  const base = [231, 229, 226].map((v) => v / 255), lit = [238, 237, 234].map((v) => v / 255), edge = [60, 50, 40].map((v) => v / 255);
  for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) {
    const u = (i + 0.5) / W, v = 1 - (j + 0.5) / H;            // v = 0 at the top, as on the page
    // light from the upper right, the same gradients as body::before in site.css
    const dl = Math.hypot((u - 0.64) / 1.2, (v - 0.34) / 0.95) / 0.55;
    const tl = Math.max(0, 1 - dl);
    const de = Math.hypot((u - 0.5) / 1.4, (v - 0.45) / 1.2);
    const te = Math.min(1, Math.max(0, (de - 0.55) / 0.45)) * 0.1;
    let c = base.map((b, k) => b + (lit[k] - b) * tl);
    c = c.map((b, k) => b + (edge[k] - b) * te);
    const lin = unAces(c.map(toLinear));
    const o = (j * W + i) * 4;
    for (let k = 0; k < 3; k++) data[o + k] = THREE.DataUtils.toHalfFloat(lin[k]);
    data[o + 3] = THREE.DataUtils.toHalfFloat(1);
  }
  const t = new THREE.DataTexture(data, W, H, THREE.RGBAFormat, THREE.HalfFloatType);
  t.colorSpace = THREE.LinearSRGBColorSpace;
  t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearFilter;
  t.needsUpdate = true;
  return t;
}

function template(c) {
  const h = c.home || {};
  const featured = c.bySlug.get(h.featured) || c.songs[0];
  const stops = c.stickers.filter((s) => s.stop !== false && s.title);
  const link = (l) => (l && l.url ? `<a href="${esc(l.url)}"${/^https?:/.test(l.url) ? ' target="_blank" rel="noopener"' : ''}>${esc(l.label)}</a>` : '');
  const contact = [
    ...(c.social || []).filter((s) => s.url).map((s) => link({ label: s.platform === 'apple music' ? 'Apple Music' : s.platform[0].toUpperCase() + s.platform.slice(1), url: s.url })),
    c.site.email ? link({ label: c.site.email, url: 'mailto:' + c.site.email }) : '',
    c.site.phone ? link({ label: c.site.phone, url: 'tel:' + c.site.phone.replace(/[^+\d]/g, '') }) : '',
  ].filter(Boolean).join('');
  return `
  <div class="home">
    <section class="hero" aria-labelledby="hero-title">
      <h1 id="hero-title" class="hero-title">${esc(h.title || c.site.artistName)}</h1>
      <p class="hero-intro">${esc(h.intro || c.site.description)}</p>
      ${featured ? `<div class="hero-actions"><a class="play" href="#/works/${esc(featured.slug)}"><span class="play-disc" aria-hidden="true"></span>${esc(h.playLabel || 'Play ' + featured.title)}</a></div>` : ''}
      ${h.note ? `<p class="hero-note hand" aria-hidden="true">${esc(h.note)}<svg viewBox="0 0 90 60" aria-hidden="true"><path d="M80 6 C 70 30, 46 46, 10 50 M10 50 l 12 -10 M10 50 l 14 5" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"/></svg></p>` : ''}
    </section>
    <ol class="stops" aria-label="Résumé">
      ${stops.map((s) => `
      <li class="stop" data-id="${esc(s.id)}">
        <article class="label">
          ${s.period ? `<p class="label-period">${esc(s.period)}</p>` : ''}
          <h2 class="label-title">${esc(s.title)}</h2>
          ${s.subtitle ? `<p class="label-sub">${esc(s.subtitle)}</p>` : ''}
          ${(s.lines || []).filter(Boolean).length ? `<ul class="label-lines">${s.lines.filter(Boolean).map((l) => `<li>${esc(l)}</li>`).join('')}</ul>` : ''}
          ${(s.links || []).filter((l) => l && l.url).length ? `<p class="label-links">${s.links.map(link).join('')}</p>` : ''}
        </article>
      </li>`).join('')}
    </ol>
    <section class="home-outro" aria-labelledby="outro-title">
      <div class="outro-card">
        <h2 id="outro-title">${esc((h.outro && h.outro.title) || 'Now come and listen')}</h2>
        ${h.outro && h.outro.text ? `<p>${esc(h.outro.text)}</p>` : ''}
        <a class="play" href="#/works"><span class="play-disc" aria-hidden="true"></span>${esc((h.outro && h.outro.button) || 'Walk into the museum')}</a>
        ${contact ? `<p class="contact">${contact}</p>` : ''}
      </div>
    </section>
  </div>
  <svg class="pen" aria-hidden="true"></svg>`;
}

export async function mountHome(root, { content, stage, shot, calm }) {
  root.innerHTML = template(content);
  document.title = `${content.site.artistName} · ${content.site.givenName}`;
  const svg = root.querySelector('.pen');
  const stopEls = [...root.querySelectorAll('.stop')];
  const heroEl = root.querySelector('.hero');
  const outroEl = root.querySelector('.home-outro');
  const pen = createPen(svg, { calm });

  if (!stage) { document.documentElement.classList.add('is-ready'); stopEls.forEach((e) => e.style.setProperty('--show', 1)); return () => {}; }

  const { renderer } = stage;
  const scene = new THREE.Scene();
  // the paper, drawn in the scene too, so depth of field can blur the head against it cleanly
  scene.background = paperTexture();
  const camera = new THREE.PerspectiveCamera(26, innerWidth / innerHeight, 0.05, 60);
  let composer = null, bokeh = null;
  if (stage.tier.dof) {
    const size = renderer.getDrawingBufferSize(new THREE.Vector2());
    composer = new EffectComposer(renderer, new THREE.WebGLRenderTarget(size.x, size.y, { type: THREE.HalfFloatType, samples: 4 }));
    composer.addPass(new RenderPass(scene, camera));
    bokeh = new BokehPass(scene, camera, { focus: 4.5, aperture: 0.002, maxblur: 0.006 });
    composer.addPass(bokeh);
    composer.addPass(new OutputPass());
  }
  const lights = setupLights(scene, renderer, stage.tier);

  const fontsReady = Promise.all([
    document.fonts.load('700 100px "Playfair Display"'), document.fonts.load('800 100px Archivo'),
    document.fonts.load('600 40px Archivo'), document.fonts.load('400 100px "Grape Nuts"'),
  ]).catch(() => {});
  const [head, images] = await Promise.all([loadHead(content, stage.tier), loadStickerImages(content), fontsReady]);
  content._stickerImages = images;
  scene.add(head.group);
  const { placed } = placeStickers(content, head, renderer);
  const byId = new Map(placed.map((p) => [p.st.id, p]));
  const stops = stopEls.map((el) => ({ el, label: el.querySelector('.label'), pl: byId.get(el.dataset.id) }));

  let layout = layoutOf(innerWidth, innerHeight);
  let keys = [];
  function measure() {
    layout = layoutOf(innerWidth, innerHeight);
    camera.fov = fovFor(layout);
    camera.aspect = innerWidth / innerHeight;
    camera.updateProjectionMatrix();
    const top = (el) => el.getBoundingClientRect().top + window.scrollY;
    const maxY = Math.max(0, document.documentElement.scrollHeight - innerHeight);
    keys = [{ y: 0, pose: heroPose(layout), stop: null }];
    for (const s of stops) {
      if (!s.pl) continue;
      const y = top(s.el) + s.el.offsetHeight / 2 - innerHeight / 2;
      keys.push({ y, pose: stopPose(s.pl, layout, camera), stop: s });
    }
    keys.push({ y: Math.min(maxY, top(outroEl) + outroEl.offsetHeight / 2 - innerHeight / 2), pose: outroPose(layout), stop: null });
    if (layout === 'tall') for (const s of stops) s.el.style.setProperty('--label-h', s.label.offsetHeight / 16 + 'rem');
  }
  measure();

  // pointer for the gaze; none on touch screens
  const pointer = { x: 0, y: 0, active: false };
  const onMove = (e) => { if (e.pointerType === 'touch') return; pointer.x = (e.clientX / innerWidth) * 2 - 1; pointer.y = -((e.clientY / innerHeight) * 2 - 1); pointer.active = true; };
  const onLeave = () => { pointer.active = false; };
  window.addEventListener('pointermove', onMove, { passive: true });
  document.addEventListener('pointerleave', onLeave);

  let lenis = null;
  if (!shot && !calm) lenis = new Lenis({ autoRaf: true, lerp: 0.085 });
  const scrollY = () => (lenis ? lenis.animatedScroll : window.scrollY);

  let lastY = -1, lastPose = '';
  let frozen = false;
  let shotTime = 0;

  function update(dt) {
    if (frozen) dt = 0;
    const y = scrollY();
    const at = applyStory(keys, y, camera);
    // labels: fully shown while the camera holds at their key
    let active = null, activeShow = 0;
    keys.forEach((k, i) => {
      if (!k.stop) return;
      const show = Math.max(0, 1 - Math.max(0, Math.abs(at - i) - 0.18) / 0.22);
      k.stop.el.style.setProperty('--show', show.toFixed(3));
      if (show > activeShow) { activeShow = show; active = k.stop; }
    });
    const headMoving = head.update(dt, pointer.active ? pointer : null, calm || frozen);
    if (bokeh) {
      // focus on the sticker in view, or on the face between stops
      const target = active && activeShow > 0.35 ? active.pl.point() : FACE_POINT;
      const fwd = new THREE.Vector3(); camera.getWorldDirection(fwd);
      const dist = target.clone().sub(camera.position).dot(fwd);
      const close = active ? activeShow : 0;
      bokeh.uniforms.focus.value = dist;
      bokeh.uniforms.aperture.value = THREE.MathUtils.lerp(0.0016, 0.016, close);
      bokeh.uniforms.maxblur.value = THREE.MathUtils.lerp(0.0025, 0.009, close);
    }
    const penMoving = pen.update(dt, active && active.pl, camera, active && active.label.getBoundingClientRect(), activeShow, frozen);
    const pose = camera.position.toArray().map((n) => n.toFixed(4)).join();
    const moved = pose !== lastPose || y !== lastY;
    lastPose = pose; lastY = y;
    return moved || headMoving || penMoving;
  }

  stage.setView({
    scene, camera, update,
    render: composer ? () => composer.render() : null,
    resize(w, h) { measure(); if (composer) composer.setSize(w, h); },
    dispose() {
      lights.dispose();
      scene.traverse((o) => { if (o.geometry) o.geometry.dispose(); if (o.material) { const m = o.material; if (m.map) m.map.dispose(); m.dispose(); } });
    },
  });
  document.documentElement.classList.add('is-ready');

  if (shot) {
    frozen = true;
    const i = shot.stop === 'hero' ? 0 : shot.stop === 'outro' ? keys.length - 1 : Math.min(keys.length - 2, Number(shot.stop));
    window.scrollTo(0, keys[i].y);
    measure();
    window.scrollTo(0, keys[i].y);
    // let the pen and labels settle into their drawn state, then mark the still ready
    await new Promise((r) => setTimeout(r, 400));
    stage.invalidate();
    markReady();
  }

  return () => {
    window.removeEventListener('pointermove', onMove);
    document.removeEventListener('pointerleave', onLeave);
    if (lenis) lenis.destroy();
    stage.setView(null);
  };
}
