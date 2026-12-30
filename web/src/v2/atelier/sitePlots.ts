import { bbox } from '../../gen/core/geom';
import { Rng } from '../../gen/core/rng';
import { familyOf, isSite } from '../interiors/families';
import type { FittingKind, PlanFitting } from '../interiors/contract';
import { level, part } from './document';
import { area, rectangle } from './geometry';
import { habitat } from './habitat';
import { openEstate } from './openEstates';
import type { Design, Part, PlanStorey } from './types';

// A repeatable choice of arrangement independent of the number of dimension
// or ornament draws. Nearby seeds visit different forms within a cycle.
export function disposition(role: string, culture: string, seed: number) {
  return (((seed ^ (seed >>> 5)) >>> 0) + new Rng('arrangement/' + culture + '/' + role).int(0, 4)) % 5;
}

const estates: Record<string, string> = {
  arena: 'civic.stadium',
  forum: 'commerce.maidan',
  stepwell: 'civic.stepwell',
  basin: 'civic.stepwell',
  arch: 'civic.arch',
  grove: 'worship.grove',
  moot: 'civic.moot-tree',
  stupa: 'worship.stupa',
  ropewalk: 'craft.ropewalk',
  terrace: 'worship.ushnu',
  kiln: 'craft.kiln',
};
export const courtRole = (role: string) => estates[familyOf(role)] ?? role;

const names: Record<string, [string, string][]> = {
  garden: [
    ['Bandes parallèles', 'Parallel strips'],
    ['Allée centrale', 'Central path'],
    ['Quatre parterres', 'Four beds'],
    ['Terrasses', 'Terraces'],
    ['Jardin en retour', 'L-shaped garden'],
  ],
  cemetery: [
    ['Allée funéraire', 'Funeral walk'],
    ['Carrés de sépultures', 'Burial plots'],
    ['Cour du souvenir', 'Memorial court'],
    ['En terrasses', 'Terraced graves'],
    ['Nécropole axiale', 'Axial necropolis'],
  ],
  charcoal: [
    ['Meule et bûcher', 'Clamp and log yard'],
    ['Foyers jumelés', 'Paired clamps'],
    ['En fer à cheval', 'Horseshoe'],
    ['Double rangée', 'Double row'],
    ['Clairière de charbonnage', 'Charcoal clearing'],
  ],
  common: [
    ['Pré communal', 'Village green'],
    ['Promenade', 'Promenade'],
    ['Mail planté', 'Tree-lined walk'],
    ['Clairière', 'Clearing'],
    ['Place arborée', 'Village square'],
  ],
};
export const plotOptions = (role: string) => Object.fromEntries((names[familyOf(role)] ?? []).map((label, i) => ['plot.' + i, label]));

