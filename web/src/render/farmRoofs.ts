/** Farmsteads and other isolated buildings of the land use (`world.landuse.farmsteads`, Rust `landuse/farms`) as city
 * buildings, so a natural ground paints them with the roof and wall code of the towns (cityCanvas `drawRoofedBuildings`
 * and `drawPlanRoofs`: massing faces, capped pan light, grain by cover and culture, weathering, snow, cast shadow).
 * Display only: a farm building is drawn from the massing the engine sends with it (`parts[j].massing`); without
 * one, its plan, roof kind, storeys and material become one massing piece, by the rules the town massing uses for
 * the same catalogue words (Rust `urban/massing.rs`, `material_style` and `tradition`).
 * Used by the map and its vector exports. */
import type { FarmBuilding, Farmstead, Polygon, Polyline, Settlement, Vec2, World } from '../gen/types';
import { polygonContains } from '../gen/core/geom';
import { placeholderUrban } from '../gen/settlements/merge';
import type { PlacedBuilding } from '../../../rust/bridge/urbanArchitecture';
import { sampleGrid } from '../gen/core/grid';
import { roofGrain } from './buildingMaterials';
import { buildCityBuildings } from './city/model/buildings';
import { paintBuildings, type BuildingPaints } from './city/model/paint';
import { planBuildingColors } from './cityBuildingPalette';
import type { Box, CityBuildings, CityPalette } from './city/model/contract';
import { drawRoofedBuildings, shapePath } from './roofPlanInk';
import { readMassing, type MassingPiece, type MassingRoof } from './cityMassing';
import { FARM_ENCLOSURES, FARM_PLATFORM_EARTH, farmBuildingRidge, farmEnclosureKind } from './farms';
import { farmId, farmSeed, farmTrees, unit } from './farmTrees';
import { mapGroundSnow } from './seasonPalette';
import type { UrbanBuildingAppearance } from './urbanBuildingStyle';
import { edgeDistance, farmPlatformSeat, footprintTerrain } from './city3d/terrainSeat';
import { RecordingContext } from './gpu/recorder';

const DWELLING = /house|dwell|cottage|hall|lodge|manor/;
/** Cover and wall a catalogue material asks for (undefined: keep the roof kind's cover, a plastered wall). */
function materialLook(material: string | undefined, pitched: boolean): [string | undefined, string | undefined] {
  switch (material) {
    case 'timber':
      return [undefined, 'timber'];
    case 'wood':
      return [pitched ? 'shingle' : undefined, 'wood'];
    case 'cedar-plank':
      return ['shingle', 'wood'];
    case 'brick':
      return [undefined, 'brick'];
    case 'steel':
      return ['metal', 'steel'];
    case 'stone':
    case 'granite':
    case 'marble':
      return [undefined, 'stone'];
    case 'dark-stone':
    case 'rock':
      return ['stone', 'stone'];
    case 'coral-stone':
      return ['plaster', 'coral'];
    case 'mud':
    case 'adobe':
    case 'earth':
    case 'rammed-earth':
      return ['earth', 'earth'];
    case 'thatch':
      return ['thatch', 'wood'];
    case 'reed':
    case 'wattle':
      return ['reed', 'wattle'];
    case 'bamboo':
      return ['bamboo', 'bamboo'];
    case 'palm':
      return ['palm', 'wood'];
    case 'turf':
      return ['turf', 'earth'];
    case 'hide':
      return ['hide', 'hide'];
    case 'felt':
    case 'fabric':
      return ['felt', 'hide'];
    case 'bark':
    case 'living-wood':
      return ['bark', 'wood'];
    case 'snow':
      return ['snow', 'plaster'];
    default:
      return [undefined, undefined];
  }
}
const area = (p: Polygon): number => {
  let s = 0;
  for (let i = 0, j = p.length - 1; i < p.length; j = i++) s += p[j].x * p[i].y - p[i].x * p[j].y;
  return Math.abs(s) / 2;
};
/** Pitch (degrees) a cover is laid at: steep thatch, low turf and plank roofs, low half-round tiles. */
const pitchOf = (cover: string, culture: string): number =>
  cover === 'thatch' || cover === 'reed' || cover === 'palm' ? 45 : cover === 'turf' || cover === 'shingle' || cover === 'bark' ? 32 : cover === 'slate' ? 40 : cover === 'tile' && roofGrain('tile', false, culture) !== 'tile' ? 24 : 38;

