/** The compact embed supplies a flat retained layer to the same compositor as the studio. */
import { createLiveCompositor } from '../render/live/compositor';
import { createLiveRasterizer, vectorSubmission } from '../render/gpu/liveRasterizer';
import { RecordingCanvas } from '../render/gpu/recorder';
import type { DisplayList, LivePart } from '../render/gpu/contract';
import type { MinimalFeature, MinimalPoint } from '../render/flatMapGeometry';
import { mixHex } from '../render/cartography/geometry';
import { groundBiomeTints } from '../render/ground/modules/climate';
import { Noise2D } from '../gen/core/noise';
import { Rng } from '../gen/core/rng';
import type { Rect4, View } from '../render/view';
import { unpackMinimalFeatures, type CityPlanGround, type CityPreviewMap } from './cityPreviewMap';

// An atlas plate: a pale paper tinted by the climate, blue water with inked banks, warm town ground, cream roads.
const ZONE_PAPER: Record<string, string> = { temperate: '#dbe2bd', mediterranean: '#e8e0b9', continental: '#d6ddb9', nordic: '#cfd9bc', alpine: '#d8dac8', arctic: '#e8ecea', steppe: '#e8dfb4', desert: '#f0dba0', savanna: '#e6d7a0', tropical: '#c1d5a0', wetland: '#ccdabb' };
const clamp01 = (value: number) => Math.min(1, Math.max(0, value));
const luminance = (hex: string) => {
  const n = parseInt(hex.slice(1, 7), 16);
  return (0.299 * (n >> 16) + 0.587 * ((n >> 8) & 255) + 0.114 * (n & 255)) / 255;
};

export function planPaper({ zone, temperature, precipitation, underdark, snow = 0 }: CityPlanGround): string {
  if (underdark) return '#77716b';
  const base = ZONE_PAPER[zone] ?? ZONE_PAPER.temperate;
  const dry = mixHex(base, zone === 'desert' ? '#e9c66c' : '#dcc89a', 0.4 * clamp01((450 - precipitation) / 400));
  return mixHex(dry, '#eeefe9', Math.max(snow, 0.45 * clamp01((1 - temperature) / 10)));
}

/** Dark ground (the underdark) takes pale inks; every other paper takes the plate's own. */
export function planInk(ground: CityPlanGround) {
  const paper = planPaper(ground),
    dark = luminance(paper) < 0.6,
    ice = '#d7e5e6',
    blue = dark ? '#5f8f9c' : '#a3cadb',
    water = mixHex(blue, ice, ground.freshIce ?? 0),
    snow = 0.9 * (ground.snow ?? 0),
    block = mixHex(dark ? mixHex(paper, '#d9c8a4', 0.4) : mixHex(paper, '#d2b183', 0.55), '#cbc3b6', 0.8 * snow);
  return {
    paper,
    sea: mixHex(blue, ice, ground.seaIce ?? 0),
    water,
    river: water,
    bank: mixHex('#3a7ba6', '#8fa9b5', 0.6 * snow),
    contour: mixHex(paper, '#8b5a3c', 0.3),
    block,
    parcel: mixHex(block, '#6b4f38', 0.35),
    road: '#fdf7e6',
    roadEdge: dark ? '#4a4038' : '#94705a',
    roof: mixHex('#b4604a', '#ebeae6', snow),
    roofEdge: '#5e3526',
    landmark: '#86628e',
    landmarkEdge: '#4a2a54',
    wall: '#3b322d',
    wallWork: '#e9e0cd',
    bridge: '#f4eedb',
    bridgeEdge: '#3b3b3b',
  };
}

/** Line widths (m) keep their order at first sight: they follow the size the town takes in a small frame, within bounds
 * that still suit it enlarged. */
export function planWidths({ minX, minY, maxX, maxY }: Rect4) {
  const px = Math.max(maxX - minX, maxY - minY) / 340;
  const width = (least: number, onScreen: number, most: number) => Math.min(most, Math.max(least, onScreen * px));
  return {
    wall: width(3, 2, 10),
    main: width(4, 1.7, 9),
    road: width(2.4, 1.2, 7),
    minor: width(2, 0.7, 3.4),
    casing: width(1.3, 0.9, 5),
    bank: width(1.6, 1.8, 10),
    landmark: width(1.1, 0.5, 3),
    /** Lot limits only blur a large town. */
    fine: px < 4,
  };
}
export interface CompactEmbedMap {
  element: HTMLElement;
  /** Replaces the drawing. The previous one stays on screen until this one is ready. */
  show(map: CityPreviewMap): void;
  drawLive(view: View, w: number, h: number, dpr: number): void;
  /** The map last given to `show` is on screen. */
  presented(): boolean;
  dispose(): void;
}
/** A lost graphics context that has not come back by then does not count any more. */
const LOST_MS = 3000;
/** One canvas for every step of a plan, and for every burg the frame shows: WebGL, or the simplified Canvas 2D plan when it is
 * refused, breaks or stays lost. */
