/**
 * What a quarter or a block becomes: a short list of uses in plain words, each written with the settings the engine
 * already takes for that quarter, its blocks and lots, plus the areas a generation left unbuilt. Pure: every function
 * works on a copy of the settings, the page runs it (page/shapeTools.ts).
 */
import type { V2Settings } from './contracts';
import type { World } from '../gen/types';
import type { Vec2 } from '../gen/core/geom';
import type { Layout, Shape } from '../../../rust/bridge/urban';
import type { BlockOverride, QuarterOverride } from '../../../rust/bridge/urbanConfig';
import type { RustTownSnapshot } from './rustUrban';
import { blockEditId, blockEditKey, inputBlocks } from '../../../rust/bridge/urbanBlockEdits';
import { quarterEditKey } from '../../../rust/bridge/urbanQuarterEdits';
import { nearestContour } from './contourGeometry';
import { nativeCityRecords } from './nativeProducts';
import { USEFUL_FLOORS, buildingTypeOf, cultureRoles, polygonArea } from './urbanEditOptions';
import { ensureEntries, overrideEntries } from './subdivisionGroup';

export type AreaUse = 'automatic' | 'housing' | 'market' | 'crafts' | 'palace' | 'worship' | 'garden' | 'square' | 'harbour' | 'nothing';
export type UsableArea = 'quarter' | 'block';

export interface AreaUseChoice {
  id: AreaUse;
  /** English source text. */
  label: string;
  help: string;
  /** 24 x 24 line icon. */
  icon: string;
}
export const AREA_USES: readonly AreaUseChoice[] = [
  { id: 'automatic', label: 'Automatic', help: 'The generation decides, from the town and its culture.', icon: 'M12 3v4M12 17v4M3 12h4M17 12h4M6 6l2.5 2.5M15.5 15.5L18 18M18 6l-2.5 2.5M8.5 15.5L6 18' },
  { id: 'housing', label: 'Housing', help: 'Ordinary houses.', icon: 'M3 12l9-8 9 8M6 10v10h12V10M10 20v-6h4v6' },
  { id: 'market', label: 'Market', help: 'Shops, inns and a market place.', icon: 'M4 10h16l-2-5H6zM5 10v10M19 10v10M5 15h14' },
  { id: 'crafts', label: 'Crafts', help: 'Workshops and the houses of craftsmen.', icon: 'M14 4l6 6-3 3-6-6zM12.5 8.5L4 17l3 3 8.5-8.5' },
  { id: 'palace', label: 'Palace or castle', help: 'A great residence on the largest block, in the way of this culture.', icon: 'M4 20V8h3v3h3V6h4v5h3V8h3v12zM10 20v-5h4v5' },
  { id: 'worship', label: 'Cathedral or temple', help: 'A great place of worship on the largest block, in the way of this culture.', icon: 'M12 2v6M9.5 4.5h5M6 21V12l6-4 6 4v9zM10 21v-5h4v5' },
  { id: 'garden', label: 'Garden', help: 'Trees and gardens, no houses.', icon: 'M12 21v-7M12 14a5 5 0 1 0-4-8 5 5 0 0 0 4 8zM12 14a5 5 0 0 0 4-8M5 21h14' },
  { id: 'square', label: 'Square', help: 'An open square.', icon: 'M4 6h16v12H4zM12 9v6M9 12h6' },
  { id: 'harbour', label: 'Harbour', help: 'Warehouses and quays, along navigable water.', icon: 'M12 7v13M12 7a2 2 0 1 0 0-4 2 2 0 0 0 0 4zM8 11h8M4 14c0 4 4 6 8 6s8-2 8-6' },
  { id: 'nothing', label: 'Nothing', help: 'No building: open ground.', icon: 'M5 5l14 14M19 5L5 19' },
];

/** The district role of the uses that change the way a whole quarter lives. The others are one or several blocks, which
 * the engine rebuilds alone. */
