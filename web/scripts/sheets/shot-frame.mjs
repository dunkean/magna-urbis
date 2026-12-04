// Shot helper for the debug grid. Both functions run in the page (page.evaluate).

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
    if (e.dataset.debugGridHidden) return;
    e.dataset.debugGridHidden = '1';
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
    if (vp.contains(e) || e.contains(vp) || e.dataset?.debugGridHidden) continue;
    const s = getComputedStyle(e);
    if (s.position !== 'fixed' || s.display === 'none' || s.visibility === 'hidden') continue;
    const b = e.getBoundingClientRect();
    if (b.right > R.left && b.left < R.right && b.bottom > R.top && b.top < R.bottom) hide(e);
  }
  return hidden;
}

/** Frame a built town in the page. A close view follows the buildings when
 * the whole-layout centre falls between separate parts of the settlement. */
export async function frameTown({ kind, root }) {
  const api = window.__v2Test;
  const view = await api.view(kind);
  const world = api.world();
  const viewport = document.querySelector(root);
  const halfWidth = viewport.clientWidth / (2 * view.scale);
  const halfHeight = viewport.clientHeight / (2 * view.scale);
  const clamp = (value, half) => 2 * half >= world.mapSize
    ? world.mapSize / 2
    : Math.max(half, Math.min(world.mapSize - half, value));

  if (kind !== '2d-core') {
    const cx = clamp(view.cx, halfWidth);
    const cy = clamp(view.cy, halfHeight);
    if (cx !== view.cx || cy !== view.cy) api.setView({ ...view, cx, cy });
    return undefined;
  }

  const place = world.settlements[0];
  const buildings = place.urban?.buildings ?? world.urban?.buildings ?? [];
  const cellSize = Math.min(halfWidth, halfHeight) / 3;
  const points = [];
  const bins = new Map();
  for (const { poly } of buildings) {
    if (!poly?.length) continue;
    let x = 0;
    let y = 0;
    for (const point of poly) {
      x += point.x;
      y += point.y;
    }
    x /= poly.length;
    y /= poly.length;
    if (!Number.isFinite(x) || !Number.isFinite(y)) continue;
    points.push({ x, y });
    const key = `${Math.floor(x / cellSize)}:${Math.floor(y / cellSize)}`;
    const bin = bins.get(key) ?? { x: 0, y: 0, count: 0 };
    bin.x += x;
    bin.y += y;
    bin.count++;
    bins.set(key, bin);
  }

  // Give buildings near the centre twice the weight of those at the edges.
  const count = (cx, cy) => {
    let total = 0;
    for (const { x, y } of points) {
      const dx = Math.abs(x - cx) / halfWidth;
      const dy = Math.abs(y - cy) / halfHeight;
      if (dx <= 1 && dy <= 1) total += dx <= 0.7 && dy <= 0.7 ? 2 : 1;
    }
    return total;
  };
  const before = count(view.cx, view.cy);
  let best = { x: view.cx, y: view.cy, count: before };
  const candidates = [place.core ?? place.center];
  for (const bin of bins.values()) candidates.push({ x: bin.x / bin.count, y: bin.y / bin.count });
  for (const candidate of candidates) {
    const x = clamp(candidate.x, halfWidth);
    const y = clamp(candidate.y, halfHeight);
    const nearby = count(x, y);
    if (nearby > best.count) best = { x, y, count: nearby };
  }
  if (best.count > before && best.count >= 1.6 * before) api.setView({ ...view, cx: best.x, cy: best.y });
  const framed = api.getView();
  return { before, after: count(framed.cx, framed.cy) };
}