export async function compactEmbedMap(invalidate: () => void): Promise<CompactEmbedMap> {
  const element = document.createElement('div'),
    frame = document.createElement('div');
  element.style.cssText = 'position:absolute;inset:0;pointer-events:none;overflow:hidden';
  frame.style.cssText = 'position:absolute;inset:0;z-index:1';
  element.append(frame);
  const setFrame = (paper: string) => (frame.style.boxShadow = `inset 0 0 0 1px #33404a,inset 0 0 0 4px ${mixHex(paper, '#fffdf4', 0.6)},inset 0 0 0 5px #33404a99`);
  let shown: CityPreviewMap | undefined,
    disposed = false;
  const simplify = async () => {
    const simple = await canvasSurface(element);
    surface.dispose();
    if (disposed) return;
    surface = simple;
    if (shown) surface.show(shown);
    invalidate();
  };
  let surface: PlanSurface = webglSurface(element, invalidate, () => void simplify()) ?? (await canvasSurface(element));
  return {
    element,
    show(map) {
      shown = map;
      setFrame(planInk(map.ground).paper);
      surface.show(map);
    },
    drawLive: (view, w, h, dpr) => surface.drawLive(view, w, h, dpr),
    presented: () => surface.presented(),
    dispose() {
      disposed = true;
      surface.dispose();
    },
  };
}
type PlanSurface = Omit<CompactEmbedMap, 'element'>;

async function canvasSurface(element: HTMLElement): Promise<PlanSurface> {
  const fallback = new (await import('./display/minimalFallback')).MinimalFallback(element);
  return {
    show(map) {
      const ink = planInk(map.ground);
      fallback.setWeather(map.ground, { paper: ink.paper, sea: ink.sea, water: ink.water, roof: ink.roof, contour: ink.contour, plan: { ...ink, width: planWidths(map.bounds) } });
      fallback.setMap(map.size, planFeatures(map));
      fallback.setGroundWash(biomeWash(map.ground, ink.paper, map.seed));
    },
    drawLive: (view, w, h, dpr) => fallback.draw(view, w, h, dpr),
    presented: () => true,
    dispose: () => fallback.leave(),
  };
}

/** `broken` is called once, when this surface can show nothing any more. */
function webglSurface(element: HTMLElement, invalidate: () => void, broken: () => void): PlanSurface | undefined {
  let size = 1;
  const live = createLiveCompositor({ invalidate, quality: () => 'light', relief: () => undefined, mapSize: () => size, restPending: () => false, visiblePending: () => false });
  const raster = live && createLiveRasterizer(live.gl);
  if (!live || !raster) {
    live?.dispose();
    return undefined;
  }
  let over = false;
  const give = () => {
    if (!over) broken();
    over = true;
  };
  live.canvas.addEventListener('webglcontextlost', () => setTimeout(() => live.active() || give(), LOST_MS));
  /** The drawing to prepare; `held` is the one on the graphics card. */
  let next: { list: DisplayList; size: number; paper: string } | undefined,
    held: typeof next,
    beforeWork = 0;
  const post: [number, number, number, number, number, number] = [1, 0, 0, 1, 0, 0],
    scissor = [0, 0, 0, 0] as [number, number, number, number];
  const parts: LivePart[] = [];
  live.setLayer('overlay', {
    name: 'overlay',
    isolated: true,
    ready: () => parts.length > 0,
    submittedWork: () => vectorSubmission(live.gl) !== beforeWork,
    invalidate() {},
    work() {
      beforeWork = vectorSubmission(live.gl);
      if (!raster.warm()) return true;
      if (!next) return false;
      raster.prepare(next.list);
      parts[0] = { list: next.list, post, scissor };
      size = next.size;
      live.setPaper(next.paper);
      held = next;
      next = undefined;
      invalidate();
      return false;
    },
    draw(frame) {
      const [sx, sy, tx, ty] = frame.worldToPixel;
      post[0] = sx;
      post[3] = sy;
      post[4] = tx;
      post[5] = ty;
      scissor[2] = frame.width;
      scissor[3] = frame.height;
      raster.replayLive(parts, frame.target, frame.width, frame.height);
    },
    contextLost() {
      raster.dropContext();
      // The same drawing is prepared again once the context is back.
      next ??= held;
      parts.length = 0;
    },
    /** The compositor drops a layer that failed, and would show bare paper from then on. */
    dispose() {
      raster.dispose();
      give();
    },
  });
  element.append(live.canvas);
  return {
    show(map) {
      next = { list: drawPlan(map), size: map.size, paper: planInk(map.ground).paper };
      live.invalidateLayer('overlay');
      invalidate();
    },
    drawLive(view, w, h, dpr) {
      live.draw(view, w, h, Math.min(dpr, 1.5), false);
      if (live.failure('overlay')) give();
    },
    presented: () => parts.length > 0 && !next && !live.layerPending('overlay'),
    dispose() {
      over = true;
      live.dispose();
    },
  };
}

