// The way between the merged site's two pages. Out: an arch of the home page's grey opens and one walks through it
// (home3d/index.html starts in the same grey). In: the page starts dark (index.html, class "arriving"); once the room
// has been drawn the dark clears while the camera takes its last steps (works/index.js asks arriving()).
// The way in is home3d/src/ui/door.ts.
const WALK = 760;   // ms, as long as the arch takes to fill the screen (site.css)

export function hangDoors(calm) {
  const close = () => document.querySelectorAll('.door').forEach((d) => d.remove());
  document.addEventListener('click', (e) => {
    const a = e.target.closest && e.target.closest('a[href="./"]');
    if (!a || calm || e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    e.preventDefault();
    if (document.querySelector('.door')) return;
    const door = document.createElement('div');
    door.className = 'door to-home';
    door.innerHTML = '<i></i>';
    document.body.append(door);
    try { sessionStorage.setItem('door', 'home'); } catch (err) { /* the page just opens */ }
    setTimeout(() => { location.href = a.href; }, WALK);
    setTimeout(close, 9000);   // home did not come: give the page back
  });
  window.addEventListener('pageshow', (e) => { if (e.persisted) close(); });
}

const html = document.documentElement;
export const arriving = () => html.classList.contains('arriving') && !html.classList.contains('arrived');

// call when the room can be seen
export function arrived() {
  if (!arriving()) return;
  html.classList.add('arrived');
  setTimeout(() => html.classList.remove('arriving', 'arrived'), 1200);
}
