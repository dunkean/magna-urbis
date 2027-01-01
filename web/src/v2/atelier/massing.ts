import { t } from './catalogue';
import { stableYard } from './stables';
import utilityForms from '../../../../rust/crates/core/src/urban/forms/roles_monuments_b.json';
import { millSite } from './millSites';
import { highRise } from './highRise';
import { rememberCity } from './citySource';
import { disposition, sitePlots } from './sitePlots';
import { ruralEstate } from './ruralEstates';
import { serviceEstate } from './serviceEstates';
import { sacredSite } from './sacredSites';
import { arcaneTower } from './arcane';
import { treeHabitat } from './treeHabitat';
import { civicSite } from './civicSites';
import { stronghold } from './stronghold';
import type { FreePlotBuilding } from '../../../../rust/bridge/urbanFreePlot';
import { cottage } from './cottages';
import { ceremonial } from './ceremonial';
import { workingRanges, openBoundary, regionalRoof } from './plotForms';
import { siteFamily, yardServices } from './siteFamily';
import { Rng } from '../../gen/core/rng';
import { disk } from '../../gen/geo/offset';
import { distToRing } from '../../gen/geo/poly';
import { COVERS, WALLS } from '../../render/city3d/materials';
import { orientedBox } from '../../render/city3d/roofGeometry';
import { familyOf, isSite } from '../interiors/families';
import { CASTLE, castlePart, castlePlan } from '../standaloneCastle';
import { area, circle, combine, polygon, rectangle, valid, validateDesign } from './geometry';
import { level, part } from './document';
import { complexForm } from './complexForms';
import { cityRole, complexVariant, minimumLot, townForm, variantRole, variantsFor } from './variants';
import type { Design, Level, Part } from './types';

type Body = FreePlotBuilding['parts'][number];
type Programme = NonNullable<Part['program']>;
const origin = { x: 0, y: 0 };
const box = (w: number, d: number) => rectangle({ x: -w / 2, y: -d / 2 }, { x: w / 2, y: d / 2 });
const tenth = (v: number) => Math.round(v * 10) / 10;

/** Keep MU's part labels available to the planner. A tall nave, a bastion
 * wall or a porch is one space, even with several rows of facade openings. */
function programme(label: string): Programme | undefined {
  if (label === 'wall' || label === 'curtain') return 'rampart';
  if (label === 'keep') return 'keep';
  if (label === 'gate' || label === 'gatehouse') return 'gate';
  if (/(^|-)(tower|belfry|steeple|minaret)$/.test(label)) return 'tower';
  if (['choir', 'apse', 'church-apse', 'chapel'].includes(label)) return 'choir';
  if (['porch', 'narthex', 'portico', 'portal'].includes(label)) return 'porch';
  if (['nave', 'transept', 'crossing', 'aisle', 'naos-arm', 'corner-bay', 'dome-drum', 'dome-drum-minor', 'church-nave', 'church-aisle', 'church-transept', 'chapel-hall', 'synagogue-hall', 'prayer-hall'].includes(label)) return 'nave';
}

function roof(p: Part, { massing: m }: Body) {
  p.roof = m.roof;
  const frame = orientedBox(p.outer);
  if (!frame || m.roof === 'flat') return;
  const ridge = m.ridges?.[0];
  if (ridge && (ridge[0] !== ridge[2] || ridge[1] !== ridge[3])) {
    const angle = Math.atan2(ridge[3] - ridge[1], ridge[2] - ridge[0]) - Math.atan2(frame.axis.y, frame.axis.x);
    p.turn = tenth((angle * 180) / Math.PI);
  }
  const span = Math.abs(p.turn % 180) === 90 ? frame.half : frame.halfWidth;
  const run = m.roof === 'shed' ? 2 * span : span;
  p.pitch = m.rise_m > 0 ? Math.max(1, Math.min(80, tenth((Math.atan2(m.rise_m, run) * 180) / Math.PI))) : 35;
}

/** A curtain terminates against a polygonal tower. Put both sides of that
 * seam on the very same millimetre vertices, or the area test in footprint()
 * can interpret a rounding sliver as overlap and dissolve the entire fort. */
