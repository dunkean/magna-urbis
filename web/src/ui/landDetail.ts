import { polygonArea, type Polygon } from '../gen/core/geom';
import type { LandArea, LandUseLayer, World } from '../gen/types';
import type { ForestOccupation, LandDetail } from '../../../rust/bridge/terrainForest';
import { fillRings, rasterSide } from './forestOccupation';
import { riceBasins } from './riceBasins';
import { cultureEra } from '../gen/options';
import { orchardAxis, rowAngleByte, rowDirection } from '../render/orchardRows';
import { LAND_CLASSES, ROW_LEVEL_SHIFT, fungalStageLevel, isLandClass, rowSpacingLevel, rowSpacingOfLevel, type LandClass } from '../render/style/landClasses';
const details = new WeakMap<LandUseLayer, Map<string, LandDetail | undefined>>();

/**
 * Crop positions on the shader's field ramp (`landFieldTone`), hue running one way along it: freshly turned soil,
 * plough, grey-brown fallow, stubble, wheat (gold when ripe), barley, rapeseed and sunflower (yellow in season only),
 * the grey-green of rye, oats, clover, beans.
 */
const CROP_TONES = [0, 0.07, 0.14, 0.21, 0.32, 0.43, 0.53, 0.61, 0.7, 0.79, 0.89, 1] as const;
/** Spread of the strips of a holding around its crop: a quarter of the gap to the next stop; the yellow crops stay
 * on theirs, so a rapeseed strip never takes the sunflower's tone. */
const CROP_SPREAD = [0.02, 0.02, 0.02, 0.025, 0.025, 0.025, 0.008, 0.008, 0.02, 0.025, 0.025, 0.025] as const;
/**
 * Shares by agrarian tradition, in the order of CROP_TONES. Diversity stays discreet: the culture of the place shifts
 * the mosaic (more stubble, fallow and turned soil in dry traditions, more oats, clover and beans in wet and northern
 * ones, more wheat around the Mediterranean), with a few percent of rapeseed or sunflower where they are grown.
 */