const QUARTER_ROLES: Partial<Record<AreaUse, string>> = { housing: 'commoner', market: 'market', crafts: 'craft', harbour: 'port' };
/** What a block of each use carries; `wholeBlock` keeps it in one lot, `culture` is the ordinary cut into house lots. */
const BLOCK_USES: Partial<Record<AreaUse, Pick<BlockOverride, 'role' | 'operator'>>> = {
  housing: { operator: 'culture' },
  market: { role: 'commerce.market', operator: 'wholeBlock' },
  crafts: { role: 'craft.workshop' },
  garden: { role: 'open.garden', operator: 'garden' },
  square: { role: 'open.plaza', operator: 'wholeBlock' },
  harbour: { role: 'commerce.warehouse' },
};
/** Great houses and sanctuaries, the most imposing first: the first one a culture declares is its own. */
const PALACES = ['elite.palace', 'elite.kancha-palace', 'civic.palace', 'defence.castle', 'defence.kasbah', 'defence.fortress', 'defence.fort', 'elite.manor', 'elite.villa', 'civic.longhall', 'defence.keep'],
  SANCTUARIES = [
    'worship.cathedral',
    'worship.mosque.friday',
    'worship.pyramid-precinct',
    'worship.temple.major',
    'worship.capitolium',
    'worship.confucian-temple',
    'worship.mortuary-temple',
    'worship.precinct',
    'worship.temple',
    'worship.ushnu',
    'worship.hof',
    'worship.kiva',
    'worship.parish',
    'worship.chapel',
    'worship.shrine',
  ];
/** The first kind the culture declares that the ground can hold (its declared size is floor area, on several storeys), else its smallest one, else `fallback`. */
const ownOf = (list: readonly string[], culture: string, fallback: string, area: number): string => {
  const own = new Set(cultureRoles(culture)),
    declared = list.filter(role => own.has(role)),
    least = (role: string) => buildingTypeOf(culture, role).area ?? 0;
  return declared.find(role => least(role) <= area * USEFUL_FLOORS) ?? [...declared].sort((a, b) => least(a) - least(b))[0] ?? fallback;
};
export const palaceRole = (culture: string, area = Infinity): string => ownOf(PALACES, culture, 'elite.palace', area);
export const sanctuaryRole = (culture: string, area = Infinity): string => ownOf(SANCTUARIES, culture, 'worship.temple', area);

type BlockUse = Pick<BlockOverride, 'role' | 'operator' | 'deleted'>;
/** What a block of a use carries; `area`: its ground, in m². */
export function blockUse(use: AreaUse, culture: string, area = Infinity): BlockUse {
  if (use === 'automatic') return {};
  if (use === 'nothing') return { deleted: true };
  const landmark = use === 'palace' ? palaceRole(culture, area) : use === 'worship' ? sanctuaryRole(culture, area) : undefined;
  return landmark ? { role: landmark, operator: 'wholeBlock' } : { ...BLOCK_USES[use] };
}
function useOfBlock(own: BlockOverride | undefined): AreaUse | undefined {
  if (own?.deleted) return 'nothing';
  const role = own?.role && own.role !== 'auto' ? own.role : undefined;
  if (!role) return own?.operator === 'culture' ? 'housing' : own?.operator === 'garden' ? 'garden' : 'automatic';
  if (PALACES.includes(role)) return 'palace';
  if (SANCTUARIES.includes(role)) return 'worship';
  return (Object.keys(BLOCK_USES) as AreaUse[]).find(use => BLOCK_USES[use]!.role === role);
}
/** The use the settings give an area; undefined: another kind, chosen in the full list. */
export function areaUseOf(settings: V2Settings, world: World | undefined, area: AreaRef): AreaUse | undefined {
  const blocks = overrideEntries(settings, area.town, 'block') as Record<string, BlockOverride> | undefined;
  if (area.kind === 'block') return useOfBlock(blocks?.[area.id]);
  const layout = layoutOf(world, area.town),
    quarter = overrideEntries(settings, area.town, 'quarter')?.[area.id] as QuarterOverride | undefined;
  if (quarter?.deleted) return 'nothing';
  const uses = layout ? buildable(layout, blocksOfQuarter(layout, area.index)).map(i => useOfBlock(blocks?.[blockEditKey(layout, i, blocks) ?? ''])) : [];
  for (const use of ['nothing', 'garden', 'crafts', 'harbour', 'housing'] as const) if (uses.length && uses.every(own => own === use)) return use;
  // One great block names its quarter.
  for (const use of ['palace', 'worship', 'square', 'market'] as const) if (uses.includes(use)) return use;
  if (!quarter?.role || quarter.role === 'auto') return 'automatic';
  return (Object.keys(QUARTER_ROLES) as AreaUse[]).find(use => QUARTER_ROLES[use] === quarter.role);
}

