/** Assign functions to an entire building after MU has determined its walls,
 * circulation and openings. The allocator operates on a private plan copy.
 * The catalogue key stays the MU family, with a few role-specific programmes.
 * A purpose refines, but never replaces, a MU room kind. */
import { t } from './catalogue';
import { levelNote } from './levelNotes';
import { dist, polygonCentroid, polygonContains } from '../../gen/core/geom';
import { openWorkshop, unsuitableNeighbours } from './roomRoles';
import type { Habitat } from './habitat';
import { Rng } from '../../gen/core/rng';
import type { FittingKind, InteriorPlan, PlanRoom, PlanStorey, RoomUse } from '../interiors/contract';
import { familyOf } from '../interiors/families';
import { accessGraph, circulationRoom, type AccessNode } from './accessGraph';
import { furnishRooms, refinements } from './roomFurnish';

const baseKinds = {
  burial: 'store',
  classroom: 'parlour',
  library: 'parlour',
  refectory: 'hall',
  sanctuary: 'choir',
  nave: 'hall',
  sacristy: 'closet',
  armoury: 'store',
  guardroom: 'hall',
  throne: 'hall',
  common: 'parlour',
  study: 'parlour',
  office: 'parlour',
  infirmary: 'dormitory',
  archive: 'store',
  pantry: 'buttery',
  wineCellar: 'store',
  laboratory: 'workshop',
  bath: 'hall',
  prayer: 'hall',
  reception: 'hall',
} as const satisfies Record<string, RoomUse>;
type Refinement = keyof typeof refinements;
function withRefinements<T>(base: Record<keyof typeof baseKinds, T>) {
  const all = { ...base } as Record<keyof typeof baseKinds | Refinement, T>;
  for (const key of Object.keys(refinements) as Refinement[]) all[key] = base[refinements[key]];
  return all;
}
export const purposeKinds = withRefinements<RoomUse>(baseKinds);
type Purpose = keyof typeof purposeKinds;
type Use = RoomUse | Purpose;
type Weights = Partial<Record<Use, number>>;
type Programme = { priorities: Use[]; weights: Weights };
const programme = (priorities: Use[], weights: Weights): Programme => ({ priorities, weights });
const residential = programme(['hall', 'chamber'], { chamber: 7, kitchen: 6, parlour: 2, buttery: 1, closet: 2 });
const boarding = programme(['classroom', 'dormitory', 'kitchen', 'refectory', 'library'], { classroom: 7, dormitory: 8, laboratory: 2, chamber: 3, office: 2, infirmary: 2, store: 2, buttery: 1, common: 2, study: 3, archive: 1, privy: 2 });

// Priorities are minima in order of importance. Draw the other rooms from
// relative weights, subject to building-wide ceilings (including saved rooms).
// Single-use installations and open sites retain their dedicated MU recipes.
const programmes: Partial<Record<InteriorPlan['recipe'], Programme>> = {
  house: residential,
  farm: programme(['hall', 'stable', 'chamber'], { chamber: 5, kitchen: 6, buttery: 2, store: 5, workshop: 2, loft: 2 }),
  mansion: programme(['hall', 'host', 'kitchen', 'parlour'], { chamber: 6, servants: 4, parlour: 3, buttery: 2, closet: 1, library: 1 }),
  shop: programme(['shop', 'store'], { shop: 3, workshop: 3, store: 4, chamber: 5, servants: 1 }),
  inn: programme(['hall', 'chamber', 'kitchen', 'buttery'], { chamber: 12, dormitory: 3, host: 2, stable: 2, closet: 1, store: 2 }),
  tavern: programme(['hall', 'brewhouse', 'kitchen'], { hall: 4, store: 4, host: 3, buttery: 2, chamber: 1 }),
  lodging: programme(['hall', 'chamber', 'kitchen'], { chamber: 12, dormitory: 3, parlour: 2, closet: 1, store: 2 }),
  craft: programme(['workshop', 'store'], { workshop: 5, store: 3, shop: 4, chamber: 3, servants: 2 }),
  works: programme(['workshop', 'store'], { workshop: 8, store: 6, office: 1 }),
  mill: programme(['workshop', 'store'], { store: 6, loft: 3, chamber: 2 }),
  store: programme(['store'], { store: 9, loft: 3, office: 1 }),
  stable: programme(['stable', 'tack'], { stable: 8, store: 4, loft: 6, tack: 1 }),
  watch: programme(['guardroom'], { chamber: 3, store: 4, armoury: 2, dormitory: 2 }),
  fort: programme(['hall', 'guardroom', 'dormitory', 'armoury', 'kitchen', 'refectory'], { guardroom: 3, dormitory: 4, chamber: 4, host: 2, armoury: 2, stable: 1, infirmary: 1, buttery: 2, office: 2, store: 2, parlour: 2, servants: 2 }),
  barracks: programme(['dormitory', 'guardroom', 'armoury', 'refectory', 'kitchen'], { dormitory: 10, chamber: 3, armoury: 2, infirmary: 1, buttery: 2 }),
  palace: programme(['throne', 'chamber', 'kitchen', 'host', 'servants', 'refectory'], { chamber: 6, parlour: 5, servants: 4, guardroom: 2, library: 1, office: 2, buttery: 2, bath: 1 }),
  public: programme(['hall', 'office', 'archive'], { office: 5, archive: 2, parlour: 4, reception: 1 }),
  library: programme(['hall', 'archive'], { library: 7, archive: 3, office: 2, closet: 1 }),
  hospital: programme(['infirmary', 'reception', 'kitchen'], { infirmary: 8, chamber: 4, office: 2, store: 2, laboratory: 1 }),
  school: programme(['classroom', 'office', 'library'], { classroom: 9, laboratory: 2, office: 1, store: 2, refectory: 1 }),
  prison: programme(['guardroom', 'cell'], { cell: 14, parlour: 1, guardroom: 1, kitchen: 1, infirmary: 1 }),
  church: programme(['sanctuary', 'chamber', 'kitchen', 'sacristy'], { chamber: 6, parlour: 3, office: 2, archive: 1, buttery: 2 }),
  monastery: programme(['sanctuary', 'dormitory', 'refectory', 'kitchen', 'sacristy'], { cell: 9, chamber: 2, library: 2, infirmary: 1, store: 2, buttery: 1 }),
  mosque: programme(['prayer'], { bath: 3, library: 1, office: 1, store: 2 }),
  temple: programme(['sanctuary'], { sacristy: 2, store: 5, office: 1, chamber: 2 }),
  tomb: programme(['burial'], { prayer: 4, archive: 2, guardroom: 1, sacristy: 2, gallery: 5 }),
  market: programme(['shop', 'store'], { shop: 10, store: 4, office: 1 }),
  office: programme(['office', 'reception', 'parlour'], { office: 8, parlour: 3, archive: 2 }),
  habitat: programme(['hall', 'chamber', 'kitchen'], { chamber: 8, hall: 3, store: 1, parlour: 2 }),
  station: programme(['reception', 'office'], { hall: 4, store: 3, office: 2, workshop: 1 }),
  kitchen: programme(['kitchen', 'buttery'], { store: 5, buttery: 3, refectory: 3 }),
  power: programme(['workshop'], { workshop: 6, store: 3, office: 1 }),
  growing: programme(['workshop'], { workshop: 8, store: 4 }),
  wash: programme(['workshop'], { workshop: 6, store: 4 }),
  vault: programme(['store'], { store: 6, guardroom: 2, office: 1 }),
  gate: programme(['guardroom'], { guardroom: 4, armoury: 2, store: 2 }),
};

