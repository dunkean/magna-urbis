import type { Point } from '../../../../rust/bridge/urban';
import type { UrbanBuilding, World } from '../../gen/types';
import { townUrban } from '../edits';
import { nativeCityRecords } from '../nativeProducts';
import { previewArrival, previewInterval, visitRoofs, type TownSketch } from '../townPreview';
import { numberLocale, registerMessages, translate } from '../i18n';

registerMessages({
  'Growth preview': { en: 'Growth preview', fr: 'Aperçu de la croissance' },
  Estimated: { en: 'Estimated', fr: 'Estimation' },
  'Saved plan': { en: 'Saved plan', fr: 'Plan enregistré' },
  'Nearest plan': { en: 'Nearest plan', fr: 'Plan le plus proche' },
  'Fit preview': { en: 'Fit preview', fr: 'Recadrer l’aperçu' },
  'Between plans, growth follows the streets approximately. Only Apply updates the map.': {
    en: 'Between plans, growth follows the streets approximately. Only Apply updates the map.',
    fr: 'Entre deux plans, la progression le long des rues est estimée. Seul le bouton Appliquer modifie la carte.',
  },
});

type Drawing = TownSketch & { buildings?: UrbanBuilding[]; estimated?: boolean };
function path(rings: Point[][], closed = true) {
  const result = new Path2D();
  for (const ring of rings) {
    if (!ring.length) continue;
    result.moveTo(ring[0].x, ring[0].y);
    for (let i = 1; i < ring.length; i++) result.lineTo(ring[i].x, ring[i].y);
    if (closed) result.closePath();
  }
  return result;
}

