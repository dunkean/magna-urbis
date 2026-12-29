import { bbox } from '../../gen/core/geom';
import { Rng } from '../../gen/core/rng';
import { familyOf } from '../interiors/families';
import { level, part } from './document';
import { rectangle } from './geometry';
import { setProfile } from './roofTarget';
import { habitat } from './habitat';
import type { Level, Design, AnnexUse, Part } from './types';

// Add ordinary street and yard types to the automatic MU pool. Explicit
// variants, religious buildings, fortifications and specialist vernacular
// dwellings keep their own native generators.
export function siteFamily(d: Design, width: number, depth: number, wealth: number, seed: number) {
  const family = familyOf(d.role);
  const caravan = family === 'lodging' && /caravanserai|funduq|dharamshala/.test(d.role);
  const inn = caravan || family === 'inn' || family === 'tavern';
  const farm = family === 'farm';
  const domestic = ['dwelling', 'dwelling.house', 'dwelling.row', 'dwelling.townhouse', 'housing'].includes(d.role);
  const trade = d.role === 'commerce.shop' || family === 'shop' || family === 'craft';
  const school = family === 'school' || family === 'hospital' || family === 'barracks';
  if (!(inn || farm || domestic || trade || school) || width < 7 || depth < 10 || (school && Math.min(width, depth) < 18)) return;
  const h = habitat(d.culture, wealth);
  const rng = new Rng('site/' + d.role + '/' + d.culture + '/' + seed);
  if (!caravan && !farm && rng.fork('native').chance(school ? 0.33 : inn ? 0.07 : 0.24)) return;
  const row = !caravan && (d.role === 'dwelling.row' || (h.row && !farm && !school && !inn));
  const wings = caravan || (!row && Math.min(width, depth) >= 16 && rng.chance(h.court || school ? 0.9 : 0.22 + wealth * 0.47));
  const privy = inn || school || farm || (depth >= 14 && rng.chance(0.35 + 0.4 * wealth));
  const service = farm || (depth >= 17 && (inn || trade || (!row && rng.chance(0.35))));
  const yard = Math.min(depth - 7, service ? 8 : privy ? 4 : 1);
  const maxW = school ? 44 : inn || farm ? 23 : row ? 8 : h.communal ? 10 : 16;
  const half = (n: number) => Math.round(n * 2) / 2;
  const w = Math.min(width, half(Math.max(6, Math.min(width, maxW) * (0.69 + 0.24 * wealth + rng.range(0, 0.07)))));
  const span = Math.min(depth - yard, half((school ? 28 : caravan ? 24 : inn ? 17 : row || h.communal ? 14 : 11) * (0.6 + 0.35 * wealth + rng.range(0, 0.16))));
  const south = depth / 2,
    west = -w / 2,
    east = w / 2;
  // Use one roof tradition per site and a separate random stream. The
  // renderer correctly interprets an explicit pitch of zero as a terrace.
  const roofs = rng.fork('roofs');
  const profile = h.dry ? 'flat' : h.court || (!row && !h.communal && roofs.chance(0.15+wealth*0.35)) ? 'hip' : 'gable';
  const create = (x: number, y: number, a: number, b: number, use?: AnnexUse) => {
    const p = part(rectangle({ x, y }, { x: x + a, y: y + b }));
    setProfile(p, use && !h.dry ? 'gable' : profile);
    if (use) p.annexUse = use;
    return p;
  };
  const court = wings && w >= 14 && span >= 11;
  const hall = court ? Math.min(9, half(span * 0.5)) : span;
  const main: Part[] = [create(west, south - hall, w, hall)];
  if (court) {
    const bay = Math.min(7, half(w * 0.31));
    const left = rng.chance(0.5);
    main.push(create(left ? west : east - bay, south - span, bay, span - hall));
    const returns = rng.fork('return');
    if (returns.chance(caravan ? (h.court ? 0.96 : 0.79) : h.court ? 0.88 : 0.5)) {
      // A shorter return frees the service entrance to the yard.
      const back = span - hall;
      const arm = back >= 9 && returns.chance(0.45) ? half(back * returns.range(0.55, 0.82)) : back;
      main.push(create(left ? east - bay : west, south - hall - arm, bay, arm));
    }
  }
  const levels = [level([...main], inn || school || trade ? 3.8 : 3.05)];
  const floors = h.communal && domestic ? 1 : 1 + Number(caravan || school || family === 'inn' || rng.chance((row ? 0.55 : 0.14) + 0.62 * wealth)) + Number((row || school) && wealth > 0.72 && rng.chance(0.65));
  for (let i = 1; i < floors; i++) {
    const n = Math.min(levels[i - 1].parts.length, rng.chance(0.4) ? rng.int(1, main.length) : main.length);
    levels.push(
      level(
        structuredClone(main.slice(0, n)).map(p => part(p, p)),
        3,
      ),
    );
  }
  const rear = -depth / 2;
  const mirror = rng.fork('yard').chance(0.5);
  if (privy && yard >= 4) levels[0].parts.push(create(mirror ? east - 2 : west, rear, 2, 2, 'privy'));
  if (service && yard >= 6) {
    const use = farm || (inn && w >= 10) ? 'stable' : trade || school ? 'store' : 'workshop';
    const a = Math.min(w - (privy ? 4 : 0), use === 'stable' ? 8 : 5);
    if (a >= 3) levels[0].parts.push(create(mirror ? west : east - a, rear, a, yard - 2, use));
  }
  return { levels, entrance: { x: 0, y: south } };
}