function joinCurtains(bodies: (Body & { program?: Programme })[]) {
  const tips = bodies.filter(b => b.program === 'rampart').flatMap(b => b.shape.outer);
  if (!tips.length) return;
  for (const b of bodies) {
    if (b.program !== 'tower') continue;
    const ring = b.shape.outer.flatMap((p, i, ps) => {
      const q = ps[(i + 1) % ps.length];
      const dx = q.x - p.x,
        dy = q.y - p.y;
      const length = Math.hypot(dx, dy);
      const points = tips.flatMap(v => {
        const x = v.x - p.x,
          y = v.y - p.y;
        const along = (x * dx + y * dy) / length;
        if (along < 0.001 || along > length - 0.001 || Math.abs(dx * y - dy * x) > 0.0008 * length) return [];
        return [{ v, along }];
      });
      return [p, ...points.sort((a, b) => a.along - b.along).map(t => t.v)];
    });
    if (valid({ outer: ring, holes: b.shape.holes })) b.shape.outer = ring;
  }
}

/** MU repeats the tallest volume at piece level, but for a pagoda or
 * stepped tower its floor count describes only one tier (massing/details.rs).
 * Only accept a single supported, nested stack. Side-by-side volumes, dormers
 * and rooftop ornaments do not introduce new floors. */
function nativeTiers(body: Body) {
  const volumes = body.massing.volumes?.filter(v => !v.minor);
  if (!volumes || volumes.length < 2 || volumes.length > 12 || body.shape.holes.length) return;
  if (volumes.some((v, i) => Math.abs((v.base_m ?? 0) - (volumes[i - 1]?.eave_m ?? 0)) > 0.02)) return;
  try {
    let lower = body.shape;
    let end = 0;
    return volumes.map((v, i) => {
      const shape = i ? polygon(v.ring.map(([x, y]) => ({ x, y }))) : lower;
      if (i && combine([shape], [lower], 'difference').length) throw Error('Unsupported tier');
      lower = shape;
      end += v.floors || 1;
      return { shape, massing: { ...body.massing, ...v }, end };
    });
  } catch {
    return;
  }
}

/** Reserve a lintel on small round dwellings. A 16-sided cap can sit over
 * walls too short even for an 80 cm door. Cut a single chord on the free
 * side, entirely inside the original footprint. Keep full-size rings. */
export function entranceFacet(ring: Body['shape']['outer'], neighbours: Body['shape'][]) {
  const n = ring.length;
  const length = (i: number, span: number) => {
    const a = ring[i],
      b = ring[(i + span) % n];
    return Math.hypot(a.x - b.x, a.y - b.y);
  };
  if (n !== 16 || ring.some((_, i) => length(i, 1) >= 1.15)) return ring;
  let first = -1,
    skip = 0,
    best = -Infinity;
  for (let span = 2; span <= 4 && first < 0; span++) {
    for (const [i, a] of ring.entries()) {
      if (length(i, span) < 1.15) continue;
      const b = ring[(i + span) % n],
        x = (a.x + b.x) / 2,
        y = (a.y + b.y) / 2;
      let clearance = 3;
      for (const neighbour of neighbours) clearance = Math.min(clearance, distToRing(neighbour.outer, { x, y }));
      const score = clearance + 0.1 * y;
      if (score > best) {
        first = i;
        skip = span;
        best = score;
      }
    }
  }
  return first < 0 ? ring : ring.filter((_, i) => i === first || (i - first + n) % n >= skip);
}

/** All town parts start on the ground. Resolve any overlap once, in descending
 * storey order. A shorter range can never cover a taller one farther up. */