// ------------------------------------------------------------------------------------------------ unbuilt areas

export interface AreaRef {
  town: string;
  kind: UsableArea;
  id: string;
  index: number;
}
const layoutOf = (world: World | undefined, town: string): Layout | undefined => nativeCityRecords(world)?.[town]?.layouts[0];
/** The blocks a town laid out and left without a building: open ground the trim released (kind `reserve`), or removed by hand. */
export const unbuiltBlock = (layout: Layout | undefined, index: number): boolean => {
  const kind = layout?.blocks[index]?.kind;
  return kind === 'reserve' || kind === 'deleted';
};
/** The blocks that can carry a use: not a square of the plan, nor ground the programme holds. One made a square or a market by hand can. */
const buildable = (layout: Layout, blocks: readonly number[]): number[] => {
  const source = inputBlocks(layout);
  return blocks.filter(i => ['block', 'reserve', 'deleted'].includes(layout.blocks[i].kind) || ['block', 'reserve'].includes(source[i]?.kind));
};
/** An area held whole by a great building of the programme (a castle, a cathedral): no other use can take its ground. */
export function heldByProgramme(layout: Layout, kind: UsableArea, index: number): boolean {
  const blocks = kind === 'block' ? [index] : blocksOfQuarter(layout, index);
  return blocks.length > 0 && blocks.every(i => layout.blocks[i]?.kind.startsWith('reserve:') || layout.programme?.reservations?.some(r => r.block === i));
}
/** The blocks of a quarter, by index. */
export const blocksOfQuarter = (layout: Layout, quarter: number): number[] => layout.blocks.flatMap((block, i) => (block.quarter === quarter ? [i] : []));
/** A quarter turned to nothing: the engine removed its blocks and inner streets, its outline stays. */
export const emptiedQuarter = (layout: Layout | undefined, index: number): boolean => !!layout?.quarters[index] && (layout.config?.overrides?.quarters?.[quarterEditKey(layout, index)] as QuarterOverride | undefined)?.deleted === true;
export function unbuiltQuarter(layout: Layout | undefined, index: number): boolean {
  if (!layout?.quarters[index]) return false;
  if (emptiedQuarter(layout, index)) return true;
  const blocks = blocksOfQuarter(layout, index);
  return blocks.length > 0 && blocks.every(i => unbuiltBlock(layout, i));
}
/** Quarters leave a strip between them where a street, a wall or a square runs: a point there belongs to the nearest one. */
export const QUARTER_REACH = 15;
export function quarterNear(quarters: readonly Shape[], p: Vec2): number {
  let found = -1,
    least = QUARTER_REACH;
  quarters.forEach((shape, i) => {
    if (shape.outer.length < 3) return;
    const { distance } = nearestContour(shape, p);
    if (distance < least) ((found = i), (least = distance));
  });
  return found;
}
/** True when a building stands on the area's own lots (a spring and its basin belong to the town). */
export function holdsBuilding(world: World, area: AreaRef): boolean {
  const record = nativeCityRecords(world)?.[area.town],
    layout = record?.layouts[0];
  if (!record?.scene || !layout) return true;
  const lots = new Set(lotsOf(record, new Set(area.kind === 'block' ? [area.index] : blocksOfQuarter(layout, area.index))).parcels.filter(id => !id.includes('/spring/')));
  return record.scene.buildings.some(building => lots.has(building.parcel_id));
}
/** The outlines of an area that has none of its own on the map: an unused quarter keeps its index and its blocks, only
 * its outline is dropped (`trim::footprint`, hideUnusedQuarters). */
