/** The compact embed supplies a flat retained layer to the same compositor as the studio. */
import { createLiveCompositor } from '../render/live/compositor';
import { createLiveRasterizer, vectorSubmission } from '../render/gpu/liveRasterizer';
import { RecordingCanvas } from '../render/gpu/recorder';
import type { DisplayList, LivePart } from '../render/gpu/contract';
import type { CompositionRecipe, TownPlan } from '../render/composition';
import type { MinimalFeature, MinimalPoint } from '../render/flatMapGeometry';
import { city, ground as paintedGround } from '../render/style/styles/painted-map';
import { mixHex } from '../render/cartography/geometry';
import type { View } from '../render/view';
import { MinimalFallback } from './display/minimalFallback';
import type { CityPlanGround } from './cityPreviewMap';
import type { PlanRelief } from './cityEmbedRelief';

// The colored plan borrows the Painted map's town pigments over a land paper of the town's climate: one flat colour per
// zone, as the satellite ground reads from afar, nudged by the source's own rain and temperature.
const painted = paintedGround.definition.palette;
const ZONE_PAPER: Record<string, string> = { temperate: '#b3c091', mediterranean: '#c8c193', continental: '#aebb8e', nordic: '#a7b38f', alpine: '#b4b9a0', arctic: '#e2e5e0', steppe: '#cdc394', desert: '#e2cc9c', savanna: '#cdbb82', tropical: '#8daa74', wetland: '#a1b391' };
const clamp01 = (value: number) => Math.min(1, Math.max(0, value));
const luminance = (hex: string) => {
  const n = parseInt(hex.slice(1, 7), 16);
  return (0.299 * (n >> 16) + 0.587 * ((n >> 8) & 255) + 0.114 * (n & 255)) / 255;
};

export function planPaper({ zone, temperature, precipitation, underdark, snow = 0 }: CityPlanGround): string {
  if (underdark) return '#77716b';
  const base = ZONE_PAPER[zone] ?? ZONE_PAPER.temperate;
  const dry = mixHex(base, '#dcc89a', 0.4 * clamp01((450 - precipitation) / 400));
  return mixHex(dry, '#eeefe9', Math.max(snow, 0.45 * clamp01((1 - temperature) / 10)));
}

