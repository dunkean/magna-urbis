/**
 * Shared tree placement (R-5, docs/RENDER_PIPELINES_PLAN.md "Layers and shared tree placement"): the samplers and the root
 * gate every tree family uses, on the CPU (3D trees, export) and, through `familyGlsl`, in the ground shaders that paint the
 * same trees overhead (crowns.glsl, paintedTrees.glsl, paperMarks.glsl).
 *
 * Every family keeps its own lattice, density, size and brush laws: the physical crowns (forest.rs port, terrain3dTrees.ts),
 * the Painted map woods (paintedPlacement.ts) and the Parchment marks (paperMarks.glsl, paintedTrees3d.ts). They share the
 * rules a root must pass: occupation class, the way width rule, exact rooms, water, defined height, beach and cliff.
 *
 * Width rule (owner decision 2026-12-11): the narrower the way, the more crowns may overhang it. The trunk stays off the
 * way's half width (render/forestRoom.ts roadCorridor: max(1, width / 2) for a covered footpath, track or lane, width / 2 +
 * 2.5 m for a cleared road), and a crown reaches at most WAY_CROWN_SLACK metres past that line. A footpath therefore closes
 * under the canopy, a track keeps a slit, a lane a partial gap, and a cleared road its bed plus a 1.5 m margin open. The
 * ground shaders apply the same rule on the occupation raster's root exclusion distance; the exact ways refine it on the CPU.
 */
import { ForestClearingRoom } from '../forestClearance';
import { ForestRoom, type ForestCorridor } from '../forestRoom';
import type { ForestField, ForestOccupation } from '../../../../rust/bridge/terrainForest';

/** How far (m) a crown may reach past the trunk line of a way or another root exclusion (farm ground, clearing, lane). */
export const WAY_CROWN_SLACK = 1;
/** The occupation raster encodes the root exclusion distance up to 127 / 16 texels: farther roots count as free. */
const ROOM_SATURATION = 7.5;

/** A square byte raster: texel centres at x + (i + .5) width / n. */
export interface ByteGrid {
  x: number;
  y: number;
  width: number;
  n: number;
  rgba: Uint8Array;
}

const clamp = (v: number, a: number, b: number): number => (v < a ? a : v > b ? b : v);

/** Bilinear RGBA8 sample (0..255 per channel) of a byte raster, clamped at its edge; false outside it. */
export function gridBilinear(grid: ByteGrid, x: number, y: number, out: Float64Array, channels = 4): boolean {
  const n = grid.n,
    u = (x - grid.x) / grid.width,
    v = (y - grid.y) / grid.width;
  if (u < 0 || v < 0 || u > 1 || v > 1) return false;
  const gx = u * n - 0.5,
    gy = v * n - 0.5,
    ix = Math.floor(gx),
    iy = Math.floor(gy),
    fx = gx - ix,
    fy = gy - iy;
  const i0 = clamp(ix, 0, n - 1) * 4,
    i1 = clamp(ix + 1, 0, n - 1) * 4,
    j0 = clamp(iy, 0, n - 1) * n * 4,
    j1 = clamp(iy + 1, 0, n - 1) * n * 4,
    rgba = grid.rgba;
  for (let c = 0; c < channels; c++) {
    const a = rgba[j0 + i0 + c],
      b = rgba[j0 + i1 + c],
      d = rgba[j1 + i0 + c],
      e = rgba[j1 + i1 + c];
    out[c] = (a + (b - a) * fx) * (1 - fy) + (d + (e - d) * fx) * fy;
  }
  return true;
}

const one = new Float64Array(4);
/** One channel of gridBilinear as bytes / 255 (inputs.glsl byteLevel at level 0), the edge value outside the raster. */
export function gridByte(grid: ByteGrid, x: number, y: number, channel: number): number {
  const w = grid.width * (1 - 1e-9);
  gridBilinear(grid, clamp(x, grid.x, grid.x + w), clamp(y, grid.y, grid.y + w), one, channel + 1);
  return one[channel] / 255;
}

/** Whether a point lies on a raster (edges included). */
export const onGrid = (grid: { x: number; y: number; width: number }, x: number, y: number): boolean => x >= grid.x && y >= grid.y && x <= grid.x + grid.width && y <= grid.y + grid.width;