/** Massing piece of one farm building. */
function farmPiece(b: FarmBuilding, culture: string, tone: number): MassingPiece {
  const kind = b.roof,
    pitchedWood = kind === 'gable';
  const [roof, base]: [MassingRoof, string] =
    kind === 'gable'
      ? ['gable', b.material === 'stone' && roofGrain('tile', false, culture) === 'tile' ? 'slate' : 'tile']
      : kind === 'hip' || kind === 'tiled-hip' || kind === 'pagoda'
        ? ['hip', 'tile']
        : kind === 'dome'
          ? ['dome', 'plaster']
          : kind === 'barrel'
            ? ['barrel', 'plaster']
            : kind === 'thatch-round' || kind === 'conical'
              ? ['cone', 'thatch']
              : kind === 'pyramidal'
                ? ['pyramid', 'tile']
                : ['flat', 'earth'];
  const [matCover, matWall] = materialLook(b.material, pitchedWood),
    cover = matCover ?? base,
    wall = matWall ?? 'plaster';
  const floors = Math.max(1, Math.round(b.storeys ?? 1)),
    eave = kind === 'none' ? 1.2 : 0.4 + 2.7 * floors,
    side = Math.sqrt(area(b.poly));
  const line = roof === 'gable' || roof === 'hip' || roof === 'barrel' ? farmBuildingRidge(b) : null;
  let half = side / 2;
  if (b.poly.length === 4) half = Math.min(Math.hypot(b.poly[1].x - b.poly[0].x, b.poly[1].y - b.poly[0].y), Math.hypot(b.poly[2].x - b.poly[1].x, b.poly[2].y - b.poly[1].y)) / 2;
  const rise = roof === 'flat' ? 0 : roof === 'dome' || roof === 'barrel' ? half : Math.min(7, Math.tan((pitchOf(cover, culture) * Math.PI) / 180) * half);
  // A pitched roof without a ridge line (a plan that is not a quad, a square hip) rises to its centre.
  const shown: MassingRoof = (roof === 'gable' || roof === 'barrel') && !line ? 'hip' : roof;
  return { floors, eave_m: eave, rise_m: rise, roof: shown, ridges: line ? [[line[0].x, line[0].y, line[1].x, line[1].y]] : [], cover, wall, tone, ...(b.use === 'silo' ? { openings: 'none' } : {}) };
}

interface Placed {
  raiseYard: boolean;
  buildings: readonly PlacedBuilding[];
}
const placedFarms = new WeakMap<Farmstead, WeakMap<object, Placed>>();
/** The farm buildings of the land use as placed buildings carrying their massing. `altitude` gives the ground
 * height (m) that decides their snow; `ground`, what it is read from: a farm gives the same records back while both are the same. */
