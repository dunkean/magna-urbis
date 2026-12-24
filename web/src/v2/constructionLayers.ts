/**
 * Construction layers: what the map is built from (water, soils, slope, altitude, climate, suitability, land use, town
 * plan), one at a time over any style, with an opacity. A layer is made once, when chosen, from data the page holds or
 * asks the engine for once; the map then moves it as a finished picture. Without a layer nothing is computed, listened to
 * or drawn.
 */
import type { LandKind, PolyH, Vec2, World } from '../gen/types';
import { climateOf } from '../../../rust/bridge/terrain';
import { decodeResources, type ResourceGrid } from '../../../rust/bridge/resources';
import type { GroundVeil } from '../render/world/groundVeil';
import type { PageActions, PageState } from './page/contract';
import { displayTerrainSettings } from './displayBiome';
import { setText, translate } from './i18n';
import { registerTexts } from './editTexts';
import { LAND_TYPE_LABELS } from './landShapes';
import { TONES, urbanLayers } from './zoneLayers';

type Rgb = readonly [number, number, number];
export type ConstructionLayerId = 'hydrology' | 'soils' | 'slope' | 'altitude' | 'temperature' | 'moisture' | 'biome' | 'farming' | 'towns' | 'land-use' | 'quarters' | 'blocks' | 'lots';
interface LegendEntry {
  /** English text; values with units are written as is. */
  label: string;
  color: string;
}
/** A picture over the whole map: colours per cell, and shapes kept sharp at every zoom. */
interface LayerPicture {
  image?: HTMLCanvasElement;
  /** Side of the image on the map (m). */
  width?: number;
  height?: number;
  shapes?: { path: Path2D; fill?: string; stroke?: string; /** Line width in map metres, or pixels when `px`. */ line?: number; px?: number }[];
  legend: LegendEntry[];
}
interface LayerDefinition {
  label: string;
  /** What it needs of the map; when it is missing the panel says so. */
  missing?(world: World): string | undefined;
  /** What of the map it shows: a change makes the picture again. */
  source(world: World): unknown;
  make(input: { world: World; state: PageState; resources(): Promise<ResourceGrid> }): Promise<LayerPicture> | LayerPicture;
}

const css = (c: Rgb): string => `rgb(${c.join(',')})`;
/** Longest side of a raster layer in cells: a finer grid is read every other cell. */
const MAX_SIDE = 1536;
const TOWN_COLORS = ['#d0368a', '#e07b00', '#2f7fd0', '#5a9e3a', '#8a56c2', '#c4a000', '#1f9e8f', '#b0503a'];

/** Colours of the classes of a value: the first class whose upper bound is above it. */
export function classOf(bounds: readonly number[], value: number): number {
  let i = 0;
  while (i < bounds.length && value >= bounds[i]) i++;
  return i;
}
/** Upstream basins: every cell takes the colour index of the outlet it drains to. */
export function basinsOf(receiver: Int32Array): Int32Array {
  const basin = new Int32Array(receiver.length).fill(-1),
    path: number[] = [];
  for (let k = 0; k < receiver.length; k++) {
    let at = k;
    path.length = 0;
    while (basin[at] < 0) {
      path.push(at);
      basin[at] = -2;
      const next = receiver[at];
      if (next < 0 || next >= receiver.length || basin[next] === -2) {
        basin[at] = at;
        break;
      }
      at = next;
    }
    const outlet = basin[at];
    for (const cell of path) basin[cell] = outlet;
  }
  return basin;
}
/** Vegetation class by mean temperature (°C) and yearly rain (mm). */
export function biomeClass(temperature: number, rain: number): number {
  if (temperature < -5) return 0;
  if (temperature < 3) return rain < 250 ? 1 : 2;
  const dry = rain / (temperature + 10);
  if (dry < 10) return 3;
  if (dry < 22) return temperature > 18 ? 5 : 4;
  if (temperature > 20) return dry > 55 ? 8 : 5;
  return dry < 34 && temperature > 11 ? 6 : 7;
}
/** Ground for a town, 0 to 1: gentle slope, fresh water at hand, above the floods. An estimate for reading the map; the
 * settlement stage weighs more. */
export function townGround(slope: number, waterDistance: number, aboveWater: number): number {
  const flat = Math.max(0, 1 - slope / 0.22),
    water = waterDistance < 60 ? 0.75 : Math.max(0.15, 1 - (waterDistance - 60) / 2500),
    flood = Math.max(0.2, Math.min(1, (aboveWater + 0.5) / 4));
  return flat * water * flood;
}

