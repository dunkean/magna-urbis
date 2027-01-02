/** A documented town house (rust/crates/core/src/urban/forms/house_types.json) as the page reads it: the record of one
 * house and the table give the storeys and every opening of its street wall. The 3D town, the workshop sheets and the floor
 * plan all take them here, so a window of the facade is a window of the room behind it. */
import table from '../../../rust/crates/core/src/urban/forms/house_types.json';
import { hash } from './city3d/massing';

/** What the town says of one house (`front` of its main massing piece, rust massing/typed.rs). Plan metres, heights over the ground floor. */
export interface HouseRecord {
  type: string;
  /** Its occupant, a trade of the table. */
  who: string;
  /** Foot of the top storey's street wall; a round house has none. */
  edge: [number, number, number, number];
  ground: number;
  storey: number;
  floors: number;
  shop?: boolean;
  /** What closes its yard on the street. */
  yard?: 'wall' | 'hedge' | 'fence' | 'none';
  /** Depth of the walk under the house. */
  walk?: number;
  /** How far each storey stands over the one below. */
  jetty?: number;
  /** How far the wall of each storey stands behind the top one, when they do not step alike. */
  insets?: number[];
  /** Height of the gable on the street. */
  rise?: number;
  /** A way to the yard, at the end (1) or the start (-1) of `edge`. */
  passage?: 1 | -1;
  /** Gabled room over the street wall: middle along the wall, width, height of its walls. */
  cross?: [number, number, number];
  /** A part of the upper floors built out over the street: middle along the wall, width, how far out. */
  oriel?: [number, number, number];
  stacks?: [number, number][];
  /** Where a fire burns on the ground floor without a stack over it. */
  fires?: [number, number][];
  /** Middle of the collar round the hole that lets its smoke out. */
  hole?: [number, number];
  /** The arches of its galleries: a line over each row of posts, from and to on the plan, the floor and the top of the arches. */
  galleries?: { shape: ArchShape; thick: number; bays: number; lines: [number, number, number, number, number, number][] }[];
  /** How far the street lies under the floor at both ends of `edge` (m). */
  falls?: [number, number];
  /** Means of its household, 0 to 1. */
  means?: number;
  /** Dwellings side by side under one roof. */
  units?: number;
  /** The roof over a floor one can stand on: how many levels, ridge over the eaves, width between the eaves. */
  attic?: [number, number, number];
  /** The steep part of a mansard roof: how far it runs back, and how high. */
  brisis?: [number, number];
  /** Its other walls that stand on a street. */
  sides?: SideRecord[];
}
/** A second wall on a street: `edge` as for the first, the height of the gable it carries, and the storeys of a rear wing when it
 * is the wing's. */
