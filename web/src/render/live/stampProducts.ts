import type { ForestOccupation, LandDetail } from '../../../../rust/bridge/terrainForest';
import type { World } from '../../gen/types';
import type { StylePass } from '../style/spec';
import { hexToRgb } from '../styles';

type Point = readonly [number, number];
type Climate = Readonly<{ temperature: number; rainfall: number }>;
type StampInputs = Extract<StylePass, { id: 'stamps' }>['inputs'];

export interface BrushClearance {
  corridors: { path: Point[]; radius: number }[];
  rings: { points: Point[]; pad: number }[];
  towns: { center: Point; radius: number }[];
  orchards: { points: Point[]; holes?: Point[][]; angle?: number }[];
}

export interface BrushOptions {
  climate: Climate;
  density: number;
  size: number;
  spacing: number;
  followLanduse: boolean;
  forests: boolean;
  forestsOnly: boolean;
  detail: boolean;
}

export interface StampProduct {
  atlas: StampInputs['atlas'];
  plan: Float32Array;
  size: number;
  tint: readonly [number, number, number];
  holdings?: LandDetail;
}

function point({ x, y }: { x: number; y: number }): Point {
  return [x, y];
}

/** Project retained vectors to the Rust shape contract, in world metres. */
export function brushClearance(world: World, occupation?: ForestOccupation): BrushClearance {
  const corridors: BrushClearance['corridors'] = [];
  for (const road of world.roads ?? []) corridors.push({ path: road.path.map(point), radius: road.width * 0.5 + 4 });
  for (const river of world.terrain.rivers) corridors.push({ path: river.path.map(point), radius: river.width.reduce((max, width) => Math.max(max, width), 2) * 0.5 + 3 });
  for (const way of occupation?.ways ?? []) {
    if (typeof way.half === 'number') corridors.push({ path: way.path.map(point), radius: way.half + 4 });
    else {
      for (let i = 1; i < way.path.length; i++) corridors.push({ path: [point(way.path[i - 1]), point(way.path[i])], radius: Math.max(way.half[i - 1] ?? 0, way.half[i] ?? 0) + 4 });
    }
  }
  const rings: BrushClearance['rings'] = [];
  for (const farm of world.landuse?.farmsteads ?? []) {
    rings.push({ points: farm.yard.map(point), pad: 6 });
    for (const building of farm.buildings) rings.push({ points: building.map(point), pad: 5 });
  }
  const towns = (world.settlements ?? []).slice(1).map(town => ({ center: point(town.center), radius: town.radius }));
  const orchards = (world.landuse?.areas ?? []).filter(area => area.kind === 'orchard').map(area => ({ points: area.poly.map(point), holes: area.holes?.map(ring => ring.map(point)), angle: area.stripAngle }));
  return { corridors, rings, towns, orchards };
}

export function brushOptions(inputs: StampInputs, climate: Climate, detail: boolean): BrushOptions {
  const { density = 1, size = 1, spacing = 1, followLanduse = false, forests = true, forestsOnly = false } = inputs.options;
  return { climate, density, size, spacing, followLanduse, forests, forestsOnly, detail: detail && inputs.options.lod !== 'overview' };
}

export function brushTint(value?: string): StampProduct['tint'] {
  if (!value) return [1, 1, 1];
  const [r, g, b] = hexToRgb(value);
  return [r / 255, g / 255, b / 255];
}

export const STAMP_HEADER = 3;
export const STAMP_STRIDE = 9;
export const STAMP_FLIP = 1 << 10;
export const STAMP_DETAIL = 1 << 11;
export const STAMP_KIND_SHIFT = 12;

/** Native results are little endian and the response header has variable byte length. */
export function readNativeStampPlan(bytes: Uint8Array): Float32Array {
  if (bytes.byteLength % 4) throw new Error('Invalid stamp payload length');
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const plan = new Float32Array(bytes.byteLength / 4);
  for (let i = 0; i < plan.length; i++) plan[i] = view.getFloat32(i * 4, true);
  return checkStampPlan(plan);
}

/** Validate the shared instance format before an upload. */
export function checkStampPlan<T extends Float32Array>(plan: T): T {
  if (plan.length < STAMP_HEADER || (plan.length - STAMP_HEADER) % STAMP_STRIDE || !Number.isFinite(plan[0]) || !Number.isFinite(plan[1]) || !(plan[2] > 0) || !Number.isFinite(plan[2])) throw new Error('Invalid stamp plan bounds');
  let lastVegetationY = -Infinity;
  for (let i = STAMP_HEADER; i < plan.length; i += STAMP_STRIDE) {
    const flags = plan[i + 8];
    if (!Number.isInteger(flags) || flags < 0 || flags >= 3 << STAMP_KIND_SHIFT || (flags & 31) > 20 || !(plan[i + 2] > 0) || !(plan[i + 3] > 0)) throw new Error('Invalid stamp instance');
    for (let j = 0; j < 8; j++) if (!Number.isFinite(plan[i + j]) || (j >= 4 && (plan[i + j] < 0 || plan[i + j] > 1))) throw new Error('Invalid stamp instance');
    if (flags >> STAMP_KIND_SHIFT) {
      if (plan[i + 1] < lastVegetationY) throw new Error('Stamp instances must be ordered by anchor');
      lastVegetationY = plan[i + 1];
    } else if (lastVegetationY !== -Infinity) throw new Error('Landform stamps must precede vegetation');
  }
  return plan;
}
