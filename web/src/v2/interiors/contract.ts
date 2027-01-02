/** The contract of the floor plans (rust/crates/interiors): what a building tells, and the plan it gets. Map metres, y down. */
import type { Point } from '../../../../rust/bridge/housesContract';

import type { AtticUse } from '../../render/houseTypes';

export type { Point };
export interface InteriorCard {
  id: string;
  /** Its use in the town: `dwelling.house`, `commerce.inn`… */
  role: string;
  /** The culture of the house, which gives its floors; the planner does not read it. */
  culture?: string;
  /** `upper`: the outline of each storey over the first, where it is not that of the first; `single`: nothing divides it. */
  bodies: { outline: Point[]; floors: number; eave?: number; upper?: Point[][]; single?: boolean }[];
  /** The walls as they are seen (outside.ts): the plan opens there and nowhere else. */
  outside?: Outside;
  /** Where people come from: the front door is on the wall nearest to it. */
  entrance: Point;
  /** A measured street opening. Only used to fit the finished plan on the client. */
  facadeWidth?: number;
  /** The street wall of a documented town house (render/houseTypes.ts): the plan opens where the facade does. */
  front?: {
    edge: [Point, Point];
    insets: number[];
    walk: boolean;
    openings: { kind: 'door' | 'portal' | 'shop' | 'passage' | 'window' | 'hatch'; floor: number; x: number; width: number }[];
    stacks: Point[];
    /** Fires of the ground floor without a stack. */
    fires: Point[];
    /** Its walls on other streets, whose windows are drawn too. */
    sides?: { edge: [Point, Point]; openings: { floor: number; x: number; width: number }[] }[];
    units: number;
    attic?: AtticUse & { lights: { kind: string; level: number; x: number; width: number; behind?: number; bay?: number }[] };
  };
  /** Walls of other buildings: nothing opens against them. */
  neighbours: Point[][];
}
/** An opening of an outer wall, its two ends on the wall with the rooms on the left from `a` to `b`. */
export interface SeenOpening {
  kind: 'door' | 'open' | 'window';
  floor: number;
  a: Point;
  b: Point;
  /** Heights (m) over the floor of its storey. */
  sill: number;
  head: number;
}
export interface Outside {
  openings: SeenOpening[];
  /** Middle of each chimney. */
  stacks: Point[];
  /** Windows show a floor under the roof. */
  attic: boolean;
}
export type RoomUse =
  | 'hall'
  | 'parlour'
  | 'passage'
  | 'kitchen'
  | 'buttery'
  | 'store'
  | 'shop'
  | 'workshop'
  | 'host'
  | 'stable'
  | 'tack'
  | 'gateway'
  | 'brewhouse'
  | 'privy'
  | 'landing'
  | 'gallery'
  | 'chamber'
  | 'dormitory'
  | 'closet'
  | 'servants'
  | 'lumber'
  | 'loft'
  | 'choir'
  | 'porch'
  | 'tower'
  | 'stage'
  | 'cell'
  | 'court'
  | 'ground';
/** What stands in the rooms (rust/crates/interiors: halls.rs, furnish.rs). */
export type FittingKind =
  | 'dais'
  | 'stage'
  | 'sand'
  | 'rug'
  | 'pool'
  | 'pillar'
  | 'altar'
  | 'pulpit'
  | 'niche'
  | 'statue'
  | 'font'
  | 'bench'
  | 'tier'
  | 'table'
  | 'desk'
  | 'shelf'
  | 'counter'
  | 'throne'
  | 'bed'
  | 'crates'
  | 'stall'
  | 'millstone'
  | 'fire'
  | 'bell'
  | 'chest'
  | 'barrel'
  | 'stool'
  | 'workbench'
  | 'tree'
  | 'rail'
  | 'trough'
  | 'hay'
  | 'logs'
  | 'rack'
  | 'stone'
  | 'rubble'
  | 'grave'
  | 'furnace'
  | 'stokemouth'
  | 'pump'
  | 'crop'
  | 'tread'
  | 'landingslab'
  | 'upperstep'
  | 'lowerstep'
  | 'rope'
  | 'path'
  | 'pier';
export interface PlanFitting {
  /** Kept when the workshop refurnishes this room. */
  pinned?: boolean;
  kind: FittingKind;
  outline: Point[];
}
export interface PlanRoom {
  /** Specialist use within a MU room category, with a local furniture draw. */
  purpose?: string;
  furnishingSeed?: number;
  floor?: import('./floors').FloorLook;
  kind: RoomUse;
  body: number;
  outline: Point[];
  /** Floor inside the walls (m²). */
  area: number;
  /** Rooms of one zone are one open space, without a wall between them. */
  zone?: number;
}
export interface PlanDoor {
  /** A side without a wall, between two posts or piers: nothing over it but the roof. */
  open?: true;
  /** Open passage, with no door leaf even in an enclosed interior. */
  arch?: true;
  /** An opening onto the shared walkable courtyard. */
  courtDoor?: true;
  at: Point;
  along: Point;
  width: number;
  /** Rooms on either side; an outer door has one. */
  rooms: [number, number | null];
  front: boolean;
}
export interface PlanWindow {
  at: Point;
  along: Point;
  width: number;
  room: number;
  /** Heights (m) over the floor, where the wall outside tells them. */
  sill?: number;
  head?: number;
}
export interface PlanStorey {
  /** The bare-plan experiment permits transit through a hall or shop. */
  checkedAccess?: true;
  rooms: PlanRoom[];
  doors: PlanDoor[];
  windows: PlanWindow[];
  stairs: { outline: Point[]; foot: Point; head: Point }[];
  hearths: { outline: Point[] }[];
  furniture?: PlanFitting[];
  /** What lies around the rooms, or under them: a terrace, a basin, the sand of an arena. */
  grounds?: PlanFitting[];
  /** Where the slopes of the roof leave no room to stand. */
  low?: Point[][];
  /** Thickness (m) of its outer walls, when it is not OUTER_WALL. */
  wall?: number;
  partition?: number;
  looseWalls?: { a: Point; b: Point }[];
}
export interface InteriorPlan {
  /** Ground-floor index when the workshop includes basements. */
  ground?: number;
  storeys: PlanStorey[];
  /** The table of rooms it follows (rust/crates/interiors: halls.rs, recipes.rs, then plain.rs). */
  recipe: keyof (typeof import('../../../../rust/crates/interiors/src/families.json'))['buildings'] | keyof (typeof import('../../../../rust/crates/interiors/src/families.json'))['sites'] | 'worship';
  /** How many storeys stand under the roof, the last ones. */
  attic: number | false;
  /** 2: no plan. */
  fallback: number;
  faults: unknown[];
  /** Of its card. */
  culture?: string;
}
/** Thickness (m) of an outer wall, inside the outline of the map, and of a partition. */
export const OUTER_WALL = 0.3,
  PARTITION = 0.15,
  /** Width (m) from which an opening is an arch, without a leaf. */
  ARCH = 1.7;
/** The plan as the workshop takes it: a house is edited with one floor under its roof, never with its upper stores as storeys. */
export function forWorkshop(plan: InteriorPlan): InteriorPlan {
  const extra = (plan.attic || 0) - 1;
  if (extra < 1) return plan;
  const storeys = plan.storeys.slice(0, -extra),
    last = storeys.length - 1,
    from = storeys[last - 1]?.stairs ?? [];
  // The ladder to the stores goes with them.
  storeys[last] = { ...storeys[last], stairs: storeys[last].stairs.filter(f => from.some(o => JSON.stringify(o.outline) === JSON.stringify(f.outline))) };
  return { ...plan, storeys, attic: 1 };
}
