// Motion helpers on the Web Animations API. One easing curve everywhere.

export const EASE = 'cubic-bezier(0.22, 1, 0.36, 1)';
const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
export const reduced = () => mq.matches;

/** Records positions, runs a DOM change, then glides every keyed child to its new place (FLIP). */
export function flip(container, mutate, key = 'id') {
  const before = new Map();
  for (const el of container.children) before.set(el.dataset[key], el.getBoundingClientRect());
  mutate();
  if (reduced()) return;
  let entering = 0;
  for (const el of container.children) {
    const prev = before.get(el.dataset[key]);
    const now = el.getBoundingClientRect();
    if (prev) {
      const dy = prev.top - now.top, dx = prev.left - now.left;
      if (Math.abs(dy) > 1 || Math.abs(dx) > 1) {
        el.animate([{ transform: `translate(${dx}px, ${dy}px)` }, { transform: 'translate(0, 0)' }], { duration: 460, easing: EASE });
      }
    } else if (now.top < window.innerHeight + 200) {
      el.animate(
        [{ opacity: 0, transform: 'translateY(10px)' }, { opacity: 1, transform: 'none' }],
        { duration: 420, easing: EASE, delay: Math.min(entering++, 6) * 45, fill: 'backwards' }
      );
    }
  }
}

/** Tweens a number shown in an element. */
export function countUp(el, to, format, ms = 700) {
  if (reduced() || !Number.isFinite(to)) { el.textContent = format(to); return; }
  const from = to * 0.82;
  const start = performance.now();
  const step = t => {
    const p = Math.min(1, (t - start) / ms);
    const e = 1 - Math.pow(1 - p, 3);
    el.textContent = format(from + (to - from) * e);
    if (p < 1) requestAnimationFrame(step);
  };
  requestAnimationFrame(step);
}

export function enter(el, delay = 0, distance = 8) {
  if (reduced()) return;
  el.animate(
    [{ opacity: 0, transform: `translateY(${distance}px)` }, { opacity: 1, transform: 'none' }],
    { duration: 380, easing: EASE, delay, fill: 'backwards' }
  );
}

/**
 * Opens a popover below its anchor, or above it when it would not fit below and there is more room
 * above (the search panel sits low in the hero, so on a laptop most popovers open upward there).
 * `need` is a height floor, so a list that grows while typing does not flip mid-way. Returns 1 or -1.
 */
export function placePop(pop, anchor, need = 0) {
  pop.classList.remove('pop-up');
  const vh = window.visualViewport?.height ?? window.innerHeight;
  const r = anchor.getBoundingClientRect();
  const h = Math.max(pop.offsetHeight, need) + 16;
  const below = vh - r.bottom, above = r.top - 64;
  const up = below < h && above > below;
  pop.classList.toggle('pop-up', up);
  return up ? -1 : 1;
}

/** A popover fades in, moving a few pixels away from the control it opened from. */
export function popIn(pop, dir = 1) {
  if (reduced()) return;
  pop.animate([{ opacity: 0, transform: `translateY(${-6 * dir}px)` }, { opacity: 1, transform: 'none' }], { duration: 200, easing: EASE });
}

/** Runs a view change inside a View Transition when the browser supports it. */
export function transition(change) {
  if (!document.startViewTransition || reduced()) { change(); return Promise.resolve(); }
  return document.startViewTransition(change).finished.catch(() => {});
}
