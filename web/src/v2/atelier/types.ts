import type { InteriorPlan, PlanStorey, Point } from '../interiors/contract';
export type { InteriorPlan, PlanStorey, Point };
export interface Shape {
  outer: Point[];
  holes: Point[][];
}
export type Roof = 'auto' | import('../../render/cityMassing').MassingRoof | 'none';
export type WindowMode = 'auto' | 'none' | 'more';
export type AnnexUse = 'privy' | 'workshop' | 'store' | 'stable' | 'kitchen' | 'chamber';
export interface IsolatedSite {
  id: string;
  template: string;
  function: import('../../../../rust/bridge/urbanArchitecture').ArchitectureFunction;
  landmark?: true;
  activity?: true;
  archetype?: string;
  outbuildings?: string[];
  /** One entry per native silhouette piece, including exterior installations. */
  bodies: { archetype: string; form: string; role: string; installation?: true }[];
}
export interface Part extends Shape {
  annexUse?: AnnexUse;
  id: string;
  roof: Roof;
  pitch: number;
  turn: number;
  windows?: WindowMode;
  /** Additional clear height in metres above the level, only on exposed surfaces. */
  program?: 'rampart' | 'tower' | 'keep' | 'gate' | 'nave' | 'choir' | 'porch';
  roofGroup?: string;
  coverMaterial?: string;
  extra?: number;
  /** Index of this editable footprint in the retained site. */
  siteBody?: number;
}
export interface Level {
  id: string;
  height: number;
  parts: Part[];
  seed: number;
  windows: WindowMode;
  layout?: PlanStorey;
  /** Footprint awaiting rooms while a proposal is in flight. */
  extend?: Shape[];
  wallThickness?: number;
  partitionThickness?: number;
  looseWalls?: { a: Point; b: Point }[];
  wallMaterial?: string;
  innerMaterial?: string;
  coverMaterial?: string;
  fixed?: PlanStorey;
  /** A manually changed envelope or setting must survive a compatible draw. */
  authored?: true;
}
export interface Design {
  version: 1;
  /** The building as the map has it. `openings`: the doors and windows its rooms came with (`openingsOf`). `attic`: its top storey is the room under its roof. */
  city?: { shell: string; building: import('../standaloneBuildings').StandaloneBuilding; openings?: string; attic?: true };
  isolated?: IsolatedSite;
  name: string;
  role: string;
  culture: string;
  generationNote?: string;
  programmeSeed?: number;
  massingSeed?: number;
  condition?: 'new' | 'maintained' | 'weathered' | 'neglected' | 'ruin';
  setting?: 'realistic' | 'fantasy';
  /** Ground floor index in bottom-to-top order. Omitted when there is no cellar. */
  basements?: number;
  variant?: string;
  lot?: { width: number; depth: number; wealth: number; manual?: true };
  seed: number;
  levels: Level[];
  entrance?: Point;
  authored?: { name?: true; entrance?: true; levels?: true };
}
export interface Proposal {
  plan: InteriorPlan;
  warnings: string[];
  /** The warnings about functions the building could not hold, kept with the design. */
  reduced: string[];
  walk?: [number, number][];
}
export type Operation = 'union' | 'intersection' | 'difference';
