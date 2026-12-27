/**
 * Handles on the map for any ring or line: pull a point, a side or the middle of a side, or move, turn and resize the
 * whole shape by its box. The overlay is drawn in screen pixels through the page's own projection, so it stands on the
 * ground in the top view and in a tilted one. Nothing listens and nothing is drawn while no shape is shown.
 */
import type { Vec2 } from '../gen/core/geom';
import { convexHull } from '../gen/geo/poly';
import type { ScreenProjection } from '../render/world/camera';
import { onLanguageChange, translate } from './i18n';
import { pickRadius } from './pickRadius';
import './shapeHandles.css';

/** A shape on the map that can be pulled: a ring (field, lot, block, quarter, house) or an open line (wall, bank). */
export interface HandleShape {
  id: string;
  points: readonly Vec2[];
  closed: boolean;
  /** `points`: one handle per point and one per middle of edge, which adds a point; a side pulled elsewhere moves with its
   * two ends; a double click removes a point. `box`: move, turn, corner resize, and one direction by the sides. */
  mode: 'points' | 'box';
  /** Points that must not move (a gate, a map corner). */
  locked?: ReadonlySet<number>;
  /** `points` mode: a handle in the middle moves the whole shape. */
  whole?: boolean;
  /** `box` mode: direction of the box in radians; without it, the box lies along the wall that gives the smallest one. */
  axis?: number;
}

export type HandlePart = 'point' | 'edge' | 'whole' | 'turn' | 'corner';
export interface HandleDrag {
  id: string;
  points: Vec2[];
  /** What the pointer holds. */
  part: HandlePart;
}

export interface HandleActions {
  /** Every pointer move (at most once per frame). Returns the points to show (snapped, or moved with a neighbour);
   * nothing keeps the drag as is. */
  move(drag: HandleDrag): readonly Vec2[] | void;
  /** Pointer released: apply and return a refusal to show, or nothing. A refusal puts the shape back. */
  drop(drag: HandleDrag): Promise<string | void> | string | void;
  /** Escape or a second finger: back to the shape before the drag. */
  cancel?(id: string): void;
}

export interface ShapeHandles {
  show(shapes: readonly HandleShape[], actions: HandleActions): void;
  hide(): void;
  dragging(): boolean;
  /** Lines that follow the drag without handles (the neighbours of a shared boundary); `warn` draws them as refused.
   * They go at the end of the drag. */
  preview(rings: readonly (readonly Vec2[])[], warn?: boolean): void;
}

export interface ShapeHandlesHost {
  /** The map element: the overlay is its child and the presses are read there, before the canvas. */
  map: HTMLElement;
  projection(): ScreenProjection;
  /** The ground point under the CSS pixel (sx, sy) of the map; undefined over the sky. */
  groundAt(sx: number, sy: number): Vec2 | undefined;
  /** A run in progress: the shapes stay drawn, nothing can be pulled. */
  busy?(): boolean;
}

// ------------------------------------------------------------------------------------------------ geometry

/** Smallest side of a resized box, in metres. */
export const MIN_BOX_SIDE = 1.5;
/** The box of a shape turned along its walls: centre, unit axis `u` (its perpendicular is `v`) and half sides. */
export interface ShapeBox {
  c: Vec2;
  u: Vec2;
  hu: number;
  hv: number;
}
const perpendicular = (u: Vec2): Vec2 => ({ x: -u.y, y: u.x });

/** Past this many points a shape is measured by its hull, which has the same smallest box. */
const HULL_POINTS = 200;
const hulls = new WeakMap<readonly Vec2[], Vec2[]>();
const hullOf = (points: readonly Vec2[]): Vec2[] => {
  let hull = hulls.get(points);
  if (!hull) hulls.set(points, (hull = convexHull(points as Vec2[])));
  return hull;
};

