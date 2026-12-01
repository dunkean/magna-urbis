/** Canvas renderer for the V1 page and its export worker. */
import type { World } from '../gen/types';
import type { MapStyle, Palette } from './styles';
import { CartographyContext } from './cartography/context';
import { createExactTiles } from './cartography/exactTiles';
import { createCartography } from './retainedCartography';
import { renderTerrainPixels } from './raster';
import type { CanvasLike, CanvasRenderer, CanvasRendererDeps } from './cartography/contract';

export type { CanvasLike, CanvasRenderer, CanvasRendererDeps, FrameStats } from './cartography/contract';
export { clipRingRect } from './cartography/geometry';

/** The V1 hillshade is shared by renderers of the same terrain and palette. */
const terrainImages = new WeakMap<World['terrain'], WeakMap<Palette, { mapSize: number; image: CanvasImageSource }>>();

function hillshade(context: CartographyContext): CanvasImageSource | null {
  const { world, pal: palette } = context;
  const palettes = context.deps.createCanvas ? undefined : terrainImages.get(world.terrain);
  const shared = palettes?.get(palette);
  if (shared?.mapSize === world.mapSize) return shared.image;
  const { w, h, rgb } = renderTerrainPixels(world, palette);
  if (!rgb) return null;
  const rgba = new Uint8ClampedArray(w * h * 4);
  for (let i = 0, j = 0; i < w * h; i++, j += 4) {
    rgba[j] = rgb[i * 3];
    rgba[j + 1] = rgb[i * 3 + 1];
    rgba[j + 2] = rgb[i * 3 + 2];
    rgba[j + 3] = 255;
  }
  const image = context.toBitmap(rgba, w, h);
  if (image && !context.deps.createCanvas) {
    const cache = palettes ?? new WeakMap();
    cache.set(palette, { mapSize: world.mapSize, image });
    terrainImages.set(world.terrain, cache);
  }
  return image;
}

export function createCanvasRenderer(canvas: CanvasLike, world: World, style: MapStyle | Palette, deps: CanvasRendererDeps = {}): CanvasRenderer {
  const context = new CartographyContext(canvas, world, style, deps, hillshade);
  const tiles = createExactTiles(context);
  return Object.assign(createCartography(context, style, deps, tiles), { draw: tiles.draw, drawGround: tiles.drawGround, drawCachedMap: tiles.drawCachedMap, suspendStepwise: tiles.suspendStepwise });
}
