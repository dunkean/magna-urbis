import type { Design, InteriorPlan, Level, Part, PlanStorey, Point, Proposal, Shape } from './types';
import type { InteriorCard } from '../interiors/contract';
import { clip, fits, floorLand, shape } from './planFootprint';
import { combine, rectangle, snapRing, valid, validateDesign } from './geometry';

export const uid = () => crypto.randomUUID();
export const part = (s: Shape, from?: Part): Part => ({
  id: uid(),
  roof: from?.roof ?? 'auto',
  pitch: from?.pitch ?? 0,
  turn: from?.turn ?? 0,
  ...(from?.windows === undefined ? {} : { windows: from.windows }),
  ...(from?.coverMaterial ? { coverMaterial: from.coverMaterial } : {}),
  ...(from?.annexUse ? { annexUse: from.annexUse } : {}),
  ...(from?.program ? { program: from.program } : {}),
  ...(from?.roofGroup ? { roofGroup: from.roofGroup } : {}),
  ...(from?.extra ? { extra: from.extra } : {}),
  outer: s.outer,
  holes: s.holes,
});
export const level = (parts: Part[] = [], height = 3.2): Level => ({ id: uid(), height, parts, seed: 0, windows: 'auto' });
export function example(french: boolean, empty = false): Design {
  const shape = rectangle({ x: -8, y: -5 }, { x: 8, y: 5 });
  return { version: 1, name: empty ? (french ? 'Sans titre' : 'Untitled') : french ? 'Auberge du Pont' : 'Bridge Inn', role: 'commerce.inn', culture: 'european-organic', seed: 0, levels: empty ? [level()] : [level([part(shape)], 3.6), level([part(structuredClone(shape))], 3)] };
}

// Plans use map metres. Translate every position together, never the tangent vectors on the openings.
export function localStorey(source: PlanStorey, move: (p: Point) => Point): PlanStorey {
  const s = structuredClone(source);
  for (const list of [s.rooms, s.furniture, s.grounds, s.hearths, s.stairs]) for (const item of list ?? []) item.outline = item.outline.map(move);
  for (const stair of s.stairs) {
    stair.foot = move(stair.foot);
    stair.head = move(stair.head);
  }
  for (const item of [...s.doors, ...s.windows]) item.at = move(item.at);
  return s;
}
/** Map plans have floating-point T-junctions. Where the exact union leaves
 * a hairline slit, give both sides of each shared wall the same vertices
 * before snapping to the workshop grid. Keep the rooms themselves intact. */
function roomLand(rooms: Shape[], shells: Shape[]): Shape[] {
  try {
    if (shells.length) return floorLand(shells.map(p => part(p)));
    return combine(clip(rooms, [], 'union'), [], 'union');
  } catch (error) {
    const points = rooms.flatMap(room => room.outer);
    if (!rooms.every(valid) || points.length > 4096) throw error;
    const divided = rooms.map(({ outer }) =>
      shape(
        outer.flatMap((a, i) => {
          const b = outer[(i + 1) % outer.length],
            dx = b.x - a.x,
            dy = b.y - a.y,
            length = Math.hypot(dx, dy);
          const along = (p: Point) => (p.x - a.x) * dx + (p.y - a.y) * dy;
          const tolerance = 0.0005;
          const interior = points.filter(p => Math.abs((p.x - a.x) * dy - (p.y - a.y) * dx) <= tolerance * length && along(p) > tolerance * length && along(p) < length * (length - tolerance));
          return [a, ...interior.sort((p, q) => along(p) - along(q))];
        }),
      ),
    );
    return floorLand(divided.map(({ outer }) => part(shape(snapRing(outer, true)))));
  }
}

export function fromPlan(card: InteriorCard, plan: InteriorPlan, name: string): Design {
  const origin = card.bodies[0].outline[0];
  const move = (p: Point) => ({ x: p.x - origin.x, y: p.y - origin.y });
  const levels = plan.storeys.map((s, index) => {
    const fixed = localStorey(s, move);
    // Keep the native outline if it covers this floor exactly. Otherwise
    // dissolve partitions before rounding, especially oblique T-junctions.
    const floor = plan.attic && index === plan.storeys.length - 1 ? Math.max(0, index - 1) : index;
    const shells = card.bodies.filter(b => b.floors > floor).map(b => shape(b.outline.map(move)));
    const rooms = fixed.rooms.map(r => shape(r.outline));
    const land = roomLand(rooms, shells.length && fits({ ...fixed, grounds: [] }, shells) ? shells : []);
    const parts = land.map(p => part(p));
    const b = card.bodies[s.rooms[0]?.body ?? 0];
    const l = level(parts, b?.eave ? Math.max(2.2, Math.min(15, b.eave / b.floors)) : 3.2);
    return { ...l, fixed };
  });
  return validateDesign({ version: 1, name: name.slice(0, 90), role: card.role, culture: card.culture || 'european-organic', seed: 0, levels, entrance: move(card.entrance) });
}

export interface Snapshot {
  design: Design;
  level: number;
  selected?: string;
}
/** Revisions belong to gestures, including a trip back to an old snapshot. */
export class Journal {
  private past: Snapshot[] = [];
  private future: Snapshot[] = [];
  private ticket = 0;
  private replacement?: AbortController;
  constructor(public now: Snapshot) {}
  // Loading a file or drawing a candidate must not interrupt computation
  // of the displayed plan. Only the latest candidate may replace it.
  beginReplacement() {
    this.cancelReplacement();
    this.replacement = new AbortController();
    return this.replacement.signal;
  }
  cancelReplacement() {
    this.replacement?.abort();
    this.replacement = undefined;
  }
  get undoable() {
    return !!this.past.length;
  }
  get redoable() {
    return !!this.future.length;
  }
  commit(next: Snapshot) {
    this.cancelReplacement();
    this.past.push(this.now);
    if (this.past.length > 80) this.past.shift();
    this.future = [];
    this.now = next;
    this.ticket++;
  }
  travel(back: boolean) {
    const [src, dest] = back ? [this.past, this.future] : [this.future, this.past];
    const next = src.pop();
    if (!next) return false;
    this.cancelReplacement();
    dest.push(this.now);
    this.now = next;
    this.ticket++;
    return true;
  }
  async compute(generate: (d: Design) => Promise<Proposal>) {
    const id = ++this.ticket;
    try {
      const proposed = await generate(this.now.design);
      if (id === this.ticket) return proposed;
    } catch (error) {
      if (id === this.ticket) throw error;
    }
  }
}

export const draftKey = 'mu-atelier:draft:1';
export { transferKey } from './editorTab';
export function readDesign(text: string): Design {
  if (text.length > 8_000_000) throw Error('8 MB maximum');
  return validateDesign(JSON.parse(text));
}
