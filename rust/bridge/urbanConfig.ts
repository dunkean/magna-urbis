export interface ProgrammeContext {
  /** Intent axis (settlementAxes.ts): a settlement, or one isolated establishment. Never a specialisation. */
  intent: ProgrammeIntent;
  /** `activity` intent: the activities.json site template (ACTIVITY_TEMPLATES) standing as the place. */
  template?: string;
  /** Specialisation axis. Missing/null: automatic (population, cultural profile, declared port siting).
   * An explicit empty object means no specialisation. */
  functions?: ProgrammeFunctionWeights | null;
  resources: string[];
  period: string;
  /** Minimum residents per domestic unit; absent keeps the culture's settlement profile. */
  minHousingOccupancy?: number;
  /** Seeded variation of residential infill pressure across quarters, 0–0.25. */
  quarterInfillVariation?: number;
  /** Harbour catchment only: housing and town population keep their actual count. */
  portPopulation?: number;
  mode: 'strict' | 'inspired' | 'fantasy';
  /** Explicit navigable access, never derived from visible water. */
  navigableAccess: boolean;
  lore: string[];
  /** Settlement condition (Rust `services.json` states); absent = `thriving`. */
  state?: ProgrammeState;
  /** Share of empty buildings, 0..1; absent or null = the state's default. */
  decay?: number | null;
  /** Requested building counts per catalogue role (`worship.parish`): absent role = automatic, 0 = none. */
  counts?: Record<string, number>;
  /** How `counts` apply: `suggest` (absent: targets the programme may reduce silently) or `force` (exact, placed first, warned when short). */
  countMode?: ProgrammeCountMode;
}
export type ProgrammeCountMode = 'suggest' | 'force';
/** Most buildings of one role a town may request (Rust `roles::MAX_ROLE_COUNT`). */
export const MAX_ROLE_COUNT = 64;
/** Catalogue role id shape (`worship.parish`, `civic.power-plant.atomic`). */
const ROLE_ID = /^[a-z]+(\.[a-z0-9-]+)+$/;
/** Valid requested counts only: role ids of the catalogue's shape, integers clamped to 0..MAX_ROLE_COUNT. */
export function normalizeProgrammeCounts(value: unknown): Record<string, number> {
  const out: Record<string, number> = {};
  if (!value || typeof value !== 'object' || Array.isArray(value)) return out;
  for (const [role, count] of Object.entries(value as Record<string, unknown>)) if (ROLE_ID.test(role) && typeof count === 'number' && Number.isFinite(count)) out[role] = Math.max(0, Math.min(MAX_ROLE_COUNT, Math.round(count)));
  return Object.fromEntries(Object.entries(out).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)));
}
/** A single structure without a town: one intent on one unsubdivided domain. */
export type ProgrammeIsolatedIntent = 'isolated-farm' | 'roadside-temple' | 'isolated-shrine' | 'isolated-mill' | 'isolated-inn' | 'isolated-tower' | 'activity';
/** Site templates of `urban/activities.json`, for the `activity` intent. */
export const ACTIVITY_TEMPLATES = [
  'small_farm',
  'large_estate',
  'orchard_press',
  'vineyard',
  'olive_estate',
  'rice_terraces',
  'pastoral_enclosure',
  'seasonal_upland_pasture',
  'forest_logging',
  'forest_charcoal',
  'forest_sawmill',
  'resin_tar',
  'hunting_post',
  'hardrock_mine',
  'alluvial_workings',
  'smelter_cluster',
  'stone_quarry',
  'clay_brickyard',
  'pottery_cluster',
  'saltworks',
  'river_watermill',
  'windmill_site',
  'riverside_fulling',
  'riverside_tannery',
  'river_fishing',
  'coastal_fishing',
  'shipyard',
  'trade_outpost',
  'road_waystation',
  'caravan_waystation',
  'ferry_crossing',
  'bridge_toll',
  'border_outpost',
  'garrison_fort',
  'hill_watch',
  'village_workshops',
  'weavers_district',
  'monastic_farm',
  'pilgrimage_stop',
  'maori_food_store',
  'budj_bim_eel_complex',
  'andean_storeway',
  'arctic_hunting_camp',
  'fantasy_fungal_hamlet',
  'fantasy_dwarven_mine',
  'urban_harbour_quarter',
  'tanners_quarter',
  'monastery_compound',
  'detached_fishing_camp',
  'urban_kilns_strip',
  'mining_workers_hamlet',
  'country_chapel',
  'country_temple',
  'roadside_shrine',
  'rural_monastery',
  'lime_works',
  'glassworks',
  'hammer_forge',
  'paper_mill_site',
  'upland_fulling',
  'tide_mill_site',
  'tithe_grange',
  'kiln_croft',
  'coast_beacon',
  'signal_station',
  'ancient_stones',
  'barrow_field',
  'summit_cairn_site',
  'hermit_retreat',
  'pilgrim_chapel_site',
  'holy_spring',
  'lone_tomb',
  'sacred_grove_site',
  'wayside_marker_site',
  'wayside_calvary',
  'wayside_memorial',
  'wayside_well',
  'cemetery_chapel_site',
  'summit_sanctuary',
  'cliff_monastery_site',
  'rock_sanctuary',
  'crag_tower',
  'stack_hermitage',
  'lost_ruins',
  'gorge_tomb',
  'forgotten_stones',
] as const;
export type ProgrammeIntent = 'settlement' | ProgrammeIsolatedIntent;
export type ProgrammeState = 'thriving' | 'declining' | 'abandoned' | 'ruined';
export const PROGRAMME_FUNCTIONS = ['agricultural', 'commerce', 'artisan', 'riverine', 'port', 'capital'] as const;
export type ProgrammeFunction = (typeof PROGRAMME_FUNCTIONS)[number];
export type ProgrammeFunctionWeights = Partial<Record<ProgrammeFunction, number>>;
/** Reject unsupported keys/weights explicitly, never clamp or drop an intent. */
export function normalizeProgrammeFunctions(value: unknown): ProgrammeFunctionWeights {
  if (!value || typeof value !== 'object' || Array.isArray(value) || ![Object.prototype, null].includes(Object.getPrototypeOf(value))) throw new Error('Fonctions urbaines invalides : objet de poids requis.');
  const result: ProgrammeFunctionWeights = {};
  for (const key of Object.keys(value)) {
    if (!(PROGRAMME_FUNCTIONS as readonly string[]).includes(key)) throw new Error(`Fonction urbaine inconnue : ${key}.`);
    const weight = (value as Record<string, unknown>)[key];
    if (typeof weight !== 'number' || !Number.isFinite(weight) || weight < 0 || weight > 1) throw new Error(`Poids de ${key} invalide : nombre fini entre 0 et 1 requis.`);
    result[key as ProgrammeFunction] = weight;
  }
  return result;
}
export const defaultProgrammeContext = (): ProgrammeContext => ({ intent: 'settlement', resources: [], period: '', mode: 'inspired', navigableAccess: false, lore: [] });
/** Pure configuration boundary; the legacy web editor must not load Rust/WASM. */
export interface ParcelConfig {
  preset: string;
  culture?: string;
  recipe: string;
  zone: string;
  density: number;
  params: Record<string, unknown>;
  operator: 'culture' | 'strips' | 'oriented' | 'compact' | 'inherited' | 'courtyard' | 'frontage' | 'compound' | 'wholeBlock' | 'garden';
  streetAlignedHomes?: boolean;
  denserSmallholdings?: boolean;
  /** Town lot enclosure 0..1 (absent = culture default, see urban/enclosures.json). */
  plotEnclosure?: number;
  /** Countryside field enclosure 0..1, openfield to bocage (absent = culture default). */
  fieldEnclosure?: number;
  /** Village, hamlet and rural lots and the fields keep their culture's enclosures (off: open unless set). */
  countrysideEnclosures?: boolean;
  /** '' or 'auto' = culture default. */
  enclosureMaterial?: '' | 'auto' | 'wall' | 'hedge' | 'fence';
  /** User edits; the layout stage reads `quarters`, the parcel stage `parcels`. */
  overrides?: UrbanEdits;
  /** Parcel operator per growth zone (`core`, `middle`, `edge`, `faubourg`, `village`); absent = `operator`. */
  zoneOperators?: Record<string, ParcelConfig['operator']>;
}
/** Another culture and/or street tissue for one growth zone (Rust `PhaseOverride`); absent = the settlement's own. */
export interface PhaseOverride {
  culture?: string;
  recipe?: string;
  tissue?: string;
}
/** One source of a facet mix: a culture id and its weight. */
export interface StyleShare {
  culture: string;
  weight: number;
}
/** Weighted cultures; each lot, block or quarter (`spread`, default `lot`) draws one from the seed. */
export interface StyleMix {
  styles: StyleShare[];
  spread?: 'lot' | 'block' | 'quarter';
}
/** Sources of one facet: for the whole place, for a growth zone (core, middle, edge, faubourg, village) or for a quarter (its index). */
export interface FacetMix {
  city?: StyleMix;
  zones?: Record<string, StyleMix>;
  quarters?: Record<string, StyleMix>;
}
export const STYLE_FACETS = ['streets', 'plots', 'houses', 'monuments', 'rural'] as const;
export type StyleFacet = (typeof STYLE_FACETS)[number];
/** Style sheet of a place (Rust `urban::StyleSheet`): streets = street pattern of a zone (heaviest culture of its mix),
 * plots = cadastral cut, houses = homes, monuments = singular and utility buildings, rural = farm types. */