/** The smallest box with one side along an edge of the shape. */
export function shapeBox(points: readonly Vec2[], closed = true, axis?: number): ShapeBox {
  if (points.length > HULL_POINTS) {
    const hull = hullOf(points);
    if (hull.length >= 3 && hull.length < points.length) return shapeBox(hull, true, axis);
  }
  let best: ShapeBox | undefined,
    area = Infinity;
  const edges = axis !== undefined ? 1 : closed ? points.length : points.length - 1;
  for (let i = 0; i < edges; i++) {
    const a = points[i],
      b = points[(i + 1) % points.length],
      length = Math.hypot(b.x - a.x, b.y - a.y);
    if (axis === undefined && length < 1e-6) continue;
    const u = axis !== undefined ? { x: Math.cos(axis), y: Math.sin(axis) } : { x: (b.x - a.x) / length, y: (b.y - a.y) / length };
    let u0 = Infinity,
      u1 = -Infinity,
      v0 = Infinity,
      v1 = -Infinity;
    for (const p of points) {
      const s = p.x * u.x + p.y * u.y,
        t = p.y * u.x - p.x * u.y;
      u0 = Math.min(u0, s);
      u1 = Math.max(u1, s);
      v0 = Math.min(v0, t);
      v1 = Math.max(v1, t);
    }
    const size = (u1 - u0) * (v1 - v0);
    if (size >= area - 1e-9) continue;
    area = size;
    const s = (u0 + u1) / 2,
      t = (v0 + v1) / 2;
    best = { c: { x: s * u.x - t * u.y, y: s * u.y + t * u.x }, u, hu: (u1 - u0) / 2, hv: (v1 - v0) / 2 };
  }
  return best ?? { c: { ...(points[0] ?? { x: 0, y: 0 }) }, u: { x: 1, y: 0 }, hu: 0, hv: 0 };
}
const boxPoint = (b: ShapeBox, su: number, sv: number): Vec2 => {
  const v = perpendicular(b.u);
  return { x: b.c.x + su * b.hu * b.u.x + sv * b.hv * v.x, y: b.c.y + su * b.hu * b.u.y + sv * b.hv * v.y };
};
/** Corners of the box in ring order, and the middles of its sides: [su, sv] signs. */
const CORNERS = [
    [-1, -1],
    [1, -1],
    [1, 1],
    [-1, 1],
  ] as const,
  SIDES = [
    [0, -1],
    [1, 0],
    [0, 1],
    [-1, 0],
  ] as const;

/** What a press holds: `index` is the point, the edge (its first point) or the box handle. `insert`: the middle of the
 * edge, which adds a point. */
export interface Grip {
  part: HandlePart;
  index: number;
  insert?: boolean;
}

/** The points of `shape` when the grip pressed at `from` is held at `to`. `even`: a corner keeps the proportions, a turn
 * goes by steps of 15°. The given points are never changed. */