// Search a bounded grid. Conservative bounding boxes avoid both the
// upper overhangs and the occupied corners of irregular wings.
export function yardServices(levels: Level[], w: number, d: number, role: string, culture: string, wealth: number, seed: number) {
  const family = familyOf(role),
    castle = role === 'defence.castle.european';
  if (!(castle || ['school', 'hospital', 'barracks', 'inn', 'lodging'].includes(family))) return;
  if (levels[0].parts.some(p => p.annexUse) || Math.min(w, d) < 12) return;
  const rng = new Rng('service/' + culture + '/' + role + '/' + seed);
  const boxes = levels.flatMap(l => l.parts.map(p => bbox(p.outer)));
  const gap = 1.6;
  const place = (use: AnnexUse, a: number, b: number) => {
    const sign = rng.chance(0.5) ? 1 : -1;
    const points: { x: number; y: number; score: number }[] = [];
    for (let j = 0; j <= 12; j++)
      for (let i = 0; i <= 12; i++) {
        if (!castle && i !== 0 && i !== 12 && j !== 0) continue;
        const x = Math.round((w - a - 0.5) * (i / 12 - 0.5) * 4) / 4;
        const y = Math.round((d - b - 0.5) * (j / 12 - 0.5) * 4) / 4;
        if (Math.abs(x) < a / 2 + 2 && y > -d / 4) continue;
        if (castle && (Math.abs(x) + a / 2 > w * 0.39 || Math.abs(y) + b / 2 > d * 0.39)) continue;
        if (boxes.some(r => x + a / 2 + gap > r.minX && x - a / 2 - gap < r.maxX && y + b / 2 + gap > r.minY && y - b / 2 - gap < r.maxY)) continue;
        points.push({ x, y, score: sign * x + (use === 'stable' ? 0.6 : -0.5) * y + rng.range(0, 3) });
      }
    const p = points.sort((a, b) => b.score - a.score)[0];
    if (!p) return;
    const building = part(rectangle({ x: p.x - a / 2, y: p.y - b / 2 }, { x: p.x + a / 2, y: p.y + b / 2 }));
    building.annexUse = use;
    setProfile(building, habitat(culture, wealth).dry ? 'flat' : 'gable');
    levels[0].parts.push(building);
    boxes.push(bbox(building.outer));
  };
  if (castle) {
    place('stable', 5, 7);
    if (rng.chance(0.25 + wealth * 0.65)) place(rng.chance(0.5) ? 'workshop' : 'store', 4, 4);
  }
  place('privy', 2, 2);
}