// Cache paths for just the visible pair. Scrubbing within an interval
// changes opacity and visibility, without querying the urban engine.
export function prepareTownDrawing(plan: Drawing, arrival?: (p: Point) => number) {
  const time = (p?: Point) => (p && arrival ? arrival(p) : 0);
  const blocks = plan.blocks.map(({ shape }) => ({ poly: path([shape.outer, ...shape.holes]), at: time(shape.outer[0]) }));
  const streets = plan.streets.flatMap(s => {
    const width = Math.max(2, s.widths[0] ?? 3);
    if (!arrival) return [{ line: path([s.path], false), width, at: 0 }];
    return s.path.slice(1).map((p, i) => ({ line: path([[s.path[i], p]], false), width, at: Math.min(time(s.path[i]), time(p)) }));
  });
  const roofs: { poly: Path2D; at: number; color: string }[] = [];
  function roof(rings: Point[][], color = '#87432d') {
    const at = time(rings[0]?.[0]);
    // Spread infill within each block over a fraction of the interval.
    roofs.push({ poly: path(rings), color, at: at + (1 - at) * 0.21 * ((roofs.length * 0.618034) % 1) });
  }
  if (plan.buildings) for (const b of plan.buildings) roof([b.poly, ...(b.courtyards ?? [])], b.historicalCondition && b.roof === 'none' ? '#6d665c' : b.historicalCondition === 'vacant' ? '#a68d77' : undefined);
  else if (plan.roofs instanceof Float32Array) visitRoofs(plan.roofs, roof);
  const walls = (plan.enclosures ?? []).map(w => ({ ...w, line: path([w.path], false) }));
  return (ctx: CanvasRenderingContext2D, scale: number, progress: number, opacity: number) => {
    if (!opacity) return;
    const alpha = (at: number) => opacity * Math.min(1, Math.max(0, (progress - at * 0.91) / 0.09));
    ctx.lineJoin = ctx.lineCap = 'round';
    ctx.fillStyle = '#d2ad79';
    ctx.strokeStyle = '#ac8655';
    ctx.lineWidth = 0.55 / scale;
    for (const b of blocks) {
      ctx.globalAlpha = alpha(b.at);
      if (!ctx.globalAlpha) continue;
      ctx.fill(b.poly, 'evenodd');
      ctx.stroke(b.poly);
    }
    ctx.strokeStyle = '#fff5d5';
    for (const s of streets) {
      ctx.globalAlpha = alpha(s.at);
      if (!ctx.globalAlpha) continue;
      ctx.lineWidth = Math.max(0.9 / scale, s.width);
      ctx.stroke(s.line);
    }
    for (const r of roofs) {
      ctx.fillStyle = r.color;
      ctx.globalAlpha = alpha(r.at);
      if (!ctx.globalAlpha) continue;
      ctx.fill(r.poly, 'evenodd');
    }
    ctx.globalAlpha = alpha(0.81);
    ctx.strokeStyle = '#343834';
    for (const w of walls) {
      ctx.lineWidth = Math.max(1.7 / scale, 4);
      ctx.stroke(w.line);
      const r = Math.max(1.45 / scale, 3);
      ctx.fillStyle = '#343834';
      for (const p of w.towers ?? []) ctx.fillRect(p.x - r, p.y - r, 2 * r, 2 * r);
      ctx.lineWidth = Math.max(1 / scale, 1.5);
      ctx.fillStyle = '#ffe093';
      for (const p of w.gates) {
        ctx.beginPath();
        ctx.arc(p.x, p.y, r * 1.8, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
      }
    }
    ctx.globalAlpha = 1;
  };
}

export function createTownPreview(key: string) {
  const canvas = document.createElement('canvas');
  canvas.id = 'town-history-preview';
  canvas.ariaLabel = translate('Growth preview');
  const status = document.createElement('span');
  status.title = translate('Between plans, growth follows the streets approximately. Only Apply updates the map.');
  const ctx = canvas.getContext('2d')!;
  const format = new Intl.NumberFormat(numberLocale());
  let plans: Drawing[] = [],
    water: Path2D[] = [];
  let pair: { low: Drawing; high: Drawing; first: ReturnType<typeof prepareTownDrawing>; last?: ReturnType<typeof prepareTownDrawing> } | undefined;
  let left = 0,
    right = 0,
    top = 0,
    bottom = 0,
    value = 0;
  let frame = 0,
    zoom = 1,
    dx = 0,
    dy = 0;
  function load(world: World, active: number, target: number, destination?: TownSketch, peak?: number, currentLeg = true) {
    const snapshot = nativeCityRecords(world)?.[key];
    const source = snapshot?.growthSource;
    const layout = snapshot?.layouts.find(l => l.key === key);
    if (!source || !layout) return;
    const drawings = new Map<number, Drawing>();
    for (const step of source.steps ?? []) if (step.layout) drawings.set(step.population, { ...step.layout, population: step.population });
    drawings.set(source.from, { ...source.layout, population: source.from });
    if (source.destination?.population === target) drawings.set(target, source.destination);
    if (destination?.population === target) drawings.set(target, destination);
    if (peak) {
      // A town in decline retains the peak plan. Avoid interpolating back
      // towards the village and erasing roads which still exist.
      const prior = drawings.get(peak);
      if (prior) {
        for (const n of drawings.keys()) if (n < peak) drawings.delete(n);
        drawings.set(1, { ...prior, population: 1, estimated: true });
      }
    }
    if (currentLeg) {
      const current = { ...layout, population: active, buildings: townUrban(world, key)?.buildings };
      if (peak) {
        for (const n of drawings.keys()) if (n <= peak) drawings.delete(n);
        drawings.set(1, { ...current, population: 1, estimated: true });
        drawings.set(peak, { ...current, population: peak, estimated: true });
      }
      drawings.set(active, current);
    }
    plans = [...drawings.values()].sort((a, b) => a.population - b.population);
    pair = undefined;
    left = right = layout.center.x;
    top = bottom = layout.center.y;
    for (const plan of plans)
      for (const { shape } of plan.blocks)
        for (const p of shape.outer) {
          left = Math.min(left, p.x);
          right = Math.max(right, p.x);
          top = Math.min(top, p.y);
          bottom = Math.max(bottom, p.y);
        }
    water = world.terrain.waterGeometry?.map(rings => path(rings)) ?? [];
    fit();
  }

  function draw() {
    frame = 0;
    const width = canvas.clientWidth,
      height = canvas.clientHeight;
    if (!width || !height || !plans.length) return;
    const { low, high, progress } = previewInterval(plans, value);
    if (pair?.low !== low || pair.high !== high) {
      pair = { low, high, first: prepareTownDrawing(low), last: low !== high ? prepareTownDrawing(high, previewArrival(low, high)) : undefined };
    }
    const nearest = low === high && low.population !== value;
    status.textContent = translate(nearest ? 'Nearest plan' : low === high && !low.estimated ? 'Saved plan' : 'Estimated') + ' · ' + format.format(nearest ? low.population : value);
    const ratio = Math.min(2, window.devicePixelRatio || 1);
    if (canvas.width !== Math.round(width * ratio)) canvas.width = Math.round(width * ratio);
    if (canvas.height !== Math.round(height * ratio)) canvas.height = Math.round(height * ratio);
    const scale = 0.92 * zoom * Math.min(width / Math.max(1, right - left), height / Math.max(1, bottom - top));
    ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
    ctx.clearRect(0, 0, width, height);
    ctx.translate(width / 2 + dx, height / 2 + dy);
    ctx.scale(scale, scale);
    ctx.translate(-(left + right) / 2, -(top + bottom) / 2);
    ctx.fillStyle = '#86abb0';
    for (const lake of water) ctx.fill(lake, 'evenodd');
    pair.first(ctx, scale, 1, Math.min(1, (1 - progress) * 4));
    pair.last?.(ctx, scale, progress, 1);
    canvas.dataset.population = String(nearest ? low.population : value);
    canvas.dataset.kind = nearest ? 'nearest' : low === high && !low.estimated ? 'plan' : 'estimate';
  }
  function render() {
    if (!frame && !canvas.hidden) frame = requestAnimationFrame(draw);
  }
  function fit() {
    zoom = 1;
    dx = dy = 0;
    render();
  }
  function scaleBy(factor: number, x = 0, y = 0) {
    const next = Math.min(20, Math.max(1, zoom * factor));
    dx = ((dx - x) * next) / zoom + x;
    dy = ((dy - y) * next) / zoom + y;
    zoom = next;
    if (zoom === 1) fit();
    else render();
  }
  canvas.onwheel = e => {
    e.preventDefault();
    e.stopPropagation();
    scaleBy(Math.exp(-e.deltaY * 0.0015), e.offsetX - canvas.clientWidth / 2, e.offsetY - canvas.clientHeight / 2);
  };
  canvas.onpointerdown = e => canvas.setPointerCapture(e.pointerId);
  canvas.onpointermove = e => {
    if (!canvas.hasPointerCapture(e.pointerId)) return;
    dx += e.movementX;
    dy += e.movementY;
    render();
  };
  canvas.ondblclick = fit;
  const resize = new ResizeObserver(render);
  resize.observe(canvas);
  return {
    canvas,
    status,
    load,
    scaleBy,
    fit,
    show(n: number) {
      value = n;
      render();
    },
    dispose() {
      resize.disconnect();
      cancelAnimationFrame(frame);
    },
  };
}
