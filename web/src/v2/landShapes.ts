/**
 * Fields, orchards, paddies, woods, marshes… edited as shapes: the shape under a click shows its handles, its points are
 * pulled, its type changed, it is removed or a new one is drawn. Every change is one entry of the recipe's land edits
 * (landEdits.ts), applied to the map on release and taken again by the next generation of the land.
 */
import type { LandArea, Polygon, PolyH, Vec2, World } from '../gen/types';
import type { PageActions, PageState } from './page/contract';
import { notePatch } from '../render/heightPatch';
import { byHand } from './cityCode';
import { editFeedback } from './editFeedback';
import { historyShortcut, ownsTextUndo } from './editHistory';
import { registerTexts } from './editTexts';
import { registerMessages, setText, translate, numberLocale } from './i18n';
import { areaOf, editBox, LAND_TYPES, landEditsMissing, landEditsOf, landEditsOn, landTypeOf, nextLandEditId, roundRing, withLandEdits, type LandEdit, type LandType } from './landEdits';
import { naturalWoods } from './displayForest';
import { editHistoryOf } from './page/editHistory';
import { completeTerrainPreview } from './page/view3d';
import { createShapeHandles, type HandleDrag, type ShapeHandles } from './shapeHandles';
import { sharedEnds } from './ringWindow';
import { bbox, pointInShape, ringArea } from './zoneLayers';
import { strokeShapes, type LandPaint } from './sculpt/landStroke';

export const LAND_TYPE_LABELS: Record<LandType, string> = {
  field: 'Field',
  paddy: 'Rice paddy',
  terrace: 'Terraced field',
  orchard: 'Orchard',
  vineyard: 'Vineyard',
  olive: 'Olive grove',
  'palm-garden': 'Palm garden',
  garden: 'Garden',
  'market-garden': 'Market garden',
  meadow: 'Meadow',
  'hay-meadow': 'Hay meadow',
  pasture: 'Pasture',
  commons: 'Commons',
  forest: 'Forest',
  marsh: 'Marsh',
  reed: 'Reed bed',
};
const TEXTS = [
  'Click a field, a wood or a marsh to edit its outline.',
  'Pull a point or a side. The map follows on release.',
  'Click the corners of the new shape, then its first corner or Enter. Escape cancels.',
  'Edit land shapes',
  'Draw a shape',
  'Finish the shape',
  'Remove this shape',
  'Restore the generated land here',
  'Natural woods grow back here when the shape is removed.',
  'Natural woods grow here: the ground does not look cleared.',
  'Clear to meadow',
  'Land type',
  'The outline crosses itself.',
  'This would cut the shape in two. Clear a passage with the brush instead.',
  'The shape is too small.',
  'No free ground there: water, towns and farms keep theirs.',
  'No field, wood or marsh here.',
  'Change of a land shape',
  'Land type changed',
  'Land shape removed',
  'Land shape drawn',
  'Land painted',
  'Generated land restored',
  '{area} ha',
  'Land shapes changed by hand: {count}. A new generation keeps them.',
  ...Object.values(LAND_TYPE_LABELS),
];
registerTexts(TEXTS);

/** Spacing under which the points of an outline read as a curve: a pulled point then bends it instead of making a spike. */
const CURVE_PX = 14;
const BEND_PX = 70;
const MIN_AREA = 20;
const CLICK_SLOP_PX = 5;