function profile(role: string, family: InteriorPlan['recipe'], variant?: string): Programme | undefined {
  if (family === 'hospital') {
    if (role === 'civic.hospice' || role === 'road_hospice') return programme(['infirmary', 'dormitory', 'kitchen', 'refectory'], { chamber: 5, dormitory: 4, infirmary: 3, store: 2, reception: 2 });
    if (role === 'civic.healer' || role === 'healer_house') return programme(['infirmary', 'store', 'chamber'], { study: 2, kitchen: 2, chamber: 2 });
    if (role === 'civic.clinic') return programme(['infirmary', 'reception', 'office'], { infirmary: 4, office: 3, laboratory: 2, store: 2 });
    if (role === 'civic.infirmary' || role === 'monastic_infirmary') return programme(['infirmary', 'store', 'reception'], { infirmary: 5, chamber: 2, office: 1 });
  }
  if (family === 'school' && (variant === 'campus.dormitories' || /academy|university|madrasa|calmecac/.test(role))) return boarding;
  if (family === 'lodging' && /caravanserai|funduq/.test(role)) return programme(['hall', 'stable', 'chamber', 'store', 'kitchen'], { chamber: 6, store: 5, dormitory: 3, stable: 2, tack: 1 });
  if (role === 'civic.fire-station') return programme(['workshop', 'dormitory', 'office'], { workshop: 4, store: 3, dormitory: 2, kitchen: 1 });
  if (role === 'defence.arsenal' || role === 'arsenal') return programme(['armoury', 'guardroom'], { armoury: 9, workshop: 3, office: 1 });
  if (family === 'craft' && /brewery/.test(role)) return programme(['brewhouse', 'store'], { brewhouse: 6, store: 4, shop: 1, chamber: 2 });
  if (/alchem/.test(role)) return programme(['laboratory', 'store'], { laboratory: 5, library: 2, store: 3, chamber: 1 });
  return programmes[family];
}

export const hasProgramme = (role: string, variant?: string) => !!profile(role, familyOf(role), variant);