/** forestCommon.glsl beachAt on a forest field's crown-root beach grid (0..1, bilinear; 0 without a grid or outside it). */
export function forestBeachAt(beach: ForestField['beach'], x: number, y: number): number {
  if (!beach) return 0;
  const n = beach.n,
    u = ((x - beach.x) / beach.width) * n - 0.5,
    v = ((y - beach.y) / beach.width) * n - 0.5;
  if (u < -0.5 || v < -0.5 || u > n - 0.5 || v > n - 0.5) return 0;
  const i = Math.floor(u),
    j = Math.floor(v),
    fx = u - i,
    fy = v - j;
  const at = (a: number, b: number): number => beach.data[clamp(b, 0, n - 1) * n + clamp(a, 0, n - 1)];
  return ((at(i, j) * (1 - fx) + at(i + 1, j) * fx) * (1 - fy) + (at(i, j + 1) * (1 - fx) + at(i + 1, j + 1) * fx) * fy) / 255;
}

/** crowns.glsl forestCrown's cliff share: the rock a ground slope (m/m) carries, from 0.9 to all of it past 1.5. */
export function woodsCliffShare(slope: number): number {
  const t = clamp((slope - 0.9) / 0.6, 0, 1);
  return t * t * (3 - 2 * t);
}

/** forestCrown's beach and cliff draw: a root's draw `rock` in [0, 1) against the beach share and the slope's rock share. */
export const rockRooted = (rock: number, beach: number, slope: number): boolean => rock >= Math.max(beach, woodsCliffShare(slope));

/** landUse.glsl occAt: signed open and wood distances (m), nearest class and the signed root exclusion distance `room` (m,
 * positive outside every way, farm, clearing and lane). */
export interface OccupationSample {
  open: number;
  woods: number;
  cls: number;
  room: number;
  cell: number;
}
const FREE: OccupationSample = { open: -1000, woods: -1000, cls: 0, room: 1e6, cell: 1 };
const sample = new Float64Array(4);
export function occupationAt(o: ForestOccupation | undefined, x: number, y: number): OccupationSample {
  if (!o || !onGrid(o, x, y)) return FREE;
  const cell = o.width / o.n;
  gridBilinear(o, x, y, sample);
  const tx = clamp(Math.floor((x - o.x) / cell), 0, o.n - 1),
    ty = clamp(Math.floor((y - o.y) / cell), 0, o.n - 1);
  return { open: ((sample[0] - 128) * cell) / 16, woods: ((sample[1] - 128) * cell) / 16, cls: o.rgba[(ty * o.n + tx) * 4 + 2], room: ((sample[3] - 128) * cell) / 16, cell };
}

/** The raster width rule: a root outside the exclusion whose crown reaches at most WAY_CROWN_SLACK past it. */
export const roomKeeps = (o: Pick<OccupationSample, 'room' | 'cell'>, radius: number): boolean => o.room > 0 && o.room >= Math.min(radius - WAY_CROWN_SLACK, ROOM_SATURATION * o.cell);

/** Depth inside its wood, in crown radii, from which a wood mark's whole crown stays over the wood. */
const MARK_EDGE_DEPTH = 1.2;
/** How far (m) from a watercourse its bank reaches into the wood. */
const BANK_DEPTH = 12;
/** Farthest (m) a mark's crown radius reaches past the bank, and the least it may on the narrowest stream. The drawn foliage ends
 * about a metre inside the radius. */
const BANK_OVERHANG = 5,
  BANK_OVERHANG_LEAST = 2;
/** Probes (m past the wood's edge) that look for the other bank: a watercourse is at most about 15 m wide here. */
const BANK_FAR = [5, 9, 13, 17];
/**
 * How far (m) the crown of a wood mark at (x, y) may overhang the watercourse it stands by; undefined away from one. The
 * occupation raster has no class for water, only a gap: the wood stops, no open ground starts (field, meadow, way, clearing),
 * and across the gap, a river's width away, there is wood or open ground again. A wide gap is wild ground, a lake or the sea.
 * The overhang is what the channel leaves open past it, so a stream keeps an open middle. paperMarks.glsl paperBankOverhang is
 * the GPU twin.
 */
