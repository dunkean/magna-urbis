import type { Layout, Point } from '../../../../rust/bridge/urban';
import type { World } from '../../gen/types';
import { convexHull, pointInRing } from '../../gen/geo/poly';
import { townUrban } from '../edits';
import { translate } from '../i18n';
import { nearestOnRing, simpleWallRing } from '../wallShape';
import { prepareTownDrawing } from './townPreview';

/** Intersect adjacent supporting lines of the town, leaving room for towers.
 * The small number of handles keeps the suggestion editable on a phone. */
export function suggestedCircuit(points: Point[], margin = 32): Point[] {
  const hull = convexHull(points);
  const lines = Array.from({ length: 16 }, (_, i) => {
    const x = Math.cos((i * Math.PI) / 8),
      y = Math.sin((i * Math.PI) / 8);
    const d = hull.reduce((best, p) => Math.max(best, x * p.x + y * p.y), -Infinity) + margin;
    return { x, y, d };
  });
  return lines.map((a, i) => {
    const b = lines[(i + 1) % lines.length];
    const det = a.x * b.y - a.y * b.x;
    return { x: (a.d * b.y - a.y * b.d) / det, y: (a.x * b.d - a.d * b.x) / det };
  });
}

/** Draw over a fixed snapshot of the applied stage. The live map keeps its
 * own camera and controls. Only confirmation invokes the urban engine. */
