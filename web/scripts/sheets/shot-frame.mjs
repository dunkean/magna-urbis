// Shot helpers shared by run.mjs, megapoles.mjs and v2drive.mjs. Both functions run in the page (page.evaluate).

/** Hides every UI overlay over the map before a shot: the scale pill, the 3D control bar and info box, toolbars, markers,
 * and fixed elements outside the map that cover it (toasts, floating panels). Render layers stay: every canvas, and
 * svg/img elements covering at least 40 % of the viewport. `root` is the shot element: the V2 map area. Idempotent; returns the newly hidden elements. */
export function hideOverlays(root = '.map-area') {
  const vp = document.querySelector(root);
  if (!vp) return [];
  const R = vp.getBoundingClientRect(),
    hidden = [];
  const name = e => `${e.tagName.toLowerCase()}${e.id ? `#${e.id}` : ''}${typeof e.className === 'string' && e.className.trim() ? `.${e.className.trim().split(/\s+/).join('.')}` : ''}`;
  const hide = e => {
    if (e.dataset.v7Hidden) return;
    e.dataset.v7Hidden = '1';
    e.style.setProperty('visibility', 'hidden', 'important');
    hidden.push(name(e));
  };
  const big = e => {
    const b = e.getBoundingClientRect();
    return b.width >= 0.4 * R.width && b.height >= 0.4 * R.height;
  };
  const layer = e => e.tagName === 'CANVAS' || ((e.tagName.toLowerCase() === 'svg' || e.tagName === 'IMG') && big(e));
  // A container holding a render layer (the hidden 3D root before the 3D view opens included) is walked, never hidden.
  const walk = e => {
    for (const c of e.children) {
      if (layer(c)) continue;
      if (c.querySelector('canvas') || [...c.querySelectorAll('svg, img')].some(big)) walk(c);
      else hide(c);
    }
  };
  walk(vp);
  for (const e of document.body.querySelectorAll('*')) {
    if (vp.contains(e) || e.contains(vp) || e.dataset?.v7Hidden) continue;
    const s = getComputedStyle(e);
    if (s.position !== 'fixed' || s.display === 'none' || s.visibility === 'hidden') continue;
    const b = e.getBoundingClientRect();
    if (b.right > R.left && b.left < R.right && b.bottom > R.top && b.top < R.bottom) hide(e);
  }
  return hidden;
}
