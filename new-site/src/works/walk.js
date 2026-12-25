// Walking around the room (MUS-02): wheel, trackpad, drag, swipe, arrow keys and buttons all
// push one value, the walk angle. It eases toward its target and coasts after a flick.

const WHEEL = 0.0016;     // radians per wheel pixel
const DRAG = 0.0042;      // radians per dragged pixel
const SETTLE = 7;         // how fast the walk catches its target (per second)
const COAST = 0.92;       // how much of a flick's speed survives each 1/60 s

export function createWalk({ el, snapTo, nextFrom, onMove, calm, gain = 1 }) {
  // gain keeps the feel in metres of wall when the room is bigger
  const WHEEL_G = WHEEL * gain, DRAG_G = DRAG * gain;
  let angle = 0, target = 0, velocity = 0;
  let drag = null;
  let moved = 0;

  function nudge(n) { target = nextFrom(target, n); velocity = 0; onMove && onMove(); }
  function snap(a) { return snapTo(a); }

  const onWheel = (e) => {
    e.preventDefault();
    const d = Math.abs(e.deltaX) > Math.abs(e.deltaY) ? e.deltaX : e.deltaY;
    target += d * WHEEL_G * (e.deltaMode === 1 ? 16 : 1);
    velocity = 0;
    onMove && onMove();
  };
  const onDown = (e) => {
    if (e.button !== undefined && e.button !== 0) return;
    drag = { x: e.clientX, y: e.clientY, last: e.clientX, t: performance.now(), v: 0, id: e.pointerId };
    moved = 0;
  };
  const onMovePtr = (e) => {
    if (!drag || e.pointerId !== drag.id) return;
    const dx = e.clientX - drag.last;
    const now = performance.now();
    const dt = Math.max(1, now - drag.t);
    drag.v = (-dx * DRAG_G) / (dt / 1000);
    drag.last = e.clientX; drag.t = now;
    moved += Math.abs(dx);
    if (moved > 6 && !drag.captured) { try { el.setPointerCapture(e.pointerId); } catch (err) {} drag.captured = true; }
    target -= dx * DRAG_G;
    angle = target;                // follow the finger exactly
    onMove && onMove();
  };
  const onUp = (e) => {
    if (!drag || (e.pointerId !== undefined && e.pointerId !== drag.id)) return;
    if (moved > 6 && !calm) velocity = Math.max(-3, Math.min(3, drag.v));
    drag = null;
  };
  const onKey = (e) => {
    if (e.target && /input|textarea|select/i.test(e.target.tagName)) return;
    if (e.key === 'ArrowRight') { nudge(1); e.preventDefault(); }
    if (e.key === 'ArrowLeft') { nudge(-1); e.preventDefault(); }
  };

  el.addEventListener('wheel', onWheel, { passive: false });
  el.addEventListener('pointerdown', onDown);
  window.addEventListener('pointermove', onMovePtr);
  window.addEventListener('pointerup', onUp);
  window.addEventListener('pointercancel', onUp);
  window.addEventListener('blur', onUp);
  window.addEventListener('keydown', onKey);

  return {
    get angle() { return angle; },
    get target() { return target; },
    get dragging() { return !!drag; },
    get movedPx() { return moved; },
    set(a, now) { target = a; if (now || calm) angle = a; velocity = 0; },
    nudge,
    // returns true while still moving
    tick(dt) {
      if (drag) return true;
      if (Math.abs(velocity) > 0.0005) {
        target += velocity * dt;
        velocity *= Math.pow(COAST, dt * 60);
        if (Math.abs(velocity) < 0.02) { target = snap(target); velocity = 0; }
      }
      const k = calm ? 1 : 1 - Math.exp(-SETTLE * dt);
      angle += (target - angle) * k;
      return Math.abs(target - angle) > 0.0002 || Math.abs(velocity) > 0.0005;
    },
    dispose() {
      el.removeEventListener('wheel', onWheel);
      el.removeEventListener('pointerdown', onDown);
      window.removeEventListener('pointermove', onMovePtr);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onUp);
      window.removeEventListener('blur', onUp);
      window.removeEventListener('keydown', onKey);
    },
  };
}