const SHARES: Record<string, readonly number[]> = {
  //            turned plough fallow stubble wheat barley rape   sun    rye    oats  clover beans
  european: [0, 0.1, 0, 0.1, 0.28, 0.19, 0.03, 0, 0, 0.19, 0.03, 0.08],
  northern: [0.02, 0.08, 0.03, 0.08, 0.16, 0.2, 0.04, 0, 0.08, 0.2, 0.04, 0.07],
  mediterranean: [0.03, 0.09, 0.04, 0.14, 0.35, 0.18, 0, 0.03, 0, 0.08, 0.02, 0.04],
  levant: [0.04, 0.1, 0.05, 0.18, 0.28, 0.2, 0, 0.02, 0, 0.07, 0.02, 0.04],
  monsoon: [0.02, 0.06, 0.04, 0.08, 0.14, 0.14, 0.04, 0, 0, 0.24, 0.04, 0.2],
  southAsia: [0.03, 0.08, 0.04, 0.12, 0.2, 0.14, 0.04, 0.02, 0, 0.17, 0.04, 0.12],
  aridSouthAsia: [0.05, 0.1, 0.06, 0.2, 0.24, 0.18, 0.03, 0, 0, 0.08, 0.02, 0.04],
  highland: [0.03, 0.1, 0.04, 0.1, 0.12, 0.32, 0.02, 0, 0.06, 0.15, 0.02, 0.04],
  mesoamerican: [0.03, 0.1, 0.05, 0.12, 0.12, 0.12, 0, 0.02, 0, 0.22, 0.02, 0.2],
  andean: [0.03, 0.1, 0.04, 0.1, 0.13, 0.24, 0, 0, 0.02, 0.18, 0.02, 0.14],
  savanna: [0.06, 0.12, 0.08, 0.22, 0.16, 0.18, 0, 0.02, 0, 0.1, 0, 0.06],
  ethiopian: [0.04, 0.1, 0.04, 0.13, 0.25, 0.26, 0, 0, 0, 0.1, 0.02, 0.06],
  nile: [0.03, 0.09, 0.03, 0.12, 0.32, 0.2, 0, 0, 0, 0.09, 0.06, 0.06],
  steppe: [0.04, 0.1, 0.06, 0.18, 0.2, 0.25, 0, 0.03, 0.02, 0.1, 0, 0.02],
  wetland: [0.02, 0.06, 0.04, 0.08, 0.14, 0.14, 0.02, 0, 0, 0.26, 0.04, 0.2],
  pacific: [0.03, 0.1, 0.04, 0.1, 0.14, 0.14, 0, 0, 0, 0.24, 0.02, 0.19],
  american: [0, 0.1, 0.02, 0.1, 0.28, 0.16, 0.02, 0.04, 0, 0.18, 0.03, 0.07],
};
/** Agrarian tradition of each culture id (urban/cultures*.ts and the Rust catalogue); others farm the European way. */
const TRADITION: Record<string, string> = Object.fromEntries(
  Object.entries({
    northern: ['hanseatic', 'russian-kremlin', 'slavic-gord', 'rynek-town', 'flemish-cloth-town', 'barbarian', 'barbarian-celtic', 'barbarian-norse', 'norse-ringfort', 'celtic-oppidum', 'dwarven', 'giant-hold'],
    mediterranean: ['roman-core', 'italian-comune', 'byzantine-greek', 'venetian-lagoon', 'al-andalus', 'bastide', 'caucasian-highland'],
    levant: ['medina', 'ottoman', 'persian', 'mesopotamian', 'levantine-tell', 'ksar-oasis', 'oasis-caravan', 'hadhrami-tower'],
    monsoon: ['chinese', 'japanese-jokamachi', 'korean', 'vietnamese-citadel', 'khmer', 'bagan', 'javanese-courts', 'stilt-town'],
    southAsia: ['indian-temple', 'dravidian-temple', 'newar'],
    aridSouthAsia: ['rajput-fort', 'indus-planned'],
    highland: ['himalayan-terraces', 'tibetan-monastery'],
    mesoamerican: ['aztec', 'maya', 'mississippian', 'native-iroquoian', 'native-pueblo', 'guarani-village'],
    andean: ['inca'],
    savanna: ['sahel', 'hausa-kano', 'yoruba', 'great-zimbabwe', 'kraal', 'swahili-bazaar', 'swahili-stone', 'swahili-stone-town'],
    ethiopian: ['ethiopian-highland'],
    nile: ['egyptian-planned', 'nubian-fortified'],
    steppe: ['mongol-ordu', 'nomad-camp', 'native-plains', 'siberian-camp', 'inuit-camp', 'pnw-plank-village', 'budj-bim'],
    wetland: ['lizardfolk-swamp'],
    pacific: ['maori-pa'],
    american: ['american-grid'],
  }).flatMap(([tradition, ids]) => ids.map(id => [id, tradition])),
);
/** The climate shifts the same mosaic: dry biomes leave more stubble and turned soil, wet and cold ones more green. */
const BIOME_SHIFT: Record<string, readonly number[]> = {
  desert: [1.3, 1.3, 1.4, 1.4, 1, 1, 0.8, 1.2, 0.8, 0.6, 0.5, 0.5],
  steppe: [1.2, 1.2, 1.3, 1.3, 1, 1, 0.9, 1.3, 1, 0.75, 0.6, 0.65],
  forest: [0.9, 0.95, 0.9, 0.9, 0.9, 1, 1.1, 0.6, 1.2, 1.15, 1.1, 1.1],
  tundra: [0.9, 0.95, 0.9, 0.9, 0.8, 1.05, 0.9, 0.2, 1.4, 1.25, 1, 1.1],
  tropical: [0.9, 0.9, 0.9, 0.85, 0.85, 0.95, 0.8, 1, 0.6, 1.2, 1.2, 1.3],
};
type Crops = readonly (readonly [tone: number, share: number, spread: number])[];
const cropTables = new Map<string, Crops>();
/** Crop table of a culture and biome; temperate tables are used as written, others renormalised. */
function cropsOf(culture: string | undefined, biome: string | undefined): Crops {
  // A culture of a modern era farms like the listed modern one, whatever its id (gen/options cultureEra).
  const tradition = TRADITION[culture ?? ''] ?? (cultureEra(culture) === 'modern' ? 'american' : 'european'),
    shift = BIOME_SHIFT[biome ?? ''],
    key = `${tradition}:${shift ? biome : ''}`;
  let crops = cropTables.get(key);
  if (!crops) {
    const shares = SHARES[tradition].map((share, i) => share * (shift?.[i] ?? 1)),
      total = shift ? shares.reduce((a, b) => a + b, 0) : 1;
    crops = CROP_TONES.map((tone, i) => [tone, shares[i] / total, CROP_SPREAD[i]] as const);
    cropTables.set(key, crops);
  }
  return crops;
}
/** Crop position of a vineyard's soil: stubble-coloured, past the plough lines and short of the crop plants. */
const VINEYARD_SOIL = 0.21;
/** Share of the strips of a holding sown apart from it: the open-field mosaic. */
const STRAY_STRIP = 0.2;
/** Metres of edge distance held by the alpha channel at fine resolution; the shader reads the same range. */
const LAND_EDGE_RANGE = 6;
// This world texture needs at least two texels across a typical crop band.
const MAX_STRIP_CELL = 6;

