import { Rng } from '../../gen/core/rng';
import { familyOf } from '../interiors/families';
import { level, part } from './document';
import { polygon } from './geometry';
import { habitat } from './habitat';
import type { Level, Part, Point, Roof } from './types';

type Element = 'hall' | 'apse' | 'aisle' | 'arm' | 'porch' | 'tower' | 'drum' | 'shrine';
type Cut = 'square' | 'back' | 'front' | 'left' | 'right';
type Span = (left: number, front: number, right: number, back: number, element: Element, cut?: Cut) => void;

const program: Record<Element, NonNullable<Part['program']>> = { hall: 'nave', apse: 'choir', aisle: 'nave', arm: 'nave', porch: 'porch', tower: 'tower', drum: 'nave', shrine: 'nave' };

// The long axis is unbroken from the entrance through the eastern arm.
// Keep the crossing on the nave so the MU church recipe can lay out a
// single altar, bench banks, side chapels and a sacristy off the aisle.
function church(span: Span, form: number, rng: Rng, cathedral: boolean, chapel: boolean) {
  const x = rng.int(19, 23) + (chapel ? 3 : 0);
  const end = rng.int(75, 81);
  const neck = x - rng.int(0, 4);
  const vest = rng.int(15, 20);
  const crossing = rng.int(47, 53);
  const porch = [0, 2, 4, 6, 8, 9].includes(form);
  const east = form === 7 ? x : neck;
  const nave = form === 6 ? 'drum' : 'hall';
  span(-x, porch ? vest : 0, x, end, nave);
  span(-east, end, east, 100, 'apse', form === 3 ? 'square' : 'back');
  if (porch) {
    const narthex = form === 8 ? 39 : form === 2 || form === 4 || form === 6 ? x : x - 5;
    span(-narthex, 0, narthex, vest, 'porch', form === 6 ? 'front' : 'square');
  }
  const arms = (from: number, to: number, cut = false) => {
    span(-50, from, -x, to, 'arm', cut ? 'left' : 'square');
    span(x, from, 50, to, 'arm', cut ? 'right' : 'square');
  };
  switch (form) {
    case 0: // Lateral steeple and the short return of a village church.
      span(-47, vest, -x, vest + 19, 'tower');
      span(x, crossing, 46, end, 'arm', 'right');
      break;
    case 1: // Twin towers in front of lower aisles.
      for (const sign of [-1, 1]) {
        span(sign * x, 0, sign * 49, 21, 'tower');
        span(sign * x, 21, sign * 41, end, 'aisle');
      }
      break;
    case 2: // Latin cross. The near tower stands clear of both arms.
      arms(crossing, end);
      span(-48, 0, -x, vest + 4, 'tower');
      if (cathedral) span(x, vest, 41, crossing, 'aisle');
      break;
    case 3: // Unequal aisles with the bell tower at the east end.
      span(-43, 0, -x, end - 20, 'aisle');
      span(-48, end - 20, -x, end, 'tower');
      span(x, 24, 43, end, 'aisle');
      break;
    case 4: // A projecting western block and double transept.
      arms(vest, vest + 17);
      arms(end - 19, end, true);
      if (cathedral) span(x, vest + 17, 44, end - 19, 'tower');
      break;
    case 5: // One long side chapel and an opposing campanile.
      span(-50, 22, -x, end, 'aisle');
      span(x, 0, 49, 20, 'tower');
      break;
    case 6:
      arms(32, 63, true);
      span(-45, 0, -x, 27, 'tower', 'front');
      break;
    case 7: // Three polygonal apses on independent parallel aisles.
      for (const sign of [-1, 1]) {
        span(sign * x, 17, sign * 46, end, 'aisle');
        span(sign * x, end, sign * 46, 94, 'shrine', 'back');
      }
      break;
    case 8:
      span(-47, vest, -x, end, 'aisle');
      span(x, vest, 47, vest + 20, 'tower');
      span(x, crossing, 50, end, 'arm');
      break;
    case 9:
      span(x, vest, 47, end, 'aisle');
      span(-50, crossing, -x, end, 'arm', 'left');
      span(-47, crossing - 20, -x, crossing, 'tower');
      break;
  }
}

