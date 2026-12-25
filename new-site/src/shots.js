// Shot presets for stills (ST-04): ?shot=<id> puts a page in a fixed, repeatable state.
// The list mirrors cook/SHOTS.md.

export const SHOTS = {
  'home-hero': { hash: '#/', stop: 'hero' },
  'home-stop-1': { hash: '#/', stop: 1 },
  'home-stop-3': { hash: '#/', stop: 3 },
  'home-stop-5': { hash: '#/', stop: 5 },
  'home-outro': { hash: '#/', stop: 'outro' },
  'works-overview': { hash: '#/works' },
  'works-title': { hash: '#/works', walkTo: 'title:thuong-hai-hoa-le' },
  'works-list': { hash: '#/works/list' },
  'cd-open': { hash: '#/works/gia-di', frozen: 1.6 },
};

export function readShot() {
  const q = new URLSearchParams(location.search);
  const id = q.get('shot');
  if (!id || !SHOTS[id]) return null;
  return { id, ...SHOTS[id] };
}

export function markReady() {
  // two frames after the request, so the last state has been drawn
  requestAnimationFrame(() => requestAnimationFrame(() => { window.__shotReady = true; }));
}
