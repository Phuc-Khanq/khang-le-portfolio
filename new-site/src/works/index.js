// Works: the museum walk and the CD player (spec/SPEC-museum.md, spec/SPEC-cd-player.md).
import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { ROOM, backdropTexture, shadowTexture, SHADOW_INSET, roundShadowTexture } from './room.js';
import { makeCase, makeDisc, setOpen, CASE, DISC } from './cd.js';
import { songLabel, titleCard, discFace, bookletInside } from './labels.js';
import { createWalk } from './walk.js';
import { createPlayer, PLAYING } from './player.js';
import { esc, trackLabel } from '../content.js';
import { markReady } from '../shots.js';
import { arriving } from '../door.js';
import { buildHall, AIR, PAPER_LIT, LIGHT } from './hall.js';

const TUNE = new URLSearchParams(location.search);   // tuning knobs for stills, e.g. ?scale=1.2&pitch=1.6
const knob = (k, d) => (TUNE.has(k) ? Number(TUNE.get(k)) : d);
const SCALE = knob('scale', 1.5);           // the cases are modelled at 4x real size; on the wall they hang at 6x
const PITCH_CD = knob('pitch', 1.5);        // metres of wall per CD (case, label, air)
const PITCH_CARD = knob('pitchCard', 1.65); // metres of wall per title card
const CARD_SCALE = innerWidth < innerHeight ? knob('pcard', 1.1) : knob('card', 1.4);   // phones: smaller, so they don't fill the narrow view
const CARD = { w: 0.86 * CARD_SCALE, h: 1.15 * CARD_SCALE };   // release cards are big panels, like the reference's collection titles
const LABEL = { w: 0.34 };
const CW = CASE.w * SCALE, CH = CASE.h * SCALE;
const LIFT = 0.8;             // how far the case comes off the wall when it opens
const TALL_RISE = 1.15 * SCALE / 1.5;   // phones: it also rises, so it sits across the top of the screen above the card
const OPEN_TIME = 2.1;        // seconds from click to spinning disc
const CLOSE_TIME = 1.15;
const WALK = { rc: 0.78, beta: 1.12, drop: 0.02, fov: 50 };   // the camera stands across the room, looking at the far wall as it curves round
const WALK_TALL = { rc: knob('prc', 0.8), beta: knob('pbeta', 2.1), drop: knob('pdrop', 0.12), fov: knob('pfov', 66) };   // phones: nearer the wall, so the pieces grow as they pass
{ // tuning knobs for stills: ?rc=0.7&beta=1.4&fov=48
  const q = new URLSearchParams(location.search);
  for (const k of ['rc', 'beta', 'drop', 'fov']) if (q.has(k)) WALK[k] = Number(q.get(k));
}
const SPIN = 2.2;             // radians per second while playing
const OPEN_LAYER = 1;         // the open CD is drawn in a second pass, over the dimmed room
const SCRIM_LAYER = 2;        // the backdrop that dims the room

const clamp01 = (v) => Math.min(1, Math.max(0, v));
const sag = (R, w) => R - Math.sqrt(Math.max(0, R * R - (w / 2) * (w / 2)));
const seg = (p, a, b) => clamp01((p - a) / (b - a));
const easeIO = (t) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);
const easeOut = (t) => 1 - Math.pow(1 - t, 3);