export function pulledShape(shape: Pick<HandleShape, 'points' | 'closed' | 'locked'>, grip: Grip, from: Vec2, to: Vec2, even = false, box: ShapeBox = shapeBox(shape.points, shape.closed)): Vec2[] {
  const dx = to.x - from.x,
    dy = to.y - from.y,
    points = shape.points.map(p => ({ x: p.x, y: p.y })),
    n = points.length,
    shift = (i: number) => {
      if (!shape.locked?.has(i)) points[i] = { x: points[i].x + dx, y: points[i].y + dy };
    };
  if (grip.part === 'point') shift(grip.index);
  else if (grip.part === 'whole') points.forEach((_, i) => shift(i));
  else if (grip.part === 'edge' && grip.insert) {
    const a = points[grip.index],
      b = points[(grip.index + 1) % n];
    points.splice(grip.index + 1, 0, { x: (a.x + b.x) / 2 + dx, y: (a.y + b.y) / 2 + dy });
  } else if (grip.part === 'edge' && grip.index < 0) {
    // A side of the box: one direction, the opposite side stays.
    const [su, sv] = SIDES[-1 - grip.index];
    return stretched(points, box, su, sv, dx, dy, false);
  } else if (grip.part === 'edge') {
    shift(grip.index);
    shift((grip.index + 1) % n);
  } else if (grip.part === 'corner') {
    const [su, sv] = CORNERS[grip.index];
    return stretched(points, box, su, sv, dx, dy, even);
  } else {
    let angle = Math.atan2(to.y - box.c.y, to.x - box.c.x) - Math.atan2(from.y - box.c.y, from.x - box.c.x);
    if (even) angle = (Math.round((angle * 12) / Math.PI) * Math.PI) / 12;
    const cos = Math.cos(angle),
      sin = Math.sin(angle);
    return points.map(p => ({ x: box.c.x + (p.x - box.c.x) * cos - (p.y - box.c.y) * sin, y: box.c.y + (p.x - box.c.x) * sin + (p.y - box.c.y) * cos }));
  }
  return points;
}
function stretched(points: Vec2[], box: ShapeBox, su: number, sv: number, dx: number, dy: number, even: boolean): Vec2[] {
  const v = perpendicular(box.u),
    side = (half: number, sign: number, along: number) => (sign && half > 1e-6 ? Math.max(Math.min(MIN_BOX_SIDE, 2 * half), 2 * half + sign * along) / (2 * half) : 1);
  let ku = side(box.hu, su, dx * box.u.x + dy * box.u.y),
    kv = side(box.hv, sv, dx * v.x + dy * v.y);
  if (even && su && sv) ku = kv = Math.abs(ku - 1) > Math.abs(kv - 1) ? ku : kv;
  const anchor = boxPoint(box, -su, -sv);
  return points.map(p => {
    const s = ((p.x - anchor.x) * box.u.x + (p.y - anchor.y) * box.u.y) * ku,
      t = ((p.x - anchor.x) * v.x + (p.y - anchor.y) * v.y) * kv;
    return { x: anchor.x + s * box.u.x + t * v.x, y: anchor.y + s * box.u.y + t * v.y };
  });
}

// ------------------------------------------------------------------------------------------------ overlay

const NS = 'http://www.w3.org/2000/svg';
/** Handles closer than this on screen are thinned out: the side between them can still be pulled. */
const HANDLE_GAP = 13,
  MIDDLE_GAP = 34,
  TURN_OFFSET = 26,
  POINT_PX = 9,
  EDGE_PX = 7,
  DOUBLE_MS = 420;
/** With more handles than this, only those around the pointer are drawn, once the map rests: the outline alone follows it. */
const MANY_HANDLES = 120,
  NEAR_PX = 90,
  REST_MS = 120;

interface Handle extends Grip {
  shape: number;
  x: number;
  y: number;
  /** Where the ground is under the handle, for the drag. */
  at: Vec2;
}
interface Held {
  pointer: number;
  shape: number;
  grip: Grip;
  from: Vec2;
  sx: number;
  sy: number;
  box: ShapeBox;
  moved: boolean;
  points: Vec2[];
}

