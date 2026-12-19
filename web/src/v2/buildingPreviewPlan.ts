import type { Point, Polygon, Surface } from '../../../rust/bridge/housesContract';
import { urbanFunctionColor } from '../render/urbanBuildingStyle';

/** What the plan view draws, in map metres (y down, north up as on the map). */
export interface BuildingPlan {
  footprint: Surface;
  roof?: Surface;
  courtyards?: Surface;
  ridges?: [Point, Point][];
  parcel?: Polygon;
  entrance?: Point;
  function?: string;
}

/** The plan of one building on a small canvas, fitted to its lot (or to the building without one). */
export function drawBuildingPlan(canvas: HTMLCanvasElement, plan: BuildingPlan | undefined): void {
  const dpr = Math.min(2, devicePixelRatio || 1),
    width = Math.max(1, Math.round(canvas.clientWidth * dpr)),
    height = Math.max(1, Math.round(canvas.clientHeight * dpr));
  if (canvas.width !== width) canvas.width = width;
  if (canvas.height !== height) canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  ctx.clearRect(0, 0, width, height);
  if (!plan) return;
  let x0 = Infinity,
    y0 = Infinity,
    x1 = -Infinity,
    y1 = -Infinity;
  for (const polygon of [...(plan.parcel ? [plan.parcel] : []), ...plan.footprint, ...(plan.roof ?? [])])
    for (const p of polygon.outer) {
      x0 = Math.min(x0, p.x);
      y0 = Math.min(y0, p.y);
      x1 = Math.max(x1, p.x);
      y1 = Math.max(y1, p.y);
    }
  if (![x0, y0, x1, y1].every(Number.isFinite)) return;
  const pad = Math.min(10 * dpr, Math.min(width, height) / 4),
    scale = Math.min((width - 2 * pad) / Math.max(1, x1 - x0), (height - 2 * pad) / Math.max(1, y1 - y0)),
    ox = (width - (x1 - x0) * scale) / 2,
    oy = (height - (y1 - y0) * scale) / 2;
  const at = (p: Point): [number, number] => [ox + (p.x - x0) * scale, oy + (p.y - y0) * scale];
  const path = (polygons: readonly Polygon[]): Path2D => {
    const shape = new Path2D();
    for (const polygon of polygons)
      for (const ring of [polygon.outer, ...polygon.holes]) {
        ring.forEach((p, i) => (i ? shape.lineTo(...at(p)) : shape.moveTo(...at(p))));
        shape.closePath();
      }
    return shape;
  };
  const style = getComputedStyle(canvas),
    gold = style.getPropertyValue('--gold').trim() || '#dcb86f',
    muted = style.getPropertyValue('--muted').trim() || '#b0ad9b';
  ctx.lineJoin = 'round';
  if (plan.parcel) {
    ctx.fillStyle = '#ffffff0d';
    ctx.strokeStyle = muted;
    ctx.lineWidth = dpr;
    ctx.setLineDash([4 * dpr, 3 * dpr]);
    const lot = path([plan.parcel]);
    ctx.fill(lot, 'evenodd');
    ctx.stroke(lot);
    ctx.setLineDash([]);
  }
  const body = path(plan.footprint);
  ctx.fillStyle = urbanFunctionColor(plan.function ?? 'domestic');
  ctx.fill(body, 'evenodd');
  ctx.strokeStyle = '#2b2418';
  ctx.lineWidth = 1.4 * dpr;
  ctx.stroke(body);
  if (plan.courtyards?.length) {
    ctx.fillStyle = '#a3b77e99';
    ctx.fill(path(plan.courtyards), 'evenodd');
  }
  if (plan.roof?.length) {
    ctx.strokeStyle = gold;
    ctx.lineWidth = dpr;
    ctx.setLineDash([2 * dpr, 2 * dpr]);
    ctx.stroke(path(plan.roof));
    ctx.setLineDash([]);
  }
  if (plan.ridges?.length) {
    ctx.strokeStyle = '#5a3b22';
    ctx.lineWidth = 1.6 * dpr;
    ctx.beginPath();
    for (const [a, b] of plan.ridges) {
      ctx.moveTo(...at(a));
      ctx.lineTo(...at(b));
    }
    ctx.stroke();
  }
  if (plan.entrance) {
    const [x, y] = at(plan.entrance);
    ctx.fillStyle = gold;
    ctx.beginPath();
    ctx.arc(x, y, 3 * dpr, 0, 2 * Math.PI);
    ctx.fill();
  }
  // North, as on the map.
  ctx.fillStyle = muted;
  ctx.font = `${10 * dpr}px sans-serif`;
  ctx.textAlign = 'center';
  ctx.fillText('N', width - 9 * dpr, 12 * dpr);
}
