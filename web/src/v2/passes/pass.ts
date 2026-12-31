/**
 * Render passes of the composite V2 renderer: what each reads, owns and when it re-runs.
 * Keys are pure (resolved appearance + scene revisions + export layers); MapRenderer runs a pass only when its key moved.
 */
import type { ResolvedAppearance } from '../../render/appearanceRecipe';
import type { ExportLayers } from '../../render/exportLayers';
import type { SceneRevisions } from '../renderScene';
import { isResourceDiagnostic } from '../../render/displayDiagnostics';
import { drawnWaterKey } from '../../render/waterRegime';
import type { ClimateZone } from '../../../../rust/bridge/terrainClimate';

export type PassName = 'terrainLook' | 'water' | 'frame' | 'cartography' | 'overlays' | 'semantic' | 'city';
/** Dependency order: each pass may read the outcome of the previous ones (the GPU/CPU mode, the uploaded terrain). */
export const PASS_ORDER: readonly PassName[] = ['terrainLook', 'water', 'frame', 'cartography', 'overlays', 'semantic', 'city'];
export interface PassSpec {
  readonly inputs: readonly string[];
  readonly owns: readonly string[];
  readonly invalidation: string;
}
/** Declarative contract of every pass (documentation checked by the unit test against passKeys). */
export const PASSES: Readonly<Record<PassName, PassSpec>> = {
  terrainLook: {
    inputs: ['resolved material and light', 'terrain and retained occupation revisions', 'townGround (towns as the ground reads them)', 'forest settings'],
    owns: ['GPU material revision and Rust stamp plan'],
    invalidation: 'material recipe, lighting, terrain, canopy and occupation; a local edit on kept footprints keeps the ground',
  },
  water: {
    inputs: ['keys.water', 'revisions.terrain|hydrology', 'layers.water', 'mode', 'drawn water regime (climateZone, season, calendar)', 'moat runs of the native towns'],
    owns: ['GPU water/overlay textures', 'water vector SVG'],
    invalidation: 'water colours, lakes, oxbows, diagnostic overlay, the drawn regime of the date (a freeze, a step of rain in a dry zone; resource diagnostics also read revisions.settlements and the lazily fetched payload)',
  },
  frame: { inputs: ['ground style', 'relief and frame visibility', 'layers.decor'], owns: ['frame vector SVG'], invalidation: 'frame ink and visibility' },
  cartography: {
    inputs: ['keys.cartography', 'display climate and forest settings for canopy and brushes', 'revisions.roads|landuse|settlements|names|terrain', 'layers.roads|landuse|city|labels|decor'],
    owns: ['CanvasRenderer (Path2D caches)', 'export overlay raster'],
    invalidation: 'palette, roads, land use, painted, vegetation, world products',
  },
  overlays: { inputs: ['keys.overlays', 'keys.roads', 'layers.labels|decor'], owns: [], invalidation: 'text settings, legend, cartouche, road emphasis: repaint without rebuilding cartography' },
  semantic: { inputs: ['keys.semantic', 'layers.landuse'], owns: ['semantic layer state'], invalidation: 'semantic looks, classes, opacity and visibility' },
  city: { inputs: ['revisions.cities|terrain', 'city preview', 'activity buildings', 'houses changed by hand'], owns: ['NativeCityMap (plans, houses LOD)'], invalidation: 'town content and terrain' },
};

