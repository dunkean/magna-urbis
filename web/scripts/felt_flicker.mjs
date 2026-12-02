const BAND = { x: 0.045, top: 0.12, bottom: 0.17 };
const COLS = 8,
  ROWS = 6,
  GRID = 6;
const MAX_RETURN_MS = 1000;
const sources = {
  ground: 'render/live/groundLayer.ts:buildTopItems',
  overlay: 'render/live/overlayLayer.ts:draw',
  water: 'render/live/waterLayer.ts:draw',
  city: 'render/city/live/townLayer.ts:draw',
  buildings: 'render/world/buildingsLayer.ts:draw',
  trees: 'render/world/treesLayer.ts:draw',
  drape: 'render/world/mapDrape.ts:work',
  stamps: 'render/live/stampLayer.ts:draw',
  text: 'render/live/textLayer.ts:draw',
  banks: 'render/world/bankPlantsLayer.ts:draw',
};

function deltaFields(before, after) {
  const changes = {};
  for (const name of new Set([...Object.keys(before ?? {}), ...Object.keys(after ?? {})])) {
    const keys = new Set([...Object.keys(before?.[name] ?? {}), ...Object.keys(after?.[name] ?? {})]);
    for (const key of keys) {
      const old = before?.[name]?.[key],
        next = after?.[name]?.[key];
      if (old !== next) (changes[name] ??= {})[key] = [old ?? null, next ?? null];
    }
  }
  return changes;
}

export function traceLayerChanges(frames) {
  let prior;
  for (const frame of frames) {
    if (!frame.layers) continue;
    frame.layerChanges = deltaFields(prior, frame.layers);
    prior = frame.layers;
  }
}

function rectFor(png, crop, viewport) {
  return { x: (crop.x * png.width) / viewport.width, y: (crop.y * png.height) / viewport.height, w: (crop.width * png.width) / viewport.width, h: (crop.height * png.height) / viewport.height };
}

function regions(rect) {
  const originX = rect.x + rect.w * BAND.x,
    originY = rect.y + rect.h * BAND.top;
  const w = (rect.w * (1 - 2 * BAND.x)) / COLS,
    h = (rect.h * (1 - BAND.top - BAND.bottom)) / ROWS;
  return Array.from({ length: COLS * ROWS }, (_, id) => ({ id, x: originX + (id % COLS) * w, y: originY + Math.floor(id / COLS) * h, w, h }));
}

function transform(reference, sample, rect) {
  const a = reference.camera,
    b = sample.camera;
  if (!a || !b || !a[2] || !b[2]) return;
  const top = view => !view[3] && !view[4] && view[5] == null;
  const ratio = b[2] / a[2],
    sx = rect.w / reference.crop.width,
    sy = rect.h / reference.crop.height;
  const moveX = (a[0] - b[0]) * b[2] * sx,
    moveY = (a[1] - b[1]) * b[2] * sy;
  if (top(a) && top(b) && ratio >= 0.7 && ratio <= 1.43) {
    return [ratio, (rect.x + rect.w / 2) * (1 - ratio) + moveX, (rect.y + rect.h / 2) * (1 - ratio) + moveY];
  }
  // A perspective warp needs depth. Compare tilted screenshots only when their projected pose is nearly fixed.
  const angle = Math.atan2(Math.sin(a[4] - b[4]), Math.cos(a[4] - b[4]));
  if (top(a) !== top(b) || Math.abs(a[3] - b[3]) > 0.002 || Math.abs(angle) > 0.002 || Math.abs(ratio - 1) > 0.004 || Math.hypot(moveX, moveY) > 0.8 || a[5] !== b[5]) return;
  return [1, 0, 0];
}

function rgb(data, width, x, y, channel) {
  const left = Math.floor(x),
    top = Math.floor(y);
  const dx = x - left,
    dy = y - top,
    index = (top * width + left) * 4 + channel;
  const lower = index + width * 4;
  return (data[index] * (1 - dx) + data[index + 4] * dx) * (1 - dy) + (data[lower] * (1 - dx) + data[lower + 4] * dx) * dy;
}

