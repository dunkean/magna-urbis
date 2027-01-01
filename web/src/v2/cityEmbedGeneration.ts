import type { ExternalCityHints } from './externalCity/types';
import type { Rect4 } from '../render/view';
import type { MinimalFeature } from '../render/flatMapGeometry';
import { applyExternalCity } from './externalCity/apply';
import { defaultSettings } from './settings';
import { presetComposition } from '../render/composition';
import type { V2Settings } from './contracts';
import type { Vec2, World } from '../gen/types';
import { cityEmbedStartsWithBlocks } from './cityPreviewMap';
import { polygonArea } from '../gen/core/geom';
import type { EmbedOptions } from './cityEmbedOptions';
import { fmgBurgSettings } from './externalCity/fmgBurgSettings';

/** A fort or an abbey alone is seen from this far (m), with its gate and the ways that reach it. */
const SMALLEST_VIEW = 360;

/** Use the compact painter's complete town shapes, including multi-part roofs and open plots. */
export function compactTownBounds(features: Iterable<MinimalFeature>): Rect4 | undefined {
  let minX = Infinity,
    minY = Infinity,
    maxX = -Infinity,
    maxY = -Infinity;
  for (const { layer, points } of features) {
    const built = layer === 'building' || layer === 'landmark' || layer.startsWith('building#') || layer.startsWith('landmark#');
    if (!built && layer !== 'block' && layer !== 'reserve' && layer !== 'parcel' && layer !== 'wall' && layer !== 'wall-work') continue;
    for (const { x, y } of points) {
      if (!Number.isFinite(x) || !Number.isFinite(y)) continue;
      minX = Math.min(minX, x);
      minY = Math.min(minY, y);
      maxX = Math.max(maxX, x);
      maxY = Math.max(maxY, y);
    }
  }
  if (!Number.isFinite(minX)) return undefined;
  const margin = (span: number) => Math.max(18, span * 0.06, (SMALLEST_VIEW - span) / 2),
    marginX = margin(maxX - minX),
    marginY = margin(maxY - minY);
  return { minX: minX - marginX, minY: minY - marginY, maxX: maxX + marginX, maxY: maxY + marginY };
}

/** `compact`: the iframe's first run, blocks only from 20,000 inhabitants. `detailed`: always the buildings.
 * `options.size` widens the map around the town (cityEmbedOptions.ts EMBED_SIZE_CROP). */
export function cityEmbedSettings(hints: ExternalCityHints, local: boolean, mode: 'compact' | 'detailed' = 'compact', options?: EmbedOptions): V2Settings {
  // Physical settings and seeds are shared with script imports. The frame only chooses rendering and generation depth.
  const settings = hints.source === 'azgaar-burg' ? fmgBurgSettings(hints, options) : applyExternalCity(hints, defaultSettings());
  const backend = local ? 'native' : 'rust';
  settings.generation = 'procedural';
  delete settings.decor;
  if (!hints.growth) settings.local = {};
  settings.region = { ...settings.region, autoBuildPopulation: 0 };
  settings.runtime = { backend, autoBackend: false, source: 'procedural', compute: 'cpu' };
  settings.urban = { ...(hints.growth && { local: settings.urban?.local }), ...(settings.urban?.layout && { layout: settings.urban.layout }), backend, through: mode === 'compact' && cityEmbedStartsWithBlocks(hints.population) ? 'layout' : 'buildings' };
  const composition = presetComposition('minimal');
  if (hints.season !== undefined) composition.effects.season = hints.season;
  settings.appearance = { style: 'parchment', composition };
  return settings;
}

/** Fit the visible urban fabric. Country tracks and isolated lots may lie far from the built town. */
export function cityEmbedBounds(world: World): Rect4 {
  const place = world.settlements?.find(town => town.main || town.key === 'main');
  const urban = place?.urban ?? world.urban;
  const buildings = urban?.buildings ?? [];
  const enclosure = (urban?.walls ?? [])
    .filter(wall => wall.closed && wall.path.length >= 3 && wall.role !== 'castle' && wall.role !== 'quarter')
    .reduce<Vec2[] | undefined>((best, wall) => (!best || Math.abs(polygonArea(wall.path)) > Math.abs(polygonArea(best)) ? wall.path : best), undefined);
  const points: Vec2[] = [];
  if (enclosure) points.push(...enclosure);
  else if (buildings.length) {
    for (const building of buildings) for (const point of building.poly) points.push(point);
  } else for (const block of urban?.blocks ?? []) for (const point of block) points.push(point);
  const x = points
    .map(p => p.x)
    .filter(Number.isFinite)
    .sort((a, b) => a - b);
  const y = points
    .map(p => p.y)
    .filter(Number.isFinite)
    .sort((a, b) => a - b);
  if (!x.length || !y.length) {
    const center = place?.core ?? place?.center ?? world.site?.center ?? { x: world.mapSize / 2, y: world.mapSize / 2 };
    const half = Math.min(world.mapSize, 1250) / 2;
    return { minX: center.x - half, minY: center.y - half, maxX: center.x + half, maxY: center.y + half };
  }
  // Trim sparse outliers before fitting. The margin still leaves room for town walls and the near fringe.
  const extent = (values: number[]) => {
    const trim = !enclosure && buildings.length >= 30 ? Math.floor(values.length * 0.025) : 0;
    const min = values[trim],
      max = values[values.length - 1 - trim];
    const margin = Math.max(18, (max - min) * 0.06);
    return [min - margin, max + margin] as const;
  };
  const [minX, maxX] = extent(x);
  const [minY, maxY] = extent(y);
  return { minX, minY, maxX, maxY };
}