export function bankOverhang(occupation: ForestOccupation | undefined, o: OccupationSample, x: number, y: number): number | undefined {
  if (o.woods >= BANK_DEPTH || -o.open - o.woods <= 0.5 * o.cell) return undefined;
  const at = (dx: number, dy: number): OccupationSample => occupationAt(occupation, x + dx, y + dy),
    gx = at(o.cell, 0).woods - at(-o.cell, 0).woods,
    gy = at(0, o.cell).woods - at(0, -o.cell).woods,
    length = Math.max(Math.hypot(gx, gy), 1e-3);
  let overhang = BANK_OVERHANG_LEAST;
  for (const far of BANK_FAR) {
    const reach = -(o.woods + far) / length,
      p = at(gx * reach, gy * reach);
    if (far === BANK_FAR[0]) overhang = clamp(-p.woods, BANK_OVERHANG_LEAST, BANK_OVERHANG);
    if (p.woods > 0 || p.open > 0) return overhang;
  }
  return undefined;
}
/** The depth (m) in its wood a mark of this crown radius needs: the whole crown over the wood, or on a bank its overhang over
 * the water, with the trunk 0.6 raster cell (more than the raster's own error) from the edge, never in the water. */
export function markRootDepth(o: Pick<OccupationSample, 'cell'>, radius: number, overhang: number | undefined): number {
  const inside = MARK_EDGE_DEPTH * radius;
  return overhang === undefined ? inside : Math.min(inside, Math.max(radius - overhang, 0.6 * o.cell));
}

const wayRooms = new WeakMap<object, ForestRoom>(),
  clearingRooms = new WeakMap<object, ForestClearingRoom>();
/** One point index per list of exact ways, kept with the occupation that carries it. */
export function wayRoomOf(ways: NonNullable<ForestOccupation['ways']>): ForestRoom {
  let room = wayRooms.get(ways);
  if (!room) wayRooms.set(ways, (room = new ForestRoom(ways as readonly ForestCorridor[], [])));
  return room;
}
/** One point index per list of exact defensive clearings. */
export function clearingRoomOf(clearings: NonNullable<ForestOccupation['clearings']>): ForestClearingRoom {
  let room = clearingRooms.get(clearings);
  if (!room) clearingRooms.set(clearings, (room = new ForestClearingRoom(clearings)));
  return room;
}
/** The exact width rule on the occupation's ways (the raster misses ways narrower than a texel). No root gate uses it any more:
 * the CPU roots follow the raster rule of the GPU crowns (placementRoomKeeps), or the ground kept crowns no tree covered. */
export const wayKeeps = (occupation: ForestOccupation | undefined, x: number, y: number, radius: number): boolean => !occupation?.ways?.length || wayRoomOf(occupation.ways).keepsCrown(x, y, radius, WAY_CROWN_SLACK);

/** A tree family's placement description: which occupation classes root none of its trees, and whether open ground with no
 * wood depth rejects it. The lattice, density, size and brush laws stay with the family's module. */
export interface PlacementFamily {
  id: 'physical' | 'painted' | 'paper' | 'vine';
  /** Occupation classes (landUse.glsl) that carry no tree of this family. */
  classes: readonly number[];
  /** Reject open ground outside the woods (open > 0 and woods < 0). */
  openGround: boolean;
  /** Hold the root's rock draw against the beach share too, not only the cliff (the Parchment marks keep the cliff alone). */
  beach: boolean;
}
/** Physical: orchard (4), plot (5) and building (8) root no crown (crowns.glsl forestCrown's search). Painted map: fields (1)
 * and towns (7) too, and open ground outside the woods (Painter::stamp). Parchment: orchard, garden and building (paperMarks.glsl marks, paperScallops.glsl far scallops). */