export interface PassInput {
  r: ResolvedAppearance;
  revisions: SceneRevisions;
  layers: Partial<ExportLayers>;
  /** Climate and flow settings read by the water pass. */
  effective: string;
  /** Climate zone of the display: with the date, it sets the drawn water regime (waterRegime.ts drawnWaterKey). */
  climateZone?: ClimateZone;
  forestEffective: string;
  material?: string;
  materialWater?: string;
  /** mapSize, seed, biome: read by the overlay renderer outside the products. */
  worldSig: string;
  activities?: number;
  cityPreview?: string;
  /** The houses changed by hand (nativeSceneEdits.ts): the town drawn differs from the one generated. */
  handEdits?: string;
  /** The moat runs of the native towns (render/moatEnvelope.ts `moatEnvelopeKey`): a stream a moat takes in ends at its lip. */
  moats?: string;
  /** What the ground look reads from the towns (display/appearance.ts townGroundRevision): their revisions, kept across a
   * local edit that changed no occupied surface. Without it the ground follows every city and settlement revision. */
  townGround?: string;
}
const j = (...parts: unknown[]): string => JSON.stringify(parts);
const rel = (i: PassInput): boolean => i.layers.terrain !== false && i.r.ground.layers.relief;
/** One cache key per pass. A pass re-runs exactly when its key changes. */
export function passKeys(i: PassInput): Record<PassName, string> {
  const { r, revisions: v, layers: l } = i,
    k = r.keys;
  const cartLayers = j(l.roads, l.landuse, l.city, l.streets, l.labels, l.decor, l.background, l.terrain, l.water, l.decor);
  // The vector overlay caches tree marks by tile. Refresh its field along with the ground when repainting a retained map.
  const woods = r.vegetation.symbols === 'canopy' || r.cartography.painted ? [i.forestEffective, k.forest] : null;
  return {
    terrainLook: j(i.material, k.terrainLook, k.forest, l.landuse === false, v.terrain, v.hydrology, v.roads, v.landuse, i.townGround ?? j(v.cities, v.settlements), i.activities, i.forestEffective),
    // The date moves the water only through its drawn regime (dry beds, ice): a date that keeps it redraws no water.
    water: j(k.water, v.terrain, v.hydrology, l.water, i.materialWater, rel(i), isResourceDiagnostic(r.diagnostic) ? v.settlements : null, drawnWaterKey({ zone: i.climateZone, season: r.ground.season, calendar: r.ground.calendar }), i.effective, i.moats ?? ''),
    frame: !rel(i) && r.ground.layers.frame && l.decor !== false ? j(r.ground.style, v.terrain) : '',
    cartography: j(k.cartography, !!i.material, r.quality, v.roads, v.landuse, v.settlements, v.names, v.terrain, i.worldSig, i.climateZone, woods, cartLayers),
    overlays: j(k.overlays, k.roads, l.labels, l.decor),
    semantic: j(k.semantic, l.landuse),
    city: i.activities || Object.keys(v.cities).length ? j(v.cities, v.terrain, i.cityPreview, i.activities, i.handEdits) : '',
  };
}

/** Last key of every pass; `plan` returns the passes to run now, in order. */
export class PassState {
  private keys: Partial<Record<PassName, string>> = {};
  /** Run the passes whose key moved; a failed pass keeps its previous key (it runs again next time). */
  async run(next: () => Record<PassName, string>, runners: Record<PassName, () => Promise<void> | void>, only?: readonly PassName[]): Promise<PassName[]> {
    const ran: PassName[] = [];
    for (const name of only ?? PASS_ORDER) {
      const key = next()[name]; // An earlier pass may have published a new material revision.
      if (this.keys[name] === key) continue;
      const started = performance.now();
      await runners[name]();
      this.keys[name] = key;
      ran.push(name);
      performance.measure(`v2pass:${name}`, { start: started });
    }
    return ran;
  }
  reset(...names: PassName[]): void {
    if (!names.length) this.keys = {};
    else for (const name of names) delete this.keys[name];
  }
}

export class ResourceCache {
  private entries = new Map<string, { value: unknown; dispose?: () => void }>();
  constructor(private limit = 6) {}
  get<T>(key: string, make: () => T, dispose?: (value: T) => void): T {
    const hit = this.entries.get(key);
    if (hit) {
      this.entries.delete(key);
      this.entries.set(key, hit);
      return hit.value as T;
    }
    const value = make();
    this.entries.set(key, { value, dispose: dispose && (() => dispose(value)) });
    while (this.entries.size > this.limit) {
      const [oldest, entry] = this.entries.entries().next().value!;
      this.entries.delete(oldest);
      entry.dispose?.();
    }
    return value;
  }
  delete(key: string): void {
    this.entries.delete(key);
  }
  clear(): void {
    for (const entry of this.entries.values()) entry.dispose?.();
    this.entries.clear();
  }
}
