import { PLAN_CELLS, PLAN_COLUMNS } from '../vegetation/species';

/** Column 11 of the standing trees, a cell per species (PLAN_CELLS), then the second fir and the crowns without their leaves.
 * The town and the physical ground share the decode. Each renderer owns its GPU allocation. */
export const FOREST_PLANS = { columns: PLAN_COLUMNS, rows: Math.ceil(PLAN_CELLS.length / PLAN_COLUMNS), cell: 256, levels: 6 } as const;

let image: Promise<ImageBitmap> | undefined;
export const loadForestPlans = (): Promise<ImageBitmap> =>
  (image ??= import('./forest/town-plans.webp?url')
    .then(async ({ default: url }) => {
      const response = await fetch(url);
      if (!response.ok) throw new Error(`Forest plan atlas rejected with HTTP ${response.status}`);
      const bitmap = await createImageBitmap(await response.blob(), { premultiplyAlpha: 'premultiply', colorSpaceConversion: 'none' });
      const { columns, rows, cell } = FOREST_PLANS;
      if (bitmap.width !== columns * cell || bitmap.height !== rows * cell) {
        bitmap.close();
        throw new Error('Unexpected forest plan atlas dimensions');
      }
      return bitmap;
    })
    .catch(error => {
      image = undefined;
      throw error;
    }));