export function storeysOf(building: FreePlotBuilding, site = false, coveredSite = false): Level[] {
  const sources = building.parts
    .map(b => {
      if (!valid(b.shape)) throw Error('MU · Invalid footprint');
      const program = programme(b.label);
      const single = site || program === 'rampart' || program === 'nave' || program === 'choir' || program === 'porch';
      const tiers = single ? undefined : nativeTiers(b);
      const floors = tiers?.at(-1)?.end ?? b.massing.floors;
      const count = single ? 1 : Math.max(1, Math.min(32, Math.round(floors || 1)));
      return { ...b, program, count, tiers };
    })
    .sort((a, b) => b.count - a.count);
  const bodies: (typeof sources)[number][] = [];
  for (const source of sources) {
    const pieces = combine(
      [source.shape],
      bodies.map(b => b.shape),
      'difference',
    );
    const tiers = pieces.length === 1 && Math.abs(area(pieces[0]) - area(source.shape)) < 0.1 ? source.tiers : undefined;
    for (const shape of pieces) if (area(shape) >= 0.1) bodies.push({ ...source, shape, tiers });
  }
  if (!bodies.length || bodies.length > 64) throw Error('MU · Invalid footprint');
  joinCurtains(bodies);
  let base = 0;
  return Array.from({ length: bodies[0].count }, (_, i) => {
    const current = bodies.filter(b => b.count > i);
    // Shared floors, independent final eaves. Account for the height already
    // consumed by lower floors rather than losing part of a tower's height.
    const rise = Math.min(...current.map(b => (b.massing.eave_m - base) / (b.count - i)));
    const height = site && !coveredSite ? 3 : Math.min(15, Math.max(2.2, tenth(rise)));
    base += height;
    const parts = current.map(b => {
      const tier = b.tiers?.find(v => v.end > i);
      const p = part(structuredClone(tier && tier !== b.tiers?.[0] ? tier.shape : b.shape));
      if (site && !coveredSite) p.roof = 'none';
      else {
        if (b.program) p.program = b.program;
        roof(p, tier ? { ...b, ...tier } : b);
        const extra = tenth(b.massing.eave_m - base);
        if (b.count === i + 1 && extra > 0) p.extra = Math.min(60, extra);
      }
      return p;
    });
    const l = level(parts, height);
    const main = current.reduce((a, b) => (area(a.shape) >= area(b.shape) ? a : b)).massing;
    if (site || current.every(b => b.massing.openings === 'none')) l.windows = 'none';
    if ((!site || coveredSite) && Object.hasOwn(WALLS, main.wall)) l.wallMaterial = main.wall;
    if ((!site || coveredSite) && Object.hasOwn(COVERS, main.cover)) l.coverMaterial = main.cover;
    return l;
  });
}

/** Standalone castle spans are separate so they can be independently ruined.
 * The intact design has one editable curtain between neighbouring towers. */
export function intactCastleParts(pieces: Body[]): Body[] {
  const walls = pieces.filter(p => p.label === 'wall');
  if (!walls.length) return pieces;
  const spans = combine(
    walls.map(p => p.shape),
    [],
    'union',
  ).map(shape => ({ ...walls[0], shape }));
  return [...pieces.filter(p => p.label !== 'wall'), ...spans];
}

function europeanCastle(width: number, depth: number, seed: string, wealth?: number, culture?: string) {
  if (culture !== undefined && wealth !== undefined) {
    return complexForm('fort.bailey', width, depth, new Rng(seed + '/garrison'), wealth, culture);
  }
  const { rings, entrance } = castlePlan([width, depth], seed);
  const pieces = rings.map((ring, i) => ({ shape: polygon(ring), massing: castlePart(ring, i, false, seed).massing![0] as Body['massing'], label: i === 0 ? 'keep' : i === 1 ? 'hall' : i < 8 ? 'tower' : 'wall' }));
  const parts = intactCastleParts(pieces);
  return { entrance, levels: storeysOf({ pack: CASTLE, function: 'collective', height: 25, floors: pieces[0].massing.floors, parts }) };
}

function siteLevel(width: number, depth: number, round: boolean) {
  const outline = round ? polygon(disk(origin, 1, 24).map(p => ({ x: (p.x * width) / 2, y: (p.y * depth) / 2 }))) : box(width, depth);
  const l = level([{ ...part(outline), roof: 'none' }]);
  l.windows = 'none';
  return l;
}

