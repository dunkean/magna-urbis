/**
 * A battlemap as a scene for a virtual tabletop: the picture it holds, painted by a model or by the map, with the walls,
 * doors and lights of the place under it. Houses painted without their roof get the walls and doors of their rooms.
 */
import type { World } from '../../gen/types';
import type { ExportRect } from '../../ui/exportCropGeometry';
import { canvasPng } from '../../ui/canvasExport';
import { viewRect } from '../../render/view';
import { translate } from '../i18n';
import { tableScene, uvttFrame, type SceneLight } from '../uvtt';
import { getDistanceUnit } from '../units';
import { encodeVttMap } from '../vttFormats';
import { mapIdentity } from './capture';
import { T } from './messages';
import type { BattlemapScene, Frame } from './scene';
import { sameMap, type MapIdentity } from './store';

export type TableFormat = Parameters<typeof encodeVttMap>[0];
export interface TableRequest {
  name: string;
  format: TableFormat;
  /** The picture without a grid, over `bounds`. */
  picture: Blob;
  bounds: Frame;
  scene: BattlemapScene;
  /** The map the battlemap was made on. */
  map: MapIdentity | undefined;
  cellMetres: number;
  light: SceneLight;
}
/** Pixels of a square a figure stands on, the least the tables take, and the longest side of the picture. */
const SQUARE = 70,
  LEAST = 50,
  LONGEST = 8192;

export async function battlemapTable(world: World | undefined, { name, format, picture, bounds, scene, map, cellMetres, light }: TableRequest): Promise<{ blob: Blob; extension: string }> {
  // The walls are read on the map itself.
  if (!world || (map && !sameMap(mapIdentity(world), map))) throw new Error(translate(T.otherMap));
  const rect: ExportRect = { x: bounds.x0, y: bounds.y0, width: bounds.width, height: bounds.height },
    side = Math.max(rect.width, rect.height),
    longest = Math.min(LONGEST, (side / cellMetres) * SQUARE);
  if ((longest / side) * cellMetres < LEAST) throw new Error(translate(T.finer));
  const frame = uvttFrame(rect, longest, cellMetres, getDistanceUnit()),
    shown = viewRect(frame.view, frame.width, frame.height),
    scale = frame.width / (shown.maxX - shown.minX),
    canvas = document.createElement('canvas'),
    source = await createImageBitmap(picture);
  Object.assign(canvas, { width: frame.width, height: frame.height });
  try {
    const ctx = canvas.getContext('2d')!;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(source, (rect.x - shown.minX) * scale, (rect.y - shown.minY) * scale, rect.width * scale, rect.height * scale);
    const closed = tableScene(world, rect, true);
    let table = closed;
    if (scene.opened) {
      const { openHouses, openScene } = await import('../interiors/battle'),
        { storey, draws } = scene.opened,
        opened = (await openHouses(world, rect, draws)).filter(({ house }) => house.card.id in draws);
      table = openScene(closed, opened, storey);
    }
    return await encodeVttMap(format, table, frame, await canvasPng(canvas), name, { light, unit: getDistanceUnit() });
  } finally {
    source.close();
    canvas.width = canvas.height = 0;
  }
}