/** The pulled outline: the neighbours of a point follow it along a curve drawn with many points. `metres`: of a pixel. */
export function bentRing(before: readonly Vec2[], after: readonly Vec2[], metres: number): Vec2[] {
  const n = after.length,
    grown = n - before.length;
  if (grown < 0 || grown > 1) return [...after];
  let at = -1,
    moved = 0;
  for (let i = 0; i < n; i++) {
    const old = before[grown && at >= 0 ? i - 1 : i];
    if (old && old.x === after[i].x && old.y === after[i].y) continue;
    if (at < 0) at = i;
    moved++;
  }
  if (at < 0 || moved !== 1) return [...after];
  const previous = after[(at + n - 1) % n],
    next = after[(at + 1) % n],
    from = grown ? { x: (previous.x + next.x) / 2, y: (previous.y + next.y) / 2 } : before[at],
    dx = after[at].x - from.x,
    dy = after[at].y - from.y;
  if (Math.max(Math.hypot(previous.x - from.x, previous.y - from.y), Math.hypot(next.x - from.x, next.y - from.y)) > CURVE_PX * metres) return [...after];
  const out = after.map(p => ({ ...p })),
    reach = BEND_PX * metres;
  for (const step of [1, -1]) {
    let along = 0,
      last = from;
    for (let k = 1; k <= n >> 1; k++) {
      const i = (at + step * k + n * k) % n,
        p = after[i];
      along += Math.hypot(p.x - last.x, p.y - last.y);
      if (along >= reach) break;
      last = p;
      const t = 1 - along / reach,
        share = t * t * (3 - 2 * t);
      out[i] = { x: p.x + dx * share, y: p.y + dy * share };
    }
  }
  return out;
}
/** The pairs of sides that cross, `most` of them at the most. */
function crossings(ring: readonly Vec2[], most: number): [number, number][] {
  const n = ring.length,
    found: [number, number][] = [],
    side = (a: Vec2, b: Vec2, c: Vec2): number => (b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x),
    // From west to east: a side only meets those that begin before it ends.
    west = (i: number): number => Math.min(ring[i].x, ring[(i + 1) % n].x),
    order = ring.map((_, i) => i).sort((i, j) => west(i) - west(j));
  for (let k = 0; k < n; k++) {
    const i = order[k],
      a = ring[i],
      b = ring[(i + 1) % n],
      east = Math.max(a.x, b.x);
    for (let l = k + 1; l < n && west(order[l]) <= east; l++) {
      const j = order[l],
        gap = Math.abs(i - j);
      if (gap === 1 || gap === n - 1) continue;
      const c = ring[j],
        d = ring[(j + 1) % n];
      if (Math.max(a.y, b.y) < Math.min(c.y, d.y) || Math.max(c.y, d.y) < Math.min(a.y, b.y)) continue;
      if (side(a, b, c) * side(a, b, d) < 0 && side(c, d, a) * side(c, d, b) < 0 && found.push([i, j]) >= most) return found;
    }
  }
  return found;
}
/** Whether two sides of the outline cross. */
export const crossesItself = (ring: readonly Vec2[]): boolean => crossings(ring, 1).length > 0;

const MOST_CROSSINGS = 200;
const signedArea = (ring: readonly Vec2[]): number => ring.reduce((sum, p, i) => sum + p.x * ring[(i + 1) % ring.length].y - ring[(i + 1) % ring.length].x * p.y, 0) / 2;
/** An outline pulled over itself, closed where it meets: the ground covered twice is covered, a clearing shut in becomes a
 * hole. Undefined when the pull cuts the shape in two. `before`: the outline pulled, whose own crossings are left alone. */