function patch(frame, rect, cell, alignment = [1, 0, 0]) {
  const [ratio, dx, dy] = alignment;
  const { png } = frame;
  const x = cell.x * ratio + dx,
    y = cell.y * ratio + dy,
    w = cell.w * ratio,
    h = cell.h * ratio;
  if (x < rect.x + 1 || y < rect.y + 1 || x + w >= Math.min(png.width - 1, rect.x + rect.w - 1) || y + h >= Math.min(png.height - 1, rect.y + rect.h - 1)) return;
  const pixels = new Float32Array(GRID * GRID * 3);
  let edges = 0;
  for (let iy = 0, i = 0; iy < GRID; iy++) {
    const sy = y + ((iy + 0.5) * h) / GRID;
    for (let ix = 0; ix < GRID; ix++) {
      const sx = x + ((ix + 0.5) * w) / GRID;
      for (let channel = 0; channel < 3; channel++, i++) {
        const value = (pixels[i] = rgb(png.data, png.width, sx, sy, channel));
        if (ix) edges += Math.abs(value - pixels[i - 3]);
        if (iy) edges += Math.abs(value - pixels[i - GRID * 3]);
      }
    }
  }
  return { pixels, edges: edges / (2 * GRID * (GRID - 1) * 3) };
}

function distance(a, b) {
  let sum = 0,
    changed = 0;
  for (let i = 0; i < a.pixels.length; i += 3) {
    const r = Math.abs(a.pixels[i] - b.pixels[i]),
      g = Math.abs(a.pixels[i + 1] - b.pixels[i + 1]),
      k = Math.abs(a.pixels[i + 2] - b.pixels[i + 2]);
    sum += r + g + k;
    if (Math.max(r, g, k) >= 12) changed++;
  }
  return { mean: sum / a.pixels.length, share: changed / (GRID * GRID) };
}

function attributed(a, b, c, kind) {
  const candidates = [];
  const signal = (layer, reason, score, source = sources[layer]) => candidates.push({ layer, reason, score, source: source ?? 'unattributed' });
  const ap = a.presentation,
    bp = b.presentation,
    cp = c.presentation;
  if (bp?.presenter !== ap?.presenter && ap?.presenter === cp?.presenter) signal('presentation', 'presenter dropped and returned', 100, 'v2/display/mapView.ts:MapView.draw');
  if (ap?.live !== bp?.live && bp?.live?.startsWith('holding') && !cp?.live?.startsWith('holding')) signal('presentation', 'held picture between live frames', 90, 'v2/display/mapView.ts:MapView.draw');
  const ga = a.layers?.ground,
    gb = b.layers?.ground,
    gc = c.layers?.ground;
  if (gb && ga && gc) {
    if (gb.presentedRevision !== ga.presentedRevision && ga.presentedRevision === gc.presentedRevision) signal('ground', 'ground revision reverted and returned', 90, 'render/live/groundLayer.ts:noteMaterialFrame');
    if ((gb.otherTier ?? 0) > Math.max(ga.otherTier ?? 0, gc.otherTier ?? 0)) {
      const tilted = !!(b.camera?.[3] || b.camera?.[4]);
      signal('ground', 'coarse coverage rose then fell', kind === 'blurry' ? 100 : 75, tilted ? 'render/world/drapedGround.ts:DrapedGround.select' : sources.ground);
    }
    if ((gb.fading ?? 0) > (ga.fading ?? 0) && (gc.fading ?? 0) < gb.fading) signal('ground', 'fade activity started or rose then fell', 68);
    if (gb.tier !== ga.tier && ga.tier === gc.tier) signal('ground', 'displayed tier flipped and returned', 76);
  }
  for (const [layer, state] of Object.entries(a.layers ?? {})) {
    if (!state.configured || !state.drawCalls) continue;
    const middle = b.layers?.[layer],
      final = c.layers?.[layer];
    if (!final?.drawCalls) continue;
    if (!middle?.drawCalls || (state.ready && !middle.ready && final.ready)) signal(layer, 'drawn layer dropped and returned', 95);
    else if (['city', 'buildings', 'trees'].includes(layer) && state.triangles === final.triangles && state.triangles !== middle.triangles && state.instances === final.instances && middle.instances === state.instances)
      signal(layer, 'triangle count flipped at unchanged instance count', 59);
  }
  const ad = a.layers?.drape,
    bd = b.layers?.drape,
    cd = c.layers?.drape;
  if (ad?.tiles && !bd?.tiles && cd?.tiles) signal('drape', 'drape was empty until it returned', 92);
  return candidates.sort((lhs, rhs) => rhs.score - lhs.score);
}

