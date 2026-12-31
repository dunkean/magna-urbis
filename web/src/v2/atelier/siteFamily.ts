import { bbox } from '../../gen/core/geom';
import { Rng } from '../../gen/core/rng';
import { familyOf } from '../interiors/families';
import { level, part } from './document';
import { combine, rectangle } from './geometry';
import { pointInRing } from '../../gen/geo/poly';
import { setProfile } from './roofTarget';
import { habitat, indoorSanitation } from './habitat';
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
  const outpatient = ['civic.infirmary', 'civic.clinic', 'civic.healer', 'healer_house', 'monastic_infirmary'].includes(d.role);
  const hospice = d.role === 'civic.hospice' || d.role === 'road_hospice';
  const school = family === 'school' || (family === 'hospital' && !outpatient) || family === 'barracks';
  if (!(inn || farm || domestic || trade || school || outpatient) || width < 7 || depth < 10 || (school && Math.min(width, depth) < 18)) return;
  const h = habitat(d.culture, wealth);
  const rng = new Rng('site/' + d.role + '/' + d.culture + '/' + seed);
  // Vary the type independently of dimensions. A golden-ratio step spreads
  // consecutive rolls across the local repertoire, including on narrow lots.
  const phase = new Rng('type/' + d.culture + '/' + d.role).float();
  const step = phase + seed * ((Math.sqrt(5) - 1) / 2);
  const draw = step - Math.floor(step);
  const half = (n: number) => Math.round(n * 2) / 2;
  const row = d.role === 'dwelling.row' || (h.row && !farm);
  const large = inn || school || farm;
  const privy = (large || (depth >= 14 && rng.chance(0.35 + 0.4 * wealth))) && !h.indoorSanitation;
  const service = large || (depth >= 17 && (trade || rng.chance(0.4 * wealth)));
  const yard = Math.min(depth - 7, service ? (depth >= 23 ? 8 : 6) : privy ? 4 : 1);
  // A passage from the street continues to the service yard even on
  // minimum-sized lots. Deep Hanseatic sites trade frontage for height.
  const maxW = school ? 40 : caravan ? 30 : farm ? 26 : inn ? 23 : row ? 9 : h.communal ? 10 : 16;
  const maxD = school ? 33 : caravan ? 28 : farm ? 21 : inn ? 20 : row || h.communal ? 17 : 14;
  const lane = yard >= 4 ? Math.min(width - 7, large ? 2.5 : 1.6) : 0;
  const capacity = Math.min(width - lane, maxW);
  const w = Math.min(capacity, Math.max(7, half(capacity * (0.76 + 0.18 * wealth + rng.range(0, 0.12)) * (row && large ? 0.82 : 1))));
  const span = Math.min(depth - yard, half(maxD * (0.72 + 0.3 * wealth + rng.range(0, 0.14)) * (row ? 1.1 : 1)));
  const mirror = rng.chance(0.5);
  const west = -Math.min(width / 2, w / 2 + lane / 2);
  const south = depth / 2;
  // All ranges use the same local datum, from the street toward the rear.
  // Mirror the entire ensemble, including the entrance and detached sheds.
  const axis = (x: number) => (west + x) * (mirror ? -1 : 1);
  const roofs = rng.fork('roofs');
  const profile = h.dry ? 'flat' : h.court || (!row && !h.communal && roofs.chance(0.15 + wealth * 0.35)) ? 'hip' : 'gable';
  const slope = row ? roofs.int(40, 49) : roofs.int(28, 39);
  const create = (x: number, y: number, a: number, b: number, use?: AnnexUse) => {
    const p = part(rectangle({ x: axis(x), y: south - y }, { x: axis(x + a), y: south - y - b }));
    setProfile(p, use && !h.dry ? 'gable' : profile);
    if (!h.dry) p.pitch = use ? Math.min(slope, 32) : slope;
    if (use) p.annexUse = use;
    return p;
  };

  // Each rectangle shares a complete door-sized seam with an earlier one.
  // Thus every prefix is a connected, supported choice for the floor above.
  const main: Part[] = [];
  const range = (x: number, y: number, a: number, b: number) => main.push(create(x, y, a, b));
  let entry = w / 2;
  // The hospice shelters travellers around a protected court. Smaller
  // practices keep treatment on the entrance floor, with a rear dispensary.
  const forms = hospice
    ? ['court', 'patio', 'double', 'side', 'court']
    : outpatient
      ? ['elbow', 'hall', 'rear', 'tail']
      : h.court
        ? ['patio', 'court', 'side', 'elbow', 'patio', 'double', 'court']
        : row
          ? ['rear', 'elbow', 'side', 'tail', 'double', 'court', 'rear']
          : school
            ? ['double', 'court', 'comb', 'side', 'patio', 'tail', 'elbow']
            : caravan
              ? ['court', 'side', 'double', 'patio', 'elbow', 'court', 'tail']
              : farm
                ? ['elbow', 'hall', 'rear', 'tail', 'court', 'side', 'elbow']
                : ['tail', 'elbow', 'court', 'rear', 'side', 'hall', 'double'];
  let form = forms[Math.floor(draw * forms.length)];
  if (span < 11 || w < 7.5) form = 'hall';
  else if (w < 14 || span < 16) form = ['hall', 'rear', 'elbow', 'tail'][Math.floor(draw * 4)];
  if (form === 'hall') {
    // A longhouse or deep shop needs a single ridge, not a wide roof
    // spanning the full plot or a partition across the work floor.
    const breadth = Math.min(w, large ? 13 : 10);
    entry = breadth / 2;
    range(0, 0, breadth, span);
  } else {
    const hall = Math.min(span - 5, half(Math.max(7, Math.min(10, span * rng.range(0.34, 0.46)))));
    const run = span - hall;
    const bay = Math.max(5, Math.min(9, half(w * rng.range(0.36, 0.54))));
    const wing = Math.min((w - 4) / 2, Math.max(5, half(w * rng.range(0.25, 0.34))));
    if (form === 'rear') {
      // Narrow street house with a lateral workshop or hall across the back.
      const front = Math.max(6, bay);
      entry = front / 2;
      range(0, 0, front, span - hall);
      range(0, span - hall, w, hall);
    } else {
      range(0, 0, w, hall);
      if (form === 'elbow' || form === 'tail') {
        range(form === 'elbow' ? 0 : (w - bay) / 2, hall, bay, run);
      } else if (form === 'court' || form === 'comb') {
        range(0, hall, wing, run);
        const end = half(run * rng.range(0.6, 1));
        range(w - wing, hall, wing, Math.max(5, Math.min(run, end)));
        if (form === 'comb' && w - 2 * wing >= 13) range((w - 5) / 2, hall, 5, run - 2);
      } else {
        // Cross halls linked by a spine, an open side court or a closed
        // patio. Leave at least four metres of daylight between the halls.
        const back = Math.min(run - 4, half(Math.min(9, span * 0.3)));
        const link = run - back;
        range(form === 'double' ? (w - wing) / 2 : 0, hall, wing, link);
        range(0, hall + link, w, back);
        if (form === 'patio') range(w - wing, hall, wing, link);
      }
    }
  }

  const elevation = rng.fork('elevation');
  const upstairs = !h.communal || !domestic;
  const second = upstairs && (!outpatient || (d.role === 'civic.clinic' && w * span >= 120)) && (caravan || school || family === 'inn' || elevation.chance((row ? 0.55 : 0.12) + 0.64 * wealth));
  const third = second && !outpatient && !hospice && (school || (row && !farm && !inn) || (caravan && wealth > 0.7)) && elevation.chance(0.1 + wealth * 0.65);
  const rise = (base: number) => Math.round((base + wealth * 0.5 + elevation.range(-0.2, 0.3)) * 10) / 10;
  const levels = [level([...main], rise(school ? 4 : inn || trade ? 3.5 : 2.8))];
  const front = bbox(main[0].outer);
  const minimum = main.length > 1 && (front.maxX - front.minX) * (front.maxY - front.minY) < 55 ? 2 : 1;
  for (let i = 1; i <= Number(second) + Number(third); i++) {
    const below = levels[i - 1].parts;
    // Keep the taller rooms on the street. Rear workrooms can remain
    // single-storey. Never cut back to a front bay too small for a landing.
    const n = elevation.chance(h.court ? 0.4 : 0.66) ? elevation.int(minimum, below.length) : below.length;
    levels.push(
      level(
        structuredClone(below.slice(0, n)).map(p => part(p, p)),
        rise(2.65),
      ),
    );
  }

  // Detached services count toward the programme. Keep the privy away
  // from food preparation, with a clear path between all outbuildings.
  const sheds = rng.fork('yard');
  const ground = levels[0].parts;
  const toilet = privy && yard >= 4;
  if (toilet) ground.push(create(w - 2, depth - 2, 2, 2, 'privy'));
  if (service && yard >= 6) {
    const use: AnnexUse = farm || caravan || (inn && sheds.chance(0.68)) ? 'stable' : trade || outpatient ? 'store' : school || inn ? sheds.pick(['kitchen', 'store'] as const) : 'workshop';
    const available = w - (toilet ? 4 : 0);
    const a = Math.min(available, use === 'stable' ? sheds.int(6, 10) : sheds.int(4, 6));
    if (a >= (use === 'stable' ? 4 : 3)) ground.push(create(0, depth - yard + 2, a, yard - 2, use));
    if (available - a >= 6 && sheds.chance(0.2 + 0.7 * wealth)) {
      const extra = farm || trade ? 'workshop' : use === 'store' ? 'kitchen' : 'store';
      ground.push(create(a + 2, depth - 4, Math.min(6, available - a - 2), 4, extra));
    }
  }
  return { levels, entrance: { x: axis(entry), y: south } };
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
  // A closed curtain (including its gatehouse) leaves one hole per ward.
  // The axis-aligned exclusion boxes alone also admit the exterior wedges
  // of a tapered fortress. All four corners must be in the same ward.
  const wards = castle ? combine(levels[0].parts, [], 'union').flatMap(p => p.holes) : [];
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
        if (castle && !wards.some(ring => [-a / 2, a / 2].every(dx => [-b / 2, b / 2].every(dy => pointInRing(ring, { x: x + dx, y: y + dy }))))) continue;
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
  if (!indoorSanitation(culture)) place('privy', 2, 2);
}