// These are optional functions, in order of importance. A larger building
// can support a second speciality. Dedicated MU recipes never enter this pass.
const extras = (ordinary: Use[], fantasy: Refinement[]) => ({ ordinary, fantasy });
const specialities: Partial<Record<InteriorPlan['recipe'], ReturnType<typeof extras>>> = {
  house: extras(['buttery', 'study'], ['divination', 'reagents']),
  farm: extras(['kitchen', 'store'], ['reagents', 'potions']),
  mansion: extras(['servants', 'library'], ['divination', 'relics']),
  shop: extras(['workshop', 'office'], ['talismans', 'reagents']),
  inn: extras(['stable', 'store'], ['divination', 'talismans']),
  tavern: extras(['buttery', 'store'], ['potions', 'divination']),
  lodging: extras(['store', 'common'], ['divination', 'talismans']),
  craft: extras(['shop', 'office'], ['runes', 'reagents']),
  works: extras(['office', 'store'], ['runes', 'reagents']),
  mill: extras(['loft', 'office'], ['runes']),
  store: extras(['office', 'guardroom'], ['reagents', 'wards']),
  stable: extras(['store', 'loft'], ['potions', 'reagents']),
  watch: extras(['armoury', 'chamber'], ['scrying', 'wards']),
  fort: extras(['council', 'infirmary'], ['wards', 'scrying']),
  barracks: extras(['infirmary', 'office'], ['wards', 'runes']),
  palace: extras(['council', 'guardroom'], ['divination', 'scrying']),
  public: extras(['council', 'reception'], ['divination', 'grimoire']),
  library: extras(['library', 'scriptorium'], ['grimoire', 'scrying']),
  hospital: extras(['dispensary', 'office'], ['potions', 'reagents']),
  school: extras(['kitchen', 'refectory'], ['runes', 'grimoire']),
  prison: extras(['kitchen', 'infirmary'], ['wards', 'scrying']),
  church: extras(['office', 'archive'], ['relics', 'grimoire']),
  monastery: extras(['scriptorium', 'library'], ['relics', 'grimoire']),
  mosque: extras(['bath', 'library'], ['grimoire', 'divination']),
  temple: extras(['sacristy', 'archive'], ['scrying', 'relics']),
  tomb: extras(['prayer', 'guardroom'], ['relics', 'wards']),
  market: extras(['office', 'guardroom'], ['talismans', 'reagents']),
  office: extras(['archive', 'council'], ['divination', 'grimoire']),
  habitat: extras(['common', 'infirmary'], ['scrying', 'potions']),
  station: extras(['store', 'workshop'], ['scrying', 'wards']),
  kitchen: extras(['store', 'refectory'], ['potions', 'reagents']),
  power: extras(['store', 'office'], ['runes', 'wards']),
  growing: extras(['store', 'laboratory'], ['reagents', 'potions']),
  wash: extras(['store', 'office'], ['reagents', 'runes']),
  vault: extras(['guardroom', 'office'], ['wards', 'relics']),
  gate: extras(['armoury', 'store'], ['wards', 'scrying']),
};
function specialitiesFor(role: string, family: InteriorPlan['recipe']) {
  if (/alchem/.test(role)) return extras(['library', 'office'], ['reagents', 'grimoire']);
  if (/brewery|bakery/.test(role)) return extras(['shop', 'buttery'], ['potions', 'reagents']);
  if (/arsenal/.test(role)) return extras(['workshop', 'office'], ['runes', 'wards']);
  if (/wizard-tower|lore\.magic/.test(role)) return extras(['library', 'laboratory'], ['scrying', 'grimoire']);
  return specialities[family];
}
const limits: Weights = { burial: 1, sanctuary: 1, prayer: 1, sacristy: 1, kitchen: 1, refectory: 1, throne: 1, reception: 1, host: 1, stable: 2 };
const minima: Weights = { stable: 10, classroom: 9, dormitory: 10, refectory: 10, library: 7, kitchen: 5, chamber: 5, host: 6, infirmary: 9, laboratory: 7 };
const isPurpose = (use: string): use is Purpose => Object.hasOwn(purposeKinds, use);
const kindOf = (use: Use) => (isPurpose(use) ? purposeKinds[use] : use);
const circulation = new Set<RoomUse>(['passage', 'landing', 'gallery', 'gateway', 'tower', 'porch', 'court', 'ground', 'stage', 'privy']);
const front = new Set<Use>(['hall', 'reception', 'shop', 'guardroom', 'throne', 'classroom', 'prayer', 'sanctuary', 'talismans']);
const service = new Set<Use>(['kitchen', 'stable', 'workshop', 'armoury', 'store', 'tack', 'brewhouse', 'buttery', 'refectory', 'wards', 'potions', 'runes', 'reagents', 'dispensary']);
const privateUse = new Set<Use>(['chamber', 'servants', 'cell', 'host', 'dormitory', 'loft', 'divination', 'relics', 'scrying', 'grimoire', 'scriptorium']);
const spacious = new Set<Use>(['classroom', 'hall', 'refectory', 'dormitory', 'infirmary', 'library', 'throne', 'shop', 'workshop', 'stable', 'prayer', 'sanctuary']);
const equipment = withRefinements<FittingKind>({
  burial: 'grave',
  classroom: 'desk',
  library: 'shelf',
  refectory: 'table',
  sanctuary: 'altar',
  nave: 'bench',
  sacristy: 'shelf',
  armoury: 'rack',
  guardroom: 'table',
  throne: 'throne',
  common: 'table',
  study: 'table',
  office: 'desk',
  infirmary: 'bed',
  archive: 'shelf',
  pantry: 'shelf',
  wineCellar: 'barrel',
  laboratory: 'workbench',
  bath: 'pool',
  prayer: 'rug',
  reception: 'counter',
});

interface Space {
  s: PlanStorey;
  index: number;
  floor: number;
  room: PlanRoom;
  existing: Use;
  items: Set<FittingKind>;
  node: AccessNode;
  boarding: boolean;
  upperHousing: boolean;
  access: number;
  neighbours: PlanRoom[];
  annex: boolean;
  saved: boolean;
  seed: number;
}

function readUse(room: PlanRoom, family: InteriorPlan['recipe'], items: Set<FittingKind>): Use {
  if (room.purpose && isPurpose(room.purpose)) return room.purpose;
  if (family === 'tomb' && room.kind === 'store' && items.has('grave')) return 'burial';
  if (room.kind === 'choir') return 'sanctuary';
  if (room.kind === 'hall') {
    if (family === 'school') return 'classroom';
    if (family === 'palace' && items.has('throne')) return 'throne';
    if (family === 'mosque') return 'prayer';
    if (family === 'temple') return 'sanctuary';
    if (family === 'church' || family === 'monastery') return 'nave';
    if (['watch', 'gate', 'barracks', 'prison'].includes(family)) return 'guardroom';
  }
  if (room.kind === 'closet' && (family === 'church' || family === 'monastery')) return 'sacristy';
  if (room.kind === 'dormitory' && family === 'hospital') return 'infirmary';
  if (room.kind === 'store' && ['barracks', 'fort'].includes(family)) return 'armoury';
  if (room.kind === 'store' && ['library', 'public'].includes(family)) return 'archive';
  return room.kind;
}