/** Handles of the page's map: one instance shows one selection at a time. */
export function createShapeHandles(host: ShapeHandlesHost): ShapeHandles & { destroy(): void } {
  const layer = document.createElementNS(NS, 'svg');
  layer.classList.add('v2-shape-handles');
  layer.dataset.illustrationExclude = '';
  layer.toggleAttribute('hidden', true);
  const strokes = document.createElementNS(NS, 'g'),
    grips = document.createElementNS(NS, 'g');
  layer.append(strokes, grips);
  const note = document.createElement('div');
  note.className = 'v2-shape-note';
  note.setAttribute('role', 'status');
  note.hidden = true;
  host.map.append(layer, note);

  let shapes: HandleShape[] = [],
    actions: HandleActions | undefined,
    handles: Handle[] = [],
    held: Held | undefined,
    latest: { x: number; y: number; even: boolean } | undefined,
    lines: readonly (readonly Vec2[])[] = [],
    refused = false,
    working = false,
    swallow = false,
    listening = false,
    frame = 0,
    /** The timer of the handles left out while the map moves. */
    resting = 0,
    many = false,
    pointer: { x: number; y: number } | undefined,
    generation = 0,
    refusal: { text: string; at: Vec2 } | undefined,
    tapped: { time: number; shape: number; index: number } | undefined;

  const shown = (i: number): readonly Vec2[] => (held?.shape === i ? held.points : shapes[i].points);
  /** The outline on screen. Points under a pixel apart, and runs that stay beyond one side of the screen, are left out:
   * a wood of fifty thousand points costs what is seen of it. */
  const path = (projection: ScreenProjection, points: readonly Vec2[], closed: boolean, w: number, h: number): string => {
    const out: [number, number] = [0, 0],
      parts: string[] = [];
    let open = false,
      complete = true,
      x = 0,
      y = 0,
      side = 0,
      // The last point left out, written when the run ends.
      skipped = false,
      sx = 0,
      sy = 0;
    const put = (px: number, py: number): void => {
      parts.push(`${open ? 'L' : 'M'}${px.toFixed(1)},${py.toFixed(1)}`);
      open = true;
      x = px;
      y = py;
    };
    const flush = (): void => {
      if (skipped) put(sx, sy);
      skipped = false;
    };
    for (const p of points) {
      if (!projection.project(p.x, p.y, out)) {
        flush();
        open = complete = false;
        continue;
      }
      const [px, py] = out,
        // Beyond the left, right, top or bottom of the screen, with room for the width of the line.
        beyond = (px < -20 ? 1 : px > w + 20 ? 2 : 0) | (py < -20 ? 4 : py > h + 20 ? 8 : 0);
      if (open && side & beyond) {
        side &= beyond;
        skipped = true;
        sx = px;
        sy = py;
        continue;
      }
      if (open && !skipped && Math.abs(px - x) + Math.abs(py - y) < 1) continue;
      flush();
      put(px, py);
      side = beyond;
    }
    flush();
    if (closed && complete && parts.length) parts.push('Z');
    return parts.join('');
  };
  /** The handles of one shape in screen pixels, those too close to one another left out. */
  function placeHandles(projection: ScreenProjection, i: number, w: number, h: number): void {
    const shape = shapes[i],
      points = shown(i),
      out: [number, number] = [0, 0];
    const add = (at: Vec2, grip: Grip, dx = 0, dy = 0): boolean => {
      if (!projection.project(at.x, at.y, out)) return false;
      const x = out[0] + dx,
        y = out[1] + dy;
      if (x < -20 || y < -20 || x > w + 20 || y > h + 20) return false;
      handles.push({ ...grip, shape: i, x, y, at });
      return true;
    };
    if (shape.mode === 'box') {
      const box = shapeBox(points, shape.closed, held?.shape === i && held.grip.part === 'turn' ? undefined : shape.axis);
      CORNERS.forEach(([su, sv], index) => add(boxPoint(box, su, sv), { part: 'corner', index }));
      const [a, b, c] = handles.slice(-4),
        wide = a && b ? Math.hypot(a.x - b.x, a.y - b.y) : 0,
        deep = b && c ? Math.hypot(b.x - c.x, b.y - c.y) : 0;
      SIDES.forEach(([su, sv], k) => {
        if ((su ? deep : wide) >= MIDDLE_GAP) add(boxPoint(box, su, sv), { part: 'edge', index: -1 - k });
      });
      // The turn handle stands above the topmost side of the box, whatever the turn of the house or of the camera.
      let top: Handle | undefined;
      const sides = SIDES.map(([su, sv]) => boxPoint(box, su, sv));
      for (const at of sides) if (projection.project(at.x, at.y, out) && (!top || out[1] < top.y)) top = { part: 'turn', index: 0, shape: i, x: out[0], y: out[1], at };
      if (top && projection.project(box.c.x, box.c.y, out)) {
        const dx = top.x - out[0],
          dy = top.y - out[1],
          length = Math.hypot(dx, dy) || 1;
        handles.push({ ...top, x: top.x + (dx / length) * TURN_OFFSET, y: top.y + (dy / length) * TURN_OFFSET });
      }
      return;
    }
    const n = points.length;
    let last: { x: number; y: number } | undefined;
    const start = handles.length;
    points.forEach((at, index) => {
      if (shape.locked?.has(index) || !projection.project(at.x, at.y, out)) return;
      const holding = held?.shape === i && held.grip.part === 'point' && held.grip.index === index;
      if (held && many && !holding) return;
      if (!holding && last && Math.hypot(out[0] - last.x, out[1] - last.y) < HANDLE_GAP) return;
      if (!holding && index === n - 1 && shape.closed && handles[start] && Math.hypot(out[0] - handles[start].x, out[1] - handles[start].y) < HANDLE_GAP) return;
      if (add(at, { part: 'point', index })) last = { x: out[0], y: out[1] };
    });
    if (held) return;
    for (let k = 0; k < (shape.closed ? n : n - 1); k++) {
      const a = points[k],
        b = points[(k + 1) % n];
      if (!projection.project(a.x, a.y, out)) continue;
      const [ax, ay] = out;
      if (!projection.project(b.x, b.y, out) || Math.hypot(out[0] - ax, out[1] - ay) < MIDDLE_GAP) continue;
      add({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }, { part: 'edge', index: k, insert: true });
    }
    if (shape.whole) {
      const box = shapeBox(points, shape.closed);
      add(box.c, { part: 'whole', index: 0 });
    }
  }
  const node = (tag: string, name: string, attributes: Record<string, string | number>): SVGElement => {
    const made = document.createElementNS(NS, tag);
    made.setAttribute('class', name);
    for (const [key, value] of Object.entries(attributes)) made.setAttribute(key, String(value));
    return made;
  };
  function drawGrips(): void {
    const seen = working ? [] : many && !held ? handles.filter(h => h.part === 'whole' || (pointer && Math.hypot(h.x - pointer.x, h.y - pointer.y) <= NEAR_PX)) : handles;
    if (!seen.length && !grips.firstChild) return;
    grips.replaceChildren(
      ...seen.map(handle => {
        const data = { 'data-shape-handle': handle.part, 'data-index': handle.index, 'data-shape': shapes[handle.shape].id };
        if (handle.part === 'corner') return node('rect', 'handle corner', { x: handle.x - 5, y: handle.y - 5, width: 10, height: 10, rx: 1.5, ...data });
        if (handle.part === 'turn') return node('path', 'handle turn', { d: `M${handle.x - 6},${handle.y}a6,6 0 1 1 6,6m0,0l4,-3m-4,3l3,4`, ...data });
        if (handle.part === 'whole') return node('path', 'handle whole', { d: `M${handle.x - 8},${handle.y}h16M${handle.x},${handle.y - 8}v16`, ...data });
        const middle = handle.insert || handle.index < 0;
        return node('circle', middle ? 'handle middle' : 'handle point', { cx: handle.x, cy: handle.y, r: middle ? 4 : 5.5, ...data });
      }),
    );
  }
  function draw(): void {
    frame = 0;
    const moving = !!resting;
    if (!shapes.length) return;
    const projection = host.projection(),
      w = host.map.clientWidth,
      h = host.map.clientHeight,
      nodes: SVGElement[] = [];
    const add = (tag: string, name: string, attributes: Record<string, string | number>) => nodes.push(node(tag, name, attributes));
    layer.setAttribute('viewBox', `0 0 ${w} ${h}`);
    layer.classList.toggle('is-working', working);
    layer.classList.toggle('is-refused', refused);
    handles = [];
    for (const ring of lines) add('path', 'neighbour', { d: path(projection, ring, true, w, h) });
    shapes.forEach((shape, i) => {
      if (held?.shape === i && held.moved) add('path', 'before', { d: path(projection, shape.points, shape.closed, w, h) });
      const d = path(projection, shown(i), shape.closed, w, h);
      add('path', 'halo', { d });
      add('path', shape.closed ? 'line filled' : 'line', { d });
      if (!moving) placeHandles(projection, i, w, h);
    });
    if (!moving && !held) many = handles.length > MANY_HANDLES;
    strokes.replaceChildren(...nodes);
    drawGrips();
    const out: [number, number] = [0, 0],
      at = refusal && projection.project(refusal.at.x, refusal.at.y, out);
    note.hidden = !at;
    if (at) {
      note.textContent = translate(refusal!.text);
      // The card of the new interface covers a side of the map: the reason stays in what it leaves free.
      const card = document.querySelector('.bt-card:not([hidden])')?.getBoundingClientRect(),
        map = card && host.map.getBoundingClientRect(),
        beside = card && map && card.left - map.left > 280,
        right = beside ? card.left - map.left : w,
        bottom = card && map && !beside ? Math.max(68, card.top - map.top) : h;
      note.style.transform = `translate(${Math.max(8, Math.min(right - 260, out[0] - 120)).toFixed(0)}px, ${Math.max(8, Math.min(bottom - 60, out[1] + 18)).toFixed(0)}px)`;
    }
  }
  const queue = (): void => {
    if (!frame && shapes.length) frame = requestAnimationFrame(tick);
  };
  /** The map moves under the shapes. */
  const follow = (): void => {
    if (many && !held) {
      clearTimeout(resting);
      resting = window.setTimeout(rest, REST_MS);
    }
    queue();
  };
  function rest(): void {
    clearTimeout(resting);
    resting = 0;
    cancelAnimationFrame(frame);
    draw();
  }
  /** One frame of a drag: the last pointer position only. */
  function tick(): void {
    frame = 0;
    pull();
    draw();
  }
  function pull(): void {
    const at = latest;
    latest = undefined;
    if (!held || !at) return;
    const to = host.groundAt(at.x, at.y);
    if (!to) return;
    const shape = shapes[held.shape],
      points = pulledShape(shape, held.grip, held.from, to, at.even, held.box);
    held.points = points;
    const kept = actions?.move({ id: shape.id, points, part: held.grip.part });
    if (held && kept) held.points = kept.map(p => ({ x: p.x, y: p.y }));
  }

  const local = (e: PointerEvent): [number, number] => {
    const r = host.map.getBoundingClientRect();
    return [e.clientX - r.left, e.clientY - r.top];
  };
  /** What a press at (sx, sy) holds: a handle, a side of a shape, or a boxed shape itself. */
  function gripAt(sx: number, sy: number, pointerType: string): { shape: number; grip: Grip; at?: Vec2 } | undefined {
    const near = pickRadius(pointerType, POINT_PX);
    let best: Handle | undefined,
      distance = near;
    for (const handle of handles) {
      // A point wins over the middle beside it.
      const d = Math.hypot(handle.x - sx, handle.y - sy) + (handle.insert ? 2 : 0);
      if (d <= distance) [best, distance] = [handle, d];
    }
    if (best) return { shape: best.shape, grip: { part: best.part, index: best.index, insert: best.insert }, at: best.at };
    const projection = host.projection(),
      a: [number, number] = [0, 0],
      b: [number, number] = [0, 0];
    for (let i = shapes.length - 1; i >= 0; i--) {
      const { points, closed, mode, locked } = shapes[i],
        n = points.length;
      let edge = -1,
        reach = pickRadius(pointerType, EDGE_PX),
        inside = false;
      for (let k = 0; k < n; k++) {
        const j = (k + 1) % n;
        if (!projection.project(points[k].x, points[k].y, a) || !projection.project(points[j].x, points[j].y, b)) continue;
        if (a[1] > sy !== b[1] > sy && sx < ((b[0] - a[0]) * (sy - a[1])) / (b[1] - a[1]) + a[0]) inside = !inside;
        if ((!closed && k === n - 1) || locked?.has(k) || locked?.has(j)) continue;
        const dx = b[0] - a[0],
          dy = b[1] - a[1],
          length = dx * dx + dy * dy,
          t = length ? Math.max(0, Math.min(1, ((sx - a[0]) * dx + (sy - a[1]) * dy) / length)) : 0,
          d = Math.hypot(a[0] + t * dx - sx, a[1] + t * dy - sy);
        if (d <= reach) [edge, reach] = [k, d];
      }
      if (mode === 'box' && ((closed && inside) || edge >= 0)) return { shape: i, grip: { part: 'whole', index: 0 } };
      if (mode === 'points' && edge >= 0) return { shape: i, grip: { part: 'edge', index: edge } };
    }
    return undefined;
  }
  const cursor = (part?: HandlePart): void => {
    if (part) host.map.dataset.shapeCursor = part;
    else delete host.map.dataset.shapeCursor;
  };
  function release(): void {
    if (!held) return;
    try {
      host.map.releasePointerCapture(held.pointer);
    } catch {}
    held = undefined;
    latest = undefined;
    lines = [];
    refused = false;
  }
  function abandon(): void {
    if (!held) return;
    const id = shapes[held.shape].id;
    release();
    actions?.cancel?.(id);
    queue();
  }
  /** Hands the pulled points over; the shape keeps them while the edit is applied, and goes back on a refusal, told
   * where it was pulled. */
  async function apply(index: number, points: Vec2[], part: HandlePart, at: Vec2): Promise<void> {
    const shape = shapes[index],
      own = generation;
    shapes[index] = { ...shape, points };
    working = true;
    queue();
    let text: string | void;
    try {
      text = await actions?.drop({ id: shape.id, points, part });
    } catch (error) {
      text = error instanceof Error ? error.message : String(error);
    }
    // Another selection (or the same one, redrawn after the edit) took the overlay meanwhile.
    if (own !== generation) return;
    working = false;
    if (text) {
      shapes[index] = shape;
      refusal = { text, at };
    }
    queue();
  }
  function down(e: PointerEvent): void {
    if (held) {
      // A second finger means a pinch: the shape goes back.
      if (e.pointerId !== held.pointer) abandon();
      return;
    }
    swallow = false;
    if (!shapes.length || working || e.button !== 0 || host.busy?.()) return;
    if (frame || resting) rest();
    const [sx, sy] = local(e),
      hit = gripAt(sx, sy, e.pointerType),
      from = hit && (host.groundAt(sx, sy) ?? hit.at);
    if (!hit || !from) return;
    refusal = undefined;
    const shape = shapes[hit.shape];
    held = { pointer: e.pointerId, shape: hit.shape, grip: hit.grip, from, sx, sy, box: shapeBox(shape.points, shape.closed, shape.axis), moved: false, points: shape.points.map(p => ({ x: p.x, y: p.y })) };
    try {
      host.map.setPointerCapture(e.pointerId);
    } catch {}
    e.preventDefault();
    e.stopImmediatePropagation();
    cursor(hit.grip.part);
    queue();
  }
  function move(e: PointerEvent): void {
    const [sx, sy] = local(e);
    if (!held) {
      if (e.buttons || e.pointerType === 'touch') return;
      pointer = { x: sx, y: sy };
      if (many && !resting) drawGrips();
      cursor(working || host.busy?.() ? undefined : gripAt(sx, sy, e.pointerType)?.grip.part);
      return;
    }
    if (e.pointerId !== held.pointer) return;
    e.stopImmediatePropagation();
    if (!held.moved && Math.hypot(sx - held.sx, sy - held.sy) <= pickRadius(e.pointerType, 3)) return;
    held.moved = true;
    latest = { x: sx, y: sy, even: e.shiftKey };
    queue();
  }
  function up(e: PointerEvent): void {
    if (!held || e.pointerId !== held.pointer) return;
    e.stopImmediatePropagation();
    if (e.type === 'pointercancel') {
      abandon();
      return;
    }
    pull();
    const done = held;
    release();
    // A press on the middle of a side that pulled nothing selects what stands there; on a corner it may be half of a
    // double click, which removes it.
    swallow = done.moved || done.grip.part === 'point';
    if (done.moved) {
      tapped = undefined;
      void apply(done.shape, done.points, done.grip.part, done.from);
      return;
    }
    const again = tapped && e.timeStamp - tapped.time < DOUBLE_MS && tapped.shape === done.shape && tapped.index === done.grip.index;
    tapped = done.grip.part === 'point' ? { time: e.timeStamp, shape: done.shape, index: done.grip.index } : undefined;
    if (again && done.grip.part === 'point' && done.points.length > (shapes[done.shape].closed ? 3 : 2)) {
      tapped = undefined;
      done.points.splice(done.grip.index, 1);
      void apply(done.shape, done.points, 'point', done.from);
      return;
    }
    queue();
  }
  /** The click that ends a drag selects nothing. */
  function click(e: MouseEvent): void {
    if (!swallow) return;
    swallow = false;
    e.preventDefault();
    e.stopImmediatePropagation();
  }
  function key(e: KeyboardEvent): void {
    if (e.key !== 'Escape' || !held) return;
    e.preventDefault();
    e.stopImmediatePropagation();
    abandon();
  }
  const events: [EventTarget, string, EventListener][] = [
    [host.map, 'pointerdown', down as EventListener],
    [host.map, 'pointermove', move as EventListener],
    [host.map, 'pointerup', up as EventListener],
    [host.map, 'pointercancel', up as EventListener],
    [host.map, 'click', click as EventListener],
    [host.map, 'dblclick', click as EventListener],
    [host.map, 'v2-map-view', follow],
    [window, 'resize', queue],
    [window, 'keydown', key as EventListener],
  ];
  let offLanguage: (() => void) | undefined;
  function listen(on: boolean): void {
    if (on === listening) return;
    listening = on;
    for (const [target, type, run] of events) {
      if (on) target.addEventListener(type, run, true);
      else target.removeEventListener(type, run, true);
    }
    offLanguage?.();
    offLanguage = on ? onLanguageChange(queue) : undefined;
  }
  function hide(): void {
    generation++;
    if (held) {
      const id = shapes[held.shape]?.id;
      release();
      if (id !== undefined) actions?.cancel?.(id);
    }
    cancelAnimationFrame(frame);
    clearTimeout(resting);
    frame = resting = 0;
    many = false;
    shapes = [];
    handles = [];
    lines = [];
    actions = refusal = tapped = undefined;
    working = refused = false;
    strokes.replaceChildren();
    grips.replaceChildren();
    layer.classList.remove('is-working');
    layer.toggleAttribute('hidden', true);
    note.hidden = true;
    cursor();
    // The click of the drag that led here is still to come: it must not select.
    if (!swallow) listen(false);
    else
      setTimeout(() => {
        swallow = false;
        if (!shapes.length) listen(false);
      });
  }
  return {
    show(next, handlers) {
      const keep = refusal;
      hide();
      if (keep && next.some(shape => shape.points.some(p => Math.hypot(p.x - keep.at.x, p.y - keep.at.y) < 1e-6))) refusal = keep;
      shapes = next.filter(shape => shape.points.length >= (shape.closed ? 3 : 2)).map(shape => ({ ...shape }));
      if (!shapes.length) return;
      actions = handlers;
      layer.toggleAttribute('hidden', false);
      listen(true);
      draw();
    },
    hide,
    dragging: () => !!held?.moved,
    preview(rings, warn = false) {
      lines = rings;
      refused = warn;
      queue();
    },
    destroy() {
      hide();
      listen(false);
      layer.remove();
      note.remove();
    },
  };
}