export const PLACEMENT_FAMILIES: Readonly<Record<'physical' | 'painted' | 'paper', PlacementFamily>> = {
  physical: { id: 'physical', classes: [4, 5, 8], openGround: false, beach: true },
  painted: { id: 'painted', classes: [1, 4, 5, 7, 8], openGround: true, beach: true },
  paper: { id: 'paper', classes: [4, 5, 8], openGround: false, beach: false },
};
export const family = (id: keyof typeof PLACEMENT_FAMILIES): PlacementFamily => PLACEMENT_FAMILIES[id];
/** Vines: roots only on a vineyard's plot class (5, style/landClasses.ts occupationKind), within its parcel, under the same
 * raster width rule and clearings as every tree. CPU only (terrain3dTrees.ts); the ground draws its plants as the vine mark
 * (landClass.glsl), on the class share, so it has no generated GLSL gate. */
export const VINE_FAMILY: PlacementFamily = { id: 'vine', classes: [0, 1, 2, 3, 4, 6, 7, 8, 9, 10, 11, 12, 13], openGround: false, beach: true };

/** The family's occupation gate as one boolean expression valid both in GLSL and in JS, over `o` (an Occupation with open,
 * woods, cls and room) and `radius`, calling `placementRoomKeeps(o, radius)`. */
export function familyGateExpression(f: PlacementFamily): string {
  const terms = ['placementRoomKeeps(o, radius)', ...f.classes.map(c => `o.cls != ${c}`)];
  if (f.openGround) terms.push('!(o.open > 0.0 && o.woods < 0.0)');
  return terms.join(' && ');
}
/** The CPU twin of the generated gate. */
export function occupationGate(f: PlacementFamily, o: OccupationSample, radius: number): boolean {
  return roomKeeps(o, radius) && !f.classes.includes(o.cls) && !(f.openGround && o.open > 0 && o.woods < 0);
}
const glslName = (f: PlacementFamily): string => `placement${f.id[0].toUpperCase()}${f.id.slice(1)}Gate`;
/** The GLSL gate of a family: `bool placement<Id>Gate(Occupation o, float radius)`. */
export function familyGlsl(f: PlacementFamily): string {
  return `bool ${glslName(f)}(Occupation o, float radius) {\n  return ${familyGateExpression(f)};\n}\n`;
}
/** Appended to landUse.glsl: the raster width rule and every family's gate. */
export const PLACEMENT_GLSL = `// render/vegetation/placement.ts (generated): the tree families' root gate on the occupation, with the way width rule.
const float PLACEMENT_WAY_SLACK = ${WAY_CROWN_SLACK.toFixed(1)};
bool placementRoomKeeps(Occupation o, float radius) {
  return o.room > 0.0 && o.room >= min(radius - PLACEMENT_WAY_SLACK, ${ROOM_SATURATION.toFixed(1)} * o.cell);
}
${Object.values(PLACEMENT_FAMILIES).map(familyGlsl).join('')}`;

/** What the root gate reads beside the occupation. */
export interface RootSnapshot {
  field: ForestField;
  occupation?: ForestOccupation;
  /** Displayed water cover 0..1 at a point; undefined: dry. */
  water(x: number, y: number): number;
  height(x: number, y: number): number | undefined;
  slope?(x: number, y: number): number;
}
/**
 * The shared root gate past the family's own lattice and density: the family's occupation rule with the width rule on the
 * raster (the GPU gates' own, so every ground crown has its root), the defensive clearings, dry and defined ground, and the beach and cliff draw `rock` of the root's
 * cell. Returns the ground height, or undefined when no tree of this radius stands here.
 */
export function gate(snapshot: RootSnapshot, f: PlacementFamily, x: number, y: number, radius: number, rock: number, o = occupationAt(snapshot.occupation, x, y)): number | undefined {
  const occupation = snapshot.occupation;
  // The raster's width rule only, as the generated GPU gates: an exact-way test here refused roots the ground kept.
  if (!occupationGate(f, o, radius)) return undefined;
  if (occupation?.clearings?.length && !clearingRoomOf(occupation.clearings).keeps(x, y, radius)) return undefined;
  if (!rockRooted(rock, f.beach ? forestBeachAt(snapshot.field.beach, x, y) : 0, snapshot.slope?.(x, y) ?? 0)) return undefined;
  const ground = snapshot.height(x, y);
  return ground === undefined || !Number.isFinite(ground) || snapshot.water(x, y) >= 0.05 ? undefined : ground;
}