/** A row of thin strips needs a sample on either side of each boundary and
 * one interior sample. Otherwise the two borders collapse into a scalloped
 * dirt band. Keep the parent parcel's crop, angle and outline in that case.
 * The area-weighted breadth ignores small clipped tips of a wide field. */
function readableStrips(area: LandArea, cell: number): boolean {
  if (cell > MAX_STRIP_CELL || !area.strips?.length) return false;
  if (area.kind !== 'field' || area.landClass || cell <= 1) return true;
  let total = 0,
    narrow = 0;
  for (const ring of area.strips) {
    const size = Math.abs(polygonArea(ring));
    let perimeter = 0;
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
      perimeter += Math.hypot(ring[i].x - ring[j].x, ring[i].y - ring[j].y);
    }
    total += size;
    if (2 * size < 3 * cell * perimeter) narrow += size;
  }
  return total > 0 && narrow < total * 0.5;
}
/** The range grows with the texel (2.5 texels) on large maps: a fixed 6 m saturated within one 30 m texel, so the
 * zero line fell back to a staircase and the shader could not find the inside of a holding (landDetailRange). */
const edgeRange = (cell: number): number => Math.max(LAND_EDGE_RANGE, 2.5 * cell);
const DETAILED = new Set<LandArea['kind']>(['field', 'orchard', 'garden']);

const mix32 = (value: number): number => {
  let h = Math.imul(value ^ (value >>> 16), 0x7feb352d);
  h = Math.imul(h ^ (h >>> 15), 0x846ca68b);
  return (h ^ (h >>> 16)) >>> 0;
};
const unit = (value: number): number => mix32(value) / 4294967296;
function pickCrop(crops: Crops, u: number): readonly [tone: number, share: number, spread: number] {
  let sum = 0;
  for (const crop of crops) {
    sum += crop[1];
    if (u < sum) return crop;
  }
  return crops[crops.length - 1];
}

/** A place whose culture farms the holdings around it: a settlement (with its built radius) or a farmstead. */
interface LandPlace {
  x: number;
  y: number;
  r?: number;
  culture?: string;
}
/** Cultures of the places of a map; land-use farmsteads always count. `culture` is the map's own, used far from all;
 * `biome` (World options) shifts the shares with the climate. */