export type StyleSheet = Partial<Record<StyleFacet, FacetMix>>;
const mixUsable = (mix?: StyleMix): boolean => !!mix?.styles?.some(s => s.culture && Number.isFinite(s.weight) && s.weight > 0);
/** No facet of the sheet chooses anything. */
export function styleSheetEmpty(sheet?: StyleSheet): boolean {
  return (
    !sheet ||
    STYLE_FACETS.every(facet => {
      const f = sheet[facet];
      return !f || (!mixUsable(f.city) && !Object.values(f.zones ?? {}).some(mixUsable) && !Object.values(f.quarters ?? {}).some(mixUsable));
    })
  );
}
/** One generated circuit, keyed by its `edit_key` (Rust `urban::overrides::WallOverride`). `path` and `gates` are in
 * town-plane metres, the frame of the enclosure rings in the layout output. */
export interface WallOverride {
  present?: boolean;
  style?: Exclude<FortificationStyle, 'auto'>;
  moat?: 'none' | 'dry' | 'wet';
  /** Requested land gate count. */
  gateCount?: number;
  /** The curtain as a closed ring (first point not repeated). */
  path?: [number, number][];
  /** The full land-gate set of this circuit. */
  gates?: WallGateOverride[];
}
export interface WallGateOverride {
  at: [number, number];
  kind?: 'gate' | 'postern';
}
/** User edits of single quarters (keyed by quarter index, Rust `UrbanOverrides`)
 * and single lots (keyed by parcel id, Rust `ParcelOverrides`). */