// Leave a broad continuous wall at the back. MU uses its full width to
// orient the prayer rows, niche and pulpit. Minarets stay off that axis.
function mosque(span: Span, form: number, rng: Rng) {
  const court = rng.int(47, 56);
  const flank = rng.int(23, 28);
  const divided = [2, 4, 6, 8, 9].includes(form);
  if (divided) {
    span(-flank, court, flank, 100, 'drum');
    for (const sign of [-1, 1]) span(sign * flank, court, sign * 50, 100, form === 4 ? 'shrine' : 'aisle');
  } else span(-50, court, 50, 100, form === 5 ? 'drum' : 'hall');
  const arcades = (from: number, both: boolean) => {
    span(-50, from, -flank, court, 'porch');
    if (both) span(flank, from, 50, court, 'porch');
  };
  const minaret = (sign: number, y: number) => span(50 * sign, y, flank * sign, y + 22, 'tower', 'front');
  switch (form) {
    case 0:
      arcades(22, true);
      minaret(-1, 0);
      minaret(1, 0);
      break;
    case 1:
      arcades(0, false);
      minaret(1, court - 22);
      break;
    case 2:
      arcades(22, true);
      span(-50, 0, 50, 22, 'porch');
      return 0;
    case 3:
      arcades(22, true);
      minaret(-1, 0);
      span(flank, 0, 50, 22, 'shrine');
      span(-flank, 0, flank, 22, 'porch');
      return 0;
    case 4:
      span(-flank, 16, flank, court, 'porch');
      minaret(-1, court - 22);
      minaret(1, court - 22);
      return 16;
    case 5:
      span(-50, court - 22, flank, court, 'porch');
      minaret(1, court - 22);
      return court - 22;
    case 6:
      arcades(0, true);
      break;
    case 7:
      arcades(22, false);
      minaret(-1, 0);
      span(flank, 0, 50, court, 'porch');
      break;
    case 8:
      arcades(22, false);
      minaret(-1, 0);
      break;
    case 9:
      span(-flank, 0, flank, court, 'porch');
      span(-50, 22, -flank, court, 'shrine');
      minaret(1, 0);
      break;
  }
  return form === 9 ? 0 : court;
}

function temple(span: Span, form: number, rng: Rng) {
  const x = rng.int(22, 27);
  const front = rng.int(20, 25);
  const back = rng.int(71, 78);
  const central = [1, 4, 6].includes(form);
  span(-x, front, x, back, central ? 'drum' : 'hall');
  const portal = form === 2 || form === 7 ? 46 : form === 8 ? 16 : x;
  span(-portal, 0, portal, front, 'porch', form === 4 ? 'front' : 'square');
  const shrine = form === 3 || form === 9 ? 42 : form === 5 || form === 7 ? x : x - 3;
  span(-shrine, back, shrine, 100, 'shrine', form % 3 === 0 ? 'square' : 'back');
  switch (form) {
    case 0:
      span(-50, front, -x, back, 'aisle');
      span(x, front, 50, back, 'aisle');
      break;
    case 1:
      span(-50, 33, -x, 65, 'arm', 'left');
      span(x, 33, 50, 65, 'arm', 'right');
      break;
    case 2:
      span(-46, front, -x, 57, 'aisle');
      span(x, front, 46, front + 22, 'tower');
      break;
    case 3:
      span(-50, 0, -x, front, 'tower');
      span(x, 0, 50, front, 'tower');
      break;
    case 4:
      for (const sign of [-1, 1]) {
        span(sign * x, front, sign * 48, 47, 'shrine', sign === 1 ? 'right' : 'left');
        span(sign * x, 47, sign * 48, back, 'shrine', sign === 1 ? 'right' : 'left');
      }
      break;
    case 5:
      span(-50, front, -x, back, 'aisle');
      span(-50, back, -x, 100, 'tower');
      break;
    case 6:
      span(-50, 0, -x, 45, 'aisle');
      span(x, 50, 50, 100, 'aisle');
      break;
    case 7:
      span(-46, front, -x, back, 'aisle');
      span(x, front, 46, back, 'aisle');
      for (const sign of [-1, 1]) span(sign * x, back, sign * 46, 100, 'shrine', 'back');
      break;
    case 8:
      span(-50, 44, -x, back, 'arm');
      span(x, 44, 50, back, 'arm');
      span(x, front, 47, 44, 'tower');
      break;
    case 9:
      span(-43, front, -x, back, 'aisle');
      break;
  }
}