export interface LandCultures {
  culture?: string;
  biome?: string;
  places?: LandPlace[];
}
export const worldLandCultures = (world: Pick<World, 'settlements' | 'options'>): LandCultures => ({ culture: world.options?.culture, biome: world.options?.biome, places: (world.settlements ?? []).map(s => ({ x: s.center.x, y: s.center.y, r: s.radius, culture: s.culture })) });
const culturesKey = (cultures: LandCultures | undefined): string => (!cultures ? '' : `${cultures.culture ?? ''}|${cultures.biome ?? ''}|${(cultures.places ?? []).map(p => `${Math.round(p.x)},${Math.round(p.y)},${Math.round(p.r ?? 0)},${p.culture ?? ''}`).join(';')}`);
/** Culture of the nearest place: settlements count from their built edge, farmsteads through a bucket grid. */
function cultureResolver(landuse: LandUseLayer, cultures: LandCultures | undefined): (x: number, y: number) => string | undefined {
  const towns = (cultures?.places ?? []).filter(p => p.culture);
  const farms = landuse.farmsteads.filter(f => f.culture);
  const size = 400,
    buckets = new Map<string, typeof farms>();
  let k0 = Infinity,
    k1 = -Infinity,
    l0 = Infinity,
    l1 = -Infinity;
  for (const farm of farms) {
    const i = Math.floor(farm.pos.x / size),
      j = Math.floor(farm.pos.y / size),
      key = `${i},${j}`;
    k0 = Math.min(k0, i);
    k1 = Math.max(k1, i);
    l0 = Math.min(l0, j);
    l1 = Math.max(l1, j);
    const list = buckets.get(key);
    if (list) list.push(farm);
    else buckets.set(key, [farm]);
  }
  return (x, y) => {
    let best = Infinity,
      culture = cultures?.culture;
    for (const town of towns) {
      const d = Math.max(0, Math.hypot(town.x - x, town.y - y) - (town.r ?? 0));
      if (d < best) {
        best = d;
        culture = town.culture;
      }
    }
    if (!farms.length) return culture;
    const ci = Math.floor(x / size),
      cj = Math.floor(y / size);
    const reach = Math.max(Math.abs(ci - k0), Math.abs(ci - k1), Math.abs(cj - l0), Math.abs(cj - l1));
    // Cells of ring k + 1 lie at least k cells away: stop once the best place is closer.
    for (let k = 0; k <= reach && best > (k - 1) * size; k++) {
      for (let j = cj - k; j <= cj + k; j++)
        for (let i = ci - k; i <= ci + k; i++) {
          if (Math.max(Math.abs(i - ci), Math.abs(j - cj)) !== k) continue;
          for (const farm of buckets.get(`${i},${j}`) ?? []) {
            const d = Math.hypot(farm.pos.x - x, farm.pos.y - y);
            if (d < best) {
              best = d;
              culture = farm.culture;
            }
          }
        }
    }
    return culture;
  };
}
/** The crop positions of a holding and of each of its strips: the one decomposition the ground raster (Satellite, Painted
 * satellite, Painted map) and the vector strip tints (scene.ts, Parchment) share. */
export interface HoldingCrops {
  tone: number;
  strips: readonly number[];
}
const cropDecks = new WeakMap<LandUseLayer, Map<string, Map<LandArea, HoldingCrops>>>();

/** Crop positions of the detailed holdings (fields, orchards, gardens) of a land use, by area. Cached per layer and cultures. */
export function holdingCrops(landuse: LandUseLayer, cultures?: LandCultures): Map<LandArea, HoldingCrops> {
  let decks = cropDecks.get(landuse);
  if (!decks) cropDecks.set(landuse, (decks = new Map()));
  const key = culturesKey(cultures),
    known = decks.get(key);
  if (known) return known;
  const deck = new Map<LandArea, HoldingCrops>(),
    cultureAt = cultureResolver(landuse, cultures);
  landuse.areas
    .filter(area => DETAILED.has(area.kind))
    .forEach((area, order) => {
      const index = area.rank ?? order;
      // The treads of one hillside carry one crop at slightly different stages.
      // Keep them within the green part of both ramps, away from stray cereal strips.
      if (area.landClass === 'terrace') {
        const tone = 0.79 + 0.14 * unit(index * 2 + 1);
        const strips = (area.strips ?? []).map((_, k) => tone + 0.09 * (unit(index * 8191 + k + 2) - 0.5));
        deck.set(area, { tone, strips });
        return;
      }
      let cx = 0,
        cy = 0;
      for (const p of area.poly) {
        cx += p.x;
        cy += p.y;
      }
      const crops = cropsOf(cultureAt(cx / area.poly.length, cy / area.poly.length), cultures?.biome);
      const [base, , spread] = pickCrop(crops, unit(index * 2 + 1));
      // A garden's crop is jittered like a strip: with its direction it gives each plot its own identity in the shader.
      // A vineyard's ground is bare soil between its vine rows (landClass.glsl): the crop position between plough and stubble
      // (0.21) draws neither furrows nor the painted map's crop plants (paintedGround.glsl plough < 0.2, plants > 0.25).
      const tone = area.landClass === 'vineyard' ? VINEYARD_SOIL : area.kind === 'garden' ? Math.min(1, Math.max(0, base + (unit(index * 2 + 2) * 2 - 1) * spread)) : base;
      const strips = (area.strips ?? []).map((_, k) => {
        const salt = index * 8191 + k * 2 + 1;
        return unit(salt) < STRAY_STRIP ? pickCrop(crops, unit(salt + 1))[0] : Math.min(1, Math.max(0, base + (unit(salt + 1) * 2 - 1) * spread));
      });
      deck.set(area, { tone, strips });
    });
  decks.set(key, deck);
  if (decks.size > 4) decks.delete(decks.keys().next().value!);
  return deck;
}

