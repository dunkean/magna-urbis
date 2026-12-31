/** The picture of a battle: the map's own, with a ground and goods at the scale of the figures that stand on it. */
import type { World } from '../../../gen/types';
import type { V2Settings } from '../../contracts';
import type { ExportRect } from '../../../ui/exportCropGeometry';
import type { OpenHouse } from '../../interiors/battle';
import { canvasPng } from '../../../ui/canvasExport';
import type { BattlemapScene } from '../scene';
import { finish } from '../slices';
import { grid, paintDetails, type PaintJob } from './draw';
import { battleScene } from './scene';

export interface BattleLook {
  ground: boolean;
  props: boolean;
  /** Side of the squares drawn on the picture (m). */
  squares?: number;
  /** Houses shown without their roof: nothing covers their floor. */
  opened?: readonly OpenHouse[];
  /** Scene already read for the same frame when painting from the battlemap collection. */
  captured?: BattlemapScene;
}
/** Above this many metres a pixel, a blade of grass is noise. */
export const BATTLE_PIXEL = 0.06;

/** Only the cropped scene crosses threads. A blocked worker or unsupported canvas uses the sliced painter. */
async function background(job: PaintJob): Promise<Blob | undefined> {
  if (typeof Worker === 'undefined' || typeof OffscreenCanvas === 'undefined') return;
  let worker: Worker | undefined, timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const active = (worker = new Worker(new URL('./paint.worker.ts', import.meta.url), { type: 'module', name: 'magna-battle-paint' }));
    return await new Promise<Blob | undefined>(resolve => {
      timer = setTimeout(() => resolve(undefined), 120000);
      active.onmessage = event => resolve(event.data instanceof Blob && event.data.size ? event.data : undefined);
      active.onerror = event => {
        event.preventDefault();
        resolve(undefined);
      };
      active.onmessageerror = () => resolve(undefined);
      active.postMessage(job);
    });
  } catch {
    return;
  } finally {
    clearTimeout(timer);
    worker?.terminate();
  }
}
export async function battlePicture(blob: Blob, world: World, settings: V2Settings, rect: ExportRect, look: BattleLook): Promise<Blob> {
  if (!look.ground && !look.props && !look.squares) return blob;
  const source = await createImageBitmap(blob);
  const scale = source.width / rect.width;
  let scene: PaintJob['scene'] | undefined;
  try {
    if ((look.ground || look.props) && 1 / scale <= BATTLE_PIXEL) {
      scene = await battleScene(world, settings, rect, look.opened, look.captured);
      const result = await background({ blob, scene, ground: look.ground, props: look.props, squares: look.squares });
      if (result) return result;
    }
    const canvas = document.createElement('canvas');
    Object.assign(canvas, { width: source.width, height: source.height });
    try {
      const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
      ctx.drawImage(source, 0, 0);
      if (scene) await finish(paintDetails(ctx, scene, look, scale));
      grid(ctx, scale, look);
      return await canvasPng(canvas);
    } finally {
      canvas.width = canvas.height = 0;
    }
  } finally {
    source.close();
  }
}