/** Search consecutive observed changes and their return in the next second. */
export function traceFlicker(images, timing, crop, viewport) {
  traceLayerChanges(timing.frames);
  if (!images.length) return { frames: 0, comparedFrames: 0, events: [] };
  const rect = rectFor(images[0].png, crop, viewport),
    cells = regions(rect);
  const byTime = timing.frames.filter(frame => frame.camera);
  const pending = new Map(),
    events = new Map();
  let seen = 0,
    index = 0,
    previous;
  for (const image of images) {
    const at = image.at - timing.timeOrigin;
    while (index < byTime.length - 1 && byTime[index].at < at) index++;
    // The sample reads the previous presentation, before the next renderer callback.
    const state = byTime[index];
    if (!state || Math.abs(state.at - at) > 65) continue;
    const next = { ...image, ...state, at, crop };
    const alignment = previous && transform(previous, next, rect);
    if (alignment) seen++;
    for (const cell of cells) {
      const active = [];
      for (const open of pending.get(cell.id) ?? []) {
        if (at - open.middle.at > MAX_RETURN_MS) continue;
        const warp = transform(open.first, next, rect);
        const returned = warp && patch(next, rect, cell, warp);
        const back = returned && distance(open.original, returned);
        if (!back || back.mean > Math.min(4, open.delta.mean * 0.52) || back.share > 0.16) {
          active.push(open);
          continue;
        }
        const candidates = attributed(open.first, open.middle, next, open.kind);
        const primary = candidates[0];
        const key = `${open.middle.at}/${primary?.source ?? '-'}`;
        const elapsed = Math.round(at - open.middle.at);
        const event = events.get(key) ?? { startMs: Math.round(open.middle.at - timing.start), durationMs: 0, firstFrame: open.first.mapFrame, changedFrame: open.middle.mapFrame, source: primary?.source ?? 'unattributed', candidates, regions: [] };
        event.durationMs = Math.max(event.durationMs, elapsed);
        event.returnedFrame = next.mapFrame;
        event.regions.push({ cell: [cell.id % COLS, Math.floor(cell.id / COLS)], kind: open.kind, durationMs: elapsed, returnedFrame: next.mapFrame, departure: +open.delta.mean.toFixed(2), return: +back.mean.toFixed(2) });
        events.set(key, event);
      }
      pending.delete(cell.id);
      if (active.length) pending.set(cell.id, active);
      if (!alignment) continue;
      const original = patch(previous, rect, cell),
        middle = patch(next, rect, cell, alignment);
      if (!original || !middle) continue;
      const delta = distance(original, middle);
      if (delta.mean < 5 || delta.share < 0.2) continue;
      const duplicate = active.some(open => {
        const warp = transform(open.first, previous, rect);
        const same = warp && patch(previous, rect, cell, warp);
        return same && distance(open.original, same).mean <= 4;
      });
      if (duplicate) continue;
      const kind = original.edges > 3 && middle.edges < original.edges * 0.38 ? 'empty' : original.edges > 3 && middle.edges < original.edges * 0.72 ? 'blurry' : 'different';
      active.push({ first: previous, middle: next, original, delta, kind });
      pending.set(cell.id, active);
    }
    previous = next;
  }
  return { frames: images.length, comparedFrames: seen, events: Array.from(events.values()).sort((a, b) => a.startMs - b.startMs) };
}