/** The colour band of a crop position, as the painted ground groups them (paintedGround.glsl): 0 turned soil, plough and
 * fallow; 1 stubble, wheat and barley; 2 rapeseed, sunflower and rye; 3 oats, clover and beans. */
export const cropBand = (crop: number): 0 | 1 | 2 | 3 => ((crop >= 0.19 ? 1 : 0) + (crop >= 0.48 ? 1 : 0) + (crop >= 0.71 ? 1 : 0)) as 0 | 1 | 2 | 3;

/**
 * Rasterises the holdings of the rural land use for the satellite ground: the shader draws crops, furrows and
 * balks from it, so fields keep their real strips and directions without any vector overlay.
 * RGBA8: crop position, row angle modulo π, signed distance to the holdings' outer limit, and signed
 * distance to the nearest strip edge. Both distances use .5 + d / 2 R, with R = edgeRange(cell)
 * and positive values inside. Crop and angle extend just beyond the footprint for filtering.
 * Deterministic: same layer and cultures, same bytes.
 */
export function landDetail(landuse: LandUseLayer, cultures?: LandCultures, maxN = 3072, minCell = 1): LandDetail | undefined {
  let entries = details.get(landuse);
  if (!entries) {
    entries = new Map();
    details.set(landuse, entries);
  }
  const key = `1:${maxN}:${minCell}:${culturesKey(cultures)}`;
  if (entries.has(key)) return entries.get(key);
  const result = buildLandDetail(landuse, cultures, maxN, minCell);
  entries.set(key, result);
  if (entries.size > 4) entries.delete(entries.keys().next().value!);
  return result;
}
function buildLandDetail(landuse: LandUseLayer, cultures: LandCultures | undefined, maxN: number, minCell: number): LandDetail | undefined {
  const areas = landuse.areas.filter(area => DETAILED.has(area.kind));
  let minX = Infinity,
    minY = Infinity,
    maxX = -Infinity,
    maxY = -Infinity;
  for (const area of areas)
    for (const p of area.poly) {
      minX = Math.min(minX, p.x);
      minY = Math.min(minY, p.y);
      maxX = Math.max(maxX, p.x);
      maxY = Math.max(maxY, p.y);
    }
  if (!(maxX > minX && maxY > minY)) return undefined;
  const side = Math.max(maxX - minX, maxY - minY),
    cell = Math.max(minCell, side / (maxN - 4)),
    n = rasterSide(Math.ceil(side / cell) + 4, maxN);
  const x = (Math.floor(minX / cell) - 2) * cell,
    y = (Math.floor(minY / cell) - 2) * cell;
  const R = edgeRange(cell);
  const owner = new Uint32Array(n * n),
    edge = new Float32Array(n * n).fill(R),
    crop: number[] = [0],
    angle: number[] = [0];
  // Exact distance to a segment: refresh only the texels of its capsule of radius `reach` (only d < reach can
  // lower `target`). Row by row, the texel centres within reach of the segment lie within reach in x of the part of
  // the segment whose y is within reach of the row: a superset of the capsule, so the result is exact.
  const stampSegment: SegmentStamp = (target, a, b, reach) => {
    const dx = b.x - a.x,
      dy = b.y - a.y,
      length2 = dx * dx + dy * dy;
    const j0 = Math.max(0, Math.floor((Math.min(a.y, b.y) - reach - y) / cell - 0.5)),
      j1 = Math.min(n - 1, Math.ceil((Math.max(a.y, b.y) + reach - y) / cell - 0.5));
    for (let j = j0; j <= j1; j++) {
      const yc = y + (j + 0.5) * cell;
      // Segment parameters with |a.y + t dy - yc| <= reach.
      let t0 = 0,
        t1 = 1;
      if (dy !== 0) {
        const u = (yc - reach - a.y) / dy,
          v = (yc + reach - a.y) / dy;
        t0 = Math.max(0, Math.min(u, v));
        t1 = Math.min(1, Math.max(u, v));
        if (t0 > t1) continue;
      } else if (Math.abs(a.y - yc) > reach) continue;
      const xa = a.x + t0 * dx,
        xb = a.x + t1 * dx;
      const i0 = Math.max(0, Math.floor((Math.min(xa, xb) - reach - x) / cell - 0.5)),
        i1 = Math.min(n - 1, Math.ceil((Math.max(xa, xb) + reach - x) / cell - 0.5));
      const py = yc - a.y,
        row = j * n;
      for (let i = i0; i <= i1; i++) {
        const px = x + (i + 0.5) * cell - a.x,
          t = length2 ? Math.max(0, Math.min(1, (px * dx + py * dy) / length2)) : 0;
        const qx = px - t * dx,
          qy = py - t * dy,
          d2 = qx * qx + qy * qy,
          at = row + i,
          e = target[at];
        if (d2 < e * e) target[at] = Math.sqrt(d2);
      }
    }
  };
  const stamp = (ring: Polygon): void => {
    for (let k = 0; k < ring.length; k++) stampSegment(edge, ring[k], ring[(k + 1) % ring.length], R);
  };
  let next = 1;
  // A holding under its strips only shows in the slivers between them: those take the neighbouring strip.
  const under = new Set<number>();
  // Rice stores a discrete planting phase. Preserve its key for signed boundary filtering.
  const ricePlots = new Set<number>();
  const outlines: Polygon[] = [];
  const paint = (rings: Polygon[], tone: number, direction: number, hidden = false): void => {
    const id = next++;
    crop[id] = tone;
    angle[id] = direction;
    if (hidden) under.add(id);
    fillRings(rings, x, y, cell, n, (from, to) => owner.fill(id, from, to));
    rings.forEach(stamp);
  };
  const decks = holdingCrops(landuse, cultures);
  for (const area of areas) {
    const { tone, strips } = decks.get(area)!,
      direction = rowDirection(area);
    const rings = [area.poly, ...(area.holes ?? [])];
    outlines.push(...rings);
    if (area.landClass === 'paddy' && area.poly.length >= 3) {
      const period = rowSpacingOfLevel('paddy', rowSpacingLevel('paddy', area.rowSpacing));
      const basin = riceBasins(area.poly, direction, period, cell, (phase, axis) => {
        const id = next++;
        ricePlots.add(id);
        crop[id] = phase;
        angle[id] = axis;
        return id;
      });
      fillRings(rings, x, y, cell, n, (from, to) => {
        const row = Math.floor(from / n);
        const py = y + (row + 0.5) * cell;
        for (let i = from; i < to; i++) owner[i] = basin(x + (i - row * n + 0.5) * cell, py, edge, i);
      });
      rings.forEach(stamp);
      continue;
    }
    const bands = readableStrips(area, cell) ? area.strips : undefined;
    paint(rings, tone, direction, !!bands?.length);
    bands?.forEach((strip, k) => paint([strip], strips[k], direction));
  }
  const limit = holdingLimits(owner, outlines, stampSegment, x, y, cell, n, R);
  const rgba = new Uint8Array(n * n * 4),
    scale = 127.5 / R;
  const angleByte = angle.map(rowAngleByte),
    tone = crop.map(c => Math.round(c * 255));
  // Crops meet at the true edge: a texel across from another strip takes its share, so filtering draws a straight line.
  // Only on fine rasters: on a coarse one the shader reads each holding from its inside (landDetailInside) and a shared
  // texel would spread an in-between crop tone over tens of metres, a ring around every field.
  const blendAcross = R <= LAND_EDGE_RANGE;
  const across = (i: number, id: number): number => {
    for (const step of [1, -1, n, -n, n + 1, n - 1, 1 - n, -1 - n]) {
      const other = owner[i + step];
      if (other && other !== id) return other;
    }
    return 0;
  };
  // Unowned texels next to a holding take its crop and direction (two rings): filtering at the outer limit of the
  // fields then mixes crops, never a crop with the zero byte, which drew a dark rim around every field.
  let grown = owner;
  for (let pass = 0; pass < 2; pass++) {
    const step = grown.slice();
    for (let j = 1; j < n - 1; j++)
      for (let i = 1; i < n - 1; i++) {
        const at = j * n + i;
        if (grown[at] || edge[at] >= 2 * cell) continue;
        for (const k of [1, -1, n, -n]) {
          const id = grown[at + k];
          if (id) {
            step[at] = id;
            break;
          }
        }
      }
    grown = step;
  }
  let hash = 0x811c9dc5;
  for (let i = 0, o = 0; i < n * n; i++, o += 4) {
    const id = owner[i];
    if (!id) {
      const near = grown[i];
      if (!near && edge[i] >= R) continue;
      if (near) {
        rgba[o] = tone[near];
        rgba[o + 1] = angleByte[near];
      }
      rgba[o + 2] = Math.min(127, Math.round(127.5 - limit[i] * scale));
      rgba[o + 3] = Math.max(0, Math.min(127, Math.round(127.5 - edge[i] * scale)));
      continue;
    }
    const other = (under.has(id) || (blendAcross && edge[i] < cell && !ricePlots.has(id))) && i > n && i < n * n - n - 1 ? across(i, id) : 0;
    rgba[o] = !other ? tone[id] : under.has(id) ? tone[other] : Math.round(tone[id] + (under.has(other) ? 0 : (tone[other] - tone[id]) * 0.5 * (1 - edge[i] / cell)));
    rgba[o + 1] = angleByte[id];
    rgba[o + 2] = Math.max(128, Math.round(127.5 + limit[i] * scale));
    rgba[o + 3] = Math.max(128, Math.round(127.5 + edge[i] * scale));
    hash = Math.imul(hash ^ id ^ i ^ (rgba[o] << 24) ^ (rgba[o + 1] << 8) ^ (rgba[o + 2] << 16) ^ rgba[o + 3], 0x01000193);
  }
  // Vineyards plant vines, not fruit trees (style/landClasses.ts plantsOrchardTrees): rows at their spacing as the class raster quantises it.
  const orchards = areas
    .filter(a => a.kind === 'orchard')
    .map(a => ({ poly: a.poly, holes: a.holes, along: orchardAxis(a), landClass: a.landClass, rowSpacing: isLandClass(a.landClass) ? rowSpacingOfLevel(a.landClass, rowSpacingLevel(a.landClass, a.rowSpacing)) : a.rowSpacing }));
  return { x, y, width: n * cell, n, rgba, orchards, classes: landClassRaster(landuse, cell <= MAX_STRIP_CELL), key: `land:${x}:${y}:${n * cell}:${n}:${(hash >>> 0).toString(36)}` };
}

