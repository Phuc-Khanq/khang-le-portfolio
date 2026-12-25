// One renderer, one canvas, shared by every page (spec/SPEC-stage.md).
import * as THREE from 'three';

const TIERS = {
  high: { dpr: 1.75, shadows: true, shadowSize: 2048, aniso: 8, dof: true },
  medium: { dpr: 1.5, shadows: true, shadowSize: 1024, aniso: 4, dof: false },
  low: { dpr: 1, shadows: false, shadowSize: 512, aniso: 2, dof: false },
};
const SLOW_FRAME = 22;      // ms; frames slower than this for SLOW_FOR seconds drop a level
const SLOW_FOR = 2;

function guessTier(forced) {
  if (forced && TIERS[forced]) return forced;
  const coarse = matchMedia('(pointer: coarse)').matches;
  const cores = navigator.hardwareConcurrency || 4;
  const mem = navigator.deviceMemory || 4;
  if (coarse) return mem >= 6 && cores >= 6 ? 'medium' : 'low';
  return cores >= 8 ? 'high' : 'medium';
}

export function createStage(canvas, { quality, shot = false } = {}) {
  let renderer;
  try {
    renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true, powerPreference: 'high-performance', preserveDrawingBuffer: shot });
    renderer.setClearColor(0x000000, 0);   // the paper is CSS underneath, so its grain and light stay the same everywhere
  } catch (e) {
    document.documentElement.classList.add('no-gl');
    return null;
  }
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.debug.checkShaderErrors = new URLSearchParams(location.search).has('stats');   // asking after every effect makes the card stop and answer
  // ?stats counts draw calls over a whole frame (both passes): window.__stats()
  const stats = new URLSearchParams(location.search).has('stats');
  if (stats) { renderer.info.autoReset = false; window.__stats = () => ({ ...renderer.info.render, geometries: renderer.info.memory.geometries, textures: renderer.info.memory.textures }); }
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;

  let level = guessTier(quality);
  const forced = !!(quality && TIERS[quality]);
  const tier = { ...TIERS[level], level };
  function applyTier() {
    Object.assign(tier, TIERS[level], { level });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, tier.dpr));
    renderer.shadowMap.enabled = tier.shadows;
    resize();
  }

  let view = null;            // { scene, camera, update(dt, t) -> bool, resize(w, h), dispose() }
  let dirty = true;
  let frames = 0;
  let slowTime = 0;
  let last = performance.now();
  let running = true;
  let lost = false;
  const listeners = new Set();

  function resize() {
    const w = window.innerWidth, h = window.innerHeight;
    renderer.setSize(w, h, false);
    if (view && view.resize) view.resize(w, h);
    dirty = true;
  }

  function frame(now) {
    if (!running) return;
    requestAnimationFrame(frame);
    const dtMs = now - last;
    last = now;
    const dt = Math.min(0.05, dtMs / 1000);
    if (!view || lost) return;
    const moving = view.update ? view.update(dt, now / 1000) : false;
    if (moving || dirty) {
      if (stats) renderer.info.reset();
      if (view.render) view.render(); else renderer.render(view.scene, view.camera);
      frames++;
      dirty = false;
      for (const fn of listeners) fn(frames);
      // drop a level when the device can't keep up (never during stills, never when forced)
      if (!shot && !forced && level !== 'low' && document.visibilityState === 'visible') {
        slowTime = dtMs > SLOW_FRAME && dtMs < 250 ? slowTime + dtMs / 1000 : Math.max(0, slowTime - dtMs / 2000);
        if (slowTime > SLOW_FOR) { level = level === 'high' ? 'medium' : 'low'; slowTime = 0; applyTier(); }
      }
    }
  }

  canvas.addEventListener('webglcontextlost', (e) => { e.preventDefault(); lost = true; });
  canvas.addEventListener('webglcontextrestored', () => { lost = false; dirty = true; });
  window.addEventListener('resize', resize);
  applyTier();
  requestAnimationFrame(frame);

  return {
    THREE,
    renderer,
    tier,
    canvas,
    get frames() { return frames; },
    setView(v) {
      if (view && view.dispose) view.dispose();
      view = v;
      if (view) { resize(); }
      dirty = true;
    },
    invalidate() { dirty = true; },
    onFrame(fn) { listeners.add(fn); return () => listeners.delete(fn); },
    // render now and wait for the frame to land (used by stills)
    renderNow() { if (view) { if (stats) renderer.info.reset(); if (view.render) view.render(); else renderer.render(view.scene, view.camera); frames++; } },
  };
}