export interface SideRecord {
  edge: [number, number, number, number];
  rise?: number;
  wing?: { ground: number; storey: number; floors: number };
}
/** How the street wall of a type is drawn. */
export interface FrontStyle {
  diele?: boolean;
  loft?: number;
  /** Shape of the arches over its openings; none when absent. */
  arch?: ArchShape;
  door: [number, number];
  window: [number, number];
  lights?: number;
  /** Openings of each floor from the street up, the last serving the floors above: height of the sill, width and height, share of the bays that have one. */
  levels?: { sill: number; window: [number, number]; share: number }[];
  course?: boolean;
  /** Lights side by side in the middle of some floors (the street's is 0): how many, width and height of one, first and last floor. */
  middle?: { lights: number; window: [number, number]; floors: [number, number] };
  eaves?: number;
  /** A metal gutter under its eaves, and its pipe down the front. */
  gutter?: boolean;
  /** Distance between the posts of a timber wall (m): under 0.8 m they stand close and need no brace. */
  studs?: number;
  /** A tower: few small openings at odd places. */
  sparse?: boolean;
  /** Where the door stands: at one end of the front, in its middle, or anywhere. */
  entry?: 'side' | 'middle' | 'free';
  /** Share of its stores that have a hoist door. */
  hoist?: number;
  /** Its balconies: from which floor to which (or on which alone, `at`), the share of the bays that have one (1: from end to end), how deep, and what closes them. */
  balcony?: { floors: [number, number]; at?: number[]; share: number; depth: [number, number]; rail: 'iron' | 'wall' | 'glass' | 'stone' };
  /** Share of its houses with a garage on the street. */
  garage?: number;
  /** How its doors are made: panelled, flush as in the last century, or two carved or studded leaves; planks on strap hinges, and board
   * shutters at the windows, where it says nothing. */
  joinery?: 'panelled' | 'flush' | 'leaves';
  /** What closes its windows where it is not glass: bars, a lattice, paper on a grid, board leaves, or nothing. */
  filling?: 'bars' | 'lattice' | 'screen' | 'leaves' | 'open';
  /** What goes round its openings where it is not dressed stone: nothing, a wooden frame, or a carved one. */
  surround?: 'plain' | 'wood' | 'carved';
  /** A slab that shades its doors and upper windows, how far out (m). */
  hood?: number;
  /** A bench of masonry beside its door, how deep (m). */
  bench?: number;
  /** Its shop is open over the whole front beside the door, and closed at night with boards. */
  shutters?: boolean;
}
/** Doors, windows and shops made in a workshop or a factory, as in every town since the eighteenth century. */
export const builtByTrades = (style: FrontStyle): boolean => style.joinery === 'panelled' || style.joinery === 'flush';
export type ArchShape = 'round' | 'pointed' | 'segment' | 'ogee';
export type OpeningKind = 'door' | 'portal' | 'shop' | 'passage' | 'window' | 'hatch';
/** `x`: its middle, from the middle of the wall towards the end of `edge`. `floor`: a storey, or `floors` and over for the gable. */
export interface Opening {
  kind: OpeningKind;
  floor: number;
  x: number;
  width: number;
  bottom: number;
  top: number;
  /** Under a low arch rather than a round one. */
  low?: true;
  arch?: ArchShape;
  /** Its board shutters are closed: few households glazed more than the windows of their best room. */
  closed?: true;
  /** Square-headed in a house of arches. */
  plain?: true;
  /** A shop closed by boards, between posts over a low bench. */
  boards?: true;
  /** The door of a garage. */
  garage?: true;
  /** Lights side by side, when not those of the type. */
  lights?: number;
  /** In the slope of the roof: how far behind the street wall it stands, and the width of its dormer. */
  behind?: number;
  bay?: number;
  /** In the face of an oriel, this far before the wall. */
  out?: number;
}
export interface HouseLayout {
  record: HouseRecord;
  style: FrontStyle;
  trade: Trade;
  stepped: boolean;
  width: number;
  bays: number;
  /** Floor of each storey, then the eaves. */
  levels: number[];
  /** How far the wall of each storey stands behind the top one. */
  insets: number[];
  openings: Opening[];
  balconies: Balcony[];
  attic?: AtticUse;
  /** A wall on a second street, without the door of the house. */
  side?: SideWall;
  /** Whether each end meets another wall drawn on a street, at the start and at the end of `edge`. */
  joined: [boolean, boolean];
  /** Metres along the street for each metre back, of the walls that leave it at both ends: not zero on a skewed lot. */
  skew?: [number, number];
}
/** A balcony: from and to along the wall, and how far it stands out. */
export interface Balcony {
  floor: number;
  from: number;
  to: number;
  deep: number;
}
/** Where a second wall on a street meets the first. */
export interface SideWall {
  /** The end at the corner, 1 or -1 along `edge`; 0 when they do not touch. */
  corner: number;
  /** How much shorter each storey is at that end, under the floors that stand out over the first street. */
  short: number[];
  /** The shop at the corner opens on both streets. */
  shop: boolean;
}
/** What stands under the roof, in the words of the planner (rust/crates/interiors attic.rs). */
export interface AtticUse {
  kind: 'loft' | 'lumber' | 'chamber' | 'servants' | 'workshop';
  levels: number;
  /** From one floor of the roof to the next. */
  lift: number;
  rise: number;
  span: number;
  across: boolean;
  /** Slope its dormers stand in, where the roof breaks. */
  steep?: number;
}
interface Trade {
  workshop?: boolean;
  loft?: boolean;
  lights?: boolean;
  /** The role its floor plan follows. */
  plan?: string;
  /** What its household does under the roof. */
  attic?: AtticUse['kind'];
}
interface TypeData {
  bay: number;
  roof?: { form?: string; gable?: string };
  front: FrontStyle;
  /** Its windows are glazed. */
  glass: boolean;
}
/** From the eaves to the next floor of the roof, and what the rafters and a low wall take off a room there (m): attic.rs `FRAME`, `KNEE`. */
const LIFT = 2.2,
  KNEE = 0.25 + 0.9;
type Partial = Record<string, unknown>;
const isObject = (v: unknown): v is Partial => !!v && typeof v === 'object' && !Array.isArray(v);
function lay(under: Partial, over: Partial): Partial {
  const out = { ...under };
  for (const [key, value] of Object.entries(over)) out[key] = isObject(out[key]) && isObject(value) ? lay(out[key], value) : value;
  return out;
}
const parts = table.parts as Record<string, Partial>,
  types = table.types as unknown as Record<string, Partial & { parts: string[] }>,
  trades = table.trades as Record<string, Trade>,
  overlays = table.cultures as Record<string, { parts?: string[]; types?: object }>,
  held = new Map<string, TypeData | undefined>();
