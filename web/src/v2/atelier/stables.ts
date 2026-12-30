import { Rng } from '../../gen/core/rng';
import { level, part } from './document';
import { rectangle } from './geometry';
import { habitat } from './habitat';
import { regionalRoof } from './plotForms';
import type { Part } from './types';

// The aisle opens onto the street (+Y). Long ranges run alongside a
// yard, or a transverse hall has a lower return for fodder and tack.
export function stableYard(role: string, culture: string, width: number, depth: number, wealth: number, seed: number) {
  const rng = new Rng('stable/' + culture + '/' + role + '/' + seed);
  const local = habitat(culture, wealth);
  const w = width * rng.range(0.87, 0.98),
    d = depth * rng.range(0.83, 0.98);
  const x = w / 2,
    y = d / 2;
  const mirror = rng.chance(0.5);
  const parts: Part[] = [];
  function range(a: number, b: number, c: number, e: number, main = false) {
    const p = part(rectangle({ x: mirror ? -c : a, y: b }, { x: mirror ? -a : c, y: e }));
    p.roof = main ? 'auto' : 'shed';
    if (main) p.extra = rng.range(0.65, 1.4);
    else p.pitch = 20;
    parts.push(p);
    return p;
  }
  const styles = ['hall'];
  if (w >= 6) styles.push('lean-to');
  if (d >= 6) styles.push('return', 'head');
  if (d >= 7 && w >= 10) styles.push('yard', 'aisles');
  if (local.court && styles.includes('yard')) styles.push('yard');
  const kind = rng.pick(styles);
  const bay = Math.max(2.6, Math.min(7, w * rng.range(0.26, 0.33)));
  const end = -y + d * rng.range(0.42, 0.56);
  let hall: Part,
    entry = { x: 0, y };
  if (kind === 'lean-to' || kind === 'aisles') {
    const left = kind === 'aisles' ? -x + bay : -x;
    hall = range(left, -y, x - bay, y, true);
    range(x - bay, -y, x, kind === 'aisles' ? y : y - d * 0.23);
    if (kind === 'aisles') range(-x, -y, left, y);
    entry.x = (left + x - bay) / 2;
  } else if (kind === 'head') {
    hall = range(-x, end, x, y, true);
    range(-x * 0.66, -y, x * 0.66, end);
  } else if (kind === 'return' || kind === 'yard') {
    hall = range(-x, -y, x, end, true);
    range(-x, end, -x + bay, y);
    if (kind === 'yard') range(x - bay, end, x, y);
    entry = { x: kind === 'yard' ? 0 : bay / 2, y: end };
  } else {
    hall = range(-x, -y, x, y, true);
  }
  if (mirror) entry.x *= -1;
  const levels = [level(parts, 3.2)];
  if (w * d > 90 && rng.chance(0.2 + 0.55 * wealth)) {
    delete hall.extra;
    levels.push(level([part(hall, hall)], 2.5));
  }
  regionalRoof(levels, role, culture, seed, wealth);
  return { levels, entrance: entry };
}
