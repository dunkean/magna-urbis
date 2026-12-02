/** The compact embed supplies a flat retained layer to the same compositor as the studio. */
import { createLiveCompositor } from '../render/live/compositor';
import { createLiveRasterizer, vectorSubmission } from '../render/gpu/liveRasterizer';
import { RecordingCanvas } from '../render/gpu/recorder';
import type { DisplayList, LivePart } from '../render/gpu/contract';
import type { CompositionRecipe, TownPlan } from '../render/composition';
import type { MinimalFeature, MinimalPoint } from '../render/flatMapGeometry';
import { PALETTES } from '../render/styles';
import type { View } from '../render/view';
import { MinimalFallback } from './display/minimalFallback';

export function compactEmbedMap(size: number, features: Iterable<MinimalFeature>, recipe: CompositionRecipe, plan: TownPlan, invalidate: () => void) {
  const element = document.createElement('div');
  element.style.cssText = 'position:absolute;inset:0;pointer-events:none;overflow:hidden';
  const live = createLiveCompositor({ invalidate, quality: () => 'light', relief: () => undefined, mapSize: () => size, restPending: () => false, visiblePending: () => false });
  if (!live) {
    const fallback = new MinimalFallback(element);
    fallback.setMap(size, features);
    return { element, drawLive: (view: View, w: number, h: number, dpr: number) => fallback.draw(view, w, h, dpr), dispose: () => fallback.leave() };
  }
  const palette = PALETTES.minimal;
  const ink: { layers: string[]; fill?: string; stroke?: string; width?: number }[] = [
    { layers: ['water', 'river'], fill: palette.seaFill },
    { layers: plan.blocks ? ['block'] : [], fill: palette.urban.yard },
    { layers: plan.parcels ? ['parcel'] : [], stroke: palette.inkSoft, width: 0.6 },
    { layers: recipe.networks.roads.visible ? ['major', 'minor', 'path', 'streetMinor'] : [], stroke: palette.roadFill, width: 2 },
    { layers: recipe.networks.roads.visible ? ['streetMajor'] : [], stroke: palette.roadFill, width: 4 },
    { layers: recipe.buildings.visible ? ['building'] : [], fill: palette.urban.mass, stroke: palette.urban.massEdge, width: 0.8 },
    { layers: recipe.buildings.visible ? ['landmark'] : [], fill: palette.urban.landmark, stroke: palette.urban.landmarkEdge, width: 0.9 },
    { layers: recipe.buildings.visible ? ['wall'] : [], stroke: palette.urban.wall, width: 2.5 },
    { layers: plan.districts ? ['quarter'] : [], stroke: palette.inkSoft, width: 0.8 },
    { layers: recipe.networks.roads.visible ? ['bridge'] : [], fill: palette.roadFill, stroke: palette.roadEdge, width: 0.5 },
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
  live.setPaper(palette.paper);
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
  return { element, drawLive: (view: View, w: number, h: number, dpr: number) => live.draw(view, w, h, Math.min(dpr, 1.5), false), dispose: () => live.dispose() };
}
