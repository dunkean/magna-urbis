import { level, part } from './document';
import { LEVEL_LIMIT, rectangle } from './geometry';
import type { Design } from './types';
import { t } from './catalogue';

export type Layout = 'court' | 'open' | 'cross' | 'keep';

/** Join walls edge to edge, preserving the identity of each wing. All floors
 * are fresh so MU can choose different rooms on the ground and upstairs. */
export function quickWings(d: Design, layout: Layout, width: number, depth: number, floors: number) {
  if (d.levels.length !== 1 || d.levels[0].parts.length) throw Error(t('Choisissez une feuille vierge.', 'Choose a blank sheet.'));
  if (![width, depth].every(n => Number.isFinite(n) && n >= 18 && n <= 120) || !Number.isInteger(floors) || floors < 1 || floors > LEVEL_LIMIT) throw Error(t('Choisissez de 18 à 120 m et de 1 à 32 niveaux.', 'Choose 18–120 m and 1–32 levels.'));
  const x = width / 2,
    y = depth / 2;
  const w = Math.min(12, Math.floor(Math.min(width, depth) * 0.3));
  const box = (x1: number, y1: number, x2: number, y2: number) => part(rectangle({ x: x1, y: y1 }, { x: x2, y: y2 }));
  function build(i: number) {
    const header = box(-x, -y, x, -y + w);
    if (layout === 'keep') {
      const corners = [-x, x - w].flatMap(a => [-y, y - w].map(b => box(a, b, a + w, b + w)));
      if (i === floors - 1 && floors > 1) return corners;
      return [...corners, box(-x + w, -y, x - w, -y + w), box(-x + w, y - w, x - w, y), box(-x, -y + w, -x + w, y - w), box(x - w, -y + w, x, y - w)];
    }
    const base = layout === 'court' ? y - w : y;
    const sides = [box(-x, layout === 'cross' ? -y : -y + w, -x + w, base), box(x - w, layout === 'cross' ? -y : -y + w, x, base)];
    if (layout === 'cross') return [...sides, box(-x + w, -w / 2, x - w, w / 2)];
    return [header, ...sides, ...(layout === 'court' ? [box(-x, y - w, x, y)] : [])];
  }
  d.levels = Array.from({ length: floors }, (_, i) => level(build(i), i ? 3.2 : 3.8));
  d.lot = { width, depth, wealth: d.lot?.wealth ?? 0.55 };
  delete d.entrance;
  delete d.variant;
  delete d.generationNote;
}