export function drawHistoricalWall(world: World, layout: Layout, population: number, outline: Point[] | undefined, save: (ring: Point[]) => void) {
  const panel = document.createElement('section');
  panel.className = 'wall-sketch';
  const canvas = document.createElement('canvas');
  canvas.width = 1200;
  canvas.height = 840;
  canvas.ariaLabel = translate('Draw a wall');
  const ctx = canvas.getContext('2d')!;
  const info = document.createElement('small');
  info.setAttribute('role', 'status');
  const buttons = document.createElement('div');
  panel.append(canvas, info, buttons);
  function button(label: string, act: () => void) {
    const b = document.createElement('button');
    b.type = 'button';
    b.textContent = translate(label);
    b.onclick = act;
    buttons.append(b);
    return b;
  }
  const sameOutline = (path: Point[]) => outline && path.length === outline.length + 1 && outline.every((p, i) => Math.hypot(path[i].x - p.x, path[i].y - p.y) < 0.01);
  const enclosures = layout.enclosures?.filter(w => !sameOutline(w.path)) ?? [];
  const town = prepareTownDrawing({ ...layout, population, enclosures, buildings: townUrban(world, layout.key)?.buildings });
  const points = [layout.center, ...layout.blocks.flatMap(b => b.shape.outer), ...enclosures.flatMap(e => e.path)];
  const suggestion = suggestedCircuit(points);
  const cx = layout.center.x,
    cy = layout.center.y;
  const extent = [...suggestion, ...(outline ?? [])].reduce((r, p) => Math.max(r, Math.abs(p.x - cx) / 550, Math.abs(p.y - cy) / 375), 0.1);
  const previous: Point[][] = [];
  const background = document.createElement('canvas');
  background.width = canvas.width;
  background.height = canvas.height;
  let cached = '';
  let ring = outline?.slice() ?? [];
  let zoom = 1,
    dx = 0,
    dy = 0;
  const undo = button('Undo', () => {
    ring = previous.pop() ?? ring;
    draw();
  });
  button('Suggest outline', () => change(suggestion));
  button('Clear', () => change([]));
  button('Fit preview', () => {
    zoom = 1;
    dx = dy = 0;
    draw();
  });
  button('Cancel', () => panel.remove());
  const confirm = button('Use this outline', () => save(ring.slice()));
  confirm.id = 'town-history-wall-apply';
  function change(next: Point[]) {
    previous.push(ring);
    ring = next;
    draw();
  }
  function trace(ctx: CanvasRenderingContext2D, path: Point[], close: boolean) {
    if (!path.length) return;
    ctx.moveTo(path[0].x, path[0].y);
    for (const p of path.slice(1)) ctx.lineTo(p.x, p.y);
    if (close) ctx.closePath();
  }
  function draw() {
    const k = zoom / extent;
    ctx.resetTransform();
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.translate(600 + dx, 420 + dy);
    ctx.scale(k, k);
    ctx.translate(-cx, -cy);
    const view = [zoom, dx, dy].join(',');
    if (view !== cached) {
      cached = view;
      paintBackground(background.getContext('2d')!, k);
    }
    ctx.save();
    ctx.resetTransform();
    ctx.drawImage(background, 0, 0);
    ctx.restore();
    const simple =
      simpleWallRing(ring) &&
      ring.every((p, i) => {
        const q = ring[(i + 1) % ring.length];
        return Math.hypot(p.x - q.x, p.y - q.y) >= 1;
      });
    const fits = simple && points.every(p => pointInRing(ring, p));
    info.textContent = translate(ring.length < 3 || fits ? 'Click to add corners. Drag a corner to move it. Enclose all blocks and leave space for gates.' : simple ? 'Keep the outline outside all blocks and walls.' : 'Separate the corners and avoid crossing the wall.');
    undo.disabled = !previous.length;
    confirm.disabled = !fits;
    ctx.beginPath();
    trace(ctx, ring, ring.length >= 3);
    ctx.strokeStyle = fits || ring.length < 3 ? '#145d56' : '#b12b1b';
    ctx.lineWidth = 5 / k;
    ctx.stroke();
    ctx.fillStyle = '#fff6db';
    for (const p of ring) {
      ctx.beginPath();
      ctx.arc(p.x, p.y, 9 / k, 0, 2 * Math.PI);
      ctx.fill();
      ctx.stroke();
    }
  }
  function paintBackground(ctx: CanvasRenderingContext2D, k: number) {
    ctx.resetTransform();
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.translate(600 + dx, 420 + dy);
    ctx.scale(k, k);
    ctx.translate(-cx, -cy);
    ctx.fillStyle = '#86abb0';
    for (const lake of world.terrain.waterGeometry ?? []) {
      ctx.beginPath();
      lake.forEach(path => trace(ctx, path, true));
      ctx.fill('evenodd');
    }
    ctx.strokeStyle = '#b7a177';
    ctx.beginPath();
    for (const road of world.roads ?? []) trace(ctx, road.path, false);
    ctx.lineWidth = Math.max(2 / k, 4);
    ctx.stroke();
    town(ctx, k, 1, 1);
  }
  const local = (e: MouseEvent) => {
    const r = canvas.getBoundingClientRect();
    return { x: ((e.clientX - r.left) * canvas.width) / r.width - 600, y: ((e.clientY - r.top) * canvas.height) / r.height - 420 };
  };
  const at = (p: Point) => ({ x: cx + ((p.x - dx) * extent) / zoom, y: cy + ((p.y - dy) * extent) / zoom });
  let drag: { start: Point; index: number; before: Point[]; dx: number; dy: number; moved: boolean } | undefined;
  canvas.onpointerdown = e => {
    if (drag || e.button !== 0 || canvas.closest('fieldset')?.disabled) return;
    canvas.setPointerCapture(e.pointerId);
    const start = local(e),
      p = at(start);
    const index = ring.findIndex(q => (Math.hypot(p.x - q.x, p.y - q.y) * zoom) / extent < 22);
    drag = { start, index, before: ring, dx, dy, moved: false };
  };
  canvas.onpointermove = e => {
    if (!drag || !canvas.hasPointerCapture(e.pointerId)) return;
    const p = local(e),
      x = p.x - drag.start.x,
      y = p.y - drag.start.y;
    if (!drag.moved && Math.hypot(x, y) < 6) return;
    drag.moved = true;
    if (drag.index < 0) {
      dx = drag.dx + x;
      dy = drag.dy + y;
    } else {
      ring = drag.before.slice();
      ring[drag.index] = at(p);
    }
    draw();
  };
  canvas.onpointerup = e => {
    if (!drag || !canvas.hasPointerCapture(e.pointerId)) return;
    const { moved, before, index } = drag;
    drag = undefined;
    if (moved && index >= 0) {
      previous.push(before);
      draw();
    }
    if (!moved && index < 0 && ring.length < 512) {
      const p = at(local(e));
      const edge = ring.length >= 3 ? nearestOnRing(ring, p) : undefined;
      const i = edge && (edge.distance * zoom) / extent < 18 ? edge.segment + 1 : ring.length;
      change([...ring.slice(0, i), p, ...ring.slice(i)]);
    }
  };
  canvas.onlostpointercapture = () => {
    if (drag) {
      ring = drag.before;
      drag = undefined;
      draw();
    }
  };
  canvas.onwheel = e => {
    e.preventDefault();
    const p = local(e);
    const next = Math.max(0.35, Math.min(20, zoom * Math.exp(-e.deltaY * 0.0015)));
    dx = ((dx - p.x) * next) / zoom + p.x;
    dy = ((dy - p.y) * next) / zoom + p.y;
    zoom = next;
    draw();
  };
  draw();
  return panel;
}