/** A type put together as the engine does: its parts in order, its own fields, then what its culture lays over them. */
export function typeOf(id: string, culture: string): TypeData | undefined {
  const key = id + '/' + culture;
  if (held.has(key)) return held.get(key);
  const own = types[id],
    over = (overlays[culture]?.parts ?? []).map(part => parts[part]),
    whole = own && ([...own.parts.map(part => parts[part]), own, ...over].reduce(lay, {}) as unknown as TypeData);
  // A front told floor by floor has no window of its own.
  if (whole) whole.glass = !whole.front.filling && !!(whole.front.window ?? whole.front.levels?.some(l => l.share !== 0));
  if (whole) whole.front = { ...whole.front, window: whole.front.window ?? whole.front.levels?.[whole.front.levels.length - 1].window ?? [0.9, 1.2], gutter: whole.front.gutter && whole.roof?.form !== 'terrace' };
  held.set(key, whole);
  return whole;
}
const glass = new Map<string, boolean>();
/** Whether a culture glazes its windows, by its documented houses: one without any is taken to. */
export function glazed(culture: string): boolean {
  let found = glass.get(culture);
  if (found === undefined) {
    const ids = Object.keys(overlays[culture]?.types ?? {});
    glass.set(culture, (found = !ids.length || ids.some(id => typeOf(id, culture)?.glass)));
  }
  return found;
}

/** The lights of the floors under a gable on the street: a hatch in the middle of a store, windows where somebody lives or works, as
 * far as the slopes leave room. */
function gableLights(attic: AtticUse, style: FrontStyle, lifts: boolean, width: number, floors: number, eave: number, bay: number, seed: number, add: (kind: OpeningKind, floor: number, x: number, w: number, bottom: number, top: number) => void): void {
  for (let k = 0; k < attic.levels; k++) {
    const store = k > 0 || attic.kind === 'loft' || attic.kind === 'lumber',
      sill = eave + k * attic.lift + (style.diele ? 0.45 : 0.72),
      tall = style.diele ? 1.15 : store ? 0.7 : 0.9,
      half = (width / 2) * (1 - (sill + tall + 0.12 - eave) / attic.rise);
    if (half < 0.42) break;
    const floor = floors + k;
    if (style.diele || (store && lifts)) add('hatch', floor, 0, Math.min(0.95, 2 * half - 0.2), sill, sill + 1.15 * Math.min(1, half));
    else if (!store && half > 1.35) for (const side of [-1, 1]) add('window', floor, side * 0.72, 0.8, sill, sill + tall);
    else if (attic.kind !== 'lumber' || k === 0 || seed % 3) add('window', floor, 0, Math.min(store ? 0.6 : 0.9, 2 * half - 0.2), sill, sill + tall);
    if (style.diele) for (let x = bay; x < half - 0.55; x += bay) for (const side of [-1, 1]) add('window', floor, side * x, 0.65, sill + 0.1, sill + 0.95);
  }
}

/** The dormers of a roof with its eaves on the street: one to a room where somebody sleeps or works, a hoist door over a store, and
 * to a lumber room a small one or none. `place`: from a share of the front to the middle of a bay. */
function dormers(attic: AtticUse, trade: Trade, lifts: boolean, width: number, units: number, floor: number, eave: number, place: (share: number) => number, seed: number, bays: number): Opening[] {
  // The rooms in the steep part of a mansard have a tall window over each bay of the front.
  if (attic.steep) return Array.from({ length: bays }, (_, i) => ({ kind: 'window', floor, x: place((i + 0.5) / bays), width: 0.95, bottom: eave + 0.55, top: eave + 1.95, behind: 0.5 / attic.steep!, bay: 1.35 }) as Opening);
  const slope = (2 * attic.rise) / attic.span,
    behind = KNEE / slope,
    lived = attic.kind !== 'loft' && attic.kind !== 'lumber',
    each = Math.max(1, Math.min(3, Math.round(width / units / (attic.kind === 'workshop' ? 3.2 : 4.6)))),
    n = units > 1 ? units : lived ? each : 1;
  const out: Opening[] = [];
  // Under a low roof a dormer would lie half way to the ridge: its attic has the lights of the gables.
  if (slope < 0.47) return out;
  for (let i = 0; i < n; i++) {
    if (!lived && !trade.loft && (seed >>> (i + 3)) % 2) continue;
    const x = units > 1 ? ((i + 0.5) / units - 0.5) * width : place((i + 0.5) / n),
      wide = lifts ? 0.95 : lived ? 0.72 : 0.5;
    // A hoist door stands on the wall itself, over the street.
    if (lifts) out.push({ kind: 'hatch', floor, x, width: wide, bottom: eave + 0.12, top: eave + 1.62, behind: 0.02, bay: 1.5 });
    else out.push({ kind: lived ? 'window' : 'hatch', floor, x, width: wide, bottom: eave + KNEE + 0.08, top: eave + KNEE + (lived ? 0.86 : 0.66), behind, bay: wide + 0.5 });
  }
  return out;
}