function raster(w: number, h: number, cell: number, color: (k: number) => Rgb | undefined, alpha: (k: number) => number = () => 255): Pick<LayerPicture, 'image' | 'width' | 'height'> {
  const step = Math.max(1, Math.ceil(Math.max(w, h) / MAX_SIDE)),
    cols = Math.ceil(w / step),
    rows = Math.ceil(h / step),
    image = document.createElement('canvas');
  image.width = cols;
  image.height = rows;
  const context = image.getContext('2d')!,
    pixels = context.createImageData(cols, rows),
    { data } = pixels;
  for (let y = 0, at = 0; y < rows; y++)
    for (let x = 0; x < cols; x++, at += 4) {
      const k = Math.min(h - 1, y * step) * w + Math.min(w - 1, x * step),
        c = color(k);
      if (!c) continue;
      data[at] = c[0];
      data[at + 1] = c[1];
      data[at + 2] = c[2];
      data[at + 3] = alpha(k);
    }
  context.putImageData(pixels, 0, 0);
  return { image, width: cols * step * cell, height: rows * step * cell };
}
/** Classes of a value of the terrain grid, sea and lakes left clear. */
function classes(world: World, value: (k: number) => number, bounds: readonly number[], colors: readonly Rgb[], labels: readonly string[]): LayerPicture {
  const { height, water } = world.terrain;
  return { ...raster(height.w, height.h, height.cell, k => (water[k] === 1 || water[k] === 2 ? undefined : colors[classOf(bounds, value(k))])), legend: labels.map((label, i) => ({ label, color: css(colors[i]) })) };
}
function resourceClasses(grid: ResourceGrid, value: (k: number) => number, bounds: readonly number[], colors: readonly Rgb[], labels: readonly string[]): LayerPicture {
  return { ...raster(grid.nx, grid.ny, grid.cell, k => (grid.water[k] === 1 || grid.water[k] === 2 ? undefined : colors[classOf(bounds, value(k))])), legend: labels.map((label, i) => ({ label, color: css(colors[i]) })) };
}
const ring = (path: Path2D, points: readonly Vec2[], closed = true): void => {
  points.forEach((p, i) => (i ? path.lineTo(p.x, p.y) : path.moveTo(p.x, p.y)));
  if (closed && points.length) path.closePath();
};
/** One path per colour, in the order of the legend. */
function shapesByClass(items: Iterable<{ label: string; color: string; rings: readonly (readonly Vec2[])[] }>, stroke = 'rgba(40,30,20,.55)'): LayerPicture {
  const found = new Map<string, { color: string; path: Path2D; n: number }>();
  for (const { label, color, rings } of items) {
    let entry = found.get(label);
    if (!entry) found.set(label, (entry = { color, path: new Path2D(), n: 0 }));
    entry.n++;
    for (const points of rings) ring(entry.path, points);
  }
  const sorted = [...found].sort((a, b) => b[1].n - a[1].n);
  return { shapes: sorted.map(([, { color, path }]) => ({ path, fill: color, stroke, px: 0.8 })), legend: sorted.map(([label, { color }]) => ({ label, color })) };
}
const shapeRings = (shape: PolyH): Vec2[][] => [shape.outer, ...shape.holes];
/** Temperature lost per metre of altitude. */
const LAPSE = 0.0065;
const climate = (world: World, state: PageState) => climateOf(displayTerrainSettings(state.settings, world.mapSize));
const noTown = (world: World): string | undefined => (urbanLayers(world).length ? undefined : 'Build the towns first: there is no town plan yet.');
/** Metres to the nearest river or lake cell, by two passes over the grid. */
function freshWaterDistance(world: World): Float32Array {
  const { height, water } = world.terrain,
    { w, h, cell } = height,
    d = new Float32Array(w * h);
  for (let k = 0; k < d.length; k++) d[k] = water[k] === 2 || water[k] === 3 ? 0 : 1e9;
  const reach = (k: number, from: number, step: number): void => {
    if (d[from] + step < d[k]) d[k] = d[from] + step;
  };
  const diagonal = cell * Math.SQRT2;
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const k = y * w + x;
      if (x) reach(k, k - 1, cell);
      if (y) reach(k, k - w, cell);
      if (x && y) reach(k, k - w - 1, diagonal);
      if (x < w - 1 && y) reach(k, k - w + 1, diagonal);
    }
  for (let y = h - 1; y >= 0; y--)
    for (let x = w - 1; x >= 0; x--) {
      const k = y * w + x;
      if (x < w - 1) reach(k, k + 1, cell);
      if (y < h - 1) reach(k, k + w, cell);
      if (x < w - 1 && y < h - 1) reach(k, k + w + 1, diagonal);
      if (x && y < h - 1) reach(k, k + w - 1, diagonal);
    }
  return d;
}
const SUITABILITY: readonly Rgb[] = [
  [178, 60, 50],
  [226, 146, 76],
  [240, 220, 120],
  [140, 190, 90],
  [30, 120, 60],
];
const SUITABILITY_LABELS = ['Very poor', 'Poor', 'Fair', 'Good', 'Very good'];
const BLOCK_LABELS: Record<string, string> = { block: 'Built block', place: 'Square', market: 'Market', church: 'Worship', green: 'Green', compound: 'Compound', shanty: 'Shanty' };
const LOT_LABELS: Record<string, string> = { plot: 'House lot', garden: 'Garden', place: 'Square', market: 'Market', church: 'Worship', green: 'Green', farm: 'Farm', reserve: 'Unbuilt lot' };
const ZONE_LABELS: Record<string, string> = { core: 'Core', middle: 'Inner quarters', edge: 'Outer quarters', faubourg: 'Suburb', village: 'Village' };
const LAND_LABELS: Record<LandKind, string> = { field: LAND_TYPE_LABELS.field, meadow: 'Meadow', pasture: 'Pasture', forest: 'Forest', orchard: 'Orchard', garden: 'Garden', marsh: 'Marsh', commons: 'Commons' };
const townColor = (known: string[], id: string): string => {
  if (!known.includes(id)) known.push(id);
  return TOWN_COLORS[known.indexOf(id) % TOWN_COLORS.length];
};

