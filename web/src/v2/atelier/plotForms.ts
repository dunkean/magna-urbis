import { Rng } from '../../gen/core/rng';
import { cultureHouseLook } from '../../render/farmRoofs';
import { part } from './document';
import { rectangle, polygon } from './geometry';
import { setProfile } from './roofTarget';
import { habitat } from './habitat';
import type { Level, Part, Roof } from './types';
import { isSite, familyOf } from '../interiors/families';

// On an automatic plot keep the role's native workshop, but vary where the
// long working bays and service rooms go. Nothing is added to an edited lot.
const ranges = new Set([
  'store',
  'stable',
  'works',
  'market',
  'craft',
  'kitchen',
  'wash',
  'growing',
  'public',
  'office',
  'library',
  'lodging',
  'power',
  'baths',
  'station',
  'mill',
  'temple',
  'mosque',
  'monastery',
  'mansion',
  'prison',
  'palace',
  'hall',
  'hospital',
  'house',
  'shop',
  'tavern',
  'school',
  'inn',
  'barracks',
]);
export function workingRanges(levels: Level[], role: string, culture: string, width: number, depth: number, wealth: number, seed: number) {
  const family = familyOf(role);
  if (
    !ranges.has(family) ||
    levels.length > 4 ||
    Math.min(width, depth) < 9 ||
    levels.some(l => !l.parts.length || l.parts.length > (['stable', 'works', 'store', 'market', 'wash', 'waterTower'].includes(family) ? 2 : 1) || l.parts.some(p => p.outer.length !== 4 || p.holes.length || p.program || p.annexUse))
  )
    return;
  if (levels[0].parts.length > 1 && levels[0].parts.some(p => p.extra && p.extra > 6)) return;
  if (/windmill|gristmill|silo|dovecote|pigeon|roundhouse|chapel|tower|hut|ger$|shrine|dome|turbine|warehouse.tank/.test(role)) return;
  const h = habitat(culture, wealth),
    rng = new Rng('ranges/' + role + '/' + culture + '/' + seed);
  const production = ['works', 'stable', 'store', 'market', 'growing', 'power'].includes(family);
  const sacred = ['temple', 'mosque'].includes(family);
  const civic = ['library', 'public', 'baths', 'office', 'palace', 'monastery', 'hospital', 'school', 'barracks'].includes(family);
  const small = Math.min(width, depth) < 11;
  const choices = small
    ? ['hall', 'return', 'head', 'gallery', 'shed', 'aisles']
    : sacred
      ? ['hall', 'head', 'court', 'flanks', 'aisles']
      : production
        ? ['hall', 'return', 'aisles', 'flanks', 'head', 'shed']
        : civic
          ? ['hall', 'head', 'flanks', 'return', 'court', 'aisles']
          : ['hall', 'return', 'head', 'gallery', 'flanks'];
  if (h.court && !small) choices.push('court', 'flanks');
  if (h.row || wealth < 0.25) choices.push('hall', 'gallery');
  if (h.communal) choices.push('hall', 'aisles');
  const ticket = (Math.imul(seed ^ (seed >>> 8), 0x9e3779b1) >>> 0) / 4294967296;
  const phase = new Rng('bay/' + role + '/' + culture).float();
  const kind = choices[Math.floor(((phase + ticket) % 1) * choices.length)];
  if (kind === 'hall') return;
  const half = (n: number) => Math.round(n * 2) / 2;
  const w = Math.min(width, Math.max(9, half(width * (0.78 + 0.14 * wealth + rng.range(0, 0.08)))));
  const d = Math.min(depth, Math.max(9, half(depth * (0.78 + 0.14 * wealth + rng.range(0, 0.08)))));
  const x = w / 2,
    y = depth / 2,
    b = y - d;
  const first = levels[0].parts[0],
    primary = levels.length;
  const bays: { p: Part; n: number }[] = [];
  const low = primary > 1 ? primary - 1 : 1;
  const a = Math.max(3, half(w * rng.range(0.24, 0.325)));
  const front = half(d * (kind === 'court' ? 0.33 : rng.range(0.42, 0.58)));
  const mirror = !sacred && rng.chance(0.5);
  function bay(l: number, t: number, r: number, end: number, n = primary, secondary = false) {
    const p = part(rectangle({ x: mirror ? -r : l, y: t }, { x: mirror ? -l : r, y: end }), first);
    delete p.extra;
    if (secondary) {
      setProfile(p, h.dry ? 'flat' : kind === 'aisles' || kind === 'gallery' || kind === 'shed' ? 'shed' : 'gable');
      if (!h.dry) p.pitch = kind === 'aisles' || kind === 'gallery' ? 18 : 28;
    } else if (!h.dry && p.roof === 'none') setProfile(p, 'auto');
    if (!secondary && n === 1 && (production || sacred || civic)) p.extra = half(rng.range(1.2, 2.6));
    bays.push({ p, n });
  }
  if (kind === 'aisles' || kind === 'gallery' || kind === 'shed') {
    const left = kind === 'aisles' ? -x + a : -x;
    bay(left, b, x - a, y);
    bay(x - a, kind === 'shed' ? b + d * 0.25 : b, x, y, low, true);
    if (kind === 'aisles') bay(-x, b, left, y, low, true);
  } else if (kind === 'head') {
    bay(-x, y - front, x, y);
    const stem = half(w * rng.range(0.45, 0.66)) / 2;
    bay(-stem, b, stem, y - front, low, true);
  } else {
    bay(-x, y - front, x, y);
    const rear = kind === 'court' ? b + half(d * 0.25) : b;
    bay(-x, rear, -x + a, y - front, low, true);
    if (kind !== 'return') bay(x - a, rear, x, y - front, low, true);
    if (kind === 'court') bay(-x, b, x, rear, low, true);
  }
  if (bays.some(({ p }) => p.outer.some((pt, i) => Math.hypot(pt.x - p.outer[(i + 1) % 4].x, pt.y - p.outer[(i + 1) % 4].y) < 2.5))) return;
  for (const [i, l] of levels.entries()) l.parts = bays.filter(({ n }) => n > i).map(({ p }) => part(structuredClone(p), p));
  return { x: 0, y };
}

