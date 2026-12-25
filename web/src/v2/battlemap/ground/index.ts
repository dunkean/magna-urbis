/** The picture of a battle: the map's own, with a ground and goods at the scale of the figures that stand on it. */
import type { World } from '../../../gen/types';
import type { V2Settings } from '../../contracts';
import type { ExportRect } from '../../../ui/exportCropGeometry';
import type { OpenHouse } from '../../interiors/battle';
import { canvasPng } from '../../../ui/canvasExport';
import { paintGround } from './matter';
import { paintCourses, paintCrowns, paintDoorsteps, paintProps, placeProps } from './props';
import { battleScene } from './scene';

export interface BattleLook {
  ground: boolean;
  props: boolean;
  /** Side of the squares drawn on the picture (m). */
  squares?: number;
  /** Houses shown without their roof: nothing covers their floor. */
  opened?: readonly OpenHouse[];
}
/** Direction and length of the shadow of one metre of height, as the houses of the map throw theirs. */
const SHADOW: readonly [number, number] = [0.62, -0.42];
/** Above this many metres a pixel, a blade of grass is noise. */
export const BATTLE_PIXEL = 0.06;

export async function battlePicture(blob: Blob, world: World, settings: V2Settings, rect: ExportRect, look: BattleLook): Promise<Blob> {
  if (!look.ground && !look.props && !look.squares) return blob;
  const source = await createImageBitmap(blob),
    canvas = document.createElement('canvas');
  Object.assign(canvas, { width: source.width, height: source.height });
  try {
    const ctx = canvas.getContext('2d', { willReadFrequently: true })!,
      scale = canvas.width / rect.width;
    ctx.drawImage(source, 0, 0);
    source.close();
    if ((look.ground || look.props) && 1 / scale <= BATTLE_PIXEL) {
      const scene = await battleScene(world, settings, rect, look.opened);
      if (look.ground) paintGround(ctx, scene);
      ctx.setTransform(scale, 0, 0, scale, -rect.x * scale, -rect.y * scale);
      if (look.ground) paintCourses(ctx, scene.sheds);
      if (look.props) {
        paintDoorsteps(ctx, scene, SHADOW);
        paintProps(ctx, placeProps(scene), SHADOW);
      }
      // Over the goods, which stand under the leaves.
      if (look.ground) paintCrowns(ctx, scene, SHADOW);
      ctx.setTransform(1, 0, 0, 1, 0, 0);
    }
    if (look.squares) {
      const step = look.squares * scale;
      ctx.beginPath();
      for (let x = step; x < canvas.width - 1; x += step) (ctx.moveTo(Math.round(x), 0), ctx.lineTo(Math.round(x), canvas.height));
      for (let y = step; y < canvas.height - 1; y += step) (ctx.moveTo(0, Math.round(y)), ctx.lineTo(canvas.width, Math.round(y)));
      ctx.strokeStyle = 'rgb(20 16 10 / 0.34)';
      ctx.lineWidth = Math.max(1, step / 60);
      ctx.stroke();
    }
    return await canvasPng(canvas);
  } finally {
    canvas.width = canvas.height = 0;
  }
}
