/**
 * The plan of a home that is no box under a roof, as the engine draws it (rust/crates/core/src/urban/forms/shapes) on the
 * ground its lot gave. `plan.ts` builds its solid. Metres; those with a `place` are in the frame of their ground, x along
 * the street and y away from it.
 */
/** Middle of the ground, and the turn of its x axis from the map's. */
export type Place = [x: number, y: number, angle: number];

export interface BankRecord {
  kind: 'bank';
  crest: [number, number][];
  half: number;
  height: number;
  ends: [number, number];
  /** Each opening: door (1) or window (0), place along the front, radius, height of its centre. */
  fronts: { from: number; to: number; side: number; distance: number; openings: [number, number, number, number][] }[];
  /** Each one: place along the crest, across it, height. */
  chimneys: [number, number, number][];
  seed: number;
  /** Pigment of its door. */
  paint: string;
}
export interface CyclopeanRecord {
  kind: 'cyclopean';
  place: Place;
  half: [number, number];
  square: number;
  wall: number;
  lean: number;
  door: [width: number, height: number];
  roof: 'slabs' | 'corbel' | 'turf';
  rise: number;
  /** Place along the wall, height, width, height of the hole. */
  windows: [number, number, number, number][];
  lodger: boolean;
  seed: number;
}
export interface DolmenRecord {
  kind: 'dolmen';
  place: Place;
  length: number;
  width: number;
  height: number;
  seed: number;
}
export interface PilesRecord {
  kind: 'piles';
  place: Place;
  floor: number;
  /** x0, y0, x1, y1 and height over the floor. */
  decks: [number, number, number, number, number][];
  bodies: { at: [number, number]; half: [number, number]; wall: number; rise: number; ridge: 'x' | 'y'; openings: [0 | 1 | 2 | 3, number, 'door' | 'window' | 'shop', number][] }[];
  rails: [number, number, number, number][];
  ladder: [number, number];
  racks: [number, number][];
  wear: number;
  carved: boolean;
  seed: number;
}
/** A floor round a trunk: leaf (x, y, radius, tip, view) and room (x, y, radius, height). */
export interface GroveFloor {
  z: number;
  leaf: [number, number, number, number, number];
  room: [number, number, number, number];
  rise: number;
}
type GroveForm = { form: 'ring' | 'crown'; parts: GroveFloor[] } | { form: 'cradle'; parts: { z: number; angle: number; half: number; width: number; tall: number } } | { form: 'pavilion'; parts: { at: [number, number]; radius: number; tip: number; view: number; rise: number } };
export type GroveRecord = GroveForm & {
  kind: 'grove';
  place: Place;
  /** Trunks: x, y, radius, and their crown of leaves (x, y, height of its middle, radius). */
  trees: [number, number, number, [number, number, number, number]][];
  turn: boolean;
  seed: number;
};
/** Battered masses of cut stone (hewn.ts); the fields are those of its plan. */
export interface HewnRecord extends Omit<import('./hewn').HewnPlan, 'seed'> {
  kind: 'hewn';
  people: 'dwarf' | 'duergar' | 'drow';
  place: Place;
  seed: number;
}
/** The ranges of a building of East Asia (eastern.ts); a letter for each bay of a side: screen, window, slats (l), shop (p), gate (d), wall (x). */
export interface EasternRecord {
  kind: 'eastern';
  school: 'north' | 'south' | 'korea' | 'japan' | 'vietnam';
  halls: {
    place: Place;
    half: [number, number];
    from: number;
    base: number;
    eave: number;
    rise: number;
    over: [number, number];
    hips: number;
    hang: number;
    lift: number;
    ridge: number;
    finial: number;
    stepped: boolean;
    gallery: number;
    upper: number;
    ledge: number;
    sides: [string, string, string, string];
    above: [string, string, string, string];
    rank: number;
    thatch: boolean;
  }[];
  seed: number;
}
/** Round cells of hide, stone, straw, turf or mushroom (roundHouse.ts); the fields are those of its plan. */
export interface RoundRecord extends Omit<import('./roundHouse').RoundPlan, never> {
  kind: 'round';
  place: Place;
}
/** An orcish hall (roughHall.ts). */
export interface RoughRecord extends Omit<import('./roughHall').RoughPlan, never> {
  kind: 'rough';
  place: Place;
}
/** Buildings of the modern and future towns (modernBlock.ts), and the matters they are built in. */
export interface ModernRecord extends Omit<import('./modernBlock').ModernPlan, never> {
  kind: 'modern';
  look: import('./modernLooks').ModernLookName;
  place: Place;
}
/** Homes of shells (podHouse.ts). */
export interface PodRecord extends Omit<import('./podHouse').PodPlan, never> {
  kind: 'pods';
  look: import('./podHouse').PodLookName;
  place: Place;
}
/** The tall houses of gnomes and wizards (steepHouse.ts). */
export interface SteepRecord extends Omit<import('./steepHouse').SteepPlan, never> {
  kind: 'steep';
  place: Place;
}
/** Towns of earth and of leaning walls (earthHouse.ts). */
export interface EarthRecord extends Omit<import('./earthHouse').EarthPlan, never> {
  kind: 'earthen';
  place: Place;
}
/** Huts, tents and long halls, and their yard (hearthHouse.ts). */
export interface HearthRecord extends Omit<import('./hearthHouse').HearthPlan, never> {
  kind: 'hearth';
  place: Place;
}
/** Houses lived in the open round a veranda or a court (verandaHouse.ts). */
export interface VerandaRecord extends Omit<import('./verandaHouse').VerandaPlan, never> {
  kind: 'veranda';
  place: Place;
}
/** How much longer, deeper and higher the user made the home than its plan: 1 each when absent. */
export type Size = [along: number, across: number, up: number];
export type ShapePlan = { size?: Size } & (VerandaRecord | HearthRecord | EarthRecord | SteepRecord | PodRecord | RoughRecord | ModernRecord | RoundRecord | EasternRecord | BankRecord | CyclopeanRecord | DolmenRecord | PilesRecord | GroveRecord | HewnRecord);

