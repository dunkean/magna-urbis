import { renderSvg } from '../render/svg';
import type { World } from '../gen/types';
import type { RenderOptions } from '../render/svg';
import type { BrushSources } from '../render/brushes';
import { svgOptionsForDisplay, type V2ExportDisplay } from './appearance';
import { loadRenderGeometry } from '../../../rust/bridge/renderGeometry';
import { pngDataUrl } from '../render/raster';
import type { ExportRect } from '../ui/exportCropGeometry';

export interface SvgGroundImage {
  png: Blob;
  rect: ExportRect;
}

const ctx = self as unknown as Worker;
ctx.onmessage = async ({ data }: MessageEvent<{ id: number; world: World; options: RenderOptions; display: V2ExportDisplay; brushes?: BrushSources; ground?: SvgGroundImage }>) => {
  try {
    await loadRenderGeometry();
    const options = svgOptionsForDisplay(data.options, data.display, data.brushes);
    if (data.ground) options.groundImage = { ...data.ground.rect, href: pngDataUrl(new Uint8Array(await data.ground.png.arrayBuffer())) };
    ctx.postMessage({ id: data.id, blob: new Blob([renderSvg(data.world, options)], { type: 'image/svg+xml' }) });
  } catch (error) {
    ctx.postMessage({ id: data.id, error: error instanceof Error ? error.message : String(error) });
  }
};
