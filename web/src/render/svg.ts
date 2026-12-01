/** V1 SVG export can embed its own hillshade. */
import type { World } from '../gen/types';
import { renderTerrainRaster, pngDataUrl } from './raster';
import { renderSvgDocument, type RenderOptions } from './svgGeometry';

export type { RenderOptions } from './svgGeometry';

export function renderSvg(world: World, options: RenderOptions = {}): string {
  return renderSvgDocument(world, options, (rendered, palette) => ({ href: pngDataUrl(renderTerrainRaster(rendered, palette).png), x: 0, y: 0, width: rendered.mapSize, height: rendered.mapSize }));
}