const KINDS: ReadonlySet<unknown> = new Set<ShapePlan['kind']>(['bank', 'cyclopean', 'dolmen', 'piles', 'grove', 'hewn', 'eastern', 'round', 'rough', 'modern', 'pods', 'steep', 'earthen', 'hearth', 'veranda']);
export const shapePlan = (value: unknown): ShapePlan | undefined => (KINDS.has((value as ShapePlan | undefined)?.kind) ? (value as ShapePlan) : undefined);

/** A mound is laid along its crest: its fronts and its chimneys stand by their distance along it, so they follow it and its length. */
function movedBank(plan: BankRecord, point: (x: number, y: number) => [number, number], wide: number): BankRecord {
  const crest = plan.crest.map(([x, y]) => point(x, y)),
    long = (line: [number, number][]) => line.slice(1).reduce((sum, [x, y], i) => sum + Math.hypot(x - line[i][0], y - line[i][1]), 0),
    k = long(crest) / (long(plan.crest) || 1) || 1;
  return {
    ...plan,
    crest,
    half: plan.half * wide,
    chimneys: plan.chimneys.map(([at, across, height]) => [at * k, across * wide, height]),
    fronts: plan.fronts.map(front => ({ ...front, from: front.from * k, to: front.to * k, distance: front.distance * wide, openings: front.openings.map(([door, at, radius, centre]) => [door, at * k, radius, centre]) })),
  };
}

/** The plan of a home that moved, turned by `angle` (radians) or changed size: `stretch` along a direction of its walls (radians) and across it. */
export function movedPlan(plan: ShapePlan, point: (x: number, y: number) => [number, number], angle: number, stretch?: { along: number; across: number; axis: number }): ShapePlan {
  const place = ([x, y, turn]: Place): Place => [...point(x, y), turn + angle];
  const sized = (own: number): { size?: Size } => {
    if (!stretch) return {};
    // The plan may lie across the walls the stretch is given on.
    const [x, y, z] = plan.size ?? [1, 1, 1],
      across = Math.abs(Math.sin(own - stretch.axis)) > Math.SQRT1_2,
      [along, deep] = across ? [stretch.across, stretch.along] : [stretch.along, stretch.across];
    return { size: [x * along, y * deep, z] };
  };
  if (plan.kind === 'eastern') return { ...plan, ...sized(plan.halls[0]?.place[2] ?? 0), halls: plan.halls.map(hall => ({ ...hall, place: place(hall.place) })) };
  if (plan.kind === 'bank') return movedBank(plan, point, stretch?.across ?? 1);
  return { ...plan, ...sized(plan.place[2]), place: place(plan.place) };
}

/** The plan of a home made `k` times as high. */
export const raisedPlan = (plan: ShapePlan, k: number): ShapePlan => (plan.kind === 'bank' ? { ...plan, height: plan.height * k } : { ...plan, size: [plan.size?.[0] ?? 1, plan.size?.[1] ?? 1, (plan.size?.[2] ?? 1) * k] });

/** The trees a home is hung in, on the map: trunk radius, height where the leaves begin, radius of the crown. Their trunks are drawn with the home, their leaves by the trees of the map. */
export function shapeTrees(plan: ShapePlan): { x: number; y: number; trunk: number; h: number; r: number }[] {
  if (plan.kind !== 'grove') return [];
  const [ox, oy, angle] = plan.place,
    c = Math.cos(angle),
    s = Math.sin(angle),
    [along, across, up] = plan.size ?? [1, 1, 1],
    wide = Math.sqrt(along * across);
  return plan.trees.map(([, , trunk, [x, y, z, r]]) => ({ x: ox + x * along * c - y * across * s, y: oy + x * along * s + y * across * c, trunk: trunk * wide, h: (z - 0.35 * r) * up, r: r * wide }));
}