export const CONSTRUCTION_LAYERS: Record<ConstructionLayerId, LayerDefinition> = {
  hydrology: {
    label: 'Water: basins, streams and lakes',
    source: world => world.terrain,
    make({ world }) {
      const { height, receiver, water, flow, rivers, lakes } = world.terrain,
        basin = basinsOf(receiver),
        tints: Rgb[] = [
          [232, 214, 150],
          [206, 226, 170],
          [240, 196, 170],
          [214, 200, 232],
          [186, 222, 214],
          [236, 220, 206],
        ],
        streams = Array.from({ length: 4 }, () => new Path2D()),
        still = new Path2D(),
        bounds = [0.5e6, 5e6, 50e6],
        cellArea = height.cell ** 2;
      // Small streams come from the drainage itself, the drawn rivers from their own lines.
      const threshold = Math.max(40, 1.2e5 / cellArea);
      for (let k = 0; k < receiver.length; k++) {
        const to = receiver[k];
        if (to < 0 || water[k] || flow.data[k] < threshold) continue;
        const x = k % height.w,
          tx = to % height.w,
          path = streams[Math.min(1, classOf(bounds, flow.data[k] * cellArea))];
        path.moveTo((x + 0.5) * height.cell, (Math.floor(k / height.w) + 0.5) * height.cell);
        path.lineTo((tx + 0.5) * height.cell, (Math.floor(to / height.w) + 0.5) * height.cell);
      }
      for (const river of rivers) ring(streams[classOf(bounds, river.area?.at(-1) ?? 5e6)], river.path, false);
      for (const lake of lakes) ring(still, lake);
      const blue = ['#7fb2e0', '#4d8fd0', '#2467b4', '#123f86'];
      return {
        ...raster(
          height.w,
          height.h,
          height.cell,
          k => (water[k] === 1 ? undefined : tints[(Math.imul(basin[k] + 1, 2654435761) >>> 16) % tints.length]),
          () => 170,
        ),
        shapes: [{ path: still, fill: '#5aa0dc', stroke: '#123f86', px: 1 }, ...streams.map((path, i) => ({ path, stroke: blue[i], px: 1 + i * 1.1 }))],
        legend: [
          { label: 'Basins, one colour each', color: css(tints[0]) },
          { label: 'Lakes', color: '#5aa0dc' },
          { label: 'Stream draining less than 0.5 km²', color: blue[0] },
          { label: '0.5 to 5 km²', color: blue[1] },
          { label: '5 to 50 km²', color: blue[2] },
          { label: 'More than 50 km²', color: blue[3] },
        ],
      };
    },
  },
  soils: {
    label: 'Soils',
    source: world => world.terrain,
    async make({ resources }) {
      const grid = await resources(),
        colors: Rgb[] = [
          [70, 110, 150],
          [120, 88, 56],
          [176, 128, 76],
          [150, 150, 146],
          [222, 198, 150],
        ],
        labels = ['Waterlogged soil', 'River silt', 'Deep soil', 'Stony soil', 'Thin soil'];
      return resourceClasses(
        grid,
        k => {
          const drainage = grid.value('drainage', k);
          if (drainage >= 0.5 && drainage < 1.5) return 0;
          if (grid.value('alluvial', k) > 0.4) return 1;
          if (grid.value('stoniness', k) > 0.5) return 3;
          return grid.value('soil_depth', k) >= 0.6 ? 2 : 4;
        },
        [1, 2, 3, 4],
        colors,
        labels,
      );
    },
  },
  slope: {
    label: 'Slope',
    source: world => world.terrain,
    make: ({ world }) =>
      classes(
        world,
        k => world.terrain.slope.data[k],
        [0.03, 0.08, 0.15, 0.3, 0.6],
        [
          [240, 240, 214],
          [250, 226, 140],
          [246, 178, 84],
          [226, 112, 58],
          [170, 48, 48],
          [90, 24, 60],
        ],
        ['0–3 %', '3–8 %', '8–15 %', '15–30 %', '30–60 %', '> 60 %'],
      ),
  },
  altitude: {
    label: 'Altitude bands',
    source: world => world.terrain,
    make({ world }) {
      const { height, seaLevel, water } = world.terrain;
      let low = Infinity,
        high = -Infinity;
      for (let k = 0; k < height.data.length; k++) {
        if (water[k] === 1 || water[k] === 2) continue;
        low = Math.min(low, height.data[k] - seaLevel);
        high = Math.max(high, height.data[k] - seaLevel);
      }
      if (!(high > low)) [low, high] = [0, 1];
      const step = [1, 2, 5, 10, 20, 50, 100, 200, 500, 1000].find(s => (high - low) / s <= 8) ?? 2000,
        first = Math.floor(low / step) * step,
        n = Math.max(1, Math.ceil((high - first) / step)),
        ramp: Rgb[] = [
          [92, 150, 96],
          [170, 196, 112],
          [240, 226, 150],
          [214, 160, 96],
          [150, 98, 70],
          [236, 232, 230],
        ],
        colors = Array.from({ length: n }, (_, i): Rgb => {
          const at = (n > 1 ? i / (n - 1) : 0) * (ramp.length - 1),
            j = Math.min(ramp.length - 2, Math.floor(at)),
            mix = (c: 0 | 1 | 2): number => Math.round(ramp[j][c] + (ramp[j + 1][c] - ramp[j][c]) * (at - j));
          return [mix(0), mix(1), mix(2)];
        });
      return classes(
        world,
        k => height.data[k] - seaLevel,
        Array.from({ length: n - 1 }, (_, i) => first + (i + 1) * step),
        colors,
        colors.map((_, i) => `${first + i * step}–${first + (i + 1) * step} m`),
      );
    },
  },
  temperature: {
    label: 'Climate: mean temperature',
    source: world => world.terrain,
    make({ world, state }) {
      const { temperature } = climate(world, state),
        { height, seaLevel } = world.terrain;
      return classes(
        world,
        k => temperature - Math.max(0, height.data[k] - seaLevel) * LAPSE,
        [-5, 0, 5, 10, 15, 20, 25],
        [
          [120, 130, 200],
          [130, 170, 220],
          [160, 208, 220],
          [180, 220, 170],
          [236, 230, 140],
          [246, 190, 96],
          [230, 126, 70],
          [180, 50, 50],
        ],
        ['< -5 °C', '-5–0 °C', '0–5 °C', '5–10 °C', '10–15 °C', '15–20 °C', '20–25 °C', '> 25 °C'],
      );
    },
  },
  moisture: {
    label: 'Ground moisture',
    source: world => world.terrain,
    async make({ resources }) {
      const grid = await resources();
      return resourceClasses(
        grid,
        k => grid.value('moisture', k),
        [0.2, 0.4, 0.6, 0.8],
        [
          [240, 226, 180],
          [196, 210, 180],
          [120, 176, 190],
          [60, 116, 176],
          [24, 58, 140],
        ],
        ['Dry soil', 'Rather dry', 'Fresh', 'Moist', 'Wet'],
      );
    },
  },
  biome: {
    label: 'Biome by altitude (estimate)',
    source: world => world.terrain,
    make({ world, state }) {
      const { temperature, precipitation } = climate(world, state),
        { height, seaLevel } = world.terrain;
      return classes(
        world,
        k => biomeClass(temperature - Math.max(0, height.data[k] - seaLevel) * LAPSE, precipitation),
        [1, 2, 3, 4, 5, 6, 7, 8],
        [
          [236, 242, 248],
          [186, 196, 180],
          [70, 120, 110],
          [232, 204, 140],
          [200, 200, 110],
          [214, 176, 80],
          [150, 160, 70],
          [90, 160, 80],
          [20, 100, 50],
        ],
        ['Ice and bare ground', 'Tundra', 'Boreal forest', 'Desert', 'Steppe', 'Savanna and dry forest', 'Mediterranean scrub', 'Temperate forest', 'Rainforest'],
      );
    },
  },
  farming: {
    label: 'Suitability for farming',
    source: world => world.terrain,
    async make({ resources }) {
      const grid = await resources();
      return resourceClasses(grid, k => grid.value('arable', k), [0.1, 0.3, 0.5, 0.7], SUITABILITY, SUITABILITY_LABELS);
    },
  },
  towns: {
    label: 'Suitability for towns (estimate)',
    source: world => world.terrain,
    make({ world }) {
      const near = freshWaterDistance(world),
        { height, seaLevel, slope } = world.terrain,
        above = world.site?.fields.hab;
      return classes(world, k => townGround(slope.data[k], near[k], above?.length === near.length ? above[k] : height.data[k] - seaLevel), [0.15, 0.35, 0.55, 0.75], SUITABILITY, SUITABILITY_LABELS);
    },
  },
  'land-use': {
    label: 'Land use',
    missing: world => (world.landuse ? undefined : 'Generate the settlements first: the map has no land use yet.'),
    source: world => world.landuse,
    make: ({ world }) => shapesByClass(world.landuse!.areas.map(area => ({ label: LAND_LABELS[area.kind], color: TONES[area.kind], rings: [area.poly, ...(area.holes ?? [])] }))),
  },
  quarters: {
    label: 'Quarters by position',
    missing: noTown,
    source: world => world.settlements,
    make({ world }) {
      const known = Object.keys(ZONE_LABELS);
      return shapesByClass(urbanLayers(world).flatMap(({ urban }) => urban.quarters.map(quarter => ({ label: ZONE_LABELS[quarter.zone] ?? quarter.zone, color: townColor(known, quarter.zone), rings: shapeRings(quarter.poly) }))));
    },
  },
  blocks: {
    label: 'Blocks by role',
    missing: noTown,
    source: world => world.settlements,
    make({ world }) {
      const known = Object.keys(BLOCK_LABELS);
      return shapesByClass(
        urbanLayers(world).flatMap(({ urban }) =>
          urban.blocks.map((block, i) => {
            const kind = urban.blockInfo[i]?.kind ?? 'block';
            return { label: BLOCK_LABELS[kind] ?? kind, color: townColor(known, kind), rings: [block] };
          }),
        ),
      );
    },
  },
  lots: {
    label: 'Lots by role',
    missing: noTown,
    source: world => world.settlements,
    make({ world }) {
      const known = Object.keys(LOT_LABELS);
      return shapesByClass(urbanLayers(world).flatMap(({ urban }) => urban.parcels.map(lot => ({ label: LOT_LABELS[lot.use] ?? lot.use, color: townColor(known, lot.use), rings: [lot.poly] }))));
    },
  },
};
const TEXTS = [
  'Construction layer',
  'None',
  'Opacity',
  'Preparing the layer…',
  'The layer could not be made: {error}',
  'The engine gave no soil data for this map.',
  'Build the towns first: there is no town plan yet.',
  'Basins, one colour each',
  'Lakes',
  'Stream draining less than 0.5 km²',
  '0.5 to 5 km²',
  '5 to 50 km²',
  'More than 50 km²',
  'Waterlogged soil',
  'River silt',
  'Deep soil',
  'Stony soil',
  'Thin soil',
  'Dry soil',
  'Rather dry',
  'Fresh',
  'Moist',
  'Wet',
  'Ice and bare ground',
  'Tundra',
  'Boreal forest',
  'Desert',
  'Steppe',
  'Savanna and dry forest',
  'Mediterranean scrub',
  'Temperate forest',
  'Rainforest',
  ...SUITABILITY_LABELS,
  ...Object.values(BLOCK_LABELS),
  ...Object.values(LOT_LABELS),
  ...Object.values(ZONE_LABELS),
  ...Object.values(CONSTRUCTION_LAYERS).map(layer => layer.label),
];
registerTexts([...new Set(TEXTS)]);