/** One real hall level. Extra wall height supports the lantern, belfry or
 * minaret without cutting fictitious floors across the place of worship. */
export function sacredSite(role: string, culture: string, width: number, depth: number, wealth: number, seed: number): { levels: Level[]; entrance: Point } | undefined {
  const family = familyOf(role);
  if (!['church', 'temple', 'mosque'].includes(family) || !(width >= 10 && depth >= 14)) return;
  if (/synagogue|baptistery|hermitage|pagoda|kiva|rock[_-]|rock-sanctuary/.test(role)) return;
  const h = habitat(culture, wealth);
  const canopy = culture === 'elven';
  const cathedral = role === 'worship.cathedral';
  const chapel = role.includes('chapel');
  const great = cathedral || role === 'worship.mosque.friday' || role === 'worship.temple.major';
  const east = /chinese|korean|japanese/.test(culture) || /confucian|city-god|shinto|buddhist/.test(role);
  const south = culture === 'indian-temple' || role === 'hindu_temple';
  const orthodox = /byzantine|orthodox|kievan/.test(culture);
  const domed = orthodox || family === 'mosque' || (h.dry && family === 'temple');
  const north = h.row || h.communal || role === 'worship.hof';
  const rng = new Rng('sacred/' + culture + '/' + role + '/' + seed);
  const ticket = (Math.imul(seed ^ (seed >>> 8), 0x9e3779b1) >>> 0) / 4294967296;
  const form = (Math.floor(ticket * 10) + new Rng('sanctuary/' + role + '/' + culture).int(0, 9)) % 10;
  const sizing = 0.79 + h.wealth * 0.15 + rng.range(0, 0.06);
  const capW = chapel ? 14 : great ? 46 : family === 'church' ? 28 : 32;
  const capD = chapel ? 26 : cathedral ? 69 : great ? 49 : 42;
  const w = Math.min(width, Math.max(Math.min(13, width), Math.round(Math.min(width, capW) * sizing * 2) / 2));
  const d = Math.min(depth, Math.max(14, Math.round(Math.min(depth, capD, w * (family === 'church' ? 2.45 : 1.65)) * sizing * 2) / 2));
  const mirror = rng.chance(0.5) ? 1 : -1;
  const at = (x: number, y: number): Point => ({ x: (x * w * mirror) / 100, y: ((50 - y) * d) / 100 });
  const roofs = rng.fork('roofs');
  const rise = (great ? 8 : chapel ? 2 : 4) + Math.round(3 * h.wealth);
  const pitch = north ? roofs.int(44, 53) : east ? roofs.int(23, 31) : roofs.int(32, 43);
  const ridge: Roof = canopy || east ? 'hip' : h.dry ? 'flat' : north || family === 'church' ? 'gable' : 'hip';
  const finish = (p: Part, element: Element) => {
    let roof: Roof = ridge;
    let angle = pitch,
      extra = 0;
    switch (element) {
      case 'hall':
        if (domed && family !== 'mosque') roof = 'dome';
        if (family === 'mosque') roof = east ? 'hip' : h.dry ? 'flat' : 'barrel';
        extra = rise;
        break;
      case 'drum':
        roof = east ? 'hip' : canopy ? 'cone' : south ? 'pyramid' : 'dome';
        angle = east ? 34 : canopy || south ? 55 : roofs.int(38, 51);
        extra = rise + (great ? 5 : 2);
        break;
      case 'tower':
        roof = canopy || (family === 'mosque' && !h.dry) ? 'cone' : domed ? 'dome' : 'pyramid';
        angle = roof === 'dome' ? 53 : cathedral ? roofs.int(64, 72) : roofs.int(53, 65);
        extra = Math.round(rise * 1.8) + roofs.int(4, great ? 11 : 7);
        break;
      case 'shrine':
        roof = east ? 'hip' : canopy ? 'cone' : domed ? 'dome' : south ? 'pyramid' : 'hip';
        angle = canopy || south ? 56 : east ? pitch + 4 : 40;
        extra = Math.round(rise * (south ? 1.65 : family === 'temple' ? 1.12 : 0.52));
        break;
      case 'apse':
        roof = orthodox ? 'dome' : 'hip';
        extra = Math.round(rise * 0.72);
        break;
      case 'arm':
        roof = domed ? 'dome' : ridge;
        extra = Math.round(rise * 0.68);
        break;
      case 'aisle':
        roof = canopy || east ? 'hip' : h.dry ? 'flat' : family === 'church' ? 'shed' : ridge;
        angle = roof === 'shed' ? 20 : pitch - 5;
        extra = Math.round(rise * 0.24);
        break;
      case 'porch':
        roof = family === 'mosque' ? (h.dry ? 'flat' : 'barrel') : ridge;
        angle = east ? pitch : 28;
        break;
    }
    p.program = program[element];
    p.roof = roof;
    p.pitch = roof === 'flat' ? 0 : angle;
    if (extra) p.extra = extra;
    if (canopy) p.coverMaterial = 'shingle';
    else if (roof === 'flat') p.coverMaterial = 'plaster';
    else if (roof === 'dome') p.coverMaterial = h.dry ? 'plaster' : 'lead';
    else if (north && family === 'church' && !h.communal) p.coverMaterial = 'slate';
    if (element === 'hall' || element === 'arm' || element === 'apse') p.windows = 'more';
  };
  const parts: Part[] = [];
  const span: Span = (x0, front, x1, back, element, cut = 'square') => {
    if (canopy && cut === 'square' && element === 'porch' && front === 0) cut = 'front';
    const l = Math.min(x0, x1),
      r = Math.max(x0, x1);
    const points: Point[] = [];
    // An apse, chapel or side arm has a broad straight joint with the
    // main body. Only its free end projects in facets.
    const corner = (x: number, y: number, sx: number, sy: number) => {
      const clipped = (cut === 'back' && sy < 0) || (cut === 'front' && sy > 0) || (cut === 'left' && sx > 0) || (cut === 'right' && sx < 0);
      if (!clipped) points.push(at(x, y));
      else {
        const extent = Math.min(w * (r - l), d * (back - front)) * (canopy ? 0.27 : 0.22);
        const horizontal = at(x + (sx * extent) / w, y),
          vertical = at(x, y + (sy * extent) / d);
        points.push(...(sx === sy ? [vertical, horizontal] : [horizontal, vertical]));
      }
    };
    corner(l, front, 1, 1);
    corner(r, front, -1, 1);
    corner(r, back, -1, -1);
    corner(l, back, 1, -1);
    const p = part(polygon(points));
    finish(p, element);
    parts.push(p);
  };
  let entry = 0;
  if (family === 'church') church(span, form, rng, cathedral, chapel);
  else if (family === 'mosque') entry = mosque(span, form, rng);
  else temple(span, form, rng);
  const ground = level(parts, great ? 5.2 : chapel ? 3.4 : 4);
  if (!canopy && !h.communal) {
    if (h.dry) ground.wallMaterial = 'plaster';
    else if (east) ground.wallMaterial = 'timber';
    else if (culture === 'hanseatic') ground.wallMaterial = 'brick';
    else if (great) ground.wallMaterial = 'ashlar';
  }
  return { levels: [ground], entrance: at(0, entry) };
}