export function farmPlacedBuildings(farmsteads: readonly Farmstead[], altitude: (x: number, y: number) => number, raiseYard = true, ground?: object): PlacedBuilding[] {
  return farmsteads.flatMap(farm => {
    if (!ground) return placeFarm(farm, altitude, raiseYard);
    let held = placedFarms.get(farm);
    if (!held) placedFarms.set(farm, (held = new WeakMap()));
    let placed = held.get(ground);
    if (placed?.raiseYard !== raiseYard) held.set(ground, (placed = { raiseYard, buildings: placeFarm(farm, altitude, raiseYard) }));
    return placed.buildings;
  });
}
function placeFarm(f: Farmstead, altitude: (x: number, y: number) => number, raiseYard: boolean): PlacedBuilding[] {
  const out: PlacedBuilding[] = [],
    farm = farmId(f),
    seed = farmSeed(f);
  const culture = f.culture ?? '',
    sample = altitude(f.pos.x, f.pos.y),
    ground = Number.isFinite(sample) ? sample : 0;
  const platform = raiseYard ? f.plots?.find(p => p.kind === 'platform' && p.poly.length >= 3) : undefined;
  const platformGround = (platform && footprintTerrain([{ outer: platform.poly, holes: [] }], altitude)) ?? { low: ground, high: ground };
  const platformTop = platform ? farmPlatformSeat(platformGround, platform.heightM ?? 1.5) : undefined;
  const seatOnPlatform = (poly: Polygon): number | undefined => (platformTop !== undefined && platform && poly.every(p => polygonContains(platform.poly, p) || edgeDistance(platform.poly, p.x, p.y) < 1e-6) ? platformTop : undefined);
  const parts: FarmBuilding[] = f.parts?.length ? f.parts : f.buildings.map(poly => ({ poly, use: 'house', arch: '', roof: 'gable' as const }));
  parts.forEach((b, bi) => {
    if (b.poly.length < 3) return;
    const footprint = [{ outer: b.poly, holes: b.holes ?? [] }],
      tone = ((Math.imul(seed + bi + 1, 0x9e3779b1) >>> 8) & 0xffff) / 0xffff;
    // The engine's own massing of the building when it sends one piece the town painter can read (the same check
    // as for a town building: one piece per plan, eave height, roof kind); else the piece derived from the part.
    const sent = Array.isArray(b.massing) && readMassing({ massing: b.massing }, footprint) ? b.massing : undefined;
    const broken = b.ruin;
    const massing = broken ? [{ floors: 1, eave_m: broken.eave, rise_m: 0, roof: 'flat', ridges: [], cover: 'ruin', wall: broken.wall ?? cultureHouseLook(culture).wall, tone: broken.tone, tint: broken.tint, openings: 'none' }] : (sent ?? [farmPiece(b, culture, tone)]);
    const seat = seatOnPlatform(b.poly);
    // The farm's culture goes with every building: its roof grain (tile variant, thatch, shingles) and its palette
    // are those of a village of that culture.
    // A silhouette record like a town building's (no volumes of its own): the 2D plan reads its massing, the 3D
    // scene raises its volumes from the same massing on the terrain under its footprint (city3d/silhouette.ts).
    const [a, c] = [b.poly[0], b.poly[1]];
    out.push({
      id: `${farm}:${bi}`,
      parcel_id: farm,
      function: DWELLING.test(b.use) ? 'domestic' : 'warehouse',
      culture: { culture, pack: '', mode: 'historical_inspired', borrowing: null },
      recipe_id: 'silhouette',
      variant_id: b.use,
      sitePart: { use: b.use, form: b.use, passage: b.passage },
      transform: { origin: { x: f.pos.x, y: f.pos.y }, orientation_deg: (Math.atan2(c.y - a.y, c.x - a.x) * 180) / Math.PI },
      ground_z_m: seat ?? ground,
      footprint,
      roof_footprint: footprint,
      courtyards: [],
      circulation: [],
      entrance: { x: (a.x + c.x) / 2, y: (a.y + c.y) / 2 },
      access_id: '',
      volumes: [],
      useful_area_m2: 0,
      domestic_units: 0,
      structural_features: [],
      simplification: 'recipe_volumes',
      diagnostics: [],
      resolved: null,
      ...(broken && { historicalCondition: 'ruined' }),
      programme: { massing, ...(broken && { ruinSeed: broken.seed, state: 'ruined' }), ...(seat !== undefined ? { fixedFarmSeat: true } : {}), ...(f.cultivation === 'fungal' ? { fungalFarm: true } : {}) },
    } as unknown as PlacedBuilding);
  });
  const body = (id: string, use: string, poly: Polygon, piece: MassingPiece, seat?: number, form?: string): void => {
    const footprint = [{ outer: poly, holes: [] }],
      c = centreOf(poly),
      z = seat ?? altitude(c.x, c.y);
    out.push({
      id: `${farm}:${id}`,
      parcel_id: farm,
      function: 'warehouse',
      culture: { culture, pack: '', mode: 'historical_inspired', borrowing: null },
      recipe_id: 'silhouette',
      variant_id: use,
      ...(form ? { sitePart: { use, form } } : {}),
      transform: { origin: c, orientation_deg: 0 },
      ground_z_m: Number.isFinite(z) ? z : ground,
      footprint,
      roof_footprint: footprint,
      courtyards: [],
      circulation: [],
      entrance: c,
      access_id: '',
      volumes: [],
      useful_area_m2: 0,
      domestic_units: 0,
      structural_features: [],
      simplification: 'recipe_volumes',
      diagnostics: [],
      resolved: null,
      programme: { massing: [piece], ...(seat !== undefined ? { fixedFarmSeat: true } : {}) },
    } as unknown as PlacedBuilding);
  };
  const flat = (height: number, cover: string, wall: string, tint?: string): MassingPiece => ({ floors: 1, eave_m: height, rise_m: 0, roof: 'flat', ridges: [], cover, wall, tone: 0.5, tint });
  // Short pieces keep each run on its own terrain. Yard paths already have an opening at the gate.
  const enclosure = (id: string, use: string, path: Polyline, closed: boolean, width: number, piece: MassingPiece, form?: string): void => {
    const h = width / 2;
    for (let k = 0; k < path.length - (closed ? 0 : 1); k++) {
      const a = path[k],
        b = path[(k + 1) % path.length],
        length = Math.hypot(b.x - a.x, b.y - a.y);
      if (length < 0.5) continue;
      const ux = (b.x - a.x) / length,
        uy = (b.y - a.y) / length,
        n = Math.ceil(length / 8);
      for (let j = 0; j < n; j++) {
        const s0 = (length * j) / n,
          s1 = (length * (j + 1)) / n,
          poly = [
            { x: a.x + ux * s0 - uy * h, y: a.y + uy * s0 + ux * h },
            { x: a.x + ux * s1 - uy * h, y: a.y + uy * s1 + ux * h },
            { x: a.x + ux * s1 + uy * h, y: a.y + uy * s1 - ux * h },
            { x: a.x + ux * s0 + uy * h, y: a.y + uy * s0 - ux * h },
          ];
        body(`${id}:${k}:${j}`, use, poly, piece, seatOnPlatform(poly), form);
      }
    }
  };
  if (platform && platformTop !== undefined) {
    body('platform', 'platform', platform.poly, { ...flat(platformTop - platformGround.low, 'earth', 'earth', FARM_PLATFORM_EARTH), openings: 'none' }, platformGround.low);
  }
  const kind = farmEnclosureKind(f);
  if (raiseYard && kind !== 'none' && f.walls?.length) {
    const look = FARM_ENCLOSURES[kind],
      piece = flat(look.height, look.cover, look.wall, look.color);
    f.walls.forEach((path, i) => enclosure(`yard:${i}`, kind, path, false, look.width, piece, kind === 'fence' ? 'farm-rail' : undefined));
  }
  // The lot's works stand as bodies too: rail fences round the pens and paddocks (pieces of at most 8 m, each on
  // its own ground), the threshing floor a low beaten-earth disc on a stone rim. Same records as the buildings.
  (f.plots ?? []).forEach((plot, pi) => {
    if (plot.poly.length < 3) return;
    if (plot.kind === 'threshing-floor') body(`floor:${pi}`, plot.kind, plot.poly, flat(0.25, 'earth', 'stone'), seatOnPlatform(plot.poly));
    if (plot.kind === 'pen' || plot.kind === 'paddock') enclosure(`fence:${pi}`, plot.kind, plot.poly, true, 0.24, { ...flat(1.1, 'shingle', 'wood'), tone: 0.4 }, 'farm-rail');
  });
  // Farm trees are not building bodies: the 3D tree layer draws real trees (a domed body read as a silo or shed).
  return out;
}

const retained = new WeakMap<readonly Farmstead[], CityBuildings>();
const paintedFarms = new WeakMap<CityBuildings, { paints: BuildingPaints; view: CityBuildings }>();
/** City buildings of a world's farmsteads, built once per farmstead list; every one keeps its own snow altitude
 * (an isolated building is not averaged with a town). `Path`: class of the retained paths. */