export interface ConstructionLayers {
  show(id: ConstructionLayerId | undefined): Promise<void>;
  shown(): ConstructionLayerId | undefined;
  opacity(value?: number): number;
  legend(): readonly LegendEntry[];
  /** What to tell the user: being made, refused, or not visible in this view. */
  note(): string | undefined;
  /** Time the last picture took to make and draw (ms). */
  lastMs(): number;
  subscribe(listener: () => void): () => void;
}
const layersOf = new WeakMap<PageState, ConstructionLayers>();
export function constructionLayers(state: PageState): ConstructionLayers {
  let layers = layersOf.get(state);
  if (!layers) layersOf.set(state, (layers = createConstructionLayers(state)));
  return layers;
}

/** The part of the window drawn round the view, on each side, so that a pan does not show the end of the shapes. */
const MARGIN = 0.25;
const REST_MS = 120;

/** Side of the picture a tilted ground carries. */
const TILTED_SIDE = 2048;
const TILTED_REST_MS = 250;
/** Side of its finer picture round the middle of the view, over the longer side of the view. */
const TILTED_REACH = 1.6;
/** `scale`: pixels per metre of the canvas, for the lines given in pixels. */
function paintShapes(context: CanvasRenderingContext2D, shapes: NonNullable<LayerPicture['shapes']>, scale: number): void {
  context.lineJoin = context.lineCap = 'round';
  for (const { path, fill, stroke, line, px } of shapes) {
    if (fill) {
      context.fillStyle = fill;
      context.fill(path, 'evenodd');
    }
    if (stroke) {
      context.strokeStyle = stroke;
      context.lineWidth = px ? px / scale : (line ?? 1);
      context.stroke(path);
    }
  }
}