// Retain MU's ground recipe per body. A berth, an orchard plot and a
// quarry bench are separate editable bodies, each with its own local frame.
export function sitePlots(role: string, culture: string, width: number, depth: number, wealth: number, seed: number, variant: string) {
  const family = familyOf(role);
  if (!isSite(family) || family === 'shipyard' || width < 8 || depth < 10) return;
  if (variant === 'auto') {
    const existing = openEstate(role, culture, width, depth, wealth, seed);
    if (existing) return existing;
    const alias = estates[family];
    if (alias) return openEstate(alias, culture, width, depth, wealth, seed);
  }
  const rng = new Rng('plots/' + role + '/' + culture + '/' + seed);
  const k = variant.startsWith('plot.') ? Number(variant.slice(5)) : disposition(role, culture, seed);
  const h = habitat(culture, wealth);
  const scale = 0.82 + 0.1 * h.wealth + rng.range(0, 0.07);
  const w = width * scale,
    d = depth * scale;
  const mirror = rng.chance(0.5) ? -1 : 1;
  const at = (x: number, y: number) => ({ x: ((x - 50) * mirror * w) / 100, y: ((y - 50) * d) / 100 });
  const parts: Part[] = [];
  function pad(x: number, y: number, x2: number, y2: number) {
    const p = part(rectangle(at(x, y), at(x2, y2)));
    p.roof = 'none';
    parts.push(p);
  }
  function ranks(nx: number, ny: number, x = 0, y = 0, x2 = 100, y2 = 100, gap = 5) {
    const a = (x2 - x + gap) / nx,
      b = (y2 - y + gap) / ny;
    for (let i = 0; i < nx; i++) for (let j = 0; j < ny; j++) pad(x + a * i, y + b * j, x + a * (i + 1) - gap, y + b * (j + 1) - gap);
  }
  const split = rng.int(36, 59);
  if (family === 'garden' || family === 'cemetery' || family === 'common' || family === 'plaza') {
    if (family === 'garden' && k === 0) ranks(h.row ? 4 : 3, 1);
    else if (k === 0) ranks(2, 1, 0, 0, 100, 100, 12);
    else if (k === 1) {
      pad(0, 0, 100, 26);
      ranks(2, family === 'cemetery' ? 2 : 1, 0, 33, 100, 100, 9);
    } else if (k === 2) {
      if (family === 'cemetery') {
        pad(30, 0, 70, 26);
        pad(0, 0, 23, 100);
        pad(77, 0, 100, 100);
        ranks(2, 1, 30, 51, 70, 100);
      } else ranks(2, 2, 0, 0, 100, 100, h.court ? 12 : 7);
    } else if (k === 3) ranks(1, family === 'garden' ? 5 : 3);
    else {
      pad(0, 0, split, 100);
      ranks(1, 2, split + 7, 0, 100, 100, 8);
    }
  } else if (['charcoal', 'pyre', 'hay', 'stack', 'apiary', 'trap', 'rack'].includes(family)) {
    // Leave room between the fires for the stokers to reach the mouths.
    if (k === 0) pad(7, 3, 93, 97);
    else if (k === 1) ranks(2, 1, 0, 15, 100, 85, 10);
    else if (k === 2) {
      pad(26, 0, 74, 40);
      ranks(2, 1, 0, 50, 100, 100, 13);
    } else if (k === 3) ranks(2, 2, 0, 0, 100, 100, 9);
    else {
      ranks(2, 2, 0, 0, 100, 100, 31);
      pad(39, 39, 61, 61);
    }
  } else if (['landing', 'channel', 'crossing', 'steps', 'fence', 'tunnel', 'ghat'].includes(family)) {
    // A continuous axis, widening at a landing or turning on a switchback.
    if (!k) pad(29, 0, 71, 100);
    if (k === 1) {
      pad(0, 0, 100, 28);
      pad(35, 28, 65, 100);
    }
    if (k === 2) {
      pad(6, 0, 32, 100);
      pad(68, 0, 94, 100);
      pad(32, 38, 68, 62);
    }
    if (k === 3) {
      pad(0, 0, 32, 60);
      pad(32, 33, 69, 60);
      pad(69, 33, 100, 100);
    }
    if (k === 4) {
      pad(0, 68, 100, 100);
      ranks(3, 1, 0, 0, 100, 68, 13);
    }
  } else if (['well', 'shrine', 'monument', 'barrow', 'cache'].includes(family)) {
    // Leave a clear approach to the principal memorial, shrine or well.
    if (!k) pad(5, 5, 95, 95);
    else if (k === 1) {
      pad(0, 0, 60, 78);
      pad(68, 54, 100, 100);
    } else if (k === 2) {
      pad(25, 0, 75, 56);
      ranks(2, 1, 0, 62, 100, 100, 26);
    } else if (k === 3) {
      pad(26, 25, 74, 98);
      ranks(3, 1, 0, 0, 100, 19, 10);
    } else {
      pad(27, 24, 73, 78);
      ranks(2, 2, 0, 0, 100, 100, 60);
    }
  } else {
    // Divided animal pens, salterns, work yards and excavations.
    if (!k) pad(0, 0, 100, 100);
    if (k === 1) {
      pad(0, 0, split, 100);
      pad(split + 6, 10, 100, 89);
    }
    if (k === 2) {
      pad(0, 0, 100, 44);
      ranks(2, 1, 0, 50, 100, 100);
    }
    if (k === 3) ranks(2, 2);
    if (k === 4) {
      ranks(2, 2, 0, 0, 100, 64);
      pad(0, 70, 100, 100);
    }
  }
  const ground = level(parts, 3);
  ground.windows = 'none';
  const front = parts.map(p => bbox(p.outer)).sort((a, b) => b.maxY - a.maxY)[0];
  return { levels: [ground], entrance: { x: (front.minX + front.maxX) / 2, y: front.maxY } };
}