export function areaRings(layout: Layout, kind: UsableArea, index: number): Vec2[][] {
  const rings = (shape: Shape | undefined): Vec2[][] => (shape && shape.outer.length >= 3 ? [shape.outer, ...shape.holes] : []);
  if (kind === 'block') return rings(layout.blocks[index]?.shape);
  const own = rings(layout.quarters[index]?.shape);
  return own.length ? own : blocksOfQuarter(layout, index).flatMap(i => rings(layout.blocks[i].shape));
}

// ------------------------------------------------------------------------------------------------ settings

/** Lots of some blocks and the building requests standing on them. */
function lotsOf(record: RustTownSnapshot, blocks: ReadonlySet<number>): { parcels: string[]; requests: string[] } {
  const parcels = (record.partitions?.[0]?.parcels ?? []).flatMap(p => (blocks.has(p.block) && p.id ? [p.id] : [])),
    held = new Set(parcels);
  return { parcels, requests: (record.sites ?? []).flatMap(site => (held.has(site.parcel_id) ? [site.id] : [])) };
}
/** The block of a quarter that takes its great building: the largest one up to a size a building fills. */
const LANDMARK_AREA = 12000;
function landmarkBlock(layout: Layout, blocks: readonly number[]): number | undefined {
  const sized = blocks.map(i => ({ i, area: polygonArea(layout.blocks[i].shape) })),
    fitting = sized.filter(b => b.area <= LANDMARK_AREA);
  return (fitting.length ? fitting.sort((a, b) => b.area - a.area) : sized.sort((a, b) => a.area - b.area))[0]?.i;
}

/** The settings with an area turned to `use` (or to the engine role `role`, from the full list). Uses its lots, blocks and
 * houses had of their own are dropped; their outlines, cultures and looks stay. A block left unbuilt is given its own
 * outline as a drawn one: the engine then cuts it into lots like any block. Undefined: no such area on the map. */
export function settingsWithAreaUse(settings: V2Settings, world: World | undefined, area: AreaRef, use: AreaUse | { role: string }): V2Settings | undefined {
  const record = nativeCityRecords(world)?.[area.town],
    layout = record?.layouts[0];
  if (!record || !layout) return undefined;
  const next = structuredClone(settings),
    saved = overrideEntries(settings, area.town, 'block'),
    blocks = area.kind === 'block' ? [area.index] : buildable(layout, blocksOfQuarter(layout, area.index)),
    culture = layout.culture ?? settings.options.culture,
    source = inputBlocks(layout),
    free = typeof use === 'object' ? use.role : undefined,
    name: AreaUse | undefined = typeof use === 'object' ? undefined : use,
    emptied = area.kind === 'quarter' && emptiedQuarter(layout, area.index),
    emptyQuarter = area.kind === 'quarter' && !emptied && unbuiltQuarter(layout, area.index),
    // The quarter's own role: its streets and lots are drawn again. An unbuilt quarter is asked for by its blocks.
    role = area.kind === 'quarter' && !emptyQuarter ? (free ?? (name && QUARTER_ROLES[name])) : undefined,
    main = area.kind === 'quarter' ? landmarkBlock(layout, blocks) : undefined;
  const given = (index: number): BlockUse => {
    const ground = polygonArea(layout.blocks[index].shape);
    // Ground no street reaches holds no house lot; the engine keeps it as one garden.
    if (name === 'garden' && source[index]?.kind === 'reserve') return { operator: 'garden' };
    if (area.kind === 'block') return free ? { role: free } : blockUse(name!, culture, ground);
    // A built quarter is emptied by the engine as a whole, with its inner streets and squares.
    if (name === 'nothing') return emptyQuarter ? blockUse(name, culture) : {};
    if (name === 'garden') return blockUse(name, culture);
    if ((name === 'palace' || name === 'worship' || name === 'square') && index === main) return blockUse(name, culture, ground);
    if (!emptyQuarter || name === 'automatic') return {};
    if (name === 'crafts' || name === 'harbour' || (name === 'market' && index === main)) return blockUse(name, culture);
    return blockUse('housing', culture);
  };
  const entries = ensureEntries(next, area.town, 'block') as Record<string, BlockOverride>,
    own = lotsOf(record, new Set(blocks)),
    lots = overrideEntries(next, area.town, 'parcel');
  for (const id of own.parcels) {
    const lot = lots?.[id];
    if (!lot) continue;
    for (const field of ['role', 'function', 'households']) delete lot[field];
    if (lot.deleted === 'garden') delete lot.deleted;
    if (!Object.keys(lot).length) delete lots![id];
  }
  for (const index of blocks) {
    const id = blockEditKey(layout, index, saved);
    if (!id) continue;
    const { role: _role, operator: _operator, deleted: _deleted, ...kept } = entries[id] ?? {},
      generated = id.includes('/') ? undefined : source[index],
      use = given(index);
    // The outline an earlier use gave to an unbuilt block, not one the person drew.
    if (generated && kept.shape && blockEditId(layout, { holes: [], ...kept.shape }) === blockEditId(layout, generated.shape)) delete kept.shape;
    // Its own outline makes the engine take the use for the whole block: open ground, or a square or a market in place of houses.
    if (generated && (generated.kind === 'reserve' || generated.kind === 'place' || use.role === 'open.plaza' || use.role === 'commerce.market') && (use.role || use.operator) && !kept.shape && !kept.parts) kept.shape = structuredClone(generated.shape);
    const entry = { ...kept, ...use };
    if (Object.keys(entry).length) entries[id] = entry;
    else delete entries[id];
  }
  if (area.kind === 'quarter' && (role || emptied || name === 'automatic' || name === 'nothing')) {
    const quarters = ensureEntries(next, area.town, 'quarter') as Record<string, QuarterOverride>,
      { role: _role, deleted: _deleted, ...kept } = quarters[area.id] ?? {},
      entry: QuarterOverride = { ...kept, ...(role && { role }), ...(name === 'nothing' && !emptyQuarter && { deleted: true }) };
    if (Object.keys(entry).length) quarters[area.id] = entry;
    else delete quarters[area.id];
  }
  for (const id of own.requests) {
    delete next.urban?.buildings?.[`${area.town}/${id}`];
    delete next.urban?.buildings?.[id];
  }
  return next;
}