// Retain the planner's outdoor recipe and adapt its boundary to the use.
// Straight linear sites retain parallel fronts, while pits and monuments
// use clipped corners, polygons and ovals.
export function openBoundary(w: number, d: number, organic: boolean, rng: Rng) {
  const cut = rng.range(0.12, 0.38),
    a = w / 2,
    b = d / 2;
  const n = organic ? [8, 12, 16, 24, 32][rng.int(0, 4)] : [4, 5, 6, 8][rng.int(0, 3)];
  if (organic) return polygon(Array.from({ length: n }, (_, i) => ({ x: a * Math.sin((i * Math.PI * 2) / n), y: b * Math.cos((i * Math.PI * 2) / n) })));
  if (n === 4) return rectangle({ x: -a, y: -b }, { x: a, y: b });
  const points = [
    { x: -a, y: b },
    { x: -a, y: -b + cut * d },
    { x: -a + cut * w, y: -b },
    { x: a, y: -b },
    { x: a, y: b },
  ];
  if (n >= 6) points.splice(3, 1, { x: a - cut * w, y: -b }, { x: a, y: -b + cut * d });
  if (n === 8) {
    points[0].x += cut * w;
    points.splice(1, 0, { x: -a, y: b - cut * d });
    points.splice(-1, 1, { x: a, y: b - cut * d }, { x: a - cut * w, y: b });
  }
  return polygon(points);
}

export function regionalRoof(levels: Level[], role: string, culture: string, seed: number, wealth: number) {
  if (isSite(familyOf(role))) return;
  const look = cultureHouseLook(culture),
    h = habitat(culture, wealth);
  // A generic civic shell can bring its own stone and tile. Select
  // local timber and roofing on a new draw only, before any user edits.
  const localHall = familyOf(role) === 'public' && look.wall === 'wood' &&
    ['maori-pa', 'pnw-plank-village', 'guarani-village'].includes(culture);
  const canopy = culture === 'elven',
    shaped = ['dome', 'cone', 'tent', 'barrel'].includes(look.roof);
  const rng = new Rng('roofline/' + role + '/' + culture + '/' + seed);
  for (const [i, l] of levels.entries()) {
    if (localHall) {
      l.wallMaterial = look.wall;
      l.coverMaterial = look.cover;
      for (const p of l.parts) if (p.roof !== 'none') delete p.coverMaterial;
    }
    if (canopy) {
      // Native templates may import stone and tiles from the source model.
      // Let the same MU palette supply bark and timber as on the city map.
      delete l.wallMaterial;
      delete l.coverMaterial;
    }
    for (const p of l.parts) {
      if (p.roof === 'none' || p.program === 'rampart') continue;
      if (canopy) {
        delete p.coverMaterial;
        const crown: Roof = p.program === 'tower' || p.program === 'keep' ? 'cone' : p.annexUse ? 'hip' : p.outer.length > 6 || rng.chance(0.65) ? 'dome' : 'hip';
        setProfile(p, crown);
        p.pitch = crown === 'cone' ? 55 : crown === 'hip' ? 42 : 32;
      } else if (h.dry && ['gable', 'hip', 'shed', 'auto'].includes(p.roof) && !p.program) {
        setProfile(p, 'flat');
      } else if (shaped && !p.program && ['gable', 'hip', 'auto'].includes(p.roof)) {
        setProfile(p, look.roof);
        p.pitch = look.pitch || 32;
      } else if (h.row && !p.program && p.roof === 'gable' && i === levels.length - 1) {
        p.pitch = 43;
      }
    }
  }
}