export function closedOver(ring: readonly Vec2[], before: readonly Vec2[] = []): PolyH | undefined {
  const { head, tail } = sharedEnds(before as Polygon, ring as Polygon),
    still = (i: number): boolean => i < head - 1 || i >= ring.length - tail,
    found = crossings(ring, MOST_CROSSINGS),
    pairs = found.filter(([i, j]) => !still(i) || !still(j));
  if (!pairs.length) return { outer: [...ring], holes: [] };
  if (found.length >= MOST_CROSSINGS) return undefined;
  const met = new Map<number, { t: number; at: Vec2 }[]>();
  for (const [i, j] of pairs) {
    const a = ring[i],
      b = ring[(i + 1) % ring.length],
      c = ring[j],
      d = ring[(j + 1) % ring.length],
      cross = (b.x - a.x) * (d.y - c.y) - (b.y - a.y) * (d.x - c.x),
      t = ((c.x - a.x) * (d.y - c.y) - (c.y - a.y) * (d.x - c.x)) / cross,
      at = { x: a.x + t * (b.x - a.x), y: a.y + t * (b.y - a.y) },
      along = Math.abs(d.x - c.x) > Math.abs(d.y - c.y) ? (at.x - c.x) / (d.x - c.x) : (at.y - c.y) / (d.y - c.y);
    met.set(i, [...(met.get(i) ?? []), { t, at }]);
    met.set(j, [...(met.get(j) ?? []), { t: along, at }]);
  }
  // Walked once: each return to a crossing closes a loop.
  const loops: Vec2[][] = [],
    walk: Vec2[] = [],
    open = new Set<Vec2>();
  ring.forEach((p, i) => {
    walk.push(p);
    for (const { at } of (met.get(i) ?? []).sort((a, b) => a.t - b.t)) {
      if (open.has(at)) {
        const loop = walk.splice(walk.lastIndexOf(at));
        for (const q of loop) open.delete(q);
        loops.push(loop);
      }
      walk.push(at);
      open.add(at);
    }
  });
  loops.push(walk);
  const sized = loops.map(loop => ({ loop, size: signedArea(loop) })).sort((a, b) => Math.abs(b.size) - Math.abs(a.size)),
    { loop: main, size } = sized[0],
    kept = new Set(main),
    // It starts where the outline did, so that only the ground pulled reads as changed.
    start = main.indexOf(ring.find(p => kept.has(p)) ?? main[0]),
    outer = [...main.slice(start), ...main.slice(0, start)],
    least = Math.max(MIN_AREA, Math.min(1000, Math.abs(size) / 50)),
    holes: Vec2[][] = [];
  for (const { loop, size: own } of sized.slice(1)) {
    if (Math.abs(own) < least) continue;
    const within = pointInShape(loop[loop.length >> 1], outer),
      same = own > 0 === size > 0;
    if (within && !same) holes.push(loop);
    else if (!within && same) return undefined;
  }
  return { outer, holes };
}
const measures = new WeakMap<Polygon, { box: ReturnType<typeof bbox>; size: number }>();
/** An outline is never changed in place: a wood of ten thousand points is measured once. */
function measureOf(ring: Polygon): { box: ReturnType<typeof bbox>; size: number } {
  let known = measures.get(ring);
  if (!known) measures.set(ring, (known = { box: bbox(ring), size: ringArea(ring) }));
  return known;
}
/** The land area under a point: the smallest one, as a garden inside a meadow. */
export function landAt(world: World, p: Vec2): LandArea | undefined {
  let best: LandArea | undefined,
    size = Infinity;
  for (const area of world.landuse?.areas ?? []) {
    const {
      box: [x0, y0, x1, y1],
      size: own,
    } = measureOf(area.poly);
    if (p.x < x0 || p.x > x1 || p.y < y0 || p.y > y1 || !pointInShape(p, area.poly, area.holes)) continue;
    if (own < size || area.hand?.startsWith('land-')) [best, size] = [area, own];
  }
  return best;
}

/** A shape on the map, being edited. */
export interface LandSelection {
  /** Its edit, once changed by hand. */
  edit?: LandEdit;
  type: LandType;
  area: LandArea;
}
export interface LandShapes {
  start(): void;
  stop(): void;
  active(): boolean;
  /** Selects the shape under a point; false when there is none. */
  select(point: Vec2): boolean;
  clear(): void;
  selected(): LandSelection | undefined;
  /** A shape removed by hand is in hand: its land can be restored. */
  emptied(): boolean;
  /** Of the shape in hand, or of the one being drawn. */
  setType(type: LandType): Promise<void>;
  setOutline(ring: Polygon): Promise<string | undefined>;
  remove(): Promise<void>;
  /** Natural woods stand where the shape would be removed: the ground would not look cleared. */
  woodsReturn(): boolean;
  restore(): Promise<void>;
  /** Starts drawing a new shape of the type; the type of the one being drawn changes. */
  draw(type: LandType): void;
  drawing(): boolean;
  finishDrawing(): Promise<void>;
  /** A stroke of the land brush, kept as edits. False when it touched no free ground. */
  paint(path: readonly Vec2[], radius: number, kind: LandPaint): Promise<boolean>;
  count(): number;
  subscribe(listener: () => void): () => void;
}
const tools = new WeakMap<PageState, LandShapes>();
/** The land shape tool of the page, made on first use. */
export function landShapes(state: PageState, actions: PageActions): LandShapes {
  let tool = tools.get(state);
  if (!tool) tools.set(state, (tool = createLandShapes(state, actions)));
  return tool;
}