/** What the means of a household and the years make of its windows: small lights for most and wide ones for the rich, some behind
 * closed shutters, none quite on its line, and in one house out of three one that was moved later. */
function lived(openings: Opening[], style: FrontStyle, record: HouseRecord, seed: number, step: (n: number) => number): void {
  const means = Math.max(0, Math.min(1, ((record.means ?? 0.5) - 0.2) / 0.6)),
    draw = (i: number, salt: number) => ((Math.imul(seed ^ Math.imul(i * 8 + salt, 0x9e3779b1), 0x85ebca6b) >>> 8) % 1000) / 1000,
    windows = openings.filter(o => o.kind === 'window' && o.behind === undefined && !o.out && !(style.middle && o.lights)),
    top = record.floors - 1,
    // Most modest houses never had an arch over their windows; the others keep them for the floors where the household lives.
    square = style.arch && draw(96, 1) > 0.25 + 0.7 * means,
    moved = style.arch || draw(97, 1) > 0.34 ? undefined : windows.filter(o => o.floor > 0 && o.floor < record.floors)[Math.floor(draw(97, 2) * 7)];
  windows.forEach((o, i) => {
    // Sashes and casements of one floor are alike on the fronts an architect drew.
    if (style.levels || style.joinery) return;
    if (style.arch && o.floor > 0 && !style.sparse) {
      if (o.floor === 1 && means > 0.45 && !square) {
        // The best floor, lit by pairs of lights under one arch.
        o.lights = 2;
        o.width *= 1.16;
      } else if (o.floor === top && top > 1) {
        o.plain = true;
        o.width *= 0.74;
        const less = Math.min(1, (o.top - o.bottom) / 1.2);
        o.bottom += 0.3 * less;
        o.top -= 0.42 * less;
      } else if (square) o.plain = true;
    } else if (square) o.plain = true;
    const wide = o.width,
      tall = o.top - o.bottom;
    o.width *= (style.arch ? 0.86 : 0.58) + (style.arch ? 0.14 : 0.42) * means;
    o.top -= tall * (style.arch ? 0.08 : 0.2) * (1 - means);
    if (!style.arch) o.x += (draw(i, 1) - 0.5) * 0.4 * Math.min(0.5, step(Math.max(1, windows.filter(w => w.floor === o.floor).length)) - o.width);
    if (o === moved) {
      o.x += (draw(97, 3) < 0.5 ? -1 : 1) * 0.35 * (wide - o.width + 0.3);
      o.width *= 0.72;
      o.bottom += 0.16;
    }
    if (draw(i, 2) > 0.62 + 0.34 * means) o.closed = true;
  });
}

/** The balconies of a street wall, one over the other; a window that gives on one goes down to its floor. */
function balconiesOf(style: FrontStyle, width: number, bays: number, floors: number, levels: number[], openings: Opening[], seed: number, at: (i: number) => number, step: number): Balcony[] {
  const own = style.balcony,
    out: Balcony[] = [];
  if (!own) return out;
  const deep = own.depth[0] + (((seed >>> 7) % 16) / 15) * (own.depth[1] - own.depth[0]),
    share = Math.max(own.share, 1 / bays),
    turn = ((seed >>> 4) % 8) / 8,
    has = (i: number) => Math.floor((i + 1) * share + turn) > Math.floor(i * share + turn);
  for (let floor = own.floors[0]; floor <= Math.min(own.floors[1], floors - 1); floor++) {
    if (own.at && !own.at.includes(floor)) continue;
    if (own.share >= 1) out.push({ floor, from: -width / 2 + 0.12, to: width / 2 - 0.12, deep });
    else for (let i = 0; i < bays; i++) if (has(i)) out.push({ floor, from: at(i) - Math.min(step / 2 - 0.1, 1.9), to: at(i) + Math.min(step / 2 - 0.1, 1.9), deep });
    // On the street itself it is a terrace, its windows stay.
    if (floor > 0) for (const o of openings) if (o.kind === 'window' && o.floor === floor && !o.out && out.some(b => b.floor === floor && o.x > b.from && o.x < b.to)) o.bottom = Math.min(o.bottom, levels[floor] + 0.06);
  }
  return out;
}