/** Finest cell and largest side of the class raster: a class names a whole area, its marks are drawn by the shader. */
const CLASS_CELL = 2;
const CLASS_MAX_N = 2048;
/**
 * The refined land-use class of each texel over the areas that carry one: R8, the low five bits 1 + index in
 * style/landClasses.ts LAND_CLASSES (0 none), the top three the area's row spacing level (rowSpacingLevel, 0 the class
 * period; a fungal grove's cutting stage, fungalStageLevel). The GPU ground (landClass.glsl) gives each class its material, rows at the parcel's spacing. Nearest texel, no mips.
 */
export function landClassRaster(landuse: LandUseLayer, stripsRasterized = true): LandDetail['classes'] {
  const areas = landuse.areas.filter(area => isLandClass(area.landClass));
  let minX = Infinity,
    minY = Infinity,
    maxX = -Infinity,
    maxY = -Infinity;
  for (const area of areas)
    for (const p of area.poly) {
      minX = Math.min(minX, p.x);
      minY = Math.min(minY, p.y);
      maxX = Math.max(maxX, p.x);
      maxY = Math.max(maxY, p.y);
    }
  if (!(maxX > minX && maxY > minY)) return undefined;
  const side = Math.max(maxX - minX, maxY - minY),
    cell = Math.max(CLASS_CELL, side / (CLASS_MAX_N - 2)),
    n = Math.min(CLASS_MAX_N, Math.ceil(side / cell) + 2),
    x = (Math.floor(minX / cell) - 1) * cell,
    y = (Math.floor(minY / cell) - 1) * cell;
  const data = new Uint8Array(n * n);
  for (const area of areas) {
    // Terraces have no regular row spacing. Level 7 tells landClass.glsl to trace
    // the contour edges in land detail. Level 4 keeps the coarse fallback.
    const level = area.landClass === 'terrace' ? (stripsRasterized && area.strips?.length ? 7 : 4) : (fungalStageLevel(area) ?? rowSpacingLevel(area.landClass as LandClass, area.rowSpacing));
    const id = (LAND_CLASSES.indexOf(area.landClass as LandClass) + 1) | (level << ROW_LEVEL_SHIFT);
    fillRings([area.poly, ...(area.holes ?? [])], x, y, cell, n, (from, to) => data.fill(id, from, to));
  }
  // A lane or hedge narrower than a cell between two areas of one class leaves a dotted chain of lone texels: they take
  // the class of three or four of their sides, or the shader draws a ring of fence around each.
  for (let j = 1; j < n - 1; j++)
    for (let i = 1; i < n - 1; i++) {
      const at = j * n + i,
        l = data[at - 1],
        r = data[at + 1],
        u = data[at - n],
        d = data[at + n];
      if (l && l === r && (l === u || l === d)) data[at] = l;
      else if (u && u === d && (u === l || u === r)) data[at] = u;
    }
  return { x, y, width: n * cell, n, data };
}

