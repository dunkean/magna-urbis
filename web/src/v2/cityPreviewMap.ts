/** Display geometry that a one-shot embed worker transfers to the shared Minimal painter. */
import type { MinimalFeature, MinimalPoint } from '../render/flatMapGeometry';
import type { Rect4 } from '../render/view';
import type { CompositionRecipe, TownPlan } from '../render/composition';
import type { ExternalCityHints } from './externalCity/types';
import type { WasmThreadsInfo } from '../../../rust/bridge/wasmThreads';
import type { World } from '../gen/types';
import type { V2Settings, V2Progress } from './contracts';
import type { EmbedOptions } from './cityEmbedOptions';
import type { PlanRelief } from './cityEmbedRelief';

export const cityEmbedStartsWithBlocks = (population = 2500): boolean => population >= 20_000;

/** `compact`: the first run (blocks only from 20,000 inhabitants). `detailed`: the buildings resumed on those blocks. */
export type CityPreviewMode = 'compact' | 'detailed';
export interface CityPreviewRequest {
  hints: ExternalCityHints;
  local: boolean;
  mode: CityPreviewMode;
  /** Stop after the first plan vectors; no roof materials, countryside or retained-world packing. */
  quick?: boolean;
  base?: { world: World; compact: boolean };
  layoutKey?: string;
  /** Open the editable world in a top-level tab, with its land use. Replay the iframe's stages if its storage is partitioned. */
  studio?: { erosion?: boolean };
  /** The burg's preview options (the culture is already in `hints`). */
  options?: EmbedOptions;
}
interface CityPreviewMap {
  size: number;
  bounds: Rect4;
  geometry: PackedFeatures;
  fmgRoads?: FmgRoadInk;
  recipe: CompositionRecipe;
  plan: TownPlan;
  /** The climate the plan's land paper follows. */
  ground: CityPlanGround;
}
export interface FmgRoadInk {
  roads: string;
  trails: string;
}

/** Reuse the generated road geometry, highlighting only routes whose source is FMG. */
export function fmgRoadInk(world: Pick<World, 'roads'>): FmgRoadInk | undefined {
  const ink = { roads: '', trails: '' };
  for (const road of world.roads ?? []) {
    if (!road.editorSource?.startsWith('draw:fmg-') || road.path.length < 2) continue;
    const key = road.kind === 'major' ? 'roads' : 'trails';
    ink[key] += 'M' + road.path.map(({ x, y }) => `${x.toFixed(2)},${y.toFixed(2)}`).join('L');
  }
  return ink.roads || ink.trails ? ink : undefined;
}
export interface CityPlanGround {
  zone: string;
  temperature: number;
  precipitation: number;
  underdark: boolean;
  snow?: number;
  seaIce?: number;
  freshIce?: number;
  /** Lowest and highest dry ground (m) the relief generated. */
  heightRange?: [number, number];
  /** Cached elevation contours under the plan; absent on a flat map. */
  relief?: PlanRelief;
}
export interface CityPreviewResult {
  type: 'city-preview';
  mode: 'compact';
  runtime: 'native' | 'wasm';
  wasm?: WasmThreadsInfo;
  town: { buildings: number; layouts: number; streets: number };
  map: CityPreviewMap;
  /** The same plan again with its culture's roof colours (sent after the first one). */
  roofed?: true;
  /** Milliseconds per worker stage (`stage-<engine progress stage>` for the engine's own). */
  timing?: Record<string, number>;
}
export type DetailedCityResult = Omit<CityPreviewResult, 'mode' | 'map'> & { mode: 'detailed'; world: World; settings: V2Settings; bounds: Rect4 };
export type CityDetailStyle = 'minimal' | 'painted-map';
export type CityPreviewResponse = { type: 'progress'; progress: V2Progress } | CityPreviewResult | DetailedCityResult | { type: 'layout-ready'; world?: World } | { type: 'studio-city'; world: World; settings: V2Settings } | { type: 'error'; error: string };

interface PackedFeatures {
  layers: string[];
  rings: Uint32Array;
  coords: Float64Array;
}

/** Encode the shared painter's exact rings in order, including holes and open street segments. */
export function packMinimalFeatures(features: MinimalFeature[]): PackedFeatures {
  const layerIds = new Map<string, number>();
  let rings = 0,
    points = 0;
  for (const feature of features) {
    if (!layerIds.has(feature.layer)) layerIds.set(feature.layer, layerIds.size);
    rings += 1 + (feature.holes?.length ?? 0);
    points += feature.points.length;
    for (const hole of feature.holes ?? []) points += hole.length;
  }
  const headers = new Uint32Array(2 * features.length + rings),
    coords = new Float64Array(2 * points);
  let h = 0,
    c = 0;
  const write = (ring: readonly MinimalPoint[]) => {
    headers[h++] = ring.length;
    for (const p of ring) {
      coords[c++] = p.x;
      coords[c++] = p.y;
    }
  };
  for (const feature of features) {
    headers[h++] = 2 * layerIds.get(feature.layer)! + Number(!!feature.closed);
    headers[h++] = 1 + (feature.holes?.length ?? 0);
    write(feature.points);
    for (const hole of feature.holes ?? []) write(hole);
  }
  return { layers: [...layerIds.keys()], rings: headers, coords };
}

/** Materialise only the feature the painter is currently batching. */
export function* unpackMinimalFeatures({ layers, rings, coords }: PackedFeatures): Generator<MinimalFeature> {
  let h = 0,
    c = 0;
  const read = () => {
    const ring = new Array<MinimalPoint>(rings[h++]);
    for (let i = 0; i < ring.length; i++) ring[i] = { x: coords[c++], y: coords[c++] };
    return ring;
  };
  while (h < rings.length) {
    const tag = rings[h++],
      count = rings[h++],
      points = read();
    const holes = count > 1 ? Array.from({ length: count - 1 }, read) : undefined;
    yield { layer: layers[tag >>> 1], closed: !!(tag & 1), points, holes };
  }
}