function createLandShapes(state: PageState, actions: PageActions): LandShapes {
  const map = document.querySelector<HTMLElement>('#map')!,
    listeners = new Set<() => void>();
  let on = false,
    /** A shape removed by hand, just now or under the last click: its land can be restored or cleared. */
    emptied: LandEdit | undefined,
    handles: ShapeHandles | undefined,
    selection: LandSelection | undefined,
    sketch: { type: LandType; points: Vec2[]; at?: Vec2 } | undefined,
    press: { x: number; y: number } | undefined,
    shownWorld: World | undefined;
  const tell = (): void => listeners.forEach(listener => listener()),
    world = (): World | undefined => (state.previewBase ? undefined : state.world),
    edits = (): LandEdit[] => (world() ? landEditsOf(state.settings, world()!) : []),
    pixel = (): number => 1 / state.client.viewer.getView().scale;
  const groundAt = (sx: number, sy: number): Vec2 | undefined => state.client.groundAt(sx, sy, map.clientWidth, map.clientHeight);

  function show(): void {
    handles ??= createShapeHandles({ map, projection: () => state.client.viewer.projection(), groundAt, busy: () => state.busy });
    if (sketch) {
      handles.hide();
      drawSketch();
      return;
    }
    if (!selection) return handles.hide();
    const { area } = selection;
    let ring: Vec2[] = area.poly;
    handles.show([{ id: selection.edit?.id ?? 'land', points: ring, closed: true, mode: 'points', whole: true }], {
      move: ({ points, part }: HandleDrag) => (ring = part === 'point' || part === 'edge' ? bentRing(area.poly, points, pixel()) : points),
      drop: ({ points, part }: HandleDrag) => setOutline(part === 'point' || part === 'edge' ? (points.length === ring.length ? points : bentRing(area.poly, points, pixel())) : points),
    });
  }
  /** Applies a new list of edits as one named undo step; the map is redone over the ground the change touches only. */
  async function commit(label: string, next: LandEdit[], changed: Parameters<typeof editBox>): Promise<void> {
    const before = world();
    if (!before?.landuse) return;
    // A map that missed some edits changes elsewhere too: it is redone whole.
    const local = !landEditsMissing(before, edits());
    const run = async (): Promise<void> => {
      const kept = state.settings.landEdits,
        on = landEditsOn(before),
        list = [...(kept ?? []).filter(edit => edit.on !== on), ...next],
        after = withLandEdits(before, next),
        box = editBox(...changed);
      if (after === before) return;
      if (list.length) state.settings.landEdits = list;
      else delete state.settings.landEdits;
      if (box && local) notePatch(before.landuse!, after.landuse!, box);
      try {
        await actions.applyDirectMapEdit(byHand(after));
      } catch (error) {
        if (kept) state.settings.landEdits = kept;
        else delete state.settings.landEdits;
        throw error;
      }
    };
    const history = editHistoryOf(state);
    await editFeedback.update('land', () => (history ? history.edit(label, run) : run()));
  }
  const ground = (area: LandArea): PolyH[] => [{ outer: roundRing(area.poly), holes: (area.holes ?? []).map(roundRing) }];
  /** The selection as an edit, moved to the end of the list: the shape touched last lies on top. */
  async function replace(label: string, area: LandArea | undefined): Promise<void> {
    const held = selection,
      at = world();
    if (!held || !at || state.busy) return;
    const list = edits(),
      others = list.filter(edit => edit.id !== held.edit?.id),
      rounded = area && { ...area, poly: roundRing(area.poly), ...(area.holes ? { holes: area.holes.map(roundRing) } : {}), ...(area.strips ? { strips: area.strips.map(roundRing) } : {}) };
    if (rounded) delete rounded.hand;
    const edit: LandEdit = { id: held.edit?.id ?? nextLandEditId(list), on: landEditsOn(at), ground: held.edit?.ground ?? ground(held.area), ...(rounded ? { area: rounded } : {}) };
    const keep = rounded || edit.ground.length;
    await commit(label, keep ? [...others, edit] : others, [held.edit, edit]);
    // Another tool was taken while the map was redone: nothing stays in hand.
    if (!on) return;
    selection = rounded ? { edit, type: landTypeOf(rounded), area: rounded } : undefined;
    emptied = !rounded && edit.ground.length ? edit : undefined;
    shownWorld = world();
    show();
    tell();
  }
  async function setOutline(points: readonly Vec2[]): Promise<string | undefined> {
    if (!selection) return undefined;
    const closed = closedOver(roundRing([...points]), selection.area.poly);
    if (!closed) return translate('This would cut the shape in two. Clear a passage with the brush instead.');
    if (ringArea(closed.outer) < MIN_AREA) return translate('The shape is too small.');
    await replace('Change of a land shape', areaOf(selection.type, closed.outer, selection.area, [...(selection.area.holes ?? []), ...closed.holes]));
    return undefined;
  }
  function select(point: Vec2): boolean {
    if (!on) return false;
    const at = world(),
      area = at && landAt(at, point);
    emptied = area ? undefined : [...edits()].reverse().find(e => !e.area && e.ground.some(shape => pointInShape(point, shape.outer, shape.holes)));
    if (!area) {
      if (!emptied) return false;
      selection = undefined;
      show();
      tell();
      return true;
    }
    const edit = area.hand?.startsWith('land-') ? edits().find(e => e.id === area.hand) : undefined;
    // An edited shape shows the outline the user gave it, water and towns not yet cut out of it.
    selection = { edit, type: landTypeOf(area), area: edit?.area ?? area };
    shownWorld = at;
    show();
    tell();
    return true;
  }
  function clear(): void {
    if (!selection && !sketch && !emptied) return;
    emptied = undefined;
    selection = undefined;
    sketch = undefined;
    handles?.preview([]);
    handles?.hide();
    outline.replaceChildren();
    tell();
  }

  // ---- drawing a new shape
  const NS = 'http://www.w3.org/2000/svg',
    outline = document.createElementNS(NS, 'svg');
  outline.classList.add('land-shape-sketch');
  outline.dataset.illustrationExclude = '';
  outline.style.cssText = 'position:absolute;inset:0;width:100%;height:100%;pointer-events:none;z-index:4;overflow:hidden';
  map.append(outline);
  function drawSketch(): void {
    if (!sketch) return outline.replaceChildren();
    const projection = state.client.viewer.projection(),
      out: [number, number] = [0, 0],
      points = [...sketch.points, ...(sketch.at ? [sketch.at] : [])].flatMap(p => (projection.project(p.x, p.y, out) ? [`${out[0].toFixed(1)},${out[1].toFixed(1)}`] : []));
    outline.replaceChildren(
      ...(
        [
          ['#000', 4, 0.5],
          ['#fff', 2, 1],
        ] as const
      ).map(([color, width, opacity]) => {
        const line = document.createElementNS(NS, 'polygon');
        line.setAttribute('points', points.join(' '));
        line.setAttribute('fill', width === 2 ? '#fff' : 'none');
        line.setAttribute('fill-opacity', '0.18');
        line.setAttribute('stroke', color);
        line.setAttribute('stroke-width', String(width));
        line.setAttribute('stroke-opacity', String(opacity));
        return line;
      }),
      ...sketch.points.slice(0, 1).flatMap(p => {
        if (!projection.project(p.x, p.y, out)) return [];
        const dot = document.createElementNS(NS, 'circle');
        for (const [name, value] of Object.entries({ cx: out[0], cy: out[1], r: 6, fill: '#fff', stroke: '#000', 'stroke-width': 1.5 })) dot.setAttribute(name, String(value));
        return [dot];
      }),
    );
  }
  async function finishDrawing(): Promise<void> {
    const done = sketch,
      at = world();
    if (!done || !at || state.busy) return;
    const ring = roundRing(done.points),
      refusal = ring.length < 3 || ringArea(ring) < MIN_AREA ? 'The shape is too small.' : crossesItself(ring) ? 'The outline crosses itself.' : undefined;
    if (refusal) return actions.toast(refusal, true);
    const edit: LandEdit = { id: nextLandEditId(edits()), on: landEditsOn(at), ground: [], area: areaOf(done.type, ring) };
    if (!withLandEdits(at, [...edits(), edit]).landuse?.areas.some(area => area.hand === edit.id)) return actions.toast('No free ground there: water, towns and farms keep theirs.', true);
    sketch = undefined;
    drawSketch();
    await commit('Land shape drawn', [...edits(), edit], [edit]);
    // Another tool was taken: it has no use for the outline.
    if (!on || sketch) return;
    selection = { edit, type: done.type, area: edit.area! };
    shownWorld = world();
    show();
    tell();
  }
  async function paint(path: readonly Vec2[], radius: number, kind: LandPaint): Promise<boolean> {
    const at = world();
    if (!at?.landuse) return false;
    const list = edits(),
      first = Number(nextLandEditId(list).slice(5));
    const made = strokeShapes(at, path, radius).map((shape, i): LandEdit => {
      const outer = roundRing(shape.outer),
        holes = shape.holes.map(roundRing);
      return { id: `land-${first + i}`, on: landEditsOn(at), ground: kind === 'clear' ? [{ outer, holes }] : [], ...(kind === 'clear' ? { wipe: true } : { area: areaOf(kind, outer, undefined, holes) }) };
    });
    if (!made.length) return false;
    await commit('Land painted', [...list, ...made], made);
    return true;
  }

  const pointOf = (e: MouseEvent): Vec2 | undefined => {
    const r = map.getBoundingClientRect();
    return groundAt(e.clientX - r.left, e.clientY - r.top);
  };
  map.addEventListener('pointerdown', e => (press = { x: e.clientX, y: e.clientY }), true);
  map.addEventListener('pointermove', e => {
    if (!sketch) return;
    sketch.at = pointOf(e);
    drawSketch();
  });
  map.addEventListener(
    'click',
    e => {
      if (!on || e.target !== state.canvas) return;
      e.stopImmediatePropagation();
      if (!press || Math.hypot(e.clientX - press.x, e.clientY - press.y) > CLICK_SLOP_PX || state.busy) return;
      const point = pointOf(e);
      if (!point) return;
      if (sketch) {
        const [start] = sketch.points,
          near = pixel() * 12;
        if (start && sketch.points.length > 2 && Math.hypot(start.x - point.x, start.y - point.y) < near) return void finishDrawing();
        sketch.points.push(point);
        drawSketch();
        tell();
      } else if (!select(point)) {
        clear();
        actions.toast('No field, wood or marsh here.');
      }
    },
    true,
  );
  function takePointBack(): void {
    sketch?.points.pop();
    drawSketch();
    tell();
  }
  window.addEventListener(
    'keydown',
    e => {
      if (on && sketch?.points.length && historyShortcut(e) === 'undo' && !ownsTextUndo(e.target)) {
        takePointBack();
        e.preventDefault();
        return e.stopImmediatePropagation();
      }
      if (!on || (e.target as HTMLElement | null)?.closest?.('input, textarea, select, dialog')) return;
      // Held by its card: both are put away together.
      if (e.key === 'Escape' && !sketch && document.body.dataset.betaUse === 'select' && !handles?.dragging()) {
        clear();
        return stop();
      }
      if (sketch && e.key === 'Enter') void finishDrawing();
      else if (sketch && e.key === 'Backspace') takePointBack();
      else if (e.key === 'Escape' && !handles?.dragging()) {
        if (sketch || selection) clear();
        else stop();
      } else if ((e.key === 'Delete' || e.key === 'Backspace') && selection) void remove();
      else return;
      e.preventDefault();
      e.stopImmediatePropagation();
    },
    true,
  );
  map.addEventListener('v2-map-view', () => {
    if (sketch) drawSketch();
    if (emptied && !edits().some(e => e.id === emptied!.id && !e.area)) clear();
    if (world() === shownWorld || !selection) return;
    // Undo, a new generation: the same shape as the map now has it, or nothing.
    const id = selection.edit?.id;
    if (state.busy) return;
    const edit = id ? edits().find(e => e.id === id) : undefined;
    if (edit?.area) {
      selection = { edit, type: landTypeOf(edit.area), area: edit.area };
      shownWorld = world();
      show();
      tell();
    } else clear();
  });
  window.addEventListener('v2-edit-mode', event => {
    if (on && !['paths', 'busy', '3d', 'land'].includes((event as CustomEvent<string>).detail)) stop();
  });
  function start(): void {
    if (on) return;
    window.dispatchEvent(new CustomEvent('v2-edit-mode', { detail: 'paths' }));
    on = true;
    state.canvas.style.cursor = 'crosshair';
    void completeTerrainPreview(state, actions);
    tell();
  }
  function stop(): void {
    if (!on) return;
    // Another tool is taken in the middle of a drawing: a shape that has its corners is finished.
    if (sketch && sketch.points.length > 2) void finishDrawing().catch(error => actions.toast(error instanceof Error ? error.message : String(error), true));
    on = false;
    state.canvas.style.cursor = '';
    clear();
    tell();
  }
  async function remove(): Promise<void> {
    await replace('Land shape removed', undefined);
  }
  let woods: { shape: Polygon; world: World; back: boolean } | undefined;
  function woodsReturn(): boolean {
    const at = world();
    const shape = selection?.area ?? (emptied && { poly: emptied.ground[0].outer, holes: emptied.ground[0].holes });
    if (!shape || !at) return false;
    if (woods?.shape !== shape.poly || woods.world !== at) {
      const { poly, holes } = shape,
        [x0, y0, x1, y1] = bbox(poly),
        points: Vec2[] = [];
      for (let j = 0; j < 12; j++)
        for (let i = 0; i < 12; i++) {
          const p = { x: x0 + ((i + 0.5) / 12) * (x1 - x0), y: y0 + ((j + 0.5) / 12) * (y1 - y0) };
          if (pointInShape(p, poly, holes)) points.push(p);
        }
      woods = { shape: poly, world: at, back: (naturalWoods(at, points) ?? 0) > 0.35 };
    }
    return woods.back;
  }
  return {
    woodsReturn,
    start,
    stop,
    active: () => on,
    select,
    clear,
    selected: () => selection,
    emptied: () => !!emptied,
    async setType(type) {
      if (sketch) {
        sketch.type = type;
        return tell();
      }
      const held = emptied;
      if (held && !state.busy) {
        const [shape] = held.ground,
          edit: LandEdit = { ...held, wipe: undefined, area: areaOf(type, shape.outer, undefined, shape.holes.length ? shape.holes : undefined) };
        delete edit.wipe;
        await commit('Land type changed', [...edits().filter(e => e.id !== held.id), edit], [held, edit]);
        if (!on) return;
        emptied = undefined;
        selection = { edit, type, area: edit.area! };
        shownWorld = world();
        show();
        return tell();
      }
      if (selection && type !== selection.type) await replace('Land type changed', areaOf(type, selection.area.poly, selection.area, selection.area.holes));
    },
    setOutline,
    remove,
    async restore() {
      const held = selection?.edit ?? emptied;
      if (!held || state.busy) return;
      await commit(
        'Generated land restored',
        edits().filter(edit => edit.id !== held.id),
        [held],
      );
      clear();
    },
    draw(type) {
      start();
      // Asked again: the corners already placed stay.
      if (sketch) {
        sketch.type = type;
        return tell();
      }
      clear();
      sketch = { type, points: [] };
      tell();
    },
    drawing: () => !!sketch,
    finishDrawing,
    paint,
    count: () => edits().length,
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
}

/** The card of the land shapes: the tool, the shape in hand, its type and what can be done with it. Returns its clean-up. */
export function mountLandShape(host: HTMLElement, state: PageState, actions: PageActions): () => void {
  const tool = landShapes(state, actions),
    root = document.createElement('div');
  root.className = 'land-shape-card';
  const make = <K extends keyof HTMLElementTagNameMap>(tag: K, text?: string): HTMLElementTagNameMap[K] => {
    const node = document.createElement(tag);
    if (text) setText(node, text);
    root.append(node);
    return node;
  };
  const button = (text: string, id: string, run: () => unknown): HTMLButtonElement => {
    const node = make('button', text);
    node.type = 'button';
    node.className = 'small';
    node.dataset.landShape = id;
    node.onclick = () => void Promise.resolve(run()).catch(error => actions.toast(error instanceof Error ? error.message : String(error), true));
    return node;
  };
  const edit = button('Edit land shapes', 'edit', () => (tool.active() ? tool.stop() : tool.start())),
    label = make('label'),
    caption = document.createElement('span'),
    type = document.createElement('select'),
    size = document.createElement('output');
  setText(caption, 'Land type');
  type.dataset.landShape = 'type';
  for (const id of LAND_TYPES) {
    const option = document.createElement('option');
    option.value = id;
    setText(option, LAND_TYPE_LABELS[id]);
    type.append(option);
  }
  label.append(caption, ' ', type, ' ', size);
  type.onchange = () => void tool.setType(type.value as LandType).catch(error => actions.toast(String(error), true));
  const draw = button('Draw a shape', 'draw', () => (tool.drawing() ? tool.finishDrawing() : tool.draw(type.value as LandType))),
    remove = button('Remove this shape', 'remove', () => tool.remove()),
    natural = make('p', 'Natural woods grow back here when the shape is removed.'),
    clear = button('Clear to meadow', 'clear', () => tool.setType('meadow')),
    restore = button('Restore the generated land here', 'restore', () => tool.restore()),
    hint = make('p'),
    count = make('p');
  hint.className = count.className = natural.className = 'hint';
  hint.setAttribute('role', 'status');
  function sync(): void {
    const held = tool.selected();
    edit.setAttribute('aria-pressed', String(tool.active()));
    if (held) type.value = held.type;
    size.textContent = held ? translate('{area} ha').replace('{area}', ((ringArea(held.area.poly) - (held.area.holes ?? []).reduce((sum, hole) => sum + ringArea(hole), 0)) / 10000).toLocaleString(numberLocale(), { maximumFractionDigits: 2 })) : '';
    remove.hidden = !held;
    natural.hidden = !(held || tool.emptied()) || !tool.woodsReturn();
    if (!natural.hidden) setText(natural, held ? 'Natural woods grow back here when the shape is removed.' : 'Natural woods grow here: the ground does not look cleared.');
    clear.hidden = natural.hidden || held?.type === 'meadow';
    restore.hidden = !held?.edit?.ground.length && !tool.emptied();
    setText(draw, tool.drawing() ? 'Finish the shape' : 'Draw a shape');
    hint.hidden = !tool.active();
    setText(hint, tool.drawing() ? 'Click the corners of the new shape, then its first corner or Enter. Escape cancels.' : held ? 'Pull a point or a side. The map follows on release.' : 'Click a field, a wood or a marsh to edit its outline.');
    const n = tool.count();
    count.hidden = !n;
    count.textContent = translate('Land shapes changed by hand: {count}. A new generation keeps them.').replace('{count}', n.toLocaleString(numberLocale()));
  }
  const unsubscribe = tool.subscribe(sync);
  window.addEventListener('v2-recipe-change', sync);
  sync();
  host.append(root);
  return () => {
    unsubscribe();
    window.removeEventListener('v2-recipe-change', sync);
    root.remove();
  };
}

/** Puts the recipe's land edits back on a map that lost them (a natural land cover made again, an older save). */
export function mountLandEditSync(state: PageState, actions: PageActions): void {
  const updateWorld = actions.updateWorld;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const sync = (): void => {
    timer = undefined;
    const world = state.world;
    if (!world || state.previewBase || !landEditsMissing(world, landEditsOf(state.settings, world))) return;
    if (state.busy) {
      timer = setTimeout(sync, 1000);
      return;
    }
    const next = withLandEdits(world, landEditsOf(state.settings, world));
    if (next !== world) actions.applyDirectMapEdit(next).catch(error => actions.log(`Land edits not restored: ${String(error instanceof Error ? error.message : error)}`));
  };
  actions.updateWorld = keepInspector => {
    updateWorld(keepInspector);
    if (timer === undefined) timer = setTimeout(sync, 0);
  };
}