/** Lowers `target` to the distance of the segment a-b on the texels within `reach` of it. */
type SegmentStamp = (target: Float32Array, a: Polygon[number], b: Polygon[number], reach: number) => void;

/**
 * Measure the actual outline on both sides of the boundary, independently of the strip edges.
 * Consecutive pieces exposed to ground outside the holdings are stamped as one segment.
 */
function holdingLimits(owner: Uint32Array, rings: readonly Polygon[], stampSegment: SegmentStamp, x: number, y: number, cell: number, n: number, reach: number): Float32Array {
  const outside = (px: number, py: number): boolean => {
    const i = Math.floor((px - x) / cell),
      j = Math.floor((py - y) / cell);
    return i < 0 || j < 0 || i >= n || j >= n || !owner[j * n + i];
  };
  const toLimit = new Float32Array(n * n).fill(reach),
    side = 0.75 * cell;
  for (const ring of rings)
    for (let k = 0; k < ring.length; k++) {
      const a = ring[k],
        b = ring[(k + 1) % ring.length],
        dx = b.x - a.x,
        dy = b.y - a.y,
        length = Math.hypot(dx, dy);
      if (!length) continue;
      const pieces = Math.ceil(length / cell),
        nx = (-dy / length) * side,
        ny = (dx / length) * side;
      let start = -1;
      for (let p = 0; p <= pieces; p++) {
        let outer = false;
        if (p < pieces) {
          const t = (p + 0.5) / pieces,
            mx = a.x + t * dx,
            my = a.y + t * dy;
          outer = outside(mx + nx, my + ny) || outside(mx - nx, my - ny);
        }
        if (outer && start < 0) start = p;
        else if (!outer && start >= 0) {
          const t0 = start / pieces,
            t1 = p / pieces;
          stampSegment(toLimit, { x: a.x + t0 * dx, y: a.y + t0 * dy }, { x: a.x + t1 * dx, y: a.y + t1 * dy }, reach);
          start = -1;
        }
      }
    }
  return toLimit;
}

/** The occupation of a land use with its holdings attached. */
export function withLandDetail(occupation: ForestOccupation | undefined, landuse: LandUseLayer, cultures?: LandCultures): ForestOccupation | undefined {
  return occupation && { ...occupation, detail: landDetail(landuse, cultures) };
}