function farmCityBuildings(world: World, Path?: new () => Path2D, paints?: BuildingPaints): CityBuildings | undefined {
  const farmsteads = world.landuse?.farmsteads;
  if (!farmsteads?.length) return undefined;
  let buildings = retained.get(farmsteads);
  if (!buildings) {
    const height = world.terrain?.height;
    buildings = buildCityBuildings({ buildings: farmPlacedBuildings(farmsteads, (x, y) => (height ? sampleGrid(height, x, y) : 0), false, height) });
    for (const item of buildings.items) item.snowAltitude = item.building.ground_z_m;
    buildings.pathClass = Path;
    retained.set(farmsteads, buildings);
  }
  if (!paints?.size) return buildings;
  let painted = paintedFarms.get(buildings);
  if (painted?.paints !== paints) paintedFarms.set(buildings, (painted = { paints, view: paintBuildings(buildings, paints) }));
  return painted.view;
}

/** For volumes and flat map symbols, only build the painted farm items, without tessellating their roof pans. */
const farmItems = new WeakMap<BuildingPaints, CityBuildings>();
export function paintedFarmItems(world: World, paints: BuildingPaints): CityBuildings {
  let items = farmItems.get(paints);
  if (!items) {
    const selected = new Set(Array.from(paints.keys(), id => id.slice(0, id.lastIndexOf(':')))),
      farms = (world.landuse?.farmsteads ?? []).filter(farm => selected.has(farmId(farm))),
      buildings = farmPlacedBuildings(farms, () => 0, false).filter(b => paints.has(b.id));
    items = paintBuildings(buildCityBuildings({ buildings }, undefined, { roofs: false }), paints);
    farmItems.set(paints, items);
  }
  return items;
}

/** On a map made of flat symbols, keep the map ink and fill only the assigned roofs. */
export function drawFarmSwatches(ctx: CanvasRenderingContext2D, world: World, paints: BuildingPaints, viewport: Box, Path: new () => Path2D): void {
  const { items, bins } = paintedFarmItems(world, paints);
  for (const i of bins.query(viewport)) {
    const item = items[i];
    if (!item.paint?.roof && !item.paint?.cover) continue;
    ctx.fillStyle = planBuildingColors(item, 'terrain').roof;
    for (const shape of item.surface) ctx.fill(shapePath(shape, Path), 'evenodd');
  }
}

/** Paints the farm buildings in view as town buildings are painted; `ctx` is in world coordinates. Returns how many. */
interface CountrysideRoofFrame {
  viewport: Box;
  mpp: number;
  dpr: number;
  palette: CityPalette;
  night?: boolean;
  Path?: new () => Path2D;
  roofAppearance?: Pick<UrbanBuildingAppearance, 'roof' | 'smoothRoofs'>;
  paints?: BuildingPaints;
}

export function drawFarmRoofs(ctx: CanvasRenderingContext2D, world: World, o: CountrysideRoofFrame): number {
  const buildings = farmCityBuildings(world, o.Path, o.paints);
  return buildings ? drawRoofedBuildings(ctx, buildings, { viewport: o.viewport, mpp: o.mpp, dpr: o.dpr, palette: o.palette, night: o.night, appearance: { style: 'cartographic', diagnostic: 'none', ambience: o.night ? 'night' : 'day', ...o.roofAppearance } }) : 0;
}

// ---------------------------------------------------------------- places whose plan is not generated yet
/** Rural house of each culture: roof kind / cover / wall, the dominant tradition of its catalogue tissues (Rust
 * `urban/catalogue.json` presets and `forms/styles.json` traditions). Only for the stand-in houses of a place that
 * waits for its real plan; an unlisted culture builds a plastered, tiled gable. */
const RURAL_HOUSE: Record<string, string> = Object.fromEntries(
  `european-organic:gable/tile/timber bastide:gable/tile/stone medina:flat/earth/earth chinese:hip/tile/brick
japanese-jokamachi:gable/shingle/wood indian-temple:hip/tile/brick roman-core:hip/tile/brick elven:dome/bark/wood dwarven:flat/stone/stone necropolis:hip/tile/stone
russian-kremlin:gable/shingle/wood aztec:flat/earth/earth inca:gable/slate/stone byzantine-greek:hip/tile/stone venetian-lagoon:hip/tile/brick persian:flat/earth/earth
ottoman:hip/tile/wood sahel:flat/earth/earth hanseatic:gable/tile/brick korean:hip/tile/wood wizard-city:hip/tile/stone gnomish:pyramid/tile/brick stilt-town:cone/palm/bamboo
barbarian:gable/thatch/wood barbarian-celtic:cone/reed/wattle barbarian-norse:gable/turf/earth norse-ringfort:gable/tile/timber maya:cone/palm/wattle khmer:gable/bamboo/bamboo
celtic-oppidum:cone/reed/wattle orcish:tent/hide/hide halfling:dome/turf/earth kraal:cone/thatch/wattle native-iroquoian:barrel/bark/wood native-pueblo:flat/earth/earth
native-plains:tent/hide/hide nomad-camp:tent/felt/hide swahili-stone-town:flat/plaster/coral drow-enclave:flat/stone/stone duergar-hold:flat/stone/stone myconid-colony:dome/turf/wattle
egyptian-planned:flat/earth/earth nubian-fortified:dome/earth/earth mesopotamian:flat/earth/earth levantine-tell:flat/earth/earth oasis-caravan:flat/earth/earth ksar-oasis:flat/earth/earth
yoruba:hip/thatch/earth himalayan-terraces:flat/earth/stone newar:hip/tile/brick indus-planned:flat/earth/brick javanese-courts:pyramid/tile/wood mississippian:hip/thatch/earth
al-andalus:hip/tile/plaster italian-comune:hip/tile/brick flemish-cloth-town:gable/tile/brick rynek-town:gable/tile/brick slavic-gord:gable/thatch/wood caucasian-highland:flat/earth/stone
ethiopian-highland:cone/thatch/wood great-zimbabwe:cone/thatch/earth hausa-kano:flat/earth/earth hadhrami-tower:flat/earth/earth rajput-fort:flat/plaster/stone
dravidian-temple:flat/plaster/stone bagan:hip/tile/wood vietnamese-citadel:hip/tile/wood tibetan-monastery:flat/earth/stone mongol-ordu:tent/felt/hide maori-pa:gable/thatch/wood
pnw-plank-village:gable/shingle/wood inuit-camp:dome/snow/plaster siberian-camp:tent/hide/hide guarani-village:gable/palm/wood budj-bim:cone/thatch/stone lizardfolk-swamp:cone/thatch/stone
merfolk-tidal:dome/stone/stone giant-hold:gable/stone/stone goblin-warren:cone/reed/wattle american-grid:gable/shingle/wood`
    .split(/\s+/)
    .map(entry => entry.split(':') as [string, string]),
);