// A direct doorway matters more than proximity through a wall. Read live
// room uses so the refectory follows a kitchen selected in the same pass.
const related: Partial<Record<Use, Use[]>> = {
  refectory: ['kitchen', 'buttery'],
  kitchen: ['refectory', 'buttery', 'store'],
  buttery: ['kitchen', 'refectory'],
  library: ['classroom', 'archive', 'office'],
  archive: ['library', 'office'],
  laboratory: ['classroom', 'library'],
  chamber: ['parlour', 'closet', 'chamber'],
  common: ['dormitory', 'chamber'],
  study: ['library', 'classroom'],
  dormitory: ['dormitory', 'infirmary', 'common'],
  infirmary: ['dormitory'],
  armoury: ['guardroom', 'gateway'],
  guardroom: ['gateway', 'armoury'],
  tack: ['stable'],
  sacristy: ['nave', 'sanctuary'],
  scriptorium: ['archive', 'library'],
  dispensary: ['infirmary', 'store'],
  council: ['throne', 'office', 'hall'],
  grimoire: ['library', 'archive', 'study', 'classroom'],
  potions: ['infirmary', 'reagents', 'kitchen', 'brewhouse', 'stable'],
  runes: ['workshop', 'armoury', 'laboratory', 'classroom'],
  scrying: ['guardroom', 'sanctuary', 'divination', 'library'],
  relics: ['sanctuary', 'sacristy', 'burial', 'guardroom'],
  reagents: ['laboratory', 'workshop', 'potions', 'store', 'runes'],
  wards: ['guardroom', 'armoury', 'gateway'],
  divination: ['throne', 'parlour', 'office', 'hall'],
  talismans: ['shop', 'hall', 'reception'],
};
function score(space: Space, use: Use) {
  const { existing, floor, access, annex, room, items } = space;
  if (room.area < (minima[use] ?? 2) || (floor && use === 'stable')) return -Infinity;
  if (use === 'burial') return Math.log2(Math.max(room.area, 1)) * 2;
  const native = existing === use;
  let value = native ? (items.size ? 4 : 2) : 0;
  const near = related[use];
  if (near && space.neighbours.some(r => near.includes((r.purpose ?? r.kind) as Use))) value += 3;
  // Two neighbours opening onto the same corridor are close even when
  // separated by a wall. Pair service rooms and group sleeping quarters.
  const lobby = space.node.parent;
  if (near && lobby && [...lobby.edges].some(n => n !== space.node && near.includes((n.room.purpose ?? n.room.kind) as Use))) value += 2;
  if (space.boarding) {
    const peers = lobby ? [...lobby.edges].filter(n => n.level === floor && n !== space.node && !circulationRoom(n.room)) : [];
    const shares = (role: Use) => peers.some(n => (n.room.purpose ?? n.room.kind) === role);
    // Along a long gallery the same graph distance can mean either a
    // service door opposite the dining room or a forty metre walk.
    if (use === 'kitchen' || use === 'refectory' || use === 'reception') {
      const mate = use === 'kitchen' ? 'refectory' : 'kitchen';
      const target = use === 'reception' ? space.s.doors.find(d => d.front) : space.s.doors.find(d => d.rooms.some(i => i !== null && (space.s.rooms[i].purpose ?? space.s.rooms[i].kind) === mate));
      if (target) {
        const d = Math.min(...space.s.doors.filter(d => d.rooms.includes(space.index)).map(d => dist(d.at, target.at)));
        if (use !== 'reception' && shares(mate)) value += 15;
        if (Number.isFinite(d)) value += 10 / (1 + d / 6);
      }
    }
    if (use === 'buttery' && !shares('kitchen') && !shares('refectory')) return -Infinity;
    if (use === 'archive' && !shares('library') && !shares('office')) return -Infinity;
    if (use === 'reception' && Number.isFinite(space.node.depth)) value -= space.node.depth * 3;
    if (use === 'common') {
      if (shares('common')) return -Infinity;
      value += floor ? 4 : -2;
    }
    if (use === 'privy' && (room.area > 21 || shares('privy'))) return -Infinity;
    if (use === 'study' && !floor) value += 2;
    if (space.upperHousing && !floor && privateUse.has(use)) return -Infinity;
    if (floor && (use === 'classroom' || use === 'laboratory')) value -= 8;
    if (floor && ['refectory', 'kitchen', 'buttery'].includes(use)) value -= 12;
    if (!floor && ['library', 'refectory', 'kitchen', 'laboratory'].includes(use)) value += 3;
    if (floor && use === 'infirmary') value += 4;
    if (use === 'dormitory' && room.area < 18) value -= 6;
    if (use === 'classroom' && room.area < 16) value -= 7;
    if (use === 'store' && room.area > 22) value -= 8;
    if (use === 'office' && room.area > 35) value -= 6;
    if (use === 'kitchen' && room.area > 12 && room.area < 70) value += 3;
    if (use === 'office' && space.node.depth <= 2) value += 2;
    if (use === 'library' && room.area >= 40) value += 3;
  }
  if (isPurpose(use) && items.has(equipment[use])) value += 1;
  if (front.has(use)) value += (floor ? -2 : 2) + access - Number(annex);
  if (service.has(use)) value += (floor ? -2 : 1) + Number(annex) - access / 2;
  if ((use === 'chamber' || use === 'host') && room.area > 65) value -= Math.min(7, (room.area - 65) / 30);
  if (privateUse.has(use)) value += (floor ? 2 : 0) - 1.5 * access;
  if (spacious.has(use)) value += Math.min(4, Math.log2(Math.max(1, room.area / 8)));
  else if (use === 'closet' || use === 'buttery' || use === 'office') value -= Math.min(3, room.area / 18);
  return value;
}