function template(c) {
  const w = c.works || {};
  const touch = matchMedia('(pointer: coarse)').matches;
  const cds = c.groups.flatMap((g) => g.songs.map((s) => ({ s, g })));
  return `
  <section class="works" aria-labelledby="works-title">
    <h1 id="works-title" class="sr-only">${esc(w.title || 'Works')}</h1>
    <div class="view-switch" role="group" aria-label="View">
      <a href="#/works" class="view-gallery" aria-current="true">Gallery</a>
      <a href="#/works/list" class="view-list">List</a>
    </div>
    <div class="walk-ui">
      <div class="past">
        <p class="past-lead">${esc(w.walkingPast || 'You are walking past')}</p>
        <p class="past-title" aria-live="polite"></p>
        <a class="past-play" href="#/works">${esc(w.play || 'Play the release')} <span aria-hidden="true">→</span></a>
      </div>
      <div class="walk-side">
        <div class="walk-controls">
          <button class="walk-btn" data-dir="-1" aria-label="Walk back one">${arrow(-1)}</button>
          <button class="walk-btn" data-dir="1" aria-label="Walk on one">${arrow(1)}</button>
        </div>
        <p class="walk-hint">${(touch ? (w.hintTouch || []) : (w.hint || [])).map((l) => `<span>${esc(l)}</span>`).join('')}</p>
      </div>
    </div>
    <ol class="cd-keys" aria-label="Songs on the wall">
      ${cds.map(({ s, g }) => `<li><button data-slug="${esc(s.slug)}">${esc(s.title)}${s.feat ? ', with ' + esc(s.feat) : ''}. ${esc(trackLabel(s, c))}, ${esc(g.release.title)}. Open and play</button></li>`).join('')}
    </ol>
    <div class="listen-tag" aria-hidden="true">${esc(w.listen || 'listen')}</div>
    <aside class="liner" aria-labelledby="liner-title" hidden>
      <button class="liner-close" aria-label="Close and go back to the wall">${cross()}<span>Back to the wall</span></button>
      <div class="liner-video"></div>
      <div class="liner-text">
        <p class="liner-meta"></p>
        <h2 id="liner-title" class="liner-title"></h2>
        <p class="liner-feat"></p>
        <dl class="liner-credits"></dl>
        <p class="liner-links"></p>
      </div>
    </aside>
    <div class="list-view" hidden>
      ${c.groups.map((g) => `
      <section class="list-group" style="--release:${esc(g.release.color || '#1a1a1a')}">
        <h2>${esc(g.release.title)} <span>${esc([g.release.type, g.release.year, g.songs.length > 1 ? g.songs.length + ' tracks' : ''].filter(Boolean).join(' · '))}</span></h2>
        <ol>${g.songs.map((s, i) => `
          <li><a href="#/works/${esc(s.slug)}" class="list-row">
            <img src="media/covers/${esc(s.slug)}.jpg" alt="" width="200" height="200" loading="lazy">
            <span class="list-main">
              <span class="list-title">${esc(s.title)}${s.feat ? ` <span class="list-feat">with ${esc(s.feat)}</span>` : ''}</span>
              <span class="list-sub">${esc(g.songs.length > 1 ? 'Track ' + (i + 1) + ' · ' + g.release.title : (g.release.type || 'Single') + ' · ' + (g.release.year || ''))}</span>
            </span>
            <span class="list-len">${esc(s.length || '')}</span>
          </a></li>`).join('')}
        </ol>
      </section>`).join('')}
    </div>
  </section>
  <svg class="pen works-pen" aria-hidden="true"></svg>`;
}

function arrow(dir) {
  return `<svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true"><path d="${dir < 0 ? 'M15 5 L8 12 L15 19' : 'M9 5 L16 12 L9 19'}" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg>`;
}
function cross() {
  return `<svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><path d="M6 6 L18 18 M18 6 L6 18" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/></svg>`;
}

