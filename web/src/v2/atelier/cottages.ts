import { Rng } from '../../gen/core/rng';
import { level, part } from './document';
import { area, polygon } from './geometry';
import { habitat } from './habitat';
import { setProfile } from './roofTarget';
import type { Level, Point, Roof } from './types';

const homes = new Set(['dwelling', 'dwelling.house', 'dwelling.row', 'dwelling.townhouse', 'housing', 'cottage', 'hunting_lodge', 'rural.hunting-lodge', 'forest_camp_lodge', 'farm_steward']);
const huts = new Set(['hut', 'farm_worker_hut', 'summer_pasture_hut', 'shepherd_hut', 'logger_hut', 'charcoal_burner_hut', 'resin_collector_hut', 'limeburners_hut', 'fisher_hut']);
type Bay = { left: number; front: number; right: number; back: number };
const quarter = (n: number) => Math.round(n * 4) / 4;

/** Small plots use inhabited wings, not scaled-down institutional galleries.
 * Keep the first bay big enough to carry the stair and all upper floors.
 * Coordinates run from the street towards the garden. */
export function cottage(role: string, culture: string, width: number, depth: number, wealth: number, seed: number): { levels: Level[]; entrance: Point } | undefined {
  const hut = huts.has(role) || (/_(shelter|hut)$/.test(role) && !/stable|goat|yak|llama|reindeer|veterinary/.test(role));
  if (!(hut || homes.has(role)) || !(width >= 8 && width <= 18 && depth >= 10 && depth <= 24)) return;
  const h = habitat(culture, wealth);
  const elven = culture === 'elven';
  const row = !hut && (h.row || role === 'dwelling.row' || role === 'dwelling.townhouse');
  const rng = new Rng('cottage/' + role + '/' + culture + '/' + seed);
  const w = Math.min(width, hut ? 8 : row ? 11 : 14, Math.max(Math.min(10.5, width - 0.5), quarter(width * (0.78 + 0.14 * h.wealth + rng.range(0, 0.08)))));
  const d = Math.min(depth - 0.5, hut ? 11 : 18, Math.max(9, quarter(depth * ((row ? 0.77 : 0.65) + h.wealth * 0.18 + rng.range(0, 0.1)))));
  // Multiplicative hashing spreads nearby plot numbers through the repertoire;
  // the local starting position is independent of proportions and roof rolls.
  const ticket = (Math.imul(seed ^ (seed >>> 8), 0x9e3779b1) >>> 0) / 4294967296;
  const phase = new Rng('cottages/' + culture + '/' + role).float();
  const choices =
    w < 10.5 || d < 12
      ? ['hall', 'return', 'gable', 'long', 'stagger', 'head']
      : h.court
        ? ['court', 'side', 'return', 'garden', 'stagger', 'recess', 'head', 'court', 'pair', 'side', 'cross', 'gable']
        : row
          ? ['pair', 'long', 'head', 'side', 'gable', 'stagger', 'garden', 'return', 'pair', 'cross', 'recess', 'lean']
          : ['return', 'garden', 'gable', 'cross', 'long', 'recess', 'side', 'pair', 'stagger', 'head', 'court', 'lean'];
  const form = choices[Math.floor(((ticket + phase) % 1) * choices.length)];
  const bays: Bay[] = [];
  const bay = (left: number, front: number, right: number, back: number) => bays.push({ left, front, right, back });
  const stem = Math.min(w - 2, Math.max(5, quarter(w * rng.range(0.45, 0.6))));
  const arm = Math.min(4.5, quarter((w - 3) / 2));
  const split = Math.max(5.5, Math.min(d - 4, quarter(d * rng.range(0.5, 0.64))));
  switch (form) {
    case 'hall':
    case 'long': {
      const breadth = form === 'long' ? Math.min(w, row ? 6.5 : 7.5) : w;
      bay((w - breadth) / 2, 0, (w + breadth) / 2, form === 'long' ? d : Math.min(d, 8));
      break;
    }
    case 'pair':
    case 'lean': {
      // Parallel ridges, or a low side range set back from the street.
      const seam = form === 'pair' ? quarter(w * 0.55) : w - arm;
      bay(0, 0, seam, d);
      bay(seam, form === 'pair' ? 0 : 3, w, d - (form === 'pair' ? 3 : 1));
      break;
    }
    case 'court':
    case 'recess': {
      // The recess opens onto the street; its door sits on the back wall
      // between the two projections, never on a hidden party wall.
      if (form === 'court') {
        bay(0, 0, w, split);
        bay(0, split, arm, d);
        bay(w - arm, split, w, Math.min(d, Math.max(split + 4.5, d - 1.5)));
      } else {
        bay(0, d - split, w, d);
        bay(0, 0, arm, d - split);
        bay(w - arm, 0, w, d - split);
      }
      break;
    }
    case 'side':
    case 'cross': {
      // A broad central hearth room with front and rear wings. Align
      // them on one side for a yard or on the axis for a cross-plan.
      const end = Math.max(3.5, quarter((d - 6) / 2));
      const x = form === 'side' ? 0 : (w - stem) / 2;
      bay(0, end, w, d - end);
      bay(x, 0, x + stem, end);
      bay(x, d - end, x + stem, d);
      break;
    }
    case 'stagger': {
      const shift = Math.min(3, quarter((w - 4.5) / 2));
      bay(0, 0, w - shift, split);
      bay(shift, split, w, d);
      break;
    }
    default: {
      // The cross-wing may face the lane or the garden. A centred stem
      // makes a T, an offset one leaves the full side of the lot open.
      const x = form === 'gable' || form === 'head' ? (w - stem) / 2 : 0;
      if (form === 'head' || form === 'garden') {
        bay(0, d - split, w, d);
        bay(x, 0, x + stem, d - split);
      } else {
        bay(0, 0, w, split);
        bay(x, split, x + stem, d);
      }
    }
  }

  const mirror = rng.chance(0.5) ? 1 : -1;
  const street = depth / 2 - (row ? 0 : quarter(rng.range(0, Math.min(1.5, depth - d))));
  const at = (x: number, y: number) => ({ x: mirror * (x - w / 2), y: street - y });
  const door = form === 'recess' ? bays[0] : bays.find(b => b.front === 0)!;
  const entrance = at((door.left + door.right) / 2, door.front);
  const roofs = rng.fork('roof');
  const style: Roof = h.dry ? 'flat' : elven ? 'dome' : row || h.communal ? 'gable' : h.court || roofs.chance(0.18 + h.wealth * 0.3) ? 'hip' : 'gable';
  const pitch = row ? roofs.int(40, 49) : h.court ? roofs.int(23, 30) : roofs.int(30, 44);
  const parts = bays.map((b, i) => {
    const { left, front, right, back } = b;
    // Keep party walls straight. Clip exposed corners in plan so the
    // renderer can root trees against real facets, including upstairs.
    const facet = elven || (!h.dry && !row && i > 0 && form === 'gable' && roofs.chance(0.6));
    const cut = quarter(Math.min((right - left) * 0.22, (back - front) * 0.22, elven ? 1.75 : 1));
    const ring: Point[] = [];
    function corner(x: number, y: number, dx: number, dy: number) {
      const shared = bays.some(other => other !== b && x >= other.left && x <= other.right && y >= other.front && y <= other.back);
      if (!facet || shared) ring.push(at(x, y));
      else {
        const a = at(x + dx * cut, y),
          c = at(x, y + dy * cut);
        ring.push(...(dx === dy ? [c, a] : [a, c]));
      }
    }
    corner(left, front, 1, 1);
    corner(right, front, -1, 1);
    corner(right, back, -1, -1);
    corner(left, back, 1, -1);
    const p = part(polygon(ring));
    const roof = h.dry ? 'flat' : elven && i > 0 ? 'cone' : i && form === 'lean' ? 'shed' : facet && !elven ? 'hip' : style;
    setProfile(p, roof);
    p.pitch = roof === 'flat' ? 0 : roof === 'shed' ? 18 : roof === 'cone' ? 49 : roof === 'dome' ? 34 : pitch;
    return p;
  });

  const height = rng.fork('height');
  const rise = (base: number) => Math.round((base + 0.5 * h.wealth + height.range(-0.15, 0.25)) * 10) / 10;
  const levels = [level(parts, rise(hut ? 2.55 : row ? 3.1 : 2.8))];
  const tall = !hut && !h.communal && area(parts[0]) >= 49 && height.chance((row ? 0.6 : 0.12) + h.wealth * 0.72);
  if (tall) {
    const full = !['lean', 'court', 'recess', 'cross', 'side'].includes(form) && height.chance(row ? 0.55 : 0.32);
    const repeat = (count: number) =>
      level(
        parts.slice(0, count).map(p => part(structuredClone(p), p)),
        rise(2.55),
      );
    levels.push(repeat(full ? parts.length : 1));
    if (row && area(parts[0]) >= 60 && height.chance(h.wealth * 0.55)) levels.push(repeat(1));
  } else if (parts.length > 1) {
    parts[0].extra = quarter(height.range(0.4, hut ? 0.9 : 1.5));
  }
  return { levels, entrance };
}