// Only generated rectangular plots receive the specialist planting pass.
// Imported furniture, edited contours and saved designs keep their own layout.
export function plantPlots(d: Design, s: PlanStorey) {
  const family = familyOf(d.role);
  if (
    !['garden', 'cemetery', 'common', 'plaza'].includes(family) ||
    d.role === 'lore.necropolis' ||
    !(d.variant === 'auto' || d.variant?.startsWith('plot.')) ||
    d.basements ||
    d.levels[0].authored ||
    !s.rooms.length
  )
    return;
  const plots = s.rooms.map(r => bbox(r.outline));
  if (plots.some((b, i) => Math.abs(area({ outer: s.rooms[i].outline, holes: [] }) - (b.maxX - b.minX) * (b.maxY - b.minY)) > 1e-5)) return;
  const h = habitat(d.culture, d.lot?.wealth ?? 0.55);
  const out: PlanFitting[] = [];
  const rng = new Rng('plant/' + d.culture + '/' + d.role + '/' + (d.massingSeed ?? d.seed));
  for (const [index, b] of plots.entries()) {
    const width = b.maxX - b.minX,
      depth = b.maxY - b.minY;
    const at = (x: number, y: number) => ({ x: b.minX + x * width, y: b.minY + y * depth });
    const box = (kind: FittingKind, x: number, y: number, x2: number, y2: number) =>
      out.push({ kind, outline: [at(x, y), at(x2, y), at(x2, y2), at(x, y2)] });
    const tree = (x: number, y: number, r: number) => {
      const p = at(x, y);
      out.push({
        kind: 'tree',
        outline: Array.from({ length: 10 }, (_, i) => ({
          x: p.x + r * Math.sin((i * Math.PI) / 5),
          y: p.y + r * Math.cos((i * Math.PI) / 5),
        })),
      });
    };
    const clamp = (n: number, max: number) => Math.max(1, Math.min(max, Math.floor(n)));
    if (d.role === 'open.garden') {
      // Along each walk, alternate shaded seating and a formal water axis.
      // Keep the cross paths open even on the narrowest planted strips.
      const across = width > depth;
      const length = Math.max(width, depth),
        breadth = Math.min(width, depth);
      const n = clamp(length / (h.dry ? 4.7 : 3.4), 7);
      const avenue = (kind: FittingKind, x: number, y: number, x2: number, y2: number) =>
        across ? box(kind, x, y, x2, y2) : box(kind, y, x, y2, x2);
      const pool = index === 0 || (h.court && index % 2 === 0);
      if (pool) {
        avenue('pool', 0.22, 0.25, 0.78, 0.75);
        avenue('bench', 0.36, 0.06, 0.64, 0.15);
        avenue('bench', 0.36, 0.85, 0.64, 0.94);
      }
      const count = pool ? 2 : n;
      for (let j = 0; j < count; j++) {
        const along = pool ? (j === 0 ? 0.1 : 0.9) : (j + 0.5) / n;
        const lateral = pool ? 0.5 : j % 2 ? 0.33 : 0.67;
        const r = Math.min(breadth * (pool ? 0.42 : 0.29), pool ? length * 0.09 : (length / n) * 0.43, 1.9);
        if (across) tree(along, lateral, r);
        else tree(lateral, along, r);
        if (!pool && j % 2 === 0) avenue('crop', along - 0.34 / n, 0.05, along + 0.34 / n, 0.31);
      }
    } else if (family === 'garden' && d.role !== 'orchard') {
      const wet = d.role === 'chinampa' || d.role === 'irrigated_terrace';
      const across = width > depth;
      const n = clamp(Math.min(width, depth) / (wet ? 2.3 : 1.75), 5);
      const strip = (kind: FittingKind, x: number, x2: number) =>
        across ? box(kind, 0.025, x, 0.975, x2) : box(kind, x, 0.025, x2, 0.975);
      for (let i = 0; i < n; i++) {
        const a = i / n;
        if (wet) strip('pool', a + 0.01 / n, a + 0.26 / n);
        strip('crop', a + (wet ? 0.3 : 0.09) / n, a + 0.91 / n);
      }
    } else if (family === 'cemetery') {
      const nx = clamp(width / 1.65, 7),
        ny = clamp(depth / 2.95, 6);
      for (let i = 0; i < nx; i++)
        for (let j = 0; j < ny; j++) {
          if (nx >= 5 && ny >= 3 && i === Math.floor(nx / 2)) continue;
          if (index === 0 && ny >= 4 && j === Math.floor(ny / 2)) continue;
          if (i === 0 && j === 0 && index === 0) box('statue', 0.24 / nx, 0.19 / ny, 0.76 / nx, 0.81 / ny);
          else if ((i === nx - 1 && j === 0 && nx >= 3) || (i === 0 && j === ny - 1 && ny >= 3))
            tree((i + 0.5) / nx, 0.5 / ny, Math.min(width / nx, depth / ny) * 0.4);
          else box('grave', (i + 0.15) / nx, (j + 0.13) / ny, (i + 0.85) / nx, (j + 0.87) / ny);
        }
    } else {
      const orchard = d.role === 'orchard';
      const nx = clamp(width / (orchard ? 3.2 : 4.5), 6),
        ny = clamp(depth / (orchard ? 3.6 : 4.8), 6);
      for (let i = 0; i < nx; i++)
        for (let j = 0; j < ny; j++) {
          const rim = !i || !j || i === nx - 1 || j === ny - 1;
          const border = family === 'common' ? rim && (i + j + index) % 2 === 0 : rim;
          if (orchard || (border && (!h.dry || rng.chance(0.62))))
            tree((i + 0.5) / nx, (j + 0.5) / ny, Math.min(width / nx, depth / ny) * rng.range(0.24, 0.43));
          else if (!orchard && i === Math.floor(nx / 2) && j === Math.floor(ny / 2))
            box(family === 'plaza' ? 'font' : 'bench', (i + 0.16) / nx, (j + 0.32) / ny, (i + 0.84) / nx, (j + 0.68) / ny);
        }
    }
  }
  if (out.length) s.furniture = out;
}