/** Ordinary house of a culture (roof kind, cover, wall, cover pitch in degrees): the same table and pitch rule as the
 * stand-in houses, for buildings whose plan comes from elsewhere (OSM import). */
export function cultureHouseLook(culture: string): { roof: MassingRoof; cover: string; wall: string; pitch: number } {
  const [roof, cover, wall] = (RURAL_HOUSE[culture] ?? 'gable/tile/plaster').split('/') as [MassingRoof, string, string];
  return { roof, cover, wall, pitch: pitchOf(cover, culture) };
}

/** A place whose detail is still to come: the stand-in cluster of the map (`placeholderUrban`) as buildings of its
 * culture, and the earth lanes its houses line. Round-house cultures get round houses on the same spots. */
interface StandIn {
  buildings: PlacedBuilding[];
  lanes: { x: number; y: number }[][];
}
const standIns = new WeakMap<Settlement, StandIn>();
const isLazy = (s: Settlement): boolean => !s.main && !s.urban && s.detail === 'lazy';
function standIn(world: World, s: Settlement): StandIn {
  let held = standIns.get(s);
  if (held) return held;
  const height = world.terrain.height,
    urban = placeholderUrban(s, { data: world.terrain.water, n: height.w, cell: height.cell });
  const [roof, cover, wall] = (RURAL_HOUSE[s.culture] ?? 'gable/tile/plaster').split('/') as [MassingRoof, string, string];
  const round = roof === 'cone' || roof === 'dome' || roof === 'tent',
    buildings: PlacedBuilding[] = [],
    feet: { angle: number; reach: number }[] = [];
  urban.buildings.forEach((b, bi) => {
    const c = centreOf(b.poly),
      u = unit(bi, s.key.length, 0x77),
      tone = unit(bi, s.population | 0, 0x3d);
    const long = Math.hypot(b.poly[1].x - b.poly[0].x, b.poly[1].y - b.poly[0].y),
      short = Math.hypot(b.poly[2].x - b.poly[1].x, b.poly[2].y - b.poly[1].y);
    // Round houses: an octagon as wide as the stand-in is deep.
    const poly: Polygon = round ? Array.from({ length: 8 }, (_, k) => ({ x: c.x + Math.cos((k * Math.PI) / 4) * short * 0.6, y: c.y + Math.sin((k * Math.PI) / 4) * short * 0.6 })) : b.poly;
    // One storey; a few two-storey houses where the culture builds in tile, slate or shingle on masonry or timber.
    const floors = !round && roof !== 'flat' && u < 0.25 && /^(tile|slate|shingle)$/.test(cover) ? 2 : 1,
      half = round ? short * 0.6 : Math.min(long, short) / 2;
    const rise = roof === 'flat' ? 0 : roof === 'dome' || roof === 'barrel' ? half : roof === 'tent' ? half * 0.8 : Math.min(6, Math.tan((pitchOf(cover, s.culture) * Math.PI) / 180) * half);
    const line = roof === 'gable' || roof === 'hip' || roof === 'barrel' ? farmBuildingRidge({ poly, use: 'house', arch: '', roof: roof === 'hip' ? 'hip' : 'gable' }) : null;
    const piece: MassingPiece = { floors, eave_m: 0.4 + 2.6 * floors, rise_m: rise, roof: (roof === 'gable' || roof === 'barrel') && !line ? 'hip' : roof, ridges: line ? [[line[0].x, line[0].y, line[1].x, line[1].y]] : [], cover, wall, tone };
    const footprint = [{ outer: poly, holes: [] }],
      ground = sampleGrid(height, c.x, c.y);
    buildings.push({
      id: `place:${s.key}:${bi}`,
      parcel_id: `place:${s.key}`,
      function: 'domestic',
      culture: { culture: s.culture, pack: '', mode: 'historical_inspired', borrowing: null },
      recipe_id: 'silhouette',
      variant_id: 'house',
      transform: { origin: { x: s.center.x, y: s.center.y }, orientation_deg: ((b.orientation ?? 0) * 180) / Math.PI },
      ground_z_m: Number.isFinite(ground) ? ground : 0,
      footprint,
      roof_footprint: footprint,
      courtyards: [],
      circulation: [],
      entrance: c,
      access_id: '',
      volumes: [],
      useful_area_m2: 0,
      domestic_units: 0,
      structural_features: [],
      simplification: 'recipe_volumes',
      diagnostics: [],
      resolved: null,
      programme: { massing: [piece] },
    } as unknown as PlacedBuilding);
    // Foot of the house on its lane: the line through the centre of the place along the house.
    const a = b.orientation ?? 0,
      t = (c.x - s.center.x) * Math.cos(a) + (c.y - s.center.y) * Math.sin(a);
    feet.push({ angle: t < 0 ? a + Math.PI : a, reach: Math.abs(t) });
  });
  // Houses whose feet point the same way from the centre share a lane, which runs a little past the last of them.
  const turn = (a: number): number => ((a % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI),
    lanes: StandIn['lanes'] = [];
  const sorted = feet.map(f => ({ ...f, angle: turn(f.angle) })).sort((p, q) => p.angle - q.angle);
  for (let i = 0; i < sorted.length;) {
    let j = i,
      reach = 0,
      sx = 0,
      sy = 0;
    while (j < sorted.length && (j === i || sorted[j].angle - sorted[j - 1].angle < 0.3)) {
      reach = Math.max(reach, sorted[j].reach);
      sx += Math.cos(sorted[j].angle);
      sy += Math.sin(sorted[j].angle);
      j++;
    }
    const a = Math.atan2(sy, sx);
    lanes.push([
      { x: s.center.x, y: s.center.y },
      { x: s.center.x + Math.cos(a) * (reach + 7), y: s.center.y + Math.sin(a) * (reach + 7) },
    ]);
    i = j;
  }
  standIns.set(s, (held = { buildings, lanes }));
  return held;
}
const standInLists = new WeakMap<readonly Settlement[], { key: string; list: PlacedBuilding[] }>();
/** The stand-in houses of every place still waiting for its plan, as placed buildings (the 3D view raises them like
 * town silhouettes). The same list object as long as the same places wait. */
export function placeholderPlacedBuildings(world: World | undefined): PlacedBuilding[] | undefined {
  const settlements = world?.settlements,
    lazy = settlements?.filter(isLazy);
  if (!world || !settlements || !lazy?.length) return undefined;
  const key = lazy.map(s => s.key).join('|');
  let held = standInLists.get(settlements);
  if (!held || held.key !== key) standInLists.set(settlements, (held = { key, list: lazy.flatMap(s => standIn(world, s).buildings) }));
  return held.list;
}
const standInPlans = new WeakMap<Settlement, { Path: unknown; buildings?: CityBuildings; lanes: Path2D }>();
/** Paints, on a natural ground, the places still waiting for their plan: earth lanes (`lane` strokes one with the
 * natural road look) and their houses through the roof painter of the towns. `ctx` is in world coordinates. */
export function drawPlaceholderRoofs(ctx: CanvasRenderingContext2D, world: World, o: CountrysideRoofFrame & { lanesOnly?: boolean; lane(path: Path2D): void }): number {
  const Path = o.Path ?? Path2D,
    v = o.viewport;
  let drawn = 0;
  for (const s of world.settlements ?? []) {
    if (!isLazy(s)) continue;
    const margin = (s.radius ?? 120) + 40;
    if (s.center.x < v.minX - margin || s.center.x > v.maxX + margin || s.center.y < v.minY - margin || s.center.y > v.maxY + margin) continue;
    let plan = standInPlans.get(s);
    if (!plan || plan.Path !== Path) {
      const source = standIn(world, s),
        lanes = new Path();
      for (const lane of source.lanes) {
        lanes.moveTo(lane[0].x, lane[0].y);
        lanes.lineTo(lane[1].x, lane[1].y);
      }
      standInPlans.set(s, (plan = { Path, lanes }));
    }
    o.lane(plan.lanes);
    if (o.lanesOnly) continue;
    if (!plan.buildings) {
      plan.buildings = buildCityBuildings({ buildings: standIn(world, s).buildings });
      for (const item of plan.buildings.items) item.snowAltitude = item.building.ground_z_m;
      plan.buildings.pathClass = o.Path;
    }
    drawn += drawRoofedBuildings(ctx, plan.buildings, { viewport: v, mpp: o.mpp, dpr: o.dpr, palette: o.palette, night: o.night, appearance: { style: 'cartographic', diagnostic: 'none', ambience: o.night ? 'night' : 'day', ...o.roofAppearance } });
  }
  return drawn;
}

// ---------------------------------------------------------------- the lot around the buildings (natural grounds)
/** The pieces of a farm lot as a photograph shows them, for natural grounds: no plan tint, no outline. Yard and pens
 * are beaten earth that fades at its edge, the garden a muted plot in the tones of the ground with its bed rows (the
 * market gardens of the ground material, `landGarden`), the orchard the grass it stands on under small crowns with a
 * lit side and a short shadow, the pond dark inland water inside an irregular wet bank. Everything takes the tone
 * of the map ground at the farm and goes under the snow with it. Paths are built once per farm. */
type Rgb3 = readonly [number, number, number];
interface LotPaths {
  yard: Path2D;
  core: Path2D;
  pens: Path2D;
  garden: Path2D;
  rows: Path2D;
  bank: Path2D;
  pond: Path2D;
  shadows: Path2D;
  crowns: Path2D;
  lights: Path2D;
  box: Box;
}
const lots = new WeakMap<Farmstead, { Path: unknown; paths: LotPaths }>();
const centreOf = (p: Polygon): { x: number; y: number } => ({ x: p.reduce((s, q) => s + q.x, 0) / p.length, y: p.reduce((s, q) => s + q.y, 0) / p.length });
const ringTo = (path: Path2D, p: Polygon, k = 1): void => {
  if (p.length < 3) return;
  const c = centreOf(p);
  p.forEach((q, i) => {
    const x = c.x + (q.x - c.x) * k,
      y = c.y + (q.y - c.y) * k;
    if (i) path.lineTo(x, y);
    else path.moveTo(x, y);
  });
  path.closePath();
};
/** A soft closed outline through the plot's corners moved in or out by up to `wobble` of their distance to its middle. */
function blobTo(path: Path2D, p: Polygon, k: number, wobble: number, seed: number): void {
  if (p.length < 3) return;
  const c = centreOf(p),
    v = p.map((q, i) => {
      const s = k * (1 + wobble * (unit(seed, i, 0x51) - 0.5));
      return { x: c.x + (q.x - c.x) * s, y: c.y + (q.y - c.y) * s };
    });
  const mid = (i: number): { x: number; y: number } => {
    const a = v[i],
      b = v[(i + 1) % v.length];
    return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
  };
  const start = mid(v.length - 1);
  path.moveTo(start.x, start.y);
  v.forEach((q, i) => {
    const m = mid(i);
    path.quadraticCurveTo(q.x, q.y, m.x, m.y);
  });
  path.closePath();
}
/** Bed rows of a garden plot: lines along its longest side, 1.2 m apart, cut at the plot's edge. */
function rowsTo(path: Path2D, p: Polygon): void {
  if (p.length < 3) return;
  let ux = 1,
    uy = 0,
    best = 0;
  p.forEach((a, i) => {
    const b = p[(i + 1) % p.length],
      l = Math.hypot(b.x - a.x, b.y - a.y);
    if (l > best) {
      best = l;
      ux = (b.x - a.x) / l;
      uy = (b.y - a.y) / l;
    }
  });
  const across = (q: { x: number; y: number }): number => -q.x * uy + q.y * ux,
    along = (q: { x: number; y: number }): number => q.x * ux + q.y * uy;
  const lo = Math.min(...p.map(across)),
    hi = Math.max(...p.map(across));
  for (let d = lo + 0.6; d < hi; d += 1.2) {
    let t0 = Infinity,
      t1 = -Infinity;
    p.forEach((a, i) => {
      const b = p[(i + 1) % p.length],
        da = across(a) - d,
        db = across(b) - d;
      if (da > 0 === db > 0) return;
      const t = da / (da - db),
        s = along(a) + (along(b) - along(a)) * t;
      t0 = Math.min(t0, s);
      t1 = Math.max(t1, s);
    });
    if (t1 - t0 > 0.8) {
      path.moveTo(ux * (t0 + 0.3) - uy * d, uy * (t0 + 0.3) + ux * d);
      path.lineTo(ux * (t1 - 0.3) - uy * d, uy * (t1 - 0.3) + ux * d);
    }
  }
}
function lotPaths(f: Farmstead, Path: new () => Path2D): LotPaths {
  const held = lots.get(f);
  if (held && held.Path === Path) return held.paths;
  const seed = farmSeed(f);
  const paths: LotPaths = {
    yard: new Path(),
    core: new Path(),
    pens: new Path(),
    garden: new Path(),
    rows: new Path(),
    bank: new Path(),
    pond: new Path(),
    shadows: new Path(),
    crowns: new Path(),
    lights: new Path(),
    box: { minX: f.pos.x, minY: f.pos.y, maxX: f.pos.x, maxY: f.pos.y },
  };
  const grow = (p: Polygon): void => {
    for (const q of p) {
      const b = paths.box;
      if (q.x < b.minX) b.minX = q.x;
      if (q.y < b.minY) b.minY = q.y;
      if (q.x > b.maxX) b.maxX = q.x;
      if (q.y > b.maxY) b.maxY = q.y;
    }
  };
  ringTo(paths.yard, f.yard);
  ringTo(paths.core, f.yard, 0.78);
  grow(f.yard);
  (f.plots ?? []).forEach((plot, pi) => {
    grow(plot.poly);
    if (plot.kind === 'pen' || plot.kind === 'threshing-floor') ringTo(paths.pens, plot.poly);
    else if (plot.kind === 'garden' && f.cultivation !== 'fungal') {
      ringTo(paths.garden, plot.poly, 0.97);
      rowsTo(paths.rows, plot.poly);
    } else if (plot.kind === 'pond') {
      blobTo(paths.bank, plot.poly, 1.14, 0.16, seed + pi);
      blobTo(paths.pond, plot.poly, 1, 0.16, seed + pi);
    }
  });
  farmTrees(f).forEach(({ x, y, radius: r }) => {
    const disc = (path: Path2D, cx: number, cy: number, radius: number): void => {
      path.moveTo(cx + radius, cy);
      path.arc(cx, cy, radius, 0, Math.PI * 2);
    };
    disc(paths.shadows, x + r * 0.55, y + r * 0.45, r * 0.95);
    disc(paths.crowns, x, y, r);
    disc(paths.lights, x - r * 0.28, y - r * 0.3, r * 0.55);
    grow([
      { x: x - 2 * r, y: y - 2 * r },
      { x: x + 2 * r, y: y + 2 * r },
    ]);
  });
  lots.set(f, { Path, paths });
  return paths;
}
const blend = (a: Rgb3, b: Rgb3, t: number): Rgb3 => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
const paintOf = (c: Rgb3, alpha: number, dim: number): string => `rgba(${Math.round(c[0] * dim)},${Math.round(c[1] * dim)},${Math.round(c[2] * dim)},${Math.max(0, Math.min(1, alpha)).toFixed(3)})`;
const SNOW: Rgb3 = [226, 231, 234];

/** Paints the lot pieces of the farms in view on a natural ground: `part` 'ground' (yard, pens, garden, pond) before
 * the walls, 'trees' after them. `ctx` is in world coordinates, `mpp` the metres of one pixel. */
export function drawFarmLots(ctx: CanvasRenderingContext2D, world: World, o: { part: 'ground' | 'trees'; viewport: Box; mpp: number; night?: boolean; Path?: new () => Path2D }): void {
  const height = world.terrain?.height;
  drawFarmLotPieces(ctx, world.landuse?.farmsteads, { ...o, altitude: height ? (x, y) => sampleGrid(height, x, y) : undefined });
}
/** The same pieces from a farmstead list (the ground tiles of the 3D view); `altitude` gives the ground height (m)
 * that decides their snow. */
function drawFarmLotPieces(ctx: CanvasRenderingContext2D, farmsteads: readonly Farmstead[] | undefined, o: { part: 'ground' | 'trees'; viewport: Box; mpp: number; night?: boolean; Path?: new () => Path2D; altitude?: (x: number, y: number) => number }): void {
  if (!farmsteads?.length) return;
  const Path = o.Path ?? Path2D,
    dim = o.night ? 0.35 : 1,
    v = o.viewport;
  const recorder = ctx instanceof RecordingContext ? ctx : undefined;
  const starts: number[] = [],
    occupied: Box[] = [];
  const flush = (): void => {
    recorder?.interleave(starts);
    starts.length = occupied.length = 0;
  };
  ctx.save();
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  ctx.setLineDash([]);
  ctx.globalAlpha = 1;
  farmsteads.forEach(f => {
    if (f.pos.x < v.minX - 150 || f.pos.x > v.maxX + 150 || f.pos.y < v.minY - 150 || f.pos.y > v.maxY + 150) return;
    const p = lotPaths(f, Path),
      b = p.box;
    if (b.minX > v.maxX || b.maxX < v.minX || b.minY > v.maxY || b.maxY < v.minY) return;
    if (recorder) {
      // Disjoint farms can share yard, garden and pond paints. Stop before a neighbouring farm can
      // overlap a wash, including the pond bank's 1.14× outline, its wobble and the stroke footprint.
      const pad = 0.25 * Math.max(b.maxX - b.minX, b.maxY - b.minY) + Math.max(2, o.mpp);
      const box = { minX: b.minX - pad, minY: b.minY - pad, maxX: b.maxX + pad, maxY: b.maxY + pad };
      if (starts.length === 64 || occupied.some(a => a.minX <= box.maxX && a.maxX >= box.minX && a.minY <= box.maxY && a.maxY >= box.minY)) flush();
      occupied.push(box);
      starts.push(recorder.sectionStart());
    }
    const ground: Rgb3 = [98, 104, 64];
    const altitude = o.altitude ? o.altitude(f.pos.x, f.pos.y) : 0,
      snow = o.night ? 0 : mapGroundSnow(Number.isFinite(altitude) ? altitude : 0),
      bare = 1 - 0.92 * snow;
    if (o.part === 'trees') {
      ctx.fillStyle = paintOf(snow > 0.3 ? [22, 38, 70] : [12, 18, 10], 0.3, 1);
      ctx.fill(p.shadows);
      ctx.fillStyle = paintOf(blend(blend([60, 82, 46], ground, 0.25), SNOW, 0.55 * snow), 1, dim);
      ctx.fill(p.crowns);
      ctx.fillStyle = paintOf(blend([112, 130, 76], SNOW, 0.7 * snow), 0.5, dim);
      ctx.fill(p.lights);
      return;
    }
    // Beaten earth: a wash that is strongest in the middle of the yard and fades past its edge.
    const earth = blend(ground, [152, 134, 102], 0.55);
    ctx.strokeStyle = paintOf(earth, 0.12 * bare, dim);
    ctx.lineWidth = 1.8;
    ctx.stroke(p.yard);
    ctx.fillStyle = paintOf(earth, 0.22 * bare, dim);
    ctx.fill(p.yard);
    ctx.fill(p.core);
    ctx.fill(p.pens);
    ctx.strokeStyle = paintOf([62, 50, 38], 0.28 * bare, dim);
    ctx.lineWidth = Math.max(0.2, 0.6 * o.mpp);
    ctx.stroke(p.pens);
    // Garden: dug soil and low greens close to the ground's own tone; bed rows only where they resolve.
    ctx.fillStyle = paintOf(blend(ground, [118, 96, 70], 0.55), 0.62 * bare, dim);
    ctx.fill(p.garden);
    // The beds read at every scale: green rows on the dug soil (they blend into a striped plot once under a pixel).
    ctx.strokeStyle = paintOf(blend(ground, [78, 102, 56], 0.7), 0.7 * bare, dim);
    ctx.lineWidth = 0.7;
    ctx.stroke(p.rows);
    const rows = Math.max(0, Math.min(1, (0.55 - o.mpp) / 0.2));
    if (rows > 0) {
      ctx.strokeStyle = paintOf([70, 57, 41], 0.42 * rows * bare, dim);
      ctx.lineWidth = 0.2;
      ctx.stroke(p.rows);
    }
    // Pond: a wet bank without outline, then the dark water of the map's rivers and lakes (ice under snow).
    ctx.fillStyle = paintOf(blend(blend(ground, [50, 52, 40], 0.6), SNOW, 0.7 * snow), 0.55, dim);
    ctx.fill(p.bank);
    ctx.fillStyle = paintOf(blend([39, 71, 74], [198, 208, 214], 0.85 * snow), 1, dim);
    ctx.fill(p.pond);
  });
  flush();
  ctx.restore();
}