/** The record of a house that moved, turned or changed size: whatever stands on the map follows `point`, what is measured along the street wall its new length. */
export function movedRecord(record: HouseRecord, point: (x: number, y: number) => [number, number]): HouseRecord {
  const line = ([x0, y0, x1, y1]: HouseRecord['edge']): HouseRecord['edge'] => [...point(x0, y0), ...point(x1, y1)],
    at = ([x, y]: [number, number]) => point(x, y),
    out: HouseRecord = { ...record };
  if (record.edge) {
    out.edge = line(record.edge);
    const long = ([x0, y0, x1, y1]: HouseRecord['edge']) => Math.hypot(x1 - x0, y1 - y0),
      k = long(out.edge) / (long(record.edge) || 1);
    if (Math.abs(k - 1) > 1e-3) for (const part of ['cross', 'oriel'] as const) if (record[part]) out[part] = [record[part][0] * k, record[part][1] * k, record[part][2]];
  }
  if (record.stacks) out.stacks = record.stacks.map(at);
  if (record.fires) out.fires = record.fires.map(at);
  if (record.hole) out.hole = at(record.hole);
  if (record.galleries) out.galleries = record.galleries.map(g => ({ ...g, lines: g.lines.map(([x0, y0, x1, y1, floor, top]) => [...point(x0, y0), ...point(x1, y1), floor, top]) }));
  if (record.sides) out.sides = record.sides.map(side => ({ ...side, edge: line(side.edge) }));
  return out;
}

/** The record of a house made `k` times as high, with `floors` storeys; with another roof it loses what stood in the old one. */
export function raisedRecord(record: HouseRecord, k: number, floors: number, sameRoof = true): HouseRecord {
  const more = floors !== record.floors,
    walls = (record.ground + record.storey * (record.floors - 1)) * k,
    ground = more ? Math.min(record.ground, walls / Math.max(1, floors)) : record.ground * k;
  return {
    ...record,
    floors,
    ground,
    storey: more ? (floors > 1 ? (walls - ground) / (floors - 1) : record.storey) : record.storey * k,
    ...(more && { insets: undefined, oriel: undefined }),
    ...(record.galleries && { galleries: more ? undefined : record.galleries.map(g => ({ ...g, lines: g.lines.map(([x0, y0, x1, y1, floor, top]) => [x0, y0, x1, y1, floor * k, top * k]) as typeof g.lines })) }),
    ...(sameRoof
      ? { ...(record.rise && { rise: record.rise * k }), ...(record.attic && { attic: [record.attic[0], record.attic[1] * k, record.attic[2]] }), ...(record.brisis && { brisis: [record.brisis[0], record.brisis[1] * k] }) }
      : { rise: undefined, attic: undefined, brisis: undefined, cross: undefined }),
  };
}

/** The record of a house built on a documented type. */
export function houseRecord(building: object): { record: HouseRecord; piece: number } | undefined {
  const massing = (building as { programme?: { massing?: { front?: HouseRecord }[] } }).programme?.massing;
  if (!Array.isArray(massing)) return;
  const piece = massing.findIndex(m => m?.front);
  return piece < 0 ? undefined : { record: massing[piece].front!, piece };
}

export function houseLayout(record: HouseRecord, culture: string, id: string): HouseLayout | undefined {
  return layoutOf(record, culture, id);
}

/** The walls of a house on its other streets: the storeys, the windows and the materials of its front, without its door. */
export function sideLayouts(main: HouseLayout, culture: string, id: string): HouseLayout[] {
  const { record } = main,
    [ax, ay, bx, by] = record.edge,
    shops = main.openings.filter(o => o.kind === 'shop');
  return (record.sides ?? []).flatMap(({ edge, rise, wing }, i) => {
    const own = { ...record, ...wing },
      long = Math.hypot(edge[2] - edge[0], edge[3] - edge[1]) || 1,
      // Which end of each wall the corner is.
      meets = (x: number, y: number) => (Math.hypot(x - ax, y - ay) < 0.3 ? -1 : Math.hypot(x - bx, y - by) < 0.3 ? 1 : 0),
      [from, to] = [meets(edge[0], edge[1]), meets(edge[2], edge[3])],
      corner = wing || (!from && !to) ? 0 : to ? 1 : -1,
      // The first street's wall steps back at right angles to itself, this one runs at its own angle.
      lean = Math.abs((edge[2] - edge[0]) * (by - ay) - (edge[3] - edge[1]) * (bx - ax)) / (long * main.width) || 1,
      step = main.bays ? (main.width - 0.5) / main.bays : main.width,
      side: SideWall = { corner, short: Array.from({ length: own.floors }, (_, k) => (corner ? (main.insets[k] ?? 0) / lean : 0)), shop: !!corner && !record.walk && shops.some(o => o.x * (from || to) > main.width / 2 - step) };
    if (corner) main.joined[(from || to) > 0 ? 1 : 0] = true;
    return (
      layoutOf(
        { ...own, edge, rise, attic: rise ? record.attic : undefined, insets: side.short.map(() => 0), sides: undefined, passage: undefined, cross: undefined, oriel: undefined, stacks: undefined, units: undefined, walk: undefined, jetty: undefined, shop: undefined },
        culture,
        `${id}:side:${i}`,
        side,
      ) ?? []
    );
  });
}