/** A use that stands on blocks (a palace, a garden, a square) has none in an emptied quarter: the quarter comes back first. */
export const needsBlocks = (use: AreaUse | { role: string }): boolean => typeof use === 'string' && ['garden', 'palace', 'worship', 'square'].includes(use);
/** Uses that need no street: open ground. */
export const openUse = (use: AreaUse | { role: string }): boolean => (typeof use === 'object' ? use.role.startsWith('open.') : ['nothing', 'automatic', 'garden', 'square'].includes(use));

/** Farthest water a harbour use reaches from the edge of its ground (m). */
const QUAY_REACH = 60;
/** True when water lies along these outlines. The whole edge is followed, and every distance up to the reach: a river
 * narrower than the reach, or one that runs along a straight side, counts as well as the sea. */
export function besideWater(world: World | undefined, rings: readonly (readonly Vec2[])[]): boolean {
  if (!world) return false;
  const { water, height } = world.terrain,
    step = Math.max(4, height.cell),
    wet = (x: number, y: number): boolean => {
      const i = Math.floor(x / height.cell),
        j = Math.floor(y / height.cell);
      return i >= 0 && j >= 0 && i < height.w && j < height.h && water[j * height.w + i] !== 0;
    };
  return rings.some(ring =>
    ring.some((a, i) => {
      const b = ring[(i + 1) % ring.length],
        length = Math.hypot(b.x - a.x, b.y - a.y),
        parts = Math.max(1, Math.ceil(length / step));
      for (let k = 0; k < parts; k++) {
        const x = a.x + ((b.x - a.x) * k) / parts,
          y = a.y + ((b.y - a.y) * k) / parts;
        for (let reach = 0; reach <= QUAY_REACH; reach += step) for (let turn = 0; turn < 8; turn++) if (wet(x + reach * Math.cos((turn * Math.PI) / 4), y + reach * Math.sin((turn * Math.PI) / 4))) return true;
      }
      return false;
    }),
  );
}

/** True when the water a harbour needs lies along the area. */
export function harbourAllowed(world: World | undefined, area: AreaRef): boolean {
  const layout = layoutOf(world, area.town);
  return !!layout && besideWater(world, areaRings(layout, area.kind, area.index));
}