// An isolated gate has no town parcel. Give MU's gate recipe the two guard
// chambers and an actual through passage, with a continuous guardroom above.
function gate(width: number, depth: number, rng: Rng) {
  const x = Math.min(width / 2, rng.range(6, 9));
  const y = Math.min(depth / 2, rng.range(3, 5));
  const gap = Math.min(2, x * 0.33);
  const parts = [-x, -gap, gap].map((left, i) => {
    const p = part(rectangle({ x: left, y: -y }, { x: [-gap, gap, x][i], y }));
    if (i === 1) p.program = 'gate';
    return p;
  });
  return [level(parts, 4.5), level([part(box(2 * x, 2 * y))])];
}

function tower(width: number, depth: number, round: boolean, rng: Rng, source?: Body) {
  const side = Math.min(width, depth, rng.range(7, 11));
  const shape = round ? circle(origin, side / 2, 16) : box(side, side);
  const massing = source?.massing;
  const count = Math.max(2, Math.min(12, massing?.floors || rng.int(3, 5)));
  const levels = Array.from({ length: count }, () => {
    const p = part(structuredClone(shape));
    p.program = 'tower';
    if (massing) {
      roof(p, { label: 'tower', shape, massing });
      if (p.roof === 'pyramid' && round) p.roof = 'cone';
      if (p.roof === 'cone' && !round) p.roof = 'pyramid';
    }
    const l = level([p], Math.min(15, Math.max(2.2, tenth((massing?.eave_m ?? count * 3.2) / count))));
    if (massing && Object.hasOwn(WALLS, massing.wall)) l.wallMaterial = massing.wall;
    if (massing && Object.hasOwn(COVERS, massing.cover)) l.coverMaterial = massing.cover;
    return l;
  });
  return levels;
}

/** On unsupported plots retain the planner's actual role and the culture's
 * automatic finishes. The editor can still open and replan the document when
 * the town WASM bundle is unavailable. */
function simpleBuilding(role: string, width: number, depth: number, rng: Rng, wealth: number): Level[] {
  const family = familyOf(role);
  const ranges = ['palace', 'school', 'hospital', 'barracks', 'mansion', 'lodging', 'monastery', 'prison', 'inn', 'farm', 'mosque'].includes(family);
  const tall = ['office', 'habitat', 'waterTower'].includes(family) || /tower|spire|skyscraper|elevator/.test(role);
  const hall = ['church', 'temple', 'market', 'works', 'theatre', 'power', 'stable', 'store', 'baths', 'public'].includes(family);
  const span = ranges ? 44 : hall ? 26 : 16;
  const w = Math.min(width, span) * rng.range(0.7, 0.96);
  const d = Math.min(depth, span * 1.4) * rng.range(0.7, 0.96);
  const floors = tall ? rng.int(4, 8) : hall || ['latrine', 'kitchen', 'tomb', 'vault', 'wash'].includes(family) ? 1 : wealth > 0.4 ? 2 : 1;
  const court = ranges && Math.min(w, d) > 13;
  const blocks = court ? combine([box(w, d)], [box(w * 0.42, d * 0.45)], 'difference') : [box(w, d)];
  if (family === 'church') {
    const nave = part(box(w * 0.48, d));
    nave.program = 'nave';
    const arm = box(w, d * 0.26);
    const sides = combine([arm], [nave], 'difference').map(shape => part(shape));
    return [level([nave, ...sides], 6.5)];
  }
  return Array.from({ length: floors }, () =>
    level(
      blocks.map(s => part(structuredClone(s))),
      hall ? 5 : 3.2,
    ),
  );
}

const roundRoles = new Set(['ger', 'roundhouse', 'silo', 'pigeon-tower', 'dovecote', 'rural.dovecote', 'wind_gristmill', 'rural.windmill', 'minaret']);
const roundSites = new Set(['arena', 'barrow', 'well', 'stupa', 'kiln', 'charcoal', 'pit', 'grove', 'moot', 'monument', 'shrine']);
const smallHome = /(^|[_.-])(hut|shelter|cottage|ger|roundhouse|pit-house)$/;

