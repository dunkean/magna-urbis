/** The contract of the floor plans (rust/crates/interiors): what a building tells, and the plan it gets. Map metres, y down. */
import type { Point } from '../../../../rust/bridge/housesContract';

export type { Point };
export interface InteriorCard {
  id: string;
  /** Its use in the town: `dwelling.house`, `commerce.inn`… */
  role: string;
  /** The culture of the house, which gives its floors; the planner does not read it. */
  culture?: string;
  bodies: { outline: Point[]; floors: number; eave?: number }[];
  /** Where people come from: the front door is on the wall nearest to it. */
  entrance: Point;
  /** A measured street opening. Only used to fit the finished plan on the client. */
  facadeWidth?: number;
  /** Walls of other buildings: nothing opens against them. */
  neighbours: Point[][];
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
  /** Open passage, with no door leaf even in an enclosed interior. */
  arch?: true;
  /** Local pilot only, an opening onto the shared walkable courtyard. */
  pilotCourt?: true;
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
}
export interface PlanStorey {
  /** The bare-plan experiment permits transit through a hall or shop. */
  pilotAccess?: true;
  rooms: PlanRoom[];
  doors: PlanDoor[];
  windows: PlanWindow[];
  stairs: { outline: Point[]; foot: Point; head: Point }[];
  hearths: { outline: Point[] }[];
  furniture?: PlanFitting[];
  /** What lies around the rooms, or under them: a terrace, a basin, the sand of an arena. */
  grounds?: PlanFitting[];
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
  /** The last storey is under the roof. */
  attic: boolean;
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