export interface UrbanEdits {
  walls?: Record<string, WallOverride>;
  quarters?: Record<string, QuarterOverride>;
  blocks?: Record<string, BlockOverride>;
  parcels?: Record<string, ParcelOverride>;
}
/** One retained street block. Native keys: `"<i>"` (block i of the input layout, part 0 if split)
 * or `"<i>/<k>"` (part k ≥ 1 of split block i); saved keys go through `runtimeBlockEdits`. */
export interface BlockOverride {
  culture?: string;
  /** Default building type for the block's parcels; a parcel's own type takes priority. */
  role?: string;
  density?: number;
  operator?: ParcelConfig['operator'];
  salt?: number;
  houseConfig?: Partial<import('./housesContract').HouseConfig>;
  /** New outline, clipped to the quarter, street/wall ribbons and other blocks. `"<i>"` keys only. */
  shape?: EditShape;
  /** Split into 2..64 closed parts (exclusive with `shape`), each clipped and cut out of the previous ones.
   * Part 0 keeps the block's key; part k is `"<i>/<k>"`. Edit a part's geometry here; append new parts. `"<i>"` keys only. */
  parts?: EditShape[];
  /** The block or part holds no lot (kind `deleted`, open ground). */
  deleted?: boolean;
  /** Remove selected split pieces, including part 0, while retaining their siblings. */
  deletedParts?: number[];
}
/** A user-drawn polygon in world metres (outer ring, optional holes); rounded to 0.1 m by the UI. */
export interface EditShape {
  outer: { x: number; y: number }[];
  holes?: { x: number; y: number }[][];
}
export interface QuarterOverride {
  /** Architecture inherited by the quarter's buildings, independently of its street culture. */
  buildingCulture?: string;
  houseConfig?: Partial<import('./housesContract').HouseConfig>;
  culture?: string;
  tissue?: string;
  density?: number;
  role?: string;
  wealth?: number;
  /** 'core': the quarter is city core, so a modern style's tall buildings (top of its height ladder) are allowed whatever the population. */
  zone?: string;
  /** New outline of the quarter. The engine clips it, so the applied shape can be smaller. */
  shape?: EditShape;
  /** Split into 2..64 closed parts (exclusive with `shape`; `"<i>"` keys only), applied last on the finished plan:
   * each clipped to the quarter and cut out of the previous ones; together they must cover it (5 % tolerance).
   * Part 0 keeps quarter index i; part k is appended after the plan's quarters and keyed `"<i>/<k>"` (see `QuarterEdits`).
   * Edit a part's geometry here; split a part again by replacing `parts[k]` and appending. No street is built. */
  parts?: EditShape[];
  /** The quarter's blocks and lots are removed. The land returns to open ground; main streets stay.
   * On a part key `"<i>/<k>"`: the part keeps its outline and index; its blocks hold no lot. */
  deleted?: boolean;
  /** Delete split pieces (part 0 included), preserving the other pieces and their identities. */
  deletedParts?: number[];
  /** Redraw of the quarter's interior: 1, 2, 3… (absent = the original draw). */
  salt?: number;
}
export interface ParcelOverride {
  /** Architecture inherited by every building of this parcel. */
  culture?: string;
  houseConfig?: Partial<import('./housesContract').HouseConfig>;
  role?: string;
  function?: string;
  households?: number;
  /** New outline of the lot, clipped to its block. Neighbours give up or take back the difference. */
  shape?: EditShape;
  /** Split into 2..64 closed parts (exclusive with `shape`) that must cover the lot. Part 0 keeps the id; part k is `"<id>/part-<k>"`. */
  parts?: EditShape[];
  /** 'merge': the lot is absorbed by its best neighbour (default of « Supprimer »).
   *  'garden': the lot stays, as unbuilt open ground. */
  deleted?: 'merge' | 'garden';
  /** Boundary of the lot's house yard (V2 render, `cityLotEnclosures.ts`); absent = the culture's. Not read by the engine. */
  enclosure?: 'none' | 'fence' | 'hedge' | 'wall';
  /** Redraw of the lot's role among admissible demands, plus its building seed. */
  salt?: number;
}
export interface FootprintConfig {
  mechanism: 'auto' | 'legacy' | 'planned' | 'accessibility' | 'ribbon' | 'fusion';
  family: 'auto' | 'circle' | 'rectangle' | 'polygon' | 'compact' | 'elongated' | 'linear' | 'fan' | 'fingers' | 'dendritic' | 'lobed' | 'archipelago' | 'composite';
  budget: 'population' | 'radius';
  grossDensity: number;
  aspect: number;
  orientation: number;
  nuclei: number;
  irregularity: number;
  anisotropy: number;
  separation: number;
  epochs: number;
  cohesion: number;
  satellites: number;
  branchDepth: number;
  gapSize: number;
}
/** `auto` or one of Rust urban::fortification::STYLES; the native resolver
 * retains the cultural style when an explicit style does not fit the kind. */