export async function townDesign(d: Design, width: number, depth: number, variant = 'auto', wealth = 0.55, { varyOpenSite = false, catalogue = false } = {}): Promise<Design> {
  const { culture } = d;
  if (!variantsFor(d.role, culture).some(v => v.id === variant)) variant = 'auto';
  const role = variantRole(d.role, variant);
  const family = familyOf(role);
  const site = isSite(family);
  const form = variant === 'mu.city' ? cityRole(role, culture) : townForm(role, culture);
  const seed = d.seed + 1;
  const key = 'atelier-' + seed + '/' + role + '/' + variant;
  const rng = new Rng(key);
  const notes: string[] = [];
  const compound = complexVariant(role);
  const roomy = width >= 32 && depth >= 36;
  const stable = catalogue && variant === 'auto' && family === 'stable';
  const [minW, minD] = stable ? [4, 4] : roomy && variant === compound ? [32, 36] : minimumLot(form ?? role);
  const bound = (x: number, min: number) => (Number.isFinite(x) ? Math.min(200, Math.max(min, x)) : min);
  const lot = { width: bound(width, minW), depth: bound(depth, minD), wealth: Number.isFinite(wealth) ? Math.max(0, Math.min(1, wealth)) : 0.55 };
  if (lot.width !== width || lot.depth !== depth) notes.push(t(`Parcelle ajustée à ${lot.width} × ${lot.depth} m pour cette forme.`, `Plot adjusted to ${lot.width} × ${lot.depth} m for this form.`));
  width = lot.width;
  depth = lot.depth;
  const result = (levels: Level[], entrance = { x: 0, y: depth / 2 }, composed = false): Design => {
    if (catalogue && variant === 'auto' && !composed) {
      if (!site && !smallHome.test(role) && !roundRoles.has(role)) entrance = workingRanges(levels, role, culture, width, depth, lot.wealth, seed) ?? entrance;
      yardServices(levels, lot.width, lot.depth, role, culture, lot.wealth, seed);
      regionalRoof(levels, role, culture, seed, lot.wealth);
    }
    const generated = { ...d, role, seed, variant, levels, entrance, lot, generationNote: notes.join(' ') || undefined };
    delete generated.basements;
    delete generated.city;
    return generated;
  };
  if (stable) {
    const yard = stableYard(role, culture, width, depth, lot.wealth, seed);
    return result(yard.levels, yard.entrance, true);
  }
  if (catalogue && (variant === 'auto' || variant.startsWith('mill.'))) {
    const works = millSite(role, culture, width, depth, lot.wealth, seed, variant);
    if (works) return result(works.levels, works.entrance, true);
  }
  if (catalogue && role === 'commerce.skyscraper' && variant !== 'mu.city') {
    const tower = highRise(variant, culture, width, depth, lot.wealth, seed);
    return result(tower.levels, tower.entrance, true);
  }
  // Ask the same Rust free-plot generator as the city. In particular,
  // the lot polygon is not the dwelling ring for fungal caps or trees.
  // A city tree contains a single hollow trunk. Mix it with editable
  // houses in the canopy on lots with enough room for branching floors.
  // An explicit MU city draw always retains its exact native geometry.
  const canopy = culture === 'elven' && Math.min(width, depth) >= 12 && ['dwelling', 'dwelling.house', 'cottage', 'housing'].includes(role) && disposition(role, culture, seed) >= 2;
  const nativeHome = catalogue && variant === 'auto' && !canopy && (role === 'dwelling' || (['myconid-colony', 'giant-hold', 'elven'].includes(culture) && ['dwelling.house', 'cottage', 'housing', 'civic.giant-hall'].includes(role)));
  if (form && (variant === 'mu.city' || nativeHome)) {
    const { urbanFreePlot } = await import('../../../../rust/bridge/urbanFreePlot');
    const building = await urbanFreePlot({ role: form, culture, width, depth, wealth: lot.wealth, seed: String(seed) });
    if (form !== role) notes.push(t(`Forme MU adaptée de « ${form} ».`, `MU form adapted from “${form}”.`));
    const parts = building.parts.map(b => {
      const v = b.massing.volumes?.find(v => !v.minor && (v.form === 'tree' || v.form === 'mushroom'));
      if (!v) return b;
      const ring = v.ring.map(([x, y]) => ({ x, y }));
      const shape = polygon(
        entranceFacet(
          ring,
          building.parts.filter(other => other !== b).map(other => other.shape),
        ),
      );
      return { ...b, shape };
    });
    const native = storeysOf({ ...building, parts }, site, family === 'shipyard');
    let reshaped = false;
    if (nativeHome && role === 'civic.giant-hall') {
      // Some assemblies meet beneath one high roof, others keep a council
      // floor above the hall. Preserve the native porch and the street axis.
      const hall = rng.fork('assembly');
      if (native.length === 2 && native[1].parts.length === 1 && hall.chance(0.45)) {
        const upper = native[1].parts[0];
        const lower = native[0].parts.find(p => Math.abs(area(p) - area(upper)) < 0.01);
        if (lower) {
          lower.extra = Math.min(60, native[1].height + (upper.extra ?? 0));
          native.pop();
          reshaped = true;
        }
      }
    }
    const design = validateDesign(result(native, { x: 0, y: depth / 2 }, true));
    return reshaped ? design : rememberCity(design, building);
  }
  if (catalogue && site && (variant === 'auto' || variant.startsWith('plot.'))) {
    const outdoor = sitePlots(role, culture, width, depth, lot.wealth, seed, variant);
    if (outdoor) return result(outdoor.levels, outdoor.entrance, true);
  }
  if (catalogue && variant === 'auto') {
    const spire = arcaneTower(role, culture, width, depth, lot.wealth, seed);
    if (spire) return result(spire.levels, spire.entrance, true);
    const fortress = stronghold(role, culture, width, depth, lot.wealth, seed);
    if (fortress) return result(fortress.levels, fortress.entrance, true);
    if (!/caravanserai|dharamshala|funduq/.test(role)) {
      const tree = treeHabitat(role, culture, width, depth, lot.wealth, seed);
      const built = tree ?? ruralEstate(role, culture, width, depth, lot.wealth, seed) ?? serviceEstate(role, culture, width, depth, lot.wealth, seed) ?? sacredSite(role, culture, width, depth, lot.wealth, seed) ?? civicSite(role, culture, width, depth, lot.wealth, seed);
      if (built) {
        if (['inn', 'lodging'].includes(family)) yardServices(built.levels, width, depth, role, culture, lot.wealth, seed);
        return result(built.levels, built.entrance, true);
      }
    }
    if ((family === 'palace' || family === 'tomb' || compound === 'palace.courts' || compound === 'tomb.galleries') && width >= 38 && depth >= 42) {
      const built = ceremonial(role, culture, width, depth, lot.wealth, seed);
      return result(built.levels, built.entrance, true);
    }
    const home = cottage(role, culture, width, depth, lot.wealth, seed);
    if (home) return result(home.levels, home.entrance, true);
    const site = siteFamily(d, width, depth, lot.wealth, seed);
    if (site) return result(site.levels, site.entrance);
  }
  const castle = () => {
    const b = europeanCastle(width, depth, key, catalogue ? lot.wealth : undefined, catalogue ? culture : undefined);
    return result(b.levels, b.entrance);
  };
  if (form === CASTLE) return castle();

  if (compound && (variant === compound || variant === 'auto')) {
    if (roomy) {
      // Preserve MU's automatic draw on part of the lots. A separate stream
      // keeps that branch unchanged for a given seed.
      if (variant === compound || (catalogue && compound === 'fort.bailey') || rng.fork('compound').chance(0.55)) {
        const { levels, entrance } = complexForm(compound, width, depth, rng, lot.wealth, catalogue ? culture : undefined);
        return result(levels, entrance);
      }
    } else if (variant === compound) notes.push(t('Parcelle trop petite pour cet ensemble (32 × 36 m minimum). Forme compacte retenue.', 'Plot too small for this group (32 × 36 m minimum). Compact form used.'));
  }
  if (variant === 'lot.long') width = Math.max(minW, width * 0.68);
  if (variant === 'lot.wide') depth = Math.max(minD, depth * 0.65);
  if (family === 'gate') {
    const levels = gate(width, depth, rng);
    if (catalogue && variant === 'auto' && rng.chance(0.7)) {
      const guards = levels[0].parts.filter((p, i) => i !== 1);
      const turrets = rng.chance(0.55) ? guards : [guards[rng.int(0, 1)]];
      levels.push(level(turrets.map(p => ({ ...part(structuredClone(p)), program: 'tower' }))));
    }
    return result(levels);
  }

  const open = () => {
    const setback = rng.fork('open-site');
    const w = varyOpenSite ? width * setback.range(0.78, 0.98) : width;
    const h = varyOpenSite ? depth * setback.range(0.78, 0.98) : depth;
    if (catalogue && variant === 'auto') {
      const l = level([{ ...part(openBoundary(w, h, roundSites.has(family), setback)), roof: 'none' }]);
      l.windows = 'none';
      return result([l], { x: 0, y: h / 2 });
    }
    return result([siteLevel(w, h, variant === 'site.round' || (variant !== 'site.rect' && roundSites.has(family)))], { x: 0, y: h / 2 });
  };
  // The slipways have an open floor plan, but are roofed like MU's
  // slip-shed and mould-loft. Keep the existing seeded layout stream.
  if (family === 'shipyard' && !variant.startsWith('site.')) {
    const port = rng.fork('slipways');
    const timber = rng.fork('shed-roofs');
    const slip = utilityForms.roles['slip-shed'],
      loft = utilityForms.roles['mould-loft'];
    const draw = ([low, high]: number[]) => tenth(timber.range(low, high));
    const x = width * 0.48,
      y = depth * 0.48;
    const dock = (l: number, r: number, a: number, b: number, profile: { roof: string; pitch: number[] } = slip): Part => ({ ...part(rectangle({ x: tenth(l), y: tenth(a) }, { x: tenth(r), y: tenth(b) })), roof: profile.roof as Part['roof'], pitch: draw(profile.pitch) });
    const parts: Part[] = [];
    if (Math.min(width, depth) < 15) {
      parts.push(dock(-x, x, -y, y));
    } else {
      const quay = tenth(y * port.range(0.18, 0.51));
      const max = Math.min(4, Math.floor((2 * x) / 5.5));
      const count = 1 + (disposition(role, culture, seed) % max);
      const gap = count === 1 ? 0 : port.range(1.3, 2.25);
      const span = count === 1 ? x * port.range(0.65, 1.33) : (2 * x + gap) / count - gap;
      parts.push(dock(-x, x, quay, y, loft));
      for (let i = 0; i < count; i++) {
        const left = count === 1 ? port.pick([-x, -span / 2, x - span]) : -x + i * (span + gap);
        parts.push(dock(left, left + span, -y * port.range(0.5, 1), quay));
      }
    }
    const l = level(parts, draw(slip.eave.m));
    l.windows = 'none';
    l.wallMaterial = slip.wall;
    return result([l], { x: 0, y: tenth(y) }, true);
  }
  if (site && (!form || variant.startsWith('site.'))) return open();
  if (form === 'defence.keep') {
    // At 30 m the native keep becomes a full bailey. Keep a yard on larger lots.
    width = Math.min(width, 28);
    depth = Math.min(depth, 32);
  }
  if (role === 'worship.church' || (form === 'worship.parish' && role.includes('chapel'))) width = Math.min(width, 12);
  if (smallHome.test(role)) {
    width = Math.min(width, 10);
    depth = Math.min(depth, 12);
  }
  const towerForm = catalogue && variant === 'auto' && family === 'watch' && !roundRoles.has(role);
  const round = (towerForm && rng.fork('tower-foot').chance(0.45)) || variant === 'tower.round' || (variant !== 'tower.square' && roundRoles.has(role));
  const customTower = towerForm || variant.startsWith('tower.') || (round && !smallHome.test(role));
  try {
    if (form) {
      const { urbanFreePlot } = await import('../../../../rust/bridge/urbanFreePlot');
      const building = await urbanFreePlot({ role: form, culture, width, depth, wealth: lot.wealth, seed: key, ...(smallHome.test(role) && { overrides: { floors: 1 } }) });
      if (form !== role) notes.push(t(`Forme MU adaptée de « ${form} ».`, `MU form adapted from “${form}”.`));
      if (customTower) {
        const source = building.parts.find(p => programme(p.label) === 'tower') ?? building.parts[0];
        const levels = tower(width, depth, round, rng, source);
        if (towerForm && levels.length >= 2) {
          const cap = rng.fork('turret');
          const size = Math.min(width, depth);
          if (size >= 9 && cap.chance(0.65)) {
            const broad = part(box(size, Math.min(depth, size + 2)), levels[0].parts[0]);
            broad.roof = 'flat';
            broad.pitch = 0;
            levels[0].parts = [broad];
          }
          if (cap.chance(0.5) && levels.length < 10) levels.push(level([part(structuredClone(levels.at(-1)!.parts[0]), levels.at(-1)!.parts[0])]));
        }
        return result(levels);
      }
      if (round && smallHome.test(role)) {
        const home = part(circle(origin, Math.min(width, depth) * rng.range(0.31, 0.47), 16));
        home.roof = role === 'ger' ? 'tent' : 'cone';
        home.pitch = role === 'ger' ? 22 : 42;
        return result([level([home], 2.4)]);
      }
      if (building.floors > 32 && !site) notes.push(t('Hauteur limitée aux 32 niveaux de l’atelier.', 'Height limited to the workshop’s 32 levels.'));
      if (form === 'worship.parish' && role.includes('chapel')) {
        // Country chapel: keep the MU nave and sanctuary, omit the parish tower.
        const parts = building.parts.filter(p => ['nave', 'choir'].includes(programme(p.label) ?? ''));
        if (parts.some(p => programme(p.label) === 'nave')) building.parts = parts;
      }
      const levels = storeysOf(building, site, family === 'shipyard');
      // Individually valid stands may meet at a single point after rounding.
      // Both the 3D slab and the interior worker need a valid combined site.
      if (site && levels[0].parts.length > 1) {
        try {
          combine(levels[0].parts, [], 'union');
        } catch {
          const ground = siteLevel(width, depth, roundSites.has(family));
          const shells = combine(
            building.parts.map(b => b.shape),
            [],
            'union',
          );
          if (!shells.length) throw Error('Empty site');
          ground.parts = shells.map(s => ({ ...part(s), roof: 'none' }));
          notes.push(t('Emprise du site conservée, gradins réunis.', 'Site footprint kept, terraces merged.'));
          return result([ground]);
        }
      }
      if (family === 'fort') {
        const front = levels[0].parts.filter(p => p.program === 'rampart').flatMap(p => p.outer.map(q => q.y));
        if (front.length) return result(levels, { x: 0, y: Math.max(...front) });
      }
      return result(levels);
    }
  } catch {
    notes.push(site ? t('Emprise du site simplifiée sur cette parcelle.', 'Site footprint simplified on this plot.') : t('Forme urbaine indisponible sur cette parcelle.', 'Town form unavailable on this plot.'));
  }
  if (site) return open();
  if (family === 'fort' && form !== 'defence.keep') {
    notes.push(t('Plan du château européen adapté.', 'European castle plan adapted.'));
    return castle();
  }
  notes.push(t('Emprise simplifiée pour cette fonction.', 'Footprint simplified for this use.'));
  if (family === 'watch' || customTower || family === 'fort') {
    const levels = tower(width, depth, round, rng);
    if (family === 'fort') levels.forEach(l => (l.parts[0].program = 'keep'));
    return result(levels);
  }
  return result(simpleBuilding(role, width, depth, rng, lot.wealth));
}