const planFeatures = ({ ground, geometry }: CityPreviewMap): MinimalFeature[] => [...(ground.relief?.contours ?? []).map(({ pts, closed }) => ({ layer: 'contour', points: pts, closed })), ...unpackMinimalFeatures(geometry)];

/** The plate as a retained vector list. */
function drawPlan(map: CityPreviewMap): DisplayList {
  const { size, recipe, plan, ground, bounds, seed } = map;
  const PLAN_INK = planInk(ground),
    width = planWidths(bounds);
  const wash = biomeWash(ground, PLAN_INK.paper, seed);
  const shade = ground.relief?.shade && reliefShade(ground.relief.shade, ground);
  const features = planFeatures(map);
  const roads = recipe.networks.roads.visible,
    buildings = recipe.buildings.visible;
  const layers = [...new Set(features.map(feature => feature.layer))];
  // Roofs in their culture's colours (`building#rrggbb`), one batch per colour. Public buildings share one ink.
  const roofBatches = layers.filter(layer => layer.startsWith('building#')).map(layer => ({ layers: [layer], fill: layer.slice('building'.length), stroke: PLAN_INK.roofEdge, width: 0.7 }));
  const country = ['major', 'minor', 'path'];
  const ink: { layers: string[]; fill?: string; stroke?: string; width?: number }[] = [
    { layers: ['contour'], stroke: PLAN_INK.contour, width: (size / 1600) * 0.45 },
    // Reserve blocks have no fill; they still define part of the opening frame.
    { layers: plan.blocks ? ['block'] : [], fill: PLAN_INK.block },
    // Banks first, under every water fill: no line crosses a confluence or a river mouth.
    { layers: ['river', 'water', 'sea'], stroke: PLAN_INK.bank, width: width.bank },
    { layers: ['river'], fill: PLAN_INK.river },
    { layers: ['water'], fill: PLAN_INK.water },
    { layers: ['sea'], fill: PLAN_INK.sea },
    { layers: plan.parcels && width.fine ? ['parcel'] : [], stroke: PLAN_INK.parcel, width: 0.5 },
    { layers: roads ? ['streetMinor'] : [], stroke: PLAN_INK.roadEdge, width: width.minor + 0.6 * width.casing },
    { layers: roads ? country : [], stroke: PLAN_INK.roadEdge, width: width.road + width.casing },
    { layers: roads ? ['streetMajor'] : [], stroke: PLAN_INK.roadEdge, width: width.main + width.casing },
    { layers: roads ? ['streetMinor'] : [], stroke: PLAN_INK.road, width: width.minor },
    { layers: roads ? country : [], stroke: PLAN_INK.road, width: width.road },
    { layers: roads ? ['streetMajor'] : [], stroke: PLAN_INK.road, width: width.main },
    { layers: buildings ? ['building'] : [], fill: PLAN_INK.roof, stroke: PLAN_INK.roofEdge, width: 0.7 },
    ...(buildings ? roofBatches : []),
    { layers: buildings ? layers.filter(layer => layer.startsWith('landmark')) : [], fill: PLAN_INK.landmark, stroke: PLAN_INK.landmarkEdge, width: width.landmark },
    { layers: buildings ? ['wall'] : [], stroke: PLAN_INK.wall, width: width.wall },
    { layers: buildings ? ['wall-work'] : [], fill: PLAN_INK.wallWork, stroke: PLAN_INK.wall, width: 1.15 },
    { layers: plan.districts ? ['quarter'] : [], stroke: PLAN_INK.parcel, width: 0.8 },
    { layers: roads ? ['bridge'] : [], fill: PLAN_INK.bridge, stroke: PLAN_INK.bridgeEdge, width: 0.6 },
  ];
  const byLayer = new Map<string, MinimalFeature[]>();
  for (const key of ink.flatMap(style => style.layers)) byLayer.set(key, []);
  for (const feature of features) byLayer.get(feature.layer)?.push(feature);
  function paint(ctx: CanvasRenderingContext2D): void {
    ctx.lineJoin = ctx.lineCap = 'round';
    // The hillshade lies on the paper, under the contours, the town and the water.
    if (shade) ctx.drawImage(shade, 0, 0, size, size);
    const ring = (points: readonly MinimalPoint[], closed: boolean): void => {
      if (!points.length) return;
      ctx.moveTo(points[0].x, points[0].y);
      for (let i = 1; i < points.length; i++) ctx.lineTo(points[i].x, points[i].y);
      if (closed) ctx.closePath();
    };
    for (const style of ink) {
      // Share the ground colours across the town edge. Water and city ink cover the wash.
      if (style.stroke === PLAN_INK.bank) ctx.drawImage(wash, 0, 0, size, size);
      for (const key of style.layers) {
        const batch = byLayer.get(key);
        if (!batch?.length) continue;
        // Separate water polygons overlap at confluences. Even-odd applies only
        // within one polygon's rings; applying it across rivers cuts dry holes.
        const groups = style.fill && ['river', 'water', 'sea', 'wall-work'].includes(key) ? batch.map(feature => [feature]) : [batch];
        for (const group of groups) {
          ctx.beginPath();
          for (const { points, holes, closed } of group) {
            ring(points, !!closed);
            for (const hole of holes ?? []) ring(hole, true);
          }
          if (style.fill) {
            ctx.fillStyle = style.fill;
            ctx.fill('evenodd');
          }
          if (style.stroke) {
            ctx.strokeStyle = style.stroke;
            ctx.lineWidth = style.width!;
            ctx.stroke();
          }
        }
      }
    }
  }

  const canvas = new RecordingCanvas(size, size);
  paint(canvas.getContext('2d')!);
  return canvas.finish();
}