export const FORTIFICATION_STYLES = ['auto', 'palisade', 'gord', 'hedge', 'curtain', 'flanked', 'concentric', 'rammed-earth', 'wengcheng', 'bastioned'] as const;
export type FortificationStyle = (typeof FORTIFICATION_STYLES)[number];
export interface LayoutConfig extends Omit<ParcelConfig, 'operator' | 'zoneOperators' | 'streetAlignedHomes' | 'denserSmallholdings' | 'plotEnclosure' | 'fieldEnclosure' | 'countrysideEnclosures' | 'enclosureMaterial'> {
  phaseOverrides?: Record<string, PhaseOverride>;
  /** Output only: set on a layout prepared by the parcel stage (structural block edits); never sent as an input. */
  blockEdits?: import('./urban').BlockEdits;
  /** Set on the retained layouts of a town carried elsewhere: the shift since it was drawn. Its blocks and lots keep their names. */
  moved?: import('./urban').Point;
  /** Output only: set by the quarter stage when quarter splits were applied; never sent as an input. */
  quarterEdits?: import('./urban').QuarterEdits;
  /** Runtime input of a quarter regeneration, consumed by the quarters stage. */
  retainedQuarterPlan?: { layout: import('./urban').Layout; quarters: number[]; keepStreets: number[] };
  /** Runtime input for historical growth. Kept outside the returned layout config. */
  growthCircuit?: import('./urban').Point[];
  growthBase?: { from: number; layout: import('./urban').Layout };
  programme: ProgrammeContext;
  axisAlignment: 'regional' | 'culture';
  mixCulture: string;
  mixMode: 'phases' | 'sectors';
  mixShare: number;
  mixAngle: number;
  exitTreatment: 'legacy' | 'adaptive' | 'closed';
  peripheralRoad: 'auto' | 'none' | 'partial' | 'full';
  siteAdaptation: number;
  scope: 'settlement' | 'district';
  settlementForm: 'auto' | 'nucleated' | 'ribbon' | SettlementKind | SettlementVariant;
  suburbs: 'auto' | 'none' | 'few' | 'many';
  phases: number;
  /** Informal town periphery: 0 disables, 1 cultural default, maximum 3. */
  shantyScale: number;
  count: number;
  rings: number;
  radius: number;
  radiusScale: number;
  placement: 'center' | 'rectangle' | 'skew' | 'notched';
  monument: string;
  fortification: 'culture' | 'none' | 'wall' | 'palisade';
  fortificationStyle: FortificationStyle;
  wallStiffness: number | null;
  wallTerrain: number | null;
  wallRelief: number | null;
  wallTowerSpacing: number | null;
  ditchWetness: number | null;
  riverControlMode: '' | 'none' | 'bank-walls' | 'bank-walls-chain';
  portEnclosure: '' | 'auto' | 'inside' | 'separate' | 'outside';
  plannedWall: '' | 'rect' | 'follow';
  heightsCastle: '' | 'none' | 'force';
  /** Seat of power: '' drawn per town, 'centre' (the town grew round its castle) or 'heights' (the culture's own siting). */
  castleSeat: '' | 'centre' | 'heights';
  wallExtension: '' | 'auto' | 'concentric' | 'attached';
  /** Moat of the town circuits: '' by culture and site (default, omitted from the native payload), 'none' (no moat: suburbs
   * and fields come up to the wall), 'dry' or 'wet' (one ditch kind for the whole circuit). */
  moat: '' | 'none' | 'dry' | 'wet';
  oldEnclosureCitadel: boolean;
  medievalWalls: boolean;
  riverControl: boolean;
  dryDitches: boolean;
  gateVillages: boolean;
  /** 0: inherited ribbons; 1: organic gate markets and branching lanes. */
  gateVillage: number;
  maxStreetGrade: number;
  maxLaneGrade: number;
  maxStairGrade: number;
  allowStairs: boolean;
  powerHighGround: boolean;
  mergeParallelStreets: boolean;
  parallelMerge: number;
  regularGridOutline: boolean;
  /** Roads round of 2026-10-31, each on by default: widths by settlement size, regional = main street in the built land, end polish, low rural houses. */
  roadWidthBySize: boolean;
  townMainRoad: boolean;
  polishRoadEnds: boolean;
  lowRuralHouses: boolean;
  /** Share (0..1) of village, hamlet and faubourg homes keeping their outbuildings (farms included). */ outbuildings: number;
  /** House plans: one body per home (`simple`) or the forms grammar (`complex`: wings, cross-wings, composite roofs, chimneys, dormers). */ houseComplexity: 'simple' | 'complex';
  /** Density of singular and utility buildings (monuments, inns, stables, warehouses…): 1 the catalogue's counts, 0 only the nucleus landmark, up to 3. */ singularDensity: number;
  /** Back buildings of town lots (0..1): share of the under-built core and middle lots that build the ground behind their house (the others keep their court or garden); only a body on a street or a lane is a house, the others are low dependencies. */ backBuildings: number;
  /** Style sheet of a hybrid place: per facet, the cultures it draws from (empty facet: the place's own culture). */ styleSheet: StyleSheet;
  /** Road invariants, default on in Rust and shared by every city consumer. */
  riverSpurFilter?: boolean;
  harbourBridgeClearance?: boolean;
  wallGatePolicy?: boolean;
  smallRoadLoops?: boolean;
  isolatedAccess?: boolean;
  /** Under test, off by default: access-way mouths on the axis, crossing remnants, joined road ends, small-place capacity tolerance. */
  roadMouths: boolean;
  roadRemnants: boolean;
  roadEndJoins: boolean;
  smallPlaceCapacity: boolean;
  naturalCampApproaches: boolean;
  streetFrontage: boolean;
  alignEnclosedGrid: boolean;
  hideUnusedQuarters: boolean;
  deepBlockLanes: boolean;
  villageBridgeBudget: boolean;
  linksJoinRoads: boolean;
  roadNetworkPrune: boolean;
  villageStreets: boolean;
  organicBranchVariation: number;
  ribbonWidthVariation: number;
  /** Ragged edge of a planned town, 0..1: outside the circuits the outermost gridded blocks are looser and thinner; 0 keeps the plan to its edge. */
  plannedEdge: number;
  campRingWobble?: number | null;
  /** Large camps: one ring (default, omitted from the native payload), concentric rows or several daughter camps. */
  campGrowth: 'ring' | 'concentric' | 'clusters';
  /** Density of open towns across their growth phases: each phase keeps its zone's density (`phases`, default, omitted
   * from the native payload) or quarters next to a zone of another density take intermediate densities, except across
   * a town wall (`gradient`). */
  zoneDensity: 'phases' | 'gradient';
  shelteredHarbour: boolean;
  portDetachment: number;
  portShelter: number;
  /** Harbour type (`urban/harbours.json` types): `auto` draws one or two types from the culture's family with the town
   * seed (default, omitted from the native payload), `bare` keeps the quays and piers alone, any type id forces it. */
  portType: string;
  lagoonCanals?: number | null;
  /** Site archetype from settlement placement (`harbor`, `bridge`, `hilltop`…); absent = unknown. */
  siteArchetype?: string;
  siteArchetypes?: Record<string, string>;
  /** Foundations placed by the user: never relocate these settlement centres. */
  fixedSites?: string[];
  footprint: FootprintConfig;
  tissue: 'culture' | 'grid' | 'organic' | 'radial' | 'terraces' | 'dendritic' | 'clusters';
  accessMode: 'adaptive' | 'cultural' | 'none';
  accessDepth: number;
  accessBudget: number;
}
/** Native plan grammars (Rust `urban::kinds::Kind`), distinct from demographic classes. */
export type SettlementKind = 'single' | 'ruin' | 'farmstead' | 'camp' | 'hamlet' | 'street-village' | 'nucleated-village' | 'market-town' | 'walled-town' | 'city' | 'metropolis';
export const SETTLEMENT_VARIANTS = ['garrison-fort', 'castle-village', 'monastic-village', 'caravanserai', 'caravan-hamlet', 'mill-hamlet', 'landing-hamlet', 'market-village', 'caravan-village'] as const;
export type SettlementVariant = (typeof SETTLEMENT_VARIANTS)[number];
export const defaultFootprintConfig = (): FootprintConfig => ({
  mechanism: 'auto',
  family: 'auto',
  budget: 'population',
  grossDensity: 0,
  aspect: 1.4,
  orientation: 0,
  nuclei: 3,
  irregularity: 0.2,
  anisotropy: 0.65,
  separation: 1.3,
  epochs: 3,
  cohesion: 0.85,
  satellites: 0.15,
  branchDepth: 0.2,
  gapSize: 60,
});
export const defaultLayoutConfig = (): LayoutConfig => ({
  programme: defaultProgrammeContext(),
  axisAlignment: 'regional',
  mixCulture: '',
  mixMode: 'phases',
  mixShare: 0.5,
  mixAngle: 0,
  exitTreatment: 'adaptive',
  peripheralRoad: 'auto',
  siteAdaptation: 1,
  scope: 'settlement',
  settlementForm: 'auto',
  suburbs: 'auto',
  shantyScale: 1,
  phases: 0,
  preset: 'culture',
  culture: 'site',
  recipe: 'auto',
  zone: 'auto',
  density: 1,
  count: 4,
  rings: 1,
  radius: 0,
  radiusScale: 1,
  placement: 'center',
  params: {},
  monument: 'none',
  fortification: 'culture',
  fortificationStyle: 'auto',
  wallStiffness: null,
  wallTerrain: null,
  wallRelief: null,
  wallTowerSpacing: null,
  ditchWetness: null,
  riverControlMode: '',
  portEnclosure: '',
  plannedWall: '',
  heightsCastle: '',
  castleSeat: '',
  wallExtension: '',
  moat: '',
  oldEnclosureCitadel: false,
  medievalWalls: false,
  riverControl: false,
  dryDitches: false,
  gateVillages: false,
  gateVillage: 0,
  maxStreetGrade: 0.12,
  maxLaneGrade: 0.18,
  maxStairGrade: 0.65,
  allowStairs: true,
  shelteredHarbour: false,
  portDetachment: 1,
  portShelter: 0,
  portType: 'auto',
  lagoonCanals: null,
  powerHighGround: false,
  mergeParallelStreets: false,
  parallelMerge: 0,
  roadWidthBySize: true,
  townMainRoad: true,
  polishRoadEnds: true,
  lowRuralHouses: true,
  outbuildings: 0.5,
  houseComplexity: 'simple',
  singularDensity: 1,
  backBuildings: 0.5,
  styleSheet: {},
  roadMouths: false,
  roadRemnants: false,
  roadEndJoins: false,
  smallPlaceCapacity: false,
  naturalCampApproaches: false,
  campRingWobble: null,
  streetFrontage: false,
  alignEnclosedGrid: false,
  hideUnusedQuarters: false,
  deepBlockLanes: false,
  villageBridgeBudget: false,
  linksJoinRoads: false,
  roadNetworkPrune: false,
  villageStreets: true,
  organicBranchVariation: 0,
  ribbonWidthVariation: 0,
  plannedEdge: 0.5,
  campGrowth: 'ring',
  zoneDensity: 'phases',
  regularGridOutline: false,
  footprint: defaultFootprintConfig(),
  tissue: 'culture',
  accessMode: 'adaptive',
  accessDepth: 0,
  accessBudget: 4,
});
export const defaultParcelConfig = (): ParcelConfig => ({ preset: 'culture', culture: 'site', recipe: 'auto', zone: 'auto', density: 1, params: {}, operator: 'culture' });

