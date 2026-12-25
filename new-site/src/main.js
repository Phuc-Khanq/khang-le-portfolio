// Boot: content, the shared stage, the router (spec/SPEC-shell.md).
import { loadContent } from './content.js';
import { createStage } from './stage.js';
import { createRouter } from './router.js';
import { readShot } from './shots.js';
import { mountHome } from './home/index.js';
import { hangDoors, arrived } from './door.js';

// __JOINED__ is set by tools/bundle.mjs: true when the museum is one page (works.html) of the merged site. Home is
// then the 3D page beside it, and the old home in src/home/ is left out.
const HOME = __JOINED__ ? './' : '#/';
if (__JOINED__ && location.hash.length < 2) history.replaceState(null, '', '#/works');

const root = document.getElementById('main');
const html = document.documentElement;
const params = new URLSearchParams(location.search);
const shot = readShot();
const calm = html.classList.contains('calm');

if (shot && location.hash !== shot.hash) history.replaceState(null, '', shot.hash);
if ('scrollRestoration' in history) history.scrollRestoration = 'manual';

const pages = {
  home: __JOINED__ ? async () => { location.replace(HOME); return () => {}; } : mountHome,
  works: async (el, ctx) => {
    const { mountWorks } = await import('./works/index.js');
    return mountWorks(el, ctx);
  },
  missing: async (el, { content }) => {
    el.innerHTML = `<section class="missing"><h1>Not here</h1><p>That page doesn't exist.</p><p><a href="${HOME}">Home</a> · <a href="#/works">Works</a></p></section>`;
    document.title = `Not here · ${content.site.artistName}`;
    return () => {};
  },
};

if (__JOINED__) hangDoors(calm);

async function boot() {
  let content;
  try { content = await loadContent(); }
  catch (e) {
    root.innerHTML = `<p class="fallback-note">The page couldn't load its content. Try again in a moment.</p>`;
    console.error(e); return;
  }
  const stage = html.classList.contains('no-gl') ? null : createStage(document.getElementById('stage'), { quality: params.get('q'), shot: !!shot });
  if (!stage) html.classList.add('no-gl');
  let unmount = null;
  let token = 0;

  const router = createRouter(async (route, prev) => {
    const my = ++token;
    // the museum opens and closes CDs itself; only switch pages when the page changes
    if (prev && prev.page === route.page && route.page === 'works' && unmount && unmount.route) { unmount.route(route); return; }
    if (unmount) { try { unmount(); } catch (e) { console.error(e); } unmount = null; }
    html.classList.remove('is-ready');
    document.querySelectorAll('.nav-links a').forEach((a) => {
      if (a.dataset.route === route.page) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current');
    });
    window.scrollTo(0, 0);
    const mount = pages[route.page] || pages.missing;
    const u = await mount(root, { content, stage, route, shot, calm });
    if (my !== token) { if (u) u(); return; }
    unmount = u;
    // the white of the door clears after the first drawn frames (at once when there is no 3D)
    const seen = () => (stage && stage.frames < 3 && route.view !== 'list' ? requestAnimationFrame(seen) : arrived());
    seen(); setTimeout(arrived, 2500);
    if (prev) root.focus({ preventScroll: true });
  });
  router.start();
}

boot();