function inventory(s: PlanStorey, floor: number, protectedCount: number, family: InteriorPlan['recipe'], rng: Rng, nodes: AccessNode[], boarding: boolean, upperHousing: boolean): Space[] {
  const fixtures = s.rooms.map(() => new Set<FittingKind>());
  const pinned = new Set<number>();

  for (const piece of s.furniture ?? []) {
    const center = polygonCentroid(piece.outline);
    const index = s.rooms.findIndex(room => polygonContains(room.outline, center));
    if (index >= 0) {
      fixtures[index].add(piece.kind);
      if (piece.pinned) pinned.add(index);
    }
  }
  const access = s.rooms.map(() => 0);
  const neighbours = s.rooms.map((): PlanRoom[] => []);
  for (const door of s.doors) {
    const [a, b] = door.rooms;
    if (b !== null) {
      neighbours[a].push(s.rooms[b]);
      neighbours[b].push(s.rooms[a]);
    }
    for (const i of door.rooms) if (i !== null) access[i] += door.front ? 4 : 1;
  }
  for (const flight of s.stairs) {
    const i = s.rooms.findIndex(room => polygonContains(room.outline, floor ? flight.head : flight.foot));
    if (i >= 0) access[i] += 2;
  }
  const sizes = new Map<number, number>();
  for (const room of s.rooms) sizes.set(room.body, (sizes.get(room.body) ?? 0) + room.area);
  const largest = Math.max(...sizes.values());
  return s.rooms.map((room, index) => ({
    room,
    index,
    s,
    floor,
    items: fixtures[index],
    node: nodes[index],
    boarding,
    upperHousing,
    neighbours: neighbours[index],
    access: Math.min(4, Math.max(0, access[index] - 1)),
    annex: sizes.get(room.body)! < largest || (protectedCount > 0 && index >= protectedCount),
    existing: readUse(room, family, fixtures[index]),
    saved: index < protectedCount || pinned.has(index),
    seed: rng.next(),
  }));
}

const names: Partial<Record<Use, string>> = {
  privy: 'latrines',
  burial: 'chambre funéraire',
  classroom: 'salle de classe',
  dormitory: 'dortoir',
  kitchen: 'cuisine',
  refectory: 'réfectoire',
  library: 'bibliothèque',
  chamber: 'chambre',
  hall: 'salle',
  throne: 'salle du trône',
  host: 'appartements',
  servants: 'logement du personnel',
  guardroom: 'salle des gardes',
  armoury: 'armurerie',
  sanctuary: 'sanctuaire',
  sacristy: 'sacristie',
  prayer: 'salle de prière',
  cell: 'cellule',
  infirmary: 'infirmerie',
  stable: 'écurie',
  tack: 'sellerie',
  store: 'réserve',
  reception: 'accueil',
  shop: 'boutique',
  workshop: 'atelier',
  common: 'salle commune',
  study: 'salle d’étude',
  office: 'bureau',
  archive: 'archives',
  laboratory: 'laboratoire',
  parlour: 'salon',
  buttery: 'office',
  brewhouse: 'brasserie',
};

/** What a building of this role could not hold, apart from the remarks left by
 * the furniture of its rooms. */
export interface ProgrammeNotes {
  reduced: string[];
  fittings: string[];
}

/** Saved rooms occupy the first N slots in each storey, including when
 * joinExtension appends a wing. Count those rooms, never change them.
 * Complexity after inventory is O(rooms × functions), independent of lot size. */