/** Keep the Rust contract strict while discarding fields leaked by older UI versions. */
function contractFields<T extends object>(defaults: T, saved?: Partial<T>): T {
  const result = { ...defaults };
  for (const key of Object.keys(defaults) as (keyof T)[]) if (saved?.[key] !== undefined) result[key] = saved[key]!;
  return result;
}

/** Complete nested inputs without replacing the behaviour of saved pre-refactor links. */
export function normalizeLayoutConfig(saved?: Partial<Omit<LayoutConfig, 'footprint'>> & { footprint?: Partial<FootprintConfig> }, legacy = false): LayoutConfig {
  const defaults = defaultLayoutConfig();
  const config = contractFields(defaults, saved as Partial<LayoutConfig>);
  config.shantyScale = typeof saved?.shantyScale === 'number' && Number.isFinite(saved.shantyScale) ? Math.max(0, Math.min(3, saved.shantyScale)) : 1;
  config.suburbs ||= defaults.suburbs; // The engine requires a concrete suburb policy.
  config.gateVillage = typeof saved?.gateVillage === 'number' && Number.isFinite(saved.gateVillage) ? Math.max(0, Math.min(1, saved.gateVillage)) : saved?.gateVillages === true ? 1 : 0;
  if (saved?.portShelter === undefined && saved?.shelteredHarbour) config.portShelter = 1;
  if (saved?.medievalWalls) {
    config.wallStiffness ??= 1;
    config.wallTerrain ??= 1;
    config.wallTowerSpacing ??= 30;
  }
  if (saved?.riverControl && !config.riverControlMode) config.riverControlMode = 'bank-walls-chain';
  // dryDitches keeps the old local-supply draw until wetness is explicitly chosen.
  config.programme = contractFields(defaultProgrammeContext(), saved?.programme);
  // Optional fields reach Rust only when set, so older links keep their payload.
  // Preserve explicit null/0 and imported values for native validation; only
  // absent/undefined fields remain omitted. Never coerce optional inputs.
  if (saved?.programme?.template) config.programme.template = saved.programme.template;
  if (saved?.programme?.minHousingOccupancy !== undefined) config.programme.minHousingOccupancy = saved.programme.minHousingOccupancy;
  if (saved?.programme?.quarterInfillVariation !== undefined) config.programme.quarterInfillVariation = saved.programme.quarterInfillVariation;
  if (saved?.programme?.portPopulation !== undefined) config.programme.portPopulation = saved.programme.portPopulation;
  if (saved?.programme?.state !== undefined) config.programme.state = saved.programme.state;
  if (saved?.programme?.decay !== undefined) config.programme.decay = saved.programme.decay;
  const counts = normalizeProgrammeCounts(saved?.programme?.counts);
  if (Object.keys(counts).length) config.programme.counts = counts;
  if (config.programme.counts && saved?.programme?.countMode === 'force') config.programme.countMode = 'force';
  if (saved?.programme?.functions !== undefined) config.programme.functions = saved.programme.functions === null ? null : normalizeProgrammeFunctions(saved.programme.functions);
  if (saved?.siteArchetype) config.siteArchetype = saved.siteArchetype;
  if (saved?.siteArchetypes) config.siteArchetypes = { ...saved.siteArchetypes };
  if (saved?.retainedQuarterPlan) config.retainedQuarterPlan = saved.retainedQuarterPlan;
  if (saved?.growthBase) config.growthBase = saved.growthBase;
  if (saved?.growthBase && saved.growthCircuit) config.growthCircuit = saved.growthCircuit;
  if (saved?.fixedSites) config.fixedSites = [...saved.fixedSites];
  config.footprint = contractFields(defaults.footprint, saved?.footprint);
  // Missing controls in an existing scene retain the former geometry.
  if (saved) {
    config.footprint.cohesion = saved.footprint?.cohesion ?? 1;
    config.footprint.satellites = saved.footprint?.satellites ?? 0;
    config.footprint.branchDepth = saved.footprint?.branchDepth ?? 0;
  }
  // Old planned links follow the selected form without imposing a geometric outline on organic towns.
  if (config.footprint.mechanism === 'planned') config.footprint.mechanism = 'auto';
  config.params = { ...saved?.params };
  if (legacy && saved && !saved.footprint) {
    config.footprint = { ...defaults.footprint, mechanism: 'legacy', budget: 'radius' };
    config.accessMode = 'cultural';
  }
  if (legacy && saved && config.footprint.mechanism === 'legacy' && saved.axisAlignment === undefined) config.axisAlignment = 'culture';
  if (legacy && saved && config.footprint.mechanism === 'legacy' && saved.exitTreatment === undefined) config.exitTreatment = 'legacy';
  if (legacy && saved && config.footprint.mechanism === 'legacy' && saved.siteAdaptation === undefined) config.siteAdaptation = 0;
  if (legacy && saved && !saved.scope) config.scope = 'district';
  // Edits are not part of the defaults: carried through only when present.
  if (saved?.overrides) config.overrides = saved.overrides;
  if (saved?.phaseOverrides && Object.keys(saved.phaseOverrides).length) config.phaseOverrides = saved.phaseOverrides;
  return config;
}

export function normalizeParcelConfig(saved?: Partial<ParcelConfig>): ParcelConfig {
  const config: ParcelConfig = { ...contractFields(defaultParcelConfig(), saved), params: { ...saved?.params } };
  if (saved?.streetAlignedHomes === true) config.streetAlignedHomes = true;
  if (saved?.denserSmallholdings === true) config.denserSmallholdings = true;
  if (saved?.countrysideEnclosures === true) config.countrysideEnclosures = true;
  for (const key of ['plotEnclosure', 'fieldEnclosure'] as const) if (typeof saved?.[key] === 'number' && Number.isFinite(saved[key])) config[key] = Math.max(0, Math.min(1, saved[key]!));
  if (saved?.enclosureMaterial && saved.enclosureMaterial !== 'auto') config.enclosureMaterial = saved.enclosureMaterial;
  if (saved?.overrides) config.overrides = saved.overrides;
  if (saved?.zoneOperators && Object.keys(saved.zoneOperators).length) config.zoneOperators = saved.zoneOperators;
  return config;
}
