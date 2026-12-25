/** The contract of the floor plans (rust/crates/interiors): what a building tells, and the plan it gets. Map metres, y down. */
import type { Point } from '../../../../rust/bridge/housesContract';

export type { Point };
export interface InteriorCard {
  id: string;
  /** Its use in the town: `dwelling.house`, `commerce.inn`… */
  role: string;
  bodies: { outline: Point[]; floors: number }[];
  /** Where people come from: the front door is on the wall nearest to it. */
  entrance: Point;
  /** Walls of other buildings: nothing opens against them. */
  neighbours: Point[][];
}
export type RoomUse = 'hall' | 'parlour' | 'passage' | 'kitchen' | 'buttery' | 'store' | 'shop' | 'workshop' | 'host' | 'stable' | 'tack' | 'gateway' | 'brewhouse' | 'privy' | 'landing' | 'gallery' | 'chamber' | 'dormitory' | 'closet' | 'servants' | 'lumber' | 'loft';
export interface PlanRoom {
  kind: RoomUse;
  body: number;
  outline: Point[];
  /** Floor inside the walls (m²). */
  area: number;
}
export interface PlanDoor {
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
  rooms: PlanRoom[];
  doors: PlanDoor[];
  windows: PlanWindow[];
  stairs: { outline: Point[]; foot: Point; head: Point }[];
  hearths: { outline: Point[] }[];
}
export interface InteriorPlan {
  storeys: PlanStorey[];
  /** The table of rooms it follows; empty for a use that has none yet. */
  recipe: '' | 'inn' | 'tavern' | 'house' | 'shop' | 'craft' | 'mansion' | 'farm';
  /** The last storey is under the roof. */
  attic: boolean;
  /** 2: no plan. */
  fallback: number;
  faults: unknown[];
}
/** Thickness (m) of an outer wall, inside the outline of the map, and of a partition. */
export const OUTER_WALL = 0.3,
  PARTITION = 0.15;