export function assignProgramme(
  role: string,
  storeys: PlanStorey[],
  seed: number,
  protectedCounts: number[],
  levelSeeds: number[],
  variant?: string,
  setting: 'realistic' | 'fantasy' = 'realistic',
  context?: Habitat,
  yard: Use[] = [],
  upperSanitation = context?.upperSanitation ?? false,
): ProgrammeNotes {
  const family = familyOf(role);
  const p = profile(role, family, variant);
  const reduced: string[] = [],
    fittings: string[] = [];
  if (!p) return { reduced, fittings };
  const rng = new Rng('programme/' + role + '/' + seed);
  const graph = accessGraph(storeys);
  const upperHousing = graph.slice(1).some(nodes => nodes.some(n => !circulationRoom(n.room) && n.room.area >= 10));
  const spaces = storeys.flatMap((s, i) => inventory(s, i, protectedCounts[i] ?? 0, family, rng.fork(i + '/' + levelSeeds[i]), graph[i], p === boarding, upperHousing));
  const production = context && (family === 'craft' || family === 'works') ? p.priorities[0] : undefined;
  let workArea = 0,
    ancillaryArea = 0;
  function recordArea(use: Use, area: number) {
    if (!production) return;
    if (use === production) workArea += area;
    if (use === 'shop' || use === 'store') ancillaryArea += area;
  }
  // A hospital can have many wards. A school, palace or barracks generally
  // needs one infirmary. Apply ceilings to retained native candidates as well
  // as to new draws, or repeated wings would bypass them.
  // Protect access BEFORE choosing destinations. A landing, the front
  // room and a through-bay cannot become bedrooms or private stores.
  const routes = new Set<Space>();
  if (context)
    for (const x of spaces) {
      if (x.saved || circulation.has(x.room.kind) || x.room.zone !== undefined) continue;
      if (x.node.stairs || x.node.edges.size > 1 || x.s.doors.some(d => d.rooms[0] === x.index && (d.front || (d.rooms[1] === null && x.node.edges.size > 0)))) routes.add(x);
    }
  function fit(x: Space, use: Use) {
    if (use === 'privy' && x.floor > 0 && !upperSanitation) return -Infinity;
    const value = score(x, use);
    if (!context || !Number.isFinite(value)) return value;
    const kind = kindOf(use);
    // The entrance to a dedicated stable opens into the stall hall.
    // Attached stables in inns and farms remain private destinations.
    const stallHall = family === 'stable' && kind === 'stable' && !x.node.stairs;
    if (!stallHall && routes.has(x) && kind !== 'hall' && kind !== 'shop' && !(kind === 'workshop' && !x.node.stairs && x.node.edges.size <= 1 && (family === 'craft' || family === 'works'))) return -Infinity;
    // At the first allocation the other rooms still have provisional
    // labels. A bedroom to be reassigned is not a locked neighbour.
    if (x.neighbours.some(r => unsuitableNeighbours(r, { kind }) && !provisional?.has(r))) return -Infinity;
    const { wealth, communal, court, row } = context;
    const area = x.room.area;
    if (production) {
      if (use === production && area < 8) return -Infinity;
      if (use === 'shop' && (x.floor || area < 6)) return -Infinity;
      if ((use === 'shop' || use === 'store') && ancillaryArea + area > workArea) return -Infinity;
    }
    if (family === 'fort') {
      if (use === 'chamber' || use === 'host') return value + (x.floor ? 12 : -9) - Math.abs(area - 21) / 5;
      if (use === 'kitchen' || use === 'armoury' || use === 'guardroom') return value + (x.floor ? -14 : 6) - Math.abs(area - 26) / 7;
    }
    if ((use === 'study' || use === 'bath') && family !== 'baths' && area > 26) return -Infinity;
    if ((kind === 'buttery' || kind === 'closet') && area > 18) return -Infinity;
    if (use === 'buttery' && !x.neighbours.some(r => r.kind === 'kitchen') && ![...(x.node.parent?.edges ?? [])].some(n => n.room.kind === 'kitchen')) return -Infinity;
    if (use === 'privy') {
      if (context.indoorSanitation && !x.node.edges.size) return -Infinity;
      // A detached sanitary block in a guest compound may contain several stalls.
      const block = !x.floor && (family === 'lodging' || family === 'inn') && x.node.edges.size === 0 && x.s.doors.some(d => d.rooms[0] === x.index && d.rooms[1] === null && !d.front);
      // In an elevated dwelling use a small block directly off a landing
      // when the ground level consists entirely of stair cores.
      const upstairs = x.floor > 0 && (family === 'lodging' || family === 'inn') && x.node.edges.size === 1 && x.node.parent && circulationRoom(x.node.parent.room);
      return yard.includes('privy') || area < 1.4 || area > (block || upstairs ? 12 : 10) || x.node.stairs ? -Infinity : value - area - (x.floor ? 4 : 0);
    }
    if (use === 'stable' && (yard.includes('stable') || area < 16 || x.floor || !x.s.doors.some(d => d.rooms[0] === x.index && d.rooms[1] === null))) return -Infinity;
    if (use === 'hall' && (family === 'lodging' || family === 'inn') && x.floor) return -Infinity;
    if (use === 'chamber' && area > 55) return -Infinity;
    let bonus = 0;
    if (use === 'hall' || use === 'workshop' || use === 'shop') bonus += Math.min(6, area / 10) - 6 * Number(!!x.floor);
    if ((family === 'inn' || family === 'lodging') && x.upperHousing && !x.floor && privateUse.has(use)) bonus -= 12;
    if (use === 'dormitory') bonus += (communal ? 6 : 0) + 4 - 9 * wealth + (area > 24 ? 3 : -3);
    if (use === 'chamber' || use === 'host') bonus += 4 * wealth + (x.floor ? 4 : -1) - (communal ? 3 : 0);
    if (use === 'parlour' || use === 'study' || use === 'bath') bonus += 8 * wealth - 4 + (court ? 2 : 0);
    if (use === 'kitchen') bonus += (x.floor ? -7 : 3) + (court && x.annex ? 3 : 0);
    if (use === 'store' || use === 'buttery') bonus += (row && !x.floor ? 3 : 0) + (area < 15 ? 3 : -area / 12);
    return value + bonus;
  }
  const slots = spaces.filter(x => !circulation.has(x.room.kind)).length;
  const ceilings: Weights = {
    common: Math.ceil(slots / 9),
    study: Math.ceil(slots / 8),
    ...limits,
    infirmary: family === 'hospital' ? Infinity : 1,
    library: family === 'library' ? Infinity : 1,
    armoury: role.includes('arsenal') ? Infinity : Math.max(1, Math.ceil(spaces.length / 48)),
    bath: family === 'baths' ? Infinity : 2,
    archive: family === 'library' || family === 'office' ? Infinity : 2,
    laboratory: family === 'school' ? Math.max(1, Math.ceil(spaces.length / 15)) : Infinity,
    classroom: p === boarding ? Math.max(1, Math.ceil(slots * 0.23)) : Infinity,
  };
  const counts: Weights = {};
  const count = (use: Use) => counts[use] ?? 0;
  const add = (use: Use) => (counts[use] = count(use) + 1);
  for (const use of yard) add(use);
  if (context && family === 'fort') {
    ceilings.stable = 1;
    ceilings.dormitory = /castle|kasbah/.test(role) ? Math.max(1, Math.ceil(slots / 14)) : Math.ceil(slots / 5);
    ceilings.guardroom = 3;
  }
  if (yard.includes('stable')) ceilings.stable = 1;
  const pending = new Set<Space>();
  const changed = new Set<Space>();
  const church = family === 'church' || family === 'monastery';
  // A single-room chapel has no separate choir. A chancel may also span
  // several open polygons, only one of which owns the principal altar.
  const sacred = spaces.filter(x => x.existing === 'sanctuary' || (church && x.existing === 'nave'));
  const rank = (x: Space) => (x.saved ? 16 : 0) + (x.existing === 'sanctuary' ? 8 : 0) + (!x.floor ? 4 : 0) + (x.items.has('altar') ? 2 : 0) + Math.min(1, x.room.area / 100);
  const sanctuary = sacred.reduce<Space | undefined>((a, x) => (!a || rank(x) > rank(a) ? x : a), undefined);
  // Halls can return several independent nave/choir pairs with the same body
  // number. A secondary open zone is one room, even when MU split its floor
  // into several polygons. Allocate on the largest polygon and keep the rest
  // clear of extra altars, fonts and other furnishings from its old use.
  const secondary = new Map<number, Map<number, Space>>();
  if (church)
    for (const x of sacred) {
      const zone = x.room.zone;
      if (zone === undefined || (x.s === sanctuary?.s && zone === sanctuary.room.zone)) continue;
      const zones = secondary.get(x.floor) ?? new Map<number, Space>();
      secondary.set(x.floor, zones);
      if ((zones.get(zone)?.room.area ?? -1) < x.room.area) zones.set(zone, x);
    }
  const continuations = new Map<Space, Space>();
  for (const x of spaces) {
    const { room, existing, saved } = x;
    const sameNave = sanctuary && room.zone !== undefined && room.zone === sanctuary.room.zone && x.s === sanctuary.s;
    // An open prayer hall consists of several MU polygons. Its side
    // aisles also carry routes to the towers and must stay public.
    if (!saved && context && (family === 'mosque' || family === 'temple') && room.zone !== undefined && !circulation.has(room.kind) && room.kind !== 'tower') {
      room.kind = 'hall';
      room.purpose = family === 'mosque' ? 'prayer' : x === sanctuary ? 'sanctuary' : 'nave';
      add(room.purpose as Use);
    } else if (!saved && !x.floor && production && room.purpose === 'openWorkshop') {
      room.kind = kindOf(production);
      room.purpose = production === 'brewhouse' ? 'openBrewery' : 'openWorkshop';
      add(production);
    } else if (x === sanctuary) {
      if (!saved) room.purpose = 'sanctuary';
      add('sanctuary');
    } else if (!saved && context && room.kind === 'privy' && ((x.floor > 0 && !upperSanitation) || (yard.includes('privy') && room.area >= 2) || (context.indoorSanitation && !x.node.edges.size))) {
      room.kind = 'closet';
      delete room.purpose;
      x.existing = 'closet';
      pending.add(x);
    } else if (context && !saved && !x.floor && (family === 'inn' || family === 'lodging') && room.kind === 'stable' && x.s.doors.some(d => d.rooms[0] === x.index && d.rooms[1] === null && !d.front && d.width >= 1.6)) {
      // The stall bay was reserved with its animal gate before allocation.
      add('stable');
    } else if (saved || circulation.has(room.kind)) add(existing);
    else if (church && (existing === 'nave' || existing === 'sanctuary') && (sameNave || (!x.floor && !x.annex && room.zone === undefined && sanctuary?.room.zone === undefined))) {
      room.kind = 'hall';
      room.purpose = 'nave';
      add('nave');
    } else if (room.zone !== undefined && secondary.get(x.floor)?.has(room.zone)) {
      const owner = secondary.get(x.floor)!.get(room.zone)!;
      if (owner === x) pending.add(x);
      else continuations.set(x, owner);
    } else if (
      (room.zone !== undefined && !church && family !== 'tomb' && family !== 'temple' && family !== 'mosque') ||
      x.items.has('millstone') ||
      x.items.has('bell') ||
      (x.items.has('fire') && existing === 'kitchen' && !count('kitchen')) ||
      (x.items.has('furnace') && !Object.hasOwn(refinements, existing))
    ) {
      // Retain an open ensemble or fixed plant as planned by MU.
      if (isPurpose(existing)) room.purpose = existing;
      add(existing);
    } else pending.add(x);
    if (!pending.has(x)) recordArea(openWorkshop(room) ? room.kind : existing, room.area);
  }

  const provisional = production ? new Set([...pending].map(x => x.room)) : undefined;
  function assign(space: Space, use: Use) {
    const { room, existing } = space;
    add(use);
    recordArea(use, room.area);
    provisional?.delete(room);
    pending.delete(space);
    if (use !== existing) {
      changed.add(space);
      room.kind = kindOf(use);
    }
    if (isPurpose(use)) room.purpose = use;
    else delete room.purpose;
  }

  const missing: string[] = [];
  // Production gets first choice of the ground floor. Do not trade a
  // large, accessible forge for the native label of a tiny back room.
  // A yard shed counts towards the programme, but cannot take the
  // place of the principal production floor inside the building.
  if (production && !workArea) {
    let bay: Space | undefined;
    for (const x of pending) {
      if (!x.floor && x.room.area > (bay?.room.area ?? 0) && Number.isFinite(fit(x, production))) bay = x;
    }
    if (bay) assign(bay, production);
  }
  // A domestic parlour can serve as the common room in a small house.
  if (family === 'house' && count('parlour')) add('hall');
  const additions: Use[] = [];
  const priorities = p.priorities.filter(use => !context || family !== 'inn' || use !== 'buttery');
  if (context && family === 'fort' && /castle|kasbah/.test(role)) {
    priorities.splice(0, priorities.length, 'hall', 'chamber', 'kitchen', 'guardroom', 'dormitory', 'armoury', 'refectory');
    if (slots >= 8) additions.push('host');
    if (slots >= 5) priorities.push('privy');
  }
  if (p === boarding && pending.size >= 8) priorities.push('office', 'laboratory', 'infirmary');
  if (p === boarding && pending.size >= 13) priorities.push('reception', 'common', 'study');
  // In a boarding school with a distinct great hall, reserve it for communal
  // dining. On tiny lots the first usable classroom still has priority.
  if (p === boarding && pending.size >= 6 && !count('refectory')) {
    const greatHall = [...pending].filter(x => !x.floor && x.room.area >= 100 && x.room.kind === 'hall').sort((a, b) => b.room.area - a.room.area)[0];
    if (greatHall) {
      assign(greatHall, 'refectory');
      if (!count('kitchen')) priorities.unshift('kitchen');
    }
  }
  if (family === 'house' && spaces.length >= 3) priorities.push('kitchen');
  if (context) {
    if (family === 'lodging' || family === 'inn' || family === 'tavern' || (family === 'office' && slots >= 4) || (['farm', 'barracks', 'hospital', 'school'].includes(family) && slots >= 5)) priorities.push('privy');
    if ((family === 'lodging' || family === 'inn') && slots >= 5) {
      if (context.communal) additions.push('dormitory');
      else if (context.wealth >= 0.72) additions.push(context.court ? 'bath' : 'study');
      else if (context.row) additions.push('store');
      else if (context.court) additions.push('parlour');
    }
  }
  function reserve(use: Use, optional = false) {
    if (count(use)) return true;
    let best: Space | undefined,
      top = -Infinity;
    for (const space of pending) {
      if (optional && (space.node.stairs || space.room.zone !== undefined || space.room.area < (use === 'scrying' || use === 'council' ? 14 : 8))) continue;
      const value = fit(space, use) + rng.range(0, 1.5);
      if (value > top) [best, top] = [space, value];
    }
    if (best) assign(best, use);
    return !!best;
  }
  for (const use of priorities) {
    if (!reserve(use) && family !== 'house' && !(family === 'church' && !spaces.some(x => x.annex && !circulation.has(x.room.kind)))) missing.push(t(names[use] ?? use, use));
  }
  for (const use of additions) reserve(use, true);
  if (context && family === 'inn' && !count('buttery')) reserve('buttery', true);
  if (missing.length) reduced.push(t('Programme réduit, pièces disponibles trop petites ou insuffisantes pour ', 'Reduced programme, rooms too small or too few for ') + missing.join(', ') + '.');

  // Count useful enclosed rooms, not passages or scraps of floor. Give
  // specialities only spare capacity after every required function has fitted.
  const capacity = spaces.filter(x => !circulation.has(x.room.kind) && x.room.zone === undefined && x.room.area >= 8).length;
  const extra = specialitiesFor(role, family);
  if (extra && capacity >= 5 && priorities.every(use => count(use))) {
    const tiers = capacity >= 12 ? 2 : 1;
    for (let i = 0; i < tiers; i++) {
      if (setting === 'fantasy' && extra.fantasy[i]) reserve(extra.fantasy[i], true);
      if (extra.ordinary[i]) reserve(extra.ordinary[i], true);
    }
  }

  // Weighted sampling without building a list of every room/function pair.
  // A small preference for a compatible existing fit keeps good plans stable.
  const guestHouse = context && (family === 'inn' || family === 'lodging');
  const options = Object.entries(guestHouse ? { ...p.weights, refectory: 3, common: 2 } : p.weights) as [Use, number][];
  for (const x of pending) {
    // A native room already furnished for its use is not a blank slot.
    // Keep traditional domestic, public and workshop suites together.
    if (x.items.size && !Object.hasOwn(refinements, x.existing) && !['school', 'fort', 'church', 'monastery', 'palace', 'tomb', 'barracks'].includes(family) && count(x.existing) < (ceilings[x.existing] ?? Infinity)) {
      assign(x, x.existing);
      continue;
    }
    if (x.items.size && p.weights[x.existing] && Number.isFinite(score(x, x.existing)) && count(x.existing) < (ceilings[x.existing] ?? Infinity)) {
      assign(x, x.existing);
      continue;
    }
    const draw = new Rng(x.seed);
    let total = 0,
      chosen: Use | undefined;
    for (const [use, weight] of options) {
      if (count(use) >= (ceilings[use] ?? Infinity)) continue;
      const value = fit(x, use);
      if (!Number.isFinite(value)) continue;
      const mass = (weight * Math.exp(value / 2.5)) / Math.sqrt(1 + count(use));
      total += mass;
      if (draw.float() * total < mass) chosen = use;
    }
    if (chosen) assign(x, chosen);
    else if (context && (routes.has(x) || !Number.isFinite(fit(x, x.existing)))) assign(x, x.room.area < 8 ? 'passage' : 'hall');
    else if (x.room.area < 2 && x.existing === 'hall') assign(x, 'passage');
  }
  for (const [x, owner] of continuations) {
    x.room.kind = owner.room.kind;
    x.room.purpose = owner.room.purpose;
    if (x.s.furniture) x.s.furniture = x.s.furniture.filter(f => f.pinned || !polygonContains(x.room.outline, polygonCentroid(f.outline)));
  }
  // A desk count, missing optional bench or a change of label never
  // invalidates a native set. Refit only changed uses and empty rooms.
  if (context) return { reduced, fittings };
  const redraw = storeys.map((): number[] => []);
  for (const x of spaces) {
    if (x.saved || continuations.has(x) || circulation.has(x.room.kind)) continue;
    if (changed.has(x) || !x.items.size || (x.room.purpose === 'nave' && x.items.has('altar'))) redraw[x.floor].push(x.index);
  }
  for (const [floor, rooms] of redraw.entries()) {
    const notes = furnishRooms(storeys[floor], rooms, seed + floor + (levelSeeds[floor] ?? 0), role, family);
    for (const note of notes) fittings.push(levelNote(floor, note));
  }
  return { reduced, fittings };
}

/** Redistribute the uses of an open building and list every remark. */
export function allocateProgramme(...request: Parameters<typeof assignProgramme>): string[] {
  const { reduced, fittings } = assignProgramme(...request);
  return [...reduced, ...fittings];
}
