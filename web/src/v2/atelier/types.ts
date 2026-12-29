import type { InteriorPlan, PlanStorey, Point } from '../interiors/contract';
export type { InteriorPlan, PlanStorey, Point };
export interface Shape {
  outer: Point[];
  holes: Point[][];
}
export type Roof = 'auto' | import('../../render/cityMassing').MassingRoof | 'none';
export type WindowMode = 'auto' | 'none' | 'more';
export type AnnexUse = 'privy' | 'workshop' | 'store' | 'stable' | 'kitchen' | 'chamber';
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
}
export interface Design {
  version: 1;
  city?: { shell: string; building: import('../standaloneBuildings').StandaloneBuilding };
  name: string;
  role: string;
  culture: string;
  generationNote?: string;
  programmeSeed?: number;
  massingSeed?: number;
  setting?: 'realistic' | 'fantasy';
  /** Ground floor index in bottom-to-top order. Omitted when there is no cellar. */
  basements?: number;
  variant?: string;
  lot?: { width: number; depth: number; wealth: number };
  seed: number;
  levels: Level[];
  entrance?: Point;
}
export interface Proposal {
  plan: InteriorPlan;
  warnings: string[];
  walk?: [number, number][];
}
export type Operation = 'union' | 'intersection' | 'difference';