export async function mountWorks(root, { content, stage, route, shot, calm }) {
  root.innerHTML = template(content);
  document.title = `${(content.works && content.works.title) || 'Works'} · ${content.site.artistName}`;
  document.body.classList.add('in-museum');
  const $ = (s) => root.querySelector(s);
  const ui = {
    pastTitle: $('.past-title'), pastPlay: $('.past-play'), tag: $('.listen-tag'), liner: $('.liner'),
    list: $('.list-view'), walkUi: $('.walk-ui'), keys: $('.cd-keys'), switchList: $('.view-list'), switchGallery: $('.view-gallery'),
  };

  // ---------- the list view works without any 3D ----------
  function showList(on) {
    ui.list.hidden = !on;
    ui.walkUi.hidden = on;
    ui.switchList.setAttribute('aria-current', String(on));
    ui.switchGallery.setAttribute('aria-current', String(!on));
    document.body.classList.toggle('museum-list', on);
  }

  // ---------- the liner card ----------
  let player = null;
  let playing = false;
  function fillLiner(song) {
    $('.liner-video').classList.remove('is-unavailable');
    const g = content.groups.find((x) => x.release.id === song.release);
    const r = g.release;
    ui.liner.style.setProperty('--release', r.color || '#1a1a1a');
    $('.liner-meta').textContent = [trackLabel(song, content), r.title, song.length].filter(Boolean).join(' · ');
    $('.liner-title').textContent = song.title;
    $('.liner-feat').textContent = song.feat ? `with ${song.feat}` : '';
    $('.liner-credits').innerHTML = (song.credits || []).map((c) => `<div><dt>${esc(c.role)}</dt><dd>${esc(c.name)}</dd></div>`).join('');
    const links = [
      song.spotify && ['Spotify', song.spotify], song.apple && ['Apple Music', song.apple],
      song.youtube && ['YouTube', 'https://www.youtube.com/watch?v=' + song.youtube],
    ].filter(Boolean);
    $('.liner-links').innerHTML = links.map(([l, u]) => `<a href="${esc(u)}" target="_blank" rel="noopener">${esc(l)}</a>`).join('');
  }
  function ensurePlayer() {
    if (player) return player;
    player = createPlayer($('.liner-video'), {
      offline: !!shot,
      onState: (s) => { playing = s === PLAYING; },
      // a video that can't play inside the site still gets a way to be heard
      onError: (code, id) => {
        const v = $('.liner-video');
        let a = v.querySelector('.liner-fallback');
        if (!a) { a = document.createElement('a'); a.className = 'liner-fallback'; a.target = '_blank'; a.rel = 'noopener'; v.appendChild(a); }
        a.href = 'https://www.youtube.com/watch?v=' + encodeURIComponent(id);
        a.textContent = (content.works || {}).unavailable || "This video can't play here. Watch it on YouTube";
        v.classList.add('is-unavailable');
      },
    });
    return player;
  }

  const noGl = !stage;
  if (noGl) {
    showList(true);
    $('.view-switch').hidden = true;
    root.insertAdjacentHTML('afterbegin', '<p class="fallback-note">This browser can\'t show the 3D room, so here is the list. Every song plays the same way.</p>');
  }

  // ---------- the room ----------
  const items = [];               // { kind, angle, width, height, y, group, slug }
  let R = 3.6;
  const laps = Math.max(1, Math.round(knob('laps', innerWidth < innerHeight ? 1 : 2)));
  // phones hang the pieces closer together, so more of them pass through the narrow view
  const pitchCd = innerWidth < innerHeight ? knob('ppitch', 1.2) : PITCH_CD;
  const pitchCard = innerWidth < innerHeight ? knob('ppitchCard', 1.35) : PITCH_CARD;
  let scene, camera, cases = [], disc = null, envTex = null, roomObj = null, scrim = null, shade = null, discShade = null;
  const coverTex = new Map();
  let openState = null;           // { slug, p, dir, case }
  let walk = null;
  let hovered = null;
  const raycaster = new THREE.Raycaster();
  const pointer = new THREE.Vector2(-9, -9);
  let pointerPx = { x: 0, y: 0 };
  let pointerFresh = false;
  let pastId = '';

  if (!noGl) {
    const { renderer } = stage;
    const loader = new THREE.TextureLoader();
    const loadCover = (slug) => new Promise((res) => loader.load(`media/covers/${slug}.jpg`, (t) => { t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = renderer.capabilities.getMaxAnisotropy(); res(t); }, undefined, () => res(null)));
    const covering = Promise.all(content.songs.map((s) => loadCover(s.slug)));
    // the room's reflections are worked out while the covers come in
    const pmrem = new THREE.PMREMGenerator(renderer);
    envTex = pmrem.fromScene(new RoomEnvironment(), 0.03).texture;
    pmrem.dispose();
    await Promise.all([document.fonts.load('800 100px Archivo'), document.fonts.load('500 30px Archivo'), document.fonts.load('750 50px Archivo'), document.fonts.load('400 54px "Grape Nuts"')]).catch(() => {});
    const covers = await covering;
    content.songs.forEach((s, i) => coverTex.set(s.slug, covers[i]));

    // lay the wall out: a card per release, then its CDs. On wide screens the catalogue goes round
    // the room twice, so the room is big and its pieces small, like a real gallery; the two copies
    // of a piece are always half the room apart, so you never see both at once.
    let L = 0;
    for (let lap = 0; lap < laps; lap++) {
      for (const g of content.groups) {
        items.push({ kind: 'card', g, lap, width: CARD.w, height: CARD.h, y: ROOM.hang + 0.1, at: L + pitchCard / 2 }); L += pitchCard;
        for (const s of g.songs) { items.push({ kind: 'cd', g, lap, song: s, slug: s.slug, width: CW + LABEL.w + 0.14, height: CH, y: ROOM.hang, at: L + pitchCd / 2 }); L += pitchCd; }
      }
    }
    R = Math.max(3.2, L / (Math.PI * 2));
    const scale = (Math.PI * 2 * R) / L;
    for (const it of items) it.angle = (it.at * scale) / R;

    scene = new THREE.Scene();
    scene.background = new THREE.Color(AIR);
    camera = new THREE.PerspectiveCamera(52, innerWidth / innerHeight, 0.05, 60);
    scene.environment = envTex;
    scene.environmentIntensity = LIGHT.env;
    const hemi = new THREE.HemisphereLight('#fffdf8', '#bdb8b1', LIGHT.hemi);
    const sun = new THREE.DirectionalLight('#fff6ec', LIGHT.sun);
    sun.position.set(0, 6, 0); sun.target.position.set(0, 0, 0);
    hemi.layers.enable(OPEN_LAYER); sun.layers.enable(OPEN_LAYER);
    scene.add(hemi, sun, sun.target);

    roomObj = buildHall(R, items.map((it) => {
      const cd = it.kind === 'cd', cover = coverTex.get(cd ? it.slug : it.g.release.coverSong || it.g.songs[0].slug);
      return { angle: it.angle + (cd ? -0.15 / R : 0), width: cd ? CW : CARD.w, height: it.height, y: it.y, kind: it.kind, color: it.g.release.color || '#ffffff',
        art: { image: cd && cover ? cover.image : null, angle: it.angle + (cd ? -0.18 / R : 0), width: cd ? CW : CARD.w, height: it.height, y: it.y } };
    }), renderer, { phone: laps < 2 });   // phones: no benches, they would sit behind the title
    scene.add(roomObj.group);

    const coverImgs = new Map(), labelCache = new Map(), cardCache = new Map();
    let cardBoxGeo = null, cardFaceGeo = null, cardEdgeMat = null;
    for (const it of items) {
      const a = it.angle;
      const inward = Math.atan2(-Math.cos(a), -Math.sin(a));
      if (it.kind === 'card') {
        const g = it.g;
        const coverSlug = g.release.coverSong || g.songs[0].slug;
        let img = coverImgs.get(coverSlug);
        if (!img) { img = coverTex.get(coverSlug) && coverTex.get(coverSlug).image; coverImgs.set(coverSlug, img); }
        if (!cardCache.has(g)) cardCache.set(g, titleCard(g, renderer, img));
        const { tex } = cardCache.get(g);
        // the board's edges in one material and its printed face on top: two draw calls, not six
        const card = new THREE.Mesh(cardBoxGeo || (cardBoxGeo = new THREE.BoxGeometry(CARD.w, CARD.h, 0.03)), cardEdgeMat || (cardEdgeMat = edgeMat()));
        const face = new THREE.Mesh(cardFaceGeo || (cardFaceGeo = new THREE.PlaneGeometry(CARD.w, CARD.h)), new THREE.MeshBasicMaterial({ map: tex, color: PAPER_LIT, toneMapped: false }));
        face.position.z = 0.017;   // 2 mm proud of the board, so the two never fight for depth
        card.add(face);
        const cr = R - sag(R, CARD.w) - 0.022;
        card.position.set(cr * Math.cos(a), it.y, cr * Math.sin(a));
        card.rotation.y = inward;
        scene.add(card);
        it.group = card;
        continue;
      }
      // the CD, a little left of the item's centre so its label fits on the right
      const s = it.song;
      const caseObj = makeCase(s, coverTex.get(s.slug), null);
      const ca = a - 0.18 / R;
      caseObj.root.scale.setScalar(SCALE);
      const rr = R - sag(R, CW) - 0.006;
      caseObj.root.position.set(rr * Math.cos(ca), it.y, rr * Math.sin(ca));
      caseObj.root.rotation.y = Math.atan2(-Math.cos(ca), -Math.sin(ca));
      caseObj.rest = caseObj.root.position.clone();
      caseObj.angle = ca;
      caseObj.lift = 0;
      // under its lamp the print itself is the brightest thing
      caseObj.root.traverse((o) => { if (o.material && o.material.emissiveMap) o.material.emissiveIntensity = 0.72; });
      scene.add(caseObj.root);
      cases.push(caseObj);
      caseObj.hit.userData.case = caseObj;
      it.angle = ca;          // the walk centres on the CD itself
      it.case = caseObj;
      // its label, to the right
      if (!labelCache.has(s.slug)) labelCache.set(s.slug, songLabel(s, it.g.release, it.g.songs.length, renderer));
      const { tex, aspect } = labelCache.get(s.slug);
      const la = ca + (-CW / 2 + LABEL.w / 2) / R;
      const lab = new THREE.Mesh(new THREE.PlaneGeometry(LABEL.w, LABEL.w / aspect), new THREE.MeshBasicMaterial({ map: tex, color: PAPER_LIT, toneMapped: false }));
      const lr = R - sag(R, LABEL.w) - 0.006;
      lab.position.set(lr * Math.cos(la), it.y - CH / 2 - 0.07 - (LABEL.w / aspect) / 2, lr * Math.sin(la));
      lab.rotation.y = Math.atan2(-Math.cos(la), -Math.sin(la));
      scene.add(lab);
    }
    disc = makeDisc(renderer);
    disc.scale.setScalar(SCALE);
    disc.visible = false;
    disc.traverse((o) => o.layers.set(OPEN_LAYER));

    // when a CD opens, the lights go down: a warm dark sheet falls between it and the wall
    scrim = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshBasicMaterial({ map: backdropTexture(), transparent: true, opacity: 0, depthWrite: false, depthTest: false, toneMapped: false }));
    scrim.visible = false;
    scrim.layers.set(SCRIM_LAYER);
    scrim.renderOrder = 10;     // last in the room pass and on top of everything in it; the open CD comes after, in its own pass
    scene.add(scrim);
    // and the open CD casts a soft shadow on it, as if it lay on a table
    shade = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshBasicMaterial({ map: shadowTexture(), color: '#000000', transparent: true, opacity: 0, depthWrite: false, toneMapped: false }));
    shade.layers.set(OPEN_LAYER);
    shade.renderOrder = 1;
    // the disc, lifted a little out of its tray, shades the tray floor below and to the left
    discShade = new THREE.Mesh(new THREE.PlaneGeometry(DISC.r * 2.5, DISC.r * 2.5), new THREE.MeshBasicMaterial({ map: roundShadowTexture(), color: '#000000', transparent: true, opacity: 0, depthWrite: false, toneMapped: false }));
    discShade.layers.set(OPEN_LAYER);
    discShade.renderOrder = 2;
    scene.add(disc);
  }

  function edgeMat() { return new THREE.MeshBasicMaterial({ color: '#d2d0cb', toneMapped: false }); }
  function glowCanvas() {
    const c = document.createElement('canvas'); c.width = 256; c.height = 320;
    const x = c.getContext('2d');
    const g = x.createRadialGradient(128, 110, 6, 128, 150, 150);
    g.addColorStop(0, 'rgba(255,250,240,0.5)'); g.addColorStop(0.5, 'rgba(255,250,240,0.2)'); g.addColorStop(1, 'rgba(255,250,240,0)');
    x.fillStyle = g; x.fillRect(0, 0, 256, 320);
    return c;
  }

  // ---------- where the camera stands ----------
  const tall = () => innerWidth / innerHeight < 1;
  function walkPose(theta, out) {
    const t = tall();
    const W = t ? WALK_TALL : WALK;
    const rc = R * W.rc, beta = W.beta, eye = ROOM.eye;
    out.pos.set(rc * Math.cos(theta + beta), eye, rc * Math.sin(theta + beta));
    out.target.set(R * Math.cos(theta), ROOM.hang - W.drop, R * Math.sin(theta));
    return out;
  }
  function openPose(c, out) {
    const a = c.angle;
    const n = new THREE.Vector3(-Math.cos(a), 0, -Math.sin(a));
    const tv = new THREE.Vector3(-Math.sin(a), 0, Math.cos(a));
    const wall = new THREE.Vector3(R * Math.cos(a), ROOM.hang, R * Math.sin(a));
    const lifted = wall.clone().addScaledVector(n, LIFT);
    if (tall()) {
      // phones: the case turns on its side (booklet on top, disc below) above the card
      // phones: the open case lies across the top of the screen (it rises by TALL_RISE), the card below.
      // Its middle is left of the tray, because the lid opens to the left.
      out.target.copy(lifted).addScaledVector(tv, -0.245 * SCALE);
      out.pos.copy(out.target).addScaledVector(n, 4.25 * SCALE / 1.5);
    } else {
      // the open case (booklet left, disc right) in the left part, the card on the right
      out.target.copy(lifted).addScaledVector(tv, 0.075);
      out.pos.copy(out.target).addScaledVector(n, 1.95 * SCALE / 1.5); out.pos.y += 0.04;
    }
    return out;
  }
  function fovFor(open = 0) { return tall() ? THREE.MathUtils.lerp(WALK_TALL.fov, 50, open) : WALK.fov; }

  // ---------- picking a CD ----------
  function nearestItem(theta) {
    let best = null, bd = 1e9;
    for (const it of items) {
      let d = Math.abs(((theta - it.angle) % (Math.PI * 2) + Math.PI * 3) % (Math.PI * 2) - Math.PI);
      if (d < bd) { bd = d; best = it; }
    }
    return best;
  }
  const unwrapNear = (a, ref) => a + Math.round((ref - a) / (Math.PI * 2)) * Math.PI * 2;
  function snapTo(theta) { const it = nearestItem(theta); return it ? unwrapNear(it.angle, theta) : theta; }
  function nextFrom(theta, dir) {
    const sorted = items.map((it) => unwrapNear(it.angle, theta)).sort((x, y) => x - y);
    const cur = snapTo(theta);
    if (dir > 0) { const n = sorted.find((a) => a > cur + 1e-4); return n !== undefined ? n : sorted[0] + Math.PI * 2; }
    const p = [...sorted].reverse().find((a) => a < cur - 1e-4); return p !== undefined ? p : sorted[sorted.length - 1] - Math.PI * 2;
  }

  // ---------- open and close ----------
  let pushed = false;
  // the copy of a song's CD nearest to where you stand
  function caseFor(slug) {
    const here = walk ? walk.angle : 0;
    let best = null, bd = Infinity;
    for (const c of cases) if (c.song.slug === slug) { const d = Math.abs(unwrapNear(c.angle, here) - here); if (d < bd) { bd = d; best = c; } }
    return best;
  }
  function openCd(slug, { gesture = false, instant = false, inst = null } = {}) {
    if (!stage) { // list mode only: the card on its own
      const song = content.bySlug.get(slug); if (!song) return;
      fillLiner(song); ui.liner.hidden = false; ui.liner.classList.add('is-sheet');
      const p = ensurePlayer(); if (gesture) p.play(song.youtube, song.start); else p.cue(song.youtube, song.start);
      return;
    }
    const c = inst || caseFor(slug);
    const song = content.bySlug.get(slug);
    if (!c || !song) return;
    if (openState && openState.c !== c) closeCd(true);
    if (!openState) {
      // walk to it first, so closing returns to it
      walk.set(unwrapNear(c.angle, walk.angle), instant || calm);
      openState = { slug, p: 0, dir: 1, c };
      setLayer(c, true);
      c.body.add(shade, discShade);
      // the disc for this song
      const rel = content.byRelease.get(song.release);
      const cov = coverTex.get(slug);
      if (disc.userData.face.material.map) disc.userData.face.material.map.dispose();
      disc.userData.face.material.map = discFace(song, rel, stage.renderer, cov && cov.image);
      disc.userData.face.material.needsUpdate = true;
      c.insideTex = c.insideTex || bookletInside(song, rel, stage.renderer);
      c.inside.material.map = c.insideTex;
      c.inside.material.needsUpdate = true;
    }
    openState.dir = 1;
    if (instant || calm) openState.p = 1;
    fillLiner(song);
    ui.liner.hidden = false;
    requestAnimationFrame(() => ui.liner.classList.add('is-in'));
    const p = ensurePlayer();
    if (gesture) p.play(song.youtube, song.start); else p.cue(song.youtube, song.start);
    document.body.classList.add('cd-open');
    stage.invalidate();
  }
  function closeCd(instant = false) {
    if (!openState) { hideLiner(); return; }
    openState.dir = -1;
    if (instant || calm) finishClose();
    if (player) player.pause();
    hideLiner();
    document.body.classList.remove('cd-open');
    stage && stage.invalidate();
  }
  function finishClose() {
    const c = openState.c;
    setOpen(c, 0); c.root.position.copy(c.rest); c.body.rotation.set(0, 0, 0);
    setLayer(c, false);
    shade.removeFromParent(); discShade.removeFromParent(); c.sheen.material.opacity = 1;
    disc.visible = false; scrim.visible = false; openState = null;
  }
  function setLayer(c, on) {
    // the hit box stays on the room layer so the pointer still finds it
    c.root.traverse((o) => { if (o !== c.hit) o.layers.set(on ? OPEN_LAYER : 0); });
  }
  function hideLiner() {
    ui.liner.classList.remove('is-in', 'is-sheet');
    setTimeout(() => { if (!ui.liner.classList.contains('is-in')) ui.liner.hidden = true; }, 350);
  }
  function requestClose() {
    if (pushed) { pushed = false; history.back(); }
    else { history.replaceState(history.state, '', '#/works'); closeCd(); }
  }

  // ---------- the frame loop ----------
  const poseA = { pos: new THREE.Vector3(), target: new THREE.Vector3() };
  const poseB = { pos: new THREE.Vector3(), target: new THREE.Vector3() };
  const look = new THREE.Vector3();
  let spinAngle = 0.7, spinSpeed = 0;
  let frozen = !!shot;
  // through the door: the last steps into the room, from further back and a little to the side
  const STEPS = { time: 1.9, back: 0.17, turn: 0.42 };
  let steps = arriving() && !calm && !shot && !route.open && route.view !== 'list' ? 1 : 0;

  function update(dt) {
    if (frozen) dt = 0;
    let moving = walk.tick(dt);
    const fov = fovFor(openState ? easeIO(seg(openState.p, 0, 0.45)) : 0);
    if (camera.fov !== fov || camera.aspect !== innerWidth / innerHeight) { camera.fov = fov; camera.aspect = innerWidth / innerHeight; camera.updateProjectionMatrix(); }

    // open/close progress
    if (openState) {
      const dur = openState.dir > 0 ? OPEN_TIME : CLOSE_TIME;
      openState.p = clamp01(openState.p + (openState.dir * dt) / dur);
      if (openState.dir < 0 && openState.p <= 0) finishClose();
      // keep drawing while it moves or the disc spins; with reduced motion an open CD is a still picture
      else if (openState.p < 1 || openState.dir < 0 || !calm) moving = true;
    }

    if (steps > 0) {
      if (!arriving() || document.documentElement.classList.contains('arrived')) steps = Math.max(0, steps - dt / STEPS.time);   // waits behind the dark
      moving = true;
    }
    const far = steps ** 3;
    walkPose(walk.angle - STEPS.turn * far, poseA);
    if (far > 0) poseA.pos.addScaledVector(look.subVectors(poseA.pos, poseA.target).setY(0).normalize(), STEPS.back * R * far);
    if (openState) {
      const { c, p } = openState;
      openPose(c, poseB);
      const k = easeIO(seg(p, 0, 0.45));
      camera.position.lerpVectors(poseA.pos, poseB.pos, k);
      look.lerpVectors(poseA.target, poseB.target, k);
      camera.lookAt(look);
      // the case comes off the wall, the lid opens, the disc rises
      const off = easeOut(seg(p, 0.15, 0.5));
      const n = new THREE.Vector3(-Math.cos(c.angle), 0, -Math.sin(c.angle));
      c.root.position.copy(c.rest).addScaledVector(n, LIFT * off);
      if (tall()) c.root.position.y += TALL_RISE * off;
      // tipped back a little, like a case lying on a table seen from above, so its edges show
      c.body.rotation.x = -(tall() ? knob('ptilt', 0.1) : knob('tilt', 0.16)) * off;
      c.body.rotation.z = (tall() ? 0 : -0.025) * off;
      setOpen(c, seg(p, 0.44, 0.76));
      // the disc sits in its tray, lifts off the spindle a little and spins
      const rise = easeOut(seg(p, 0.62, 1));
      disc.visible = c.open > 0.25;
      c.body.updateMatrixWorld(true);
      // ...and, like the photo, it comes half out of the tray, up and to the right
      const local = new THREE.Vector3(CASE.spine / 2 + 0.018 * rise, 0.05 * rise, THREE.MathUtils.lerp(0.032, 0.05, rise));
      disc.position.copy(local.applyMatrix4(c.body.matrixWorld));
      disc.quaternion.copy(c.body.getWorldQuaternion(new THREE.Quaternion()));
      // the lights go down while the CD is out: a warm dark sheet over the whole room,
      // then the open CD is drawn on top of it in its own pass (see render below)
      const dim = easeIO(seg(p, 0.1, 0.42));   // dark by the time the case is off the wall, so the room never sits half-lit for long
      scrim.visible = dim > 0.001;
      scrim.material.opacity = dim;
      const fwd = new THREE.Vector3(); camera.getWorldDirection(fwd);
      scrim.position.copy(camera.position).addScaledVector(fwd, 1);
      scrim.quaternion.copy(camera.quaternion);
      const sh = 2 * Math.tan(THREE.MathUtils.degToRad(camera.fov) / 2) * 1.04;
      scrim.scale.set(sh * camera.aspect, sh, 1);
      // the shadow follows the lid as it swings open
      const lidW = CASE.w - CASE.spine, hingeX = -CASE.w / 2 + CASE.spine;
      const e = c.open < 0.5 ? 4 * c.open ** 3 : 1 - Math.pow(-2 * c.open + 2, 3) / 2;
      const swing = Math.max(0, -Math.cos(Math.PI * e));
      const left = Math.min(-CASE.w / 2, hingeX - lidW * swing), right = CASE.w / 2;
      shade.scale.set((right - left) / SHADOW_INSET.x, CASE.h / SHADOW_INSET.y, 1);
      shade.position.set((left + right) / 2 + 0.012, -0.016, -0.012);
      shade.material.opacity = 0.55 * dim;
      discShade.position.set(CASE.spine / 2 + 0.018 * rise - 0.016, 0.05 * rise - 0.02, CASE.tray + 0.0035);
      discShade.material.opacity = 0.7 * rise * (disc.visible ? 1 : 0);
      // the bright edges painted on the lid read as a frame once it lies open; let them go
      c.sheen.material.opacity = 1 - 0.85 * dim;
      const want = calm ? 0 : (playing || shot ? SPIN : SPIN * 0.25) * rise;
      spinSpeed += (want - spinSpeed) * (1 - Math.exp(-2.5 * dt));
      spinAngle += spinSpeed * dt;
      disc.rotateZ(spinAngle);
    } else {
      camera.position.copy(poseA.pos);
      camera.lookAt(poseA.target);
    }

    // hover: the CD under the pointer leans off the wall a little
    if (pointerFresh && !openState) {
      raycaster.setFromCamera(pointer, camera);
      const hit = raycaster.intersectObjects(cases.map((c) => c.hit), false)[0];
      const h = hit ? hit.object.userData.case : null;
      if (h !== hovered) { hovered = h; document.body.classList.toggle('over-cd', !!h); }
      pointerFresh = false;
    }
    for (const c of cases) {
      if (openState && openState.c === c) continue;
      const want = hovered === c ? 1 : 0;
      c.lift += (want - c.lift) * (1 - Math.exp(-10 * dt));
      if (Math.abs(want - c.lift) > 0.001) moving = true;
      const n = new THREE.Vector3(-Math.cos(c.angle), 0, -Math.sin(c.angle));
      c.root.position.copy(c.rest).addScaledVector(n, 0.05 * c.lift);
    }
    if (hovered && !openState) {
      const cp = new THREE.Vector3(0, 0, 0.04).applyMatrix4(hovered.root.matrixWorld).project(camera);
      ui.tag.style.transform = `translate(${((cp.x + 1) / 2) * innerWidth}px, ${((1 - cp.y) / 2) * innerHeight}px) translate(-50%, -50%)`;
    }

    const here = nearestItem(walk.angle);

    // "you're walking past"
    const it = here;
    if (it && it.g.release.id !== pastId) {
      pastId = it.g.release.id;
      const r = it.g.release;
      ui.pastTitle.textContent = r.title;
      ui.pastPlay.setAttribute('href', '#/works/' + it.g.songs[0].slug);
      ui.pastPlay.dataset.slug = it.g.songs[0].slug;
      root.style.setProperty('--release', r.color || '#1a1a1a');
    }
    return moving;
  }

  if (!noGl) {
    walk = createWalk({ el: stage.canvas, snapTo, nextFrom, calm, gain: 1 / laps, onMove: () => stage.invalidate() });
    const first = items.find((x) => x.kind === 'cd');
    walk.set(first ? first.angle - 0.7 / R : 0, true);
    stage.setView({
      scene, camera, update,
      render() {
        const r = stage.renderer;
        // first pass: the room and, over it, the backdrop; once the backdrop is opaque, only the backdrop
        const covered = openState && scrim.visible && scrim.material.opacity >= 0.999;
        if (covered) camera.layers.set(SCRIM_LAYER); else { camera.layers.set(0); camera.layers.enable(SCRIM_LAYER); }
        r.render(scene, camera);
        if (!openState) return;
        // second pass: only the open CD and its disc, over the dimmed room
        const bg = scene.background, ac = r.autoClear;
        scene.background = null; r.autoClear = false;
        r.clearDepth();
        camera.layers.set(OPEN_LAYER);
        r.render(scene, camera);
        camera.layers.set(0);
        scene.background = bg; r.autoClear = ac;
      },
      resize() { stage.invalidate(); },
      dispose() {
        walk.dispose();
        roomObj && roomObj.dispose();
        envTex && envTex.dispose();
        scene.traverse((o) => {
          if (o.geometry) o.geometry.dispose();
          const ms = Array.isArray(o.material) ? o.material : o.material ? [o.material] : [];
          for (const m of ms) { if (m.map) m.map.dispose(); m.dispose(); }
        });
      },
    });
  }

  // ---------- input ----------
  const onPointerMove = (e) => {
    if (!stage) return;
    pointer.set((e.clientX / innerWidth) * 2 - 1, -(e.clientY / innerHeight) * 2 + 1);
    pointerPx = { x: e.clientX, y: e.clientY };
    pointerFresh = e.pointerType !== 'touch';
    stage.invalidate();
  };
  const onClick = (e) => {
    if (!stage || openState || walk.movedPx > 6) return;
    pointer.set((e.clientX / innerWidth) * 2 - 1, -(e.clientY / innerHeight) * 2 + 1);
    raycaster.setFromCamera(pointer, camera);
    const hit = raycaster.intersectObjects(cases.map((c) => c.hit), false)[0];
    if (!hit) return;
    const slug = hit.object.userData.song.slug;
    openCd(slug, { gesture: true, inst: hit.object.userData.case });
    history.pushState(history.state, '', '#/works/' + slug);
    pushed = true;
  };
  const onKey = (e) => { if (e.key === 'Escape' && (openState || !ui.liner.hidden)) { e.preventDefault(); requestClose(); } };
  if (stage) {
    stage.canvas.addEventListener('pointermove', onPointerMove);
    stage.canvas.addEventListener('click', onClick);
  }
  window.addEventListener('keydown', onKey);
  root.querySelectorAll('.walk-btn').forEach((b) => b.addEventListener('click', () => { if (walk) walk.nudge(Number(b.dataset.dir)); }));
  $('.liner-close').addEventListener('click', () => requestClose());
  ui.pastPlay.addEventListener('click', (e) => {
    const slug = ui.pastPlay.dataset.slug;
    if (!slug) return;
    e.preventDefault();
    openCd(slug, { gesture: true });
    history.pushState(history.state, '', '#/works/' + slug);
    pushed = true;
  });
  ui.keys.addEventListener('focusin', (e) => {
    const slug = e.target.dataset && e.target.dataset.slug;
    const near = slug && walk && caseFor(slug);
    if (near) { walk.set(unwrapNear(near.angle, walk.angle)); stage.invalidate(); }
  });
  ui.keys.addEventListener('click', (e) => {
    const slug = e.target.dataset && e.target.dataset.slug;
    if (!slug) return;
    openCd(slug, { gesture: true });
    history.pushState(history.state, '', '#/works/' + slug);
    pushed = true;
  });
  ui.list.addEventListener('click', (e) => {
    const a = e.target.closest('a.list-row');
    if (!a) return;
    e.preventDefault();
    const slug = a.getAttribute('href').split('/').pop();
    openCd(slug, { gesture: true });
    if (stage) { showList(false); }
    history.pushState(history.state, '', '#/works/' + slug);
    pushed = true;
  });

  // ---------- routes inside the museum ----------
  function applyRoute(r) {
    if (r.view === 'list') { closeCd(true); showList(true); return; }
    if (!noGl) showList(false);
    if (r.open) openCd(r.open, { instant: !openState });
    else closeCd();
  }
  applyRoute(route);
  // let the graphics card prepare everything side by side before the first look, instead of one by one during it
  if (!noGl && !shot) await Promise.race([stage.renderer.compileAsync(scene, camera), new Promise((ok) => setTimeout(ok, 3000))]).catch(() => {});
  document.documentElement.classList.add('is-ready');

  if (shot) {
    if (shot.walkTo && shot.walkTo.startsWith('title:')) {
      const id = shot.walkTo.slice(6);
      const card = items.find((x) => x.kind === 'card' && x.g.release.id === id);
      if (card) walk.set(card.angle + 0.9 / R, true);
    }
    if (openState) { openState.p = knob('p', 1); spinAngle = 0.9; }   // ?p=0.4 freezes the opening part-way, for motion sheets
    await new Promise((r) => setTimeout(r, 500));
    stage && stage.invalidate();
    markReady();
  }

  const unmount = () => {
    window.removeEventListener('keydown', onKey);
    if (stage) {
      stage.canvas.removeEventListener('pointermove', onPointerMove);
      stage.canvas.removeEventListener('click', onClick);
      stage.setView(null);
    }
    if (player) player.dispose();
    document.body.classList.remove('in-museum', 'cd-open', 'over-cd', 'museum-list');
  };
  unmount.route = (r) => { if (r.view !== 'list' && !r.open && openState) pushed = false; applyRoute(r); };
  return unmount;
}