/** The relief as one small image in map coordinates: warm shadow on the far slopes, pale light on the near ones. */
function reliefShade({ side, data }: { side: number; data: Uint8Array }, ground: CityPlanGround): HTMLCanvasElement {
  const texture = document.createElement('canvas');
  texture.width = texture.height = side;
  const image = new ImageData(side, side);
  const dark = ground.underdark ? [20, 18, 16] : [62, 52, 38];
  const pale = ground.underdark ? [150, 144, 136] : [255, 252, 238];
  // Snow keeps its shadows but has little room left for light.
  const lift = 0.3 * (1 - 0.8 * (ground.snow ?? 0));
  for (let k = 0; k < side * side; k++) {
    const tone = (data[k] - 128) / 127;
    const colour = tone < 0 ? dark : pale;
    for (let i = 0; i < 3; i++) image.data[k * 4 + i] = colour[i];
    image.data[k * 4 + 3] = Math.round(255 * (tone < 0 ? 0.42 * -tone : lift * tone));
  }
  texture.getContext('2d')!.putImageData(image, 0, 0);
  return texture;
}

/** A single 16 KiB image in map coordinates, reused on pan and zoom. */
function biomeWash(ground: CityPlanGround, paper: string, seed: string): HTMLCanvasElement {
  const side = 64;
  const texture = document.createElement('canvas');
  texture.width = texture.height = side;
  const image = new ImageData(side, side);
  const noise = new Noise2D(new Rng('city-preview-wash:' + seed));
  const { grass, earth } = groundBiomeTints(ground.zone);
  const dry = clamp01((650 - ground.precipitation) / 550);
  const base = parseInt(paper.slice(1), 16);
  const channels = [base >> 16, (base >> 8) & 255, base & 255];
  const shade = ground.underdark ? [71, 66, 63] : channels.map((_, i) => 255 * (grass[i] + (earth[i] - grass[i]) * dry));
  const light = channels.map((channel, i) => {
    const highlight = ground.zone === 'desert' && !ground.underdark ? [255, 237, 163][i] : 255;
    return channel + (Math.max(channel, highlight) - channel) * 0.45;
  });
  const alpha = 30 * (1 - 0.65 * (ground.snow ?? 0));
  for (let y = 0; y < side; y++) {
    for (let x = 0; x < side; x++) {
      // Large patches read at first fit. The second band breaks up their edges without speckling the map.
      const tone = clamp01(0.58 + 1.15 * noise.fbm((8 * x) / side, (8 * y) / side, 2, 2.4, 0.26));
      const offset = (y * side + x) * 4;
      for (let i = 0; i < 3; i++) image.data[offset + i] = shade[i] + (light[i] - shade[i]) * tone;
      image.data[offset + 3] = alpha;
    }
  }
  texture.getContext('2d')!.putImageData(image, 0, 0);
  return texture;
}