/** Town inks stay readable on every paper: blocks and casings move away from its lightness. */
export function planInk(ground: CityPlanGround) {
  const paper = planPaper(ground),
    pale = luminance(paper) > 0.78,
    blue = pale ? '#6d9fa6' : '#7fb0ad',
    ice = '#d7e5e6',
    water = mixHex(blue, ice, ground.freshIce ?? 0),
    snow = 0.9 * (ground.snow ?? 0);
  return {
    paper,
    sea: mixHex(blue, ice, ground.seaIce ?? 0),
    water,
    river: water,
    block: pale ? mixHex(paper, '#8c8273', 0.16) : mixHex(paper, '#f1e6c8', 0.62),
    parcel: mixHex(painted.inkSoft, '#f1e6c8', 0.35),
    road: city.street.fill,
    roadEdge: pale ? city.street.casing : mixHex(city.street.casing, '#f1e6c8', 0.25),
    roof: mixHex(painted.farmRoof, '#ebeae6', snow),
    roofEdge: paintedGround.buildingInk.buildingEdge,
    landmark: mixHex(city.stoneWall.fill, '#ebeae6', snow),
    landmarkEdge: city.stoneWall.dark,
    wall: city.stoneWall.edge,
    bridge: painted.bridgeDeck,
    bridgeEdge: painted.bridgeInk,
  };
}
export function compactEmbedMap(size: number, features: Iterable<MinimalFeature>, recipe: CompositionRecipe, plan: TownPlan, ground: CityPlanGround, invalidate: () => void) {
  const PLAN_INK = planInk(ground);
  const element = document.createElement('div');
  element.style.cssText = 'position:absolute;inset:0;pointer-events:none;overflow:hidden';
  const live = createLiveCompositor({ invalidate, quality: () => 'light', relief: () => undefined, mapSize: () => size, restPending: () => false, visiblePending: () => false });
  if (!live) {
    const fallback = new MinimalFallback(element);
    fallback.setWeather(ground, { paper: PLAN_INK.paper, sea: PLAN_INK.sea, water: PLAN_INK.water, roof: PLAN_INK.roof });
    fallback.setMap(
      size,
      (function* () {
        for (const feature of features) yield { ...feature, layer: feature.layer.split('#')[0] };
      })(),
    );
    return { element, drawLive: (view: View, w: number, h: number, dpr: number) => fallback.draw(view, w, h, dpr), presented: () => true, dispose: () => fallback.leave() };
  }
  const roads = recipe.networks.roads.visible,
    buildings = recipe.buildings.visible;
  const all = [...features],
    colors = [...new Set(all.flatMap(feature => (feature.layer.startsWith('building#') || feature.layer.startsWith('landmark#') ? [feature.layer] : [])))];
  features = all;
  const roofBatches = colors.map(layer => {
    const [kind, hex] = layer.split('#');
    return kind === 'landmark' ? { layers: [layer], fill: '#' + hex, stroke: PLAN_INK.landmarkEdge, width: 1.2 } : { layers: [layer], fill: '#' + hex, stroke: PLAN_INK.roofEdge, width: 0.8 };
  });
  const ink: { layers: string[]; fill?: string; stroke?: string; width?: number }[] = [
    { layers: ['river'], fill: PLAN_INK.river },
    { layers: ['water'], fill: PLAN_INK.water },
    { layers: ['sea'], fill: PLAN_INK.sea },
    { layers: plan.blocks ? ['block'] : [], fill: PLAN_INK.block },
    { layers: plan.parcels ? ['parcel'] : [], stroke: PLAN_INK.parcel, width: 0.6 },
    { layers: roads ? ['major', 'minor', 'path', 'streetMinor'] : [], stroke: PLAN_INK.roadEdge, width: 3.2 },
    { layers: roads ? ['streetMajor'] : [], stroke: PLAN_INK.roadEdge, width: 5.4 },
    { layers: roads ? ['major', 'minor', 'path', 'streetMinor'] : [], stroke: PLAN_INK.road, width: 2 },
    { layers: roads ? ['streetMajor'] : [], stroke: PLAN_INK.road, width: 4 },
    { layers: buildings ? ['building'] : [], fill: PLAN_INK.roof, stroke: PLAN_INK.roofEdge, width: 0.8 },
    { layers: buildings ? ['landmark'] : [], fill: PLAN_INK.landmark, stroke: PLAN_INK.landmarkEdge, width: 1 },
    // Roofs in their culture's colours (`building#rrggbb`), one batch per colour; landmarks keep their darker outline.
    ...(buildings ? roofBatches : []),
    { layers: buildings ? ['wall'] : [], stroke: PLAN_INK.wall, width: 3 },
    { layers: plan.districts ? ['quarter'] : [], stroke: PLAN_INK.parcel, width: 0.8 },
    { layers: roads ? ['bridge'] : [], fill: PLAN_INK.bridge, stroke: PLAN_INK.bridgeEdge, width: 0.6 },
  ];
  const byLayer = new Map<string, MinimalFeature[]>();
  for (const key of ink.flatMap(style => style.layers)) byLayer.set(key, []);
  for (const feature of features) byLayer.get(feature.layer)?.push(feature);
  function paint(ctx: CanvasRenderingContext2D): void {
    ctx.lineJoin = ctx.lineCap = 'round';
    const ring = (points: readonly MinimalPoint[], closed: boolean): void => {
      if (!points.length) return;
      ctx.moveTo(points[0].x, points[0].y);
      for (let i = 1; i < points.length; i++) ctx.lineTo(points[i].x, points[i].y);
      if (closed) ctx.closePath();
    };
    for (const style of ink) {
      for (const key of style.layers) {
        const batch = byLayer.get(key);
        if (!batch?.length) continue;
        ctx.beginPath();
        for (const { points, holes, closed } of batch) {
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

  const canvas = new RecordingCanvas(size, size);
  paint(canvas.getContext('2d')!);
  const list: DisplayList = canvas.finish();
  const raster = createLiveRasterizer(live.gl);
  if (!raster) {
    live.dispose();
    throw new Error('Unable to prepare the city preview layer.');
  }
  let ready = false,
    beforeWork = 0;
  const post: [number, number, number, number, number, number] = [1, 0, 0, 1, 0, 0],
    scissor = [0, 0, 0, 0] as [number, number, number, number];
  const parts: LivePart[] = [{ list, post, scissor }];
  live.setPaper(PLAN_INK.paper);
  live.setLayer('overlay', {
    name: 'overlay',
    isolated: true,
    ready: () => ready,
    submittedWork: () => vectorSubmission(live.gl) !== beforeWork,
    work() {
      beforeWork = vectorSubmission(live.gl);
      if (ready) return false;
      if (!raster.warm()) return true;
      raster.prepare(list);
      ready = true;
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
      ready = false;
    },
    dispose: () => raster.dispose(),
  });
  element.append(live.canvas);
  const shade = ground.relief && reliefImage(ground.relief, size);
  if (shade) element.append(shade.canvas);
  return {
    element,
    drawLive: (view: View, w: number, h: number, dpr: number) => {
      live.draw(view, w, h, Math.min(dpr, 1.5), false);
      shade?.place(view, w, h);
    },
    presented: () => ready && !live.layerPending('overlay'),
    dispose: () => live.dispose(),
  };
}

/** The hillshade as one smoothed image over the whole map, multiplied over the plan: lit slopes keep the plan's colours,
 * the slopes facing away from the light darken. */
function reliefImage({ n, shade }: PlanRelief, size: number) {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = n;
  canvas.style.cssText = 'position:absolute;left:0;top:0;transform-origin:0 0;mix-blend-mode:multiply;pointer-events:none';
  const image = new ImageData(n, n);
  for (let i = 0; i < shade.length; i++) {
    image.data[i * 4] = image.data[i * 4 + 1] = image.data[i * 4 + 2] = shade[i];
    image.data[i * 4 + 3] = 255;
  }
  canvas.getContext('2d')!.putImageData(image, 0, 0);
  return {
    canvas,
    place(view: View, w: number, h: number) {
      const scale = (size * view.scale) / n;
      canvas.style.transform = `translate(${w / 2 - view.cx * view.scale}px,${h / 2 - view.cy * view.scale}px) scale(${scale})`;
    },
  };
}
