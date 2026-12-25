// Hash routes (SH-01). Old links from the first site keep working.

const REDIRECTS = [
  [/^#\/?$/, () => '#/'],
  [/^#\/about\/?$/, () => '#/'],
  [/^#\/(songs|stills|wall)\/?$/, () => '#/works'],
  [/^#\/(song|project)\/([a-z0-9-]+)\/?$/, (m) => '#/works/' + m[2]],
];

export function parse(hash) {
  const h = hash || '#/';
  for (const [re, to] of REDIRECTS) {
    const m = h.match(re);
    if (m) { const target = to(m); if (target !== h) return { redirect: target }; }
  }
  if (h === '#/' || h === '') return { page: 'home' };
  let m = h.match(/^#\/works\/?$/);
  if (m) return { page: 'works' };
  m = h.match(/^#\/works\/list\/?$/);
  if (m) return { page: 'works', view: 'list' };
  m = h.match(/^#\/works\/([a-z0-9-]+)\/?$/);
  if (m) return { page: 'works', open: m[1] };
  return { page: 'missing' };
}

export function createRouter(onRoute) {
  let current = null;
  function go() {
    const r = parse(location.hash);
    if (r.redirect) { history.replaceState(history.state, '', r.redirect); return go(); }
    const prev = current;
    current = r;
    onRoute(r, prev);
  }
  window.addEventListener('hashchange', go);
  return { start: go, get current() { return current; } };
}