function createConstructionLayers(state: PageState): ConstructionLayers {
  const map = document.querySelector<HTMLElement>('#map')!,
    listeners = new Set<() => void>(),
    made = new Map<ConstructionLayerId, { source: unknown; picture: LayerPicture }>();
  let current: ConstructionLayerId | undefined,
    picture: LayerPicture | undefined,
    source: unknown,
    alpha = 0.6,
    message: string | undefined,
    root: HTMLElement | undefined,
    shapes: HTMLCanvasElement | undefined,
    /** The view the shapes were drawn for. */
    drawn: { cx: number; cy: number; scale: number; w: number; h: number } | undefined,
    rest: ReturnType<typeof setTimeout> | undefined,
    turn = 0,
    ms = 0,
    veil: GroundVeil | undefined,
    /** The view its finer picture was drawn for. */
    fineFor: { cx: number; cy: number; scale: number } | undefined;
  let decoded: { payload: unknown; grid: ResourceGrid } | undefined;
  const tell = (): void => listeners.forEach(listener => listener()),
    world = (): World | undefined => (state.previewBase ? undefined : state.world);

  /** Both parts follow the view as finished pictures: only their transform changes. */
  function place(): void {
    if (!root || !picture) return;
    const view = state.client.viewer.getView(),
      tilted = state.client.viewer.projection().tilted,
      w = map.clientWidth,
      h = map.clientHeight;
    root.hidden = tilted;
    if (tilted) return tilt();
    dropVeil();
    const x = w / 2 - view.cx * view.scale,
      y = h / 2 - view.cy * view.scale;
    if (picture.image) picture.image.style.transform = `translate(${x}px,${y}px) scale(${(picture.width! / picture.image.width) * view.scale},${(picture.height! / picture.image.height) * view.scale})`;
    if (!picture.shapes || !shapes) return;
    if (drawn && drawn.w === w && drawn.h === h) {
      const k = view.scale / drawn.scale,
        left = -MARGIN * w,
        top = -MARGIN * h;
      shapes.style.transform = `translate(${(drawn.cx - view.cx) * view.scale + w / 2 + (left - w / 2) * k}px,${(drawn.cy - view.cy) * view.scale + h / 2 + (top - h / 2) * k}px) scale(${k})`;
      if (drawn.cx === view.cx && drawn.cy === view.cy && drawn.scale === view.scale) return;
      clearTimeout(rest);
      rest = setTimeout(drawShapes, REST_MS);
    } else drawShapes();
  }
  /** A tilted view: the ground itself carries the picture, drawn once over the whole map. */
  function tilt(): void {
    const at = world();
    if (!picture || !at) return;
    if (veil) {
      const { cx, cy, scale } = state.client.viewer.getView();
      if (!picture.shapes || (fineFor && fineFor.cx === cx && fineFor.cy === cy && fineFor.scale === scale)) return;
      clearTimeout(rest);
      rest = setTimeout(sharpen, TILTED_REST_MS);
      return;
    }
    const canvas = document.createElement('canvas'),
      size = at.mapSize,
      k = TILTED_SIDE / size;
    canvas.width = canvas.height = TILTED_SIDE;
    const context = canvas.getContext('2d')!;
    context.scale(k, k);
    if (picture.image) context.drawImage(picture.image, 0, 0, picture.width!, picture.height!);
    if (picture.shapes) paintShapes(context, picture.shapes, k);
    state.client.setGroundVeil((veil = { picture: canvas, width: size, height: size, opacity: alpha, redraw: () => veil && state.client.setGroundVeil(veil) }));
    if (picture.shapes) rest = setTimeout(sharpen, TILTED_REST_MS);
  }
  /** At rest: the shapes round the middle of a close view, as sharp as the screen shows them. */
  function sharpen(): void {
    if (!veil || !picture?.shapes || !state.client.viewer.projection().tilted) return;
    const { cx, cy, scale } = state.client.viewer.getView(),
      side = (Math.max(map.clientWidth, map.clientHeight) / scale) * TILTED_REACH;
    fineFor = { cx, cy, scale };
    if (side >= veil.width) delete veil.detail;
    else {
      const canvas = document.createElement('canvas'),
        k = TILTED_SIDE / side,
        x = cx - side / 2,
        y = cy - side / 2;
      canvas.width = canvas.height = TILTED_SIDE;
      const context = canvas.getContext('2d')!;
      context.setTransform(k, 0, 0, k, -x * k, -y * k);
      paintShapes(context, picture.shapes, Math.min(k, scale));
      veil.detail = { picture: canvas, x, y, side };
    }
    state.client.setGroundVeil(veil);
  }
  function drawShapes(): void {
    if (!shapes || !picture?.shapes || state.client.viewer.projection().tilted) return;
    const { cx, cy, scale } = state.client.viewer.getView(),
      w = map.clientWidth,
      h = map.clientHeight,
      ratio = Math.min(2, devicePixelRatio || 1),
      width = Math.round(w * (1 + 2 * MARGIN)),
      height = Math.round(h * (1 + 2 * MARGIN));
    shapes.width = width * ratio;
    shapes.height = height * ratio;
    shapes.style.width = `${width}px`;
    shapes.style.height = `${height}px`;
    const context = shapes.getContext('2d')!,
      k = scale * ratio;
    context.setTransform(k, 0, 0, k, (width / 2) * ratio - cx * k, (height / 2) * ratio - cy * k);
    paintShapes(context, picture.shapes, scale);
    drawn = { cx, cy, scale, w, h };
    place();
  }
  async function resources(at: World): Promise<ResourceGrid> {
    const payload = await state.client.resources(at);
    if (!payload) throw new Error(translate('The engine gave no soil data for this map.'));
    if (decoded?.payload !== payload) decoded = { payload, grid: decodeResources(payload) };
    return decoded.grid;
  }
  function attach(next: LayerPicture): void {
    root?.remove();
    clearTimeout(rest);
    dropVeil();
    picture = next;
    drawn = undefined;
    root = document.createElement('div');
    root.dataset.constructionLayer = current;
    root.dataset.illustrationExclude = '';
    root.setAttribute('aria-hidden', 'true');
    root.style.cssText = `position:absolute;inset:0;overflow:hidden;pointer-events:none;opacity:${alpha}`;
    const layer = 'position:absolute;left:0;top:0;transform-origin:0 0;max-width:none;will-change:transform';
    if (next.image) {
      next.image.style.cssText = layer;
      root.append(next.image);
    }
    shapes = undefined;
    if (next.shapes) {
      shapes = document.createElement('canvas');
      shapes.style.cssText = layer;
      root.append(shapes);
    }
    // Over the map picture, under the controls and the editing handles.
    state.canvas.after(root);
    place();
  }
  async function make(): Promise<void> {
    const id = current,
      at = world(),
      own = ++turn;
    if (!id || !at) return;
    const definition = CONSTRUCTION_LAYERS[id];
    source = definition.source(at);
    const missing = definition.missing?.(at),
      kept = made.get(id);
    if (missing) {
      detach();
      message = missing;
      return tell();
    }
    const started = performance.now();
    if (kept && kept.source === source) attach(kept.picture);
    else {
      message = 'Preparing the layer…';
      tell();
      try {
        const next = await definition.make({ world: at, state, resources: () => resources(at) });
        if (own !== turn) return;
        // Pictures of another map are of no more use.
        for (const [other, entry] of made) if (entry.source !== CONSTRUCTION_LAYERS[other].source(at)) made.delete(other);
        made.set(id, { source, picture: next });
        message = undefined;
        attach(next);
      } catch (error) {
        if (own !== turn) return;
        detach();
        message = translate('The layer could not be made: {error}').replace('{error}', error instanceof Error ? error.message : String(error));
      }
    }
    ms = performance.now() - started;
    tell();
  }
  function dropVeil(): void {
    if (veil) state.client.setGroundVeil((veil = undefined));
    fineFor = undefined;
  }
  function detach(): void {
    clearTimeout(rest);
    root?.remove();
    root = shapes = picture = drawn = undefined;
    dropVeil();
  }
  function follow(): void {
    const at = world();
    if (current && at && CONSTRUCTION_LAYERS[current].source(at) !== source) void make();
    else place();
  }
  return {
    async show(id) {
      if (id === current) return;
      if (!current && id) {
        map.addEventListener('v2-map-view', follow);
        window.addEventListener('resize', follow);
      }
      current = id;
      message = undefined;
      if (id) return make();
      turn++;
      map.removeEventListener('v2-map-view', follow);
      window.removeEventListener('resize', follow);
      detach();
      made.clear();
      decoded = undefined;
      tell();
    },
    shown: () => current,
    opacity(value) {
      if (value !== undefined) {
        alpha = Math.max(0, Math.min(1, value));
        if (root) root.style.opacity = String(alpha);
        if (veil) {
          veil.opacity = alpha;
          state.client.setGroundVeil(veil);
        }
      }
      return alpha;
    },
    legend: () => picture?.legend ?? [],
    note: () => message,
    lastMs: () => ms,
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
}

/** The choice of the layer, its opacity and its legend. Returns its clean-up; the layer chosen stays on the map. */
export function mountConstructionLayers(host: HTMLElement, state: PageState, _actions?: PageActions): () => void {
  const layers = constructionLayers(state),
    root = document.createElement('div'),
    choice = document.createElement('label'),
    caption = document.createElement('span'),
    select = document.createElement('select'),
    strength = document.createElement('label'),
    strengthCaption = document.createElement('span'),
    range = document.createElement('input'),
    note = document.createElement('p'),
    legend = document.createElement('ul');
  root.className = 'construction-layers';
  setText(caption, 'Construction layer');
  setText(strengthCaption, 'Opacity');
  for (const [id, label] of [['', 'None'], ...Object.entries(CONSTRUCTION_LAYERS).map(([key, layer]) => [key, layer.label])]) {
    const option = document.createElement('option');
    option.value = id;
    setText(option, label);
    select.append(option);
  }
  select.dataset.constructionChoice = '';
  range.type = 'range';
  range.min = '10';
  range.max = '100';
  range.step = '5';
  range.dataset.constructionOpacity = '';
  range.oninput = () => layers.opacity(Number(range.value) / 100);
  select.onchange = () => void layers.show((select.value || undefined) as ConstructionLayerId | undefined);
  choice.append(caption, ' ', select);
  strength.append(strengthCaption, ' ', range);
  note.className = 'hint';
  note.setAttribute('role', 'status');
  legend.style.cssText = 'list-style:none;margin:6px 0;padding:0;display:grid;gap:3px;font-size:12px';
  root.append(choice, strength, note, legend);
  function sync(): void {
    const id = layers.shown(),
      message = layers.note();
    select.value = id ?? '';
    range.value = String(Math.round(layers.opacity() * 100));
    strength.hidden = !id;
    note.hidden = !message;
    note.textContent = message ? translate(message) : '';
    legend.replaceChildren(
      ...(id ? layers.legend() : []).map(({ label, color }) => {
        const row = document.createElement('li'),
          swatch = document.createElement('span'),
          text = document.createElement('span');
        swatch.style.cssText = `display:inline-block;width:14px;height:14px;margin-right:6px;vertical-align:-2px;border:1px solid #0004;border-radius:3px;background:${color}`;
        text.textContent = translate(label);
        row.append(swatch, text);
        return row;
      }),
    );
    legend.hidden = !id || !legend.childElementCount;
  }
  const unsubscribe = layers.subscribe(sync);
  sync();
  host.append(root);
  return () => {
    unsubscribe();
    root.remove();
  };
}