function layoutOf(record: HouseRecord, culture: string, id: string, side?: SideWall): HouseLayout | undefined {
  const type = typeOf(record.type, culture);
  if (!type || !Array.isArray(record.edge)) return;
  const { front: style, bay } = type,
    { floors, ground, storey } = record,
    trade = trades[record.who] ?? {},
    [ax, ay, bx, by] = record.edge,
    width = Math.hypot(bx - ax, by - ay),
    units = Math.max(1, record.units ?? 1),
    attic: AtticUse | undefined = record.attic && {
      kind: style.loft ? 'loft' : (trade.attic ?? 'lumber'),
      levels: record.attic[0],
      lift: style.loft ?? LIFT,
      rise: record.attic[1],
      span: record.attic[2],
      across: !!record.rise,
      steep: record.brisis && record.brisis[1] / record.brisis[0],
    },
    seed = hash(id) >>> 0,
    lifts = !side && !!trade.loft && ((seed >>> 13) % 100) / 100 < (style.hoist ?? 0),
    // The length a storey has for its openings: a second wall is shorter where it passes under the floors over the street.
    room = (floor: number) => width - (side?.short[Math.min(floor, 1)] ?? 0),
    bays = units * Math.max(1, Math.round(room(1) / units / bay)),
    levels = Array.from({ length: floors + 1 }, (_, k) => (k ? ground + storey * (k - 1) : 0)),
    insets = record.insets ?? Array.from({ length: floors }, (_, k) => (k === 0 && record.walk ? record.walk : (record.jetty ?? 0) * (floors - 1 - k))),
    openings: Opening[] = [];
  // A house one bay wide still has its door beside its window.
  const lower = side ? Math.max(1, Math.round(room(0) / bay)) : bays === units && width / units > 2.8 ? 2 * units : bays,
    each = lower / units,
    step = (n: number, floor = 1) => (room(floor) - 0.5) / n,
    at = (i: number, n: number, floor = 1) => (i + 0.5 - n / 2) * step(n, floor);
  const add = (kind: OpeningKind, floor: number, x: number, w: number, bottom: number, top: number) => {
    if (w > (style.levels ? 0.25 : 0.45) && top - bottom > (style.levels ? 0.25 : 0.45)) openings.push({ kind, floor, x, width: w, bottom, top });
  };
  const ceiling = ground - 0.3;
  const level = (floor: number) => style.levels?.[Math.min(floor, style.levels.length - 1)];
  /** Whether a bay of a wall that keeps to itself has its opening. */
  const open = (floor: number, i: number) => ((Math.imul(seed ^ Math.imul(floor * 31 + i * 7 + 5, 0x9e3779b1), 0x85ebca6b) >>> 9) % 100) / 100 < (level(floor)?.share ?? 1);
  if (side && style.diele) {
    // The side of the hall has its tall windows and no portal.
    for (let i = 0; i < lower; i++) if ((seed >>> (i % 24)) % 4) add('window', 0, at(i, lower, 0), Math.min(1.5, step(lower, 0) - 0.6), 1.05, ceiling - 0.25);
    for (const o of openings) o.low = true;
  } else if (style.diele) {
    // The great portal, and the tall windows that light the hall behind it.
    const half = style.door[0] / 2;
    add('portal', 0, 0, style.door[0], 0, Math.min(style.door[1], ceiling));
    const room = width / 2 - half - 0.7;
    for (const side of [-1, 1]) add('window', 0, side * (half + 0.35 + room / 2), Math.min(1.9, room - 0.3), 1.05, ceiling - 0.25);
    for (const o of openings) if (o.kind === 'window') o.low = true;
  } else {
    const way = record.passage ? (record.passage > 0 ? lower - 1 : 0) : -1,
      w = step(lower, 0),
      // Narrow bays beside the cart way leave it their wall.
      beside = (i: number) => way >= 0 && Math.abs(at(i, lower, 0) - record.passage! * (width / 2 - 1.3)) < 1.15 + Math.min(style.door[0], w - 0.3) / 2,
      bare = Array.from({ length: lower }, (_, i) => i).filter(i => i !== way),
      free = bare.some(i => !beside(i)) ? bare.filter(i => !beside(i)) : bare,
      // The doors of a row stand two by two.
      entry = (k: number) =>
        units > 1 ? k * each + (k % 2 ? 0 : each - 1) : way >= 0 && free.length > 1 ? free[record.passage! > 0 ? free.length - 1 : 0] : free[style.entry === 'middle' ? free.length >> 1 : style.entry === 'side' ? (seed % 2) * (free.length - 1) : seed % free.length],
      shopAt = side?.shop ? (side.corner > 0 ? lower - 1 : 0) : -1,
      // At the end of the front away from the door, where a car passes.
      cars = !side && units === 1 && way < 0 && lower > 1 && w > 2.5 && !record.shop && ((seed >>> 11) % 100) / 100 < (style.garage ?? 0) ? (entry(0) < lower / 2 ? lower - 1 : 0) : -1;
    for (let i = 0; i < lower; i++) {
      const x = at(i, lower, 0);
      // A cart goes through, along the party wall.
      if (i === way) add('passage', 0, record.passage! * (width / 2 - 1.3), 2, 0, Math.min(2.9, ceiling));
      else if (!free.includes(i)) continue;
      else if (!side && i === entry(Math.floor(i / each))) add('door', 0, x, Math.min(style.door[0], w - 0.3), 0, Math.min(style.door[1], ceiling));
      else if (i === cars) {
        add('hatch', 0, x, Math.min(2.6, w - 0.25), 0, Math.min(2.15, ceiling));
        openings[openings.length - 1].garage = true;
      } else if (side ? i === shopAt : (record.shop || trade.workshop) && (units === 1 || (seed >> Math.floor(i / each)) % 2 === 0)) {
        if (style.shutters) {
          // All the bays up to the door or the end of the wall, in one.
          let n = 1;
          while (units === 1 && !side && i + n < lower && free.includes(i + n) && i + n !== entry(Math.floor((i + n) / each))) n++;
          add('shop', 0, x + ((n - 1) * w) / 2, n * w - 0.3, 0.45, Math.min(2.15, ceiling));
          for (const o of openings) if (o.kind === 'shop') o.boards = true;
          i += n - 1;
          continue;
        }
        // A shop in an arch opens to the ground, one between posts over its stall board.
        const wide = Math.min(3, w - (style.arch ? 0.45 : 0.3));
        add('shop', 0, x, wide, style.arch ? 0 : 0.85, Math.min(style.arch ? 2.9 : 2.15, ceiling));
      } else if (open(0, i)) {
        const { sill, window } = level(0) ?? { sill: 1.05, window: style.window };
        add('window', 0, x, Math.min(window[0], w - 0.4), sill, Math.min(sill + window[1], ceiling));
      }
    }
  }
  for (let floor = 1; floor < floors; floor++) {
    const base = levels[floor],
      window = level(floor)?.window ?? style.window,
      top = floor === floors - 1,
      long = top && trade.lights,
      w = Math.min(long ? 9 : window[0], step(bays) - 0.45),
      sill = style.diele ? 0.55 : Math.min(level(floor)?.sill ?? 0.95, storey - window[1] - 0.35),
      high = Math.min(base + sill + (style.diele ? 0.95 : window[1]), levels[floor + 1] - 0.2);
    const wide = !side && style.middle && floor >= style.middle.floors[0] && floor <= style.middle.floors[1] ? style.middle : undefined,
      // The hall behind them takes at most half of the front.
      group = wide ? Math.max(2, Math.min(wide.lights, Math.floor((0.5 * width) / (wide.window[0] + 0.15)))) : 0,
      span = wide ? group * (wide.window[0] + 0.15) : 0;
    // One light each, so that each has its own arch.
    for (let k = 0; wide && k < group; k++) openings.push({ kind: 'window', floor, x: ((k + 0.5) / group - 0.5) * span, width: wide.window[0], bottom: base + 0.35, top: Math.min(base + 0.35 + wide.window[1], levels[floor + 1] - 0.3), lights: 1 });
    for (let i = 0; i < bays; i++) {
      if (wide && Math.abs(at(i, bays)) < span / 2 + w / 2 + 0.3) continue;
      const hoist = lifts && top && !record.rise && !attic && i === bays >> 1;
      if (hoist) add('hatch', floor, at(i, bays), Math.min(1.1, step(bays) - 0.45), base + 0.05, Math.min(base + 1.95, levels[floor + 1] - 0.2));
      else if (open(floor, i)) add('window', floor, at(i, bays), style.diele ? Math.min(0.8, w) : w, base + sill, high);
    }
  }
  if (width > 3.5 && !openings.some(o => o.kind === 'window' || o.kind === 'hatch' || o.kind === 'shop')) {
    // Even a wall that keeps to itself gives some air and light to the rooms behind it, high up.
    const floor = floors - 1,
      [w, h] = level(floor)?.window ?? style.window,
      roof = floor ? levels[floor + 1] - 0.2 : ceiling,
      bottom = Math.min(levels[floor] + Math.max(level(floor)?.sill ?? 0.95, floor ? 0 : 1.6), roof - h),
      n = Math.max(1, Math.floor(width / 5)),
      doors = floor ? [] : [...openings];
    for (let i = 0; i < n; i++) {
      const x = (i + 0.5 - n / 2) * (width / n),
        free = [0, 0.8, -0.8, 1.6, -1.6, 2.4, -2.4].map(off => x + off).find(at => Math.abs(at) + w / 2 < width / 2 - 0.2 && !doors.some(o => Math.abs(o.x - at) < (o.width + w) / 2 + 0.25));
      if (free !== undefined) openings.push({ kind: 'window', floor, x: free, width: w, bottom, top: bottom + h });
    }
  }
  if (record.oriel) {
    // The room built out over the street is lit from one end to the other.
    const [x, wide, out] = record.oriel,
      n = Math.max(1, Math.round((wide - 0.2) / (style.window[0] + 0.25)));
    for (let floor = 1; floor < floors; floor++) {
      const own = openings.filter(o => o.floor === floor),
        like = own.find(o => o.kind === 'window'),
        sill = levels[floor] + (level(floor)?.sill ?? 0.95),
        [bottom, top] = like ? [like.bottom, like.top] : [sill, Math.min(sill + style.window[1], levels[floor + 1] - 0.2)];
      for (const o of own) if (Math.abs(o.x - x) < (o.width + wide) / 2 + 0.1) openings.splice(openings.indexOf(o), 1);
      for (let k = 0; k < n; k++) openings.push({ kind: 'window', floor, x: x + ((k + 0.5) / n - 0.5) * (wide - 0.2), width: Math.min(style.window[0], (wide - 0.2) / n - 0.15), bottom, top, out });
    }
  }
  if (attic?.across) gableLights(attic, style, lifts, width, floors, levels[floors], step(bays), seed, add);
  if (record.cross) {
    const [x, w] = record.cross,
      n = openings.length;
    add(lifts || style.diele ? 'hatch' : 'window', floors, x, Math.min(1, w - 0.8), levels[floors] + 0.35, Math.min(levels[floors] + 1.65, record.cross[2] - 0.05));
    if (openings[n]) openings[n].bay = w;
  } else if (attic && !attic.across) openings.push(...dormers(attic, trade, lifts, width, units, floors, levels[floors], i => at(Math.round(i * bays - 0.5), bays), seed, bays));
  if (!style.diele) lived(openings, style, record, seed, step);
  if (style.sparse) {
    // Few openings above the street, a floor's worth at most in two, and seldom one over the other.
    for (let floor = 1; floor < floors; floor++) {
      const row = openings.filter(o => o.floor === floor && o.kind === 'window'),
        keep = (seed >>> (2 * floor)) % Math.max(1, row.length);
      row.forEach((o, i) => {
        const r = (Math.imul(seed ^ (floor * 31 + i * 7), 0x9e3779b1) >>> 9) % 100;
        if (i !== keep && r > 22) openings.splice(openings.indexOf(o), 1);
        else {
          o.x += ((r % 21) / 20 - 0.5) * Math.max(0, step(bays) - o.width) * 0.8;
          const tall = style.levels ? o.top - o.bottom : 0.9 + (r % 5) * 0.12;
          o.width *= 0.75 + (r % 9) / 30;
          o.bottom += ((r % 7) / 6 - 0.3) * 0.5;
          o.top = Math.min(o.bottom + tall, levels[floor + 1] - 0.2);
          if (r % 3 === 0) o.plain = true;
        }
      });
    }
  }
  const balconies = balconiesOf(style, width, bays, floors, levels, openings, seed, i => at(i, bays), step(bays));
  if (style.arch) for (const o of openings) if (!o.out) o.arch = style.arch;
  if (side) for (const o of openings) if (o.floor < floors) o.x -= (side.corner * (side.short[Math.min(o.floor, 1)] ?? 0)) / 2;
  return { record, style, trade, attic, side, joined: [!!side && side.corner < 0, !!side && side.corner > 0], stepped: !side && type.roof?.gable === 'stepped' && !!record.rise, width, bays, levels, insets, openings, balconies };
}
