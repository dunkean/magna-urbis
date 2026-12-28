import type { InteriorPlan, PlanStorey, Point } from '../interiors/contract';
export type { InteriorPlan, PlanStorey, Point };
export interface Shape {
  outer: Point[];
  holes: Point[][];
}
export type Roof = 'auto' | import('../../render/cityMassing').MassingRoof | 'none';
export interface Part extends Shape {
  id: string;
  roof: Roof;
  pitch: number;
  turn: number;
  /** Additional clear height in metres above the level, only on exposed surfaces. */
  extra?: number;
}
export interface Level {
  id: string;
  height: number;
  parts: Part[];
  seed: number;
  windows: 'auto' | 'none' | 'more';
  fixed?: PlanStorey;
}
export interface Design {
  version: 1;
  name: string;
  role: string;
  culture: string;
  seed: number;
  levels: Level[];
  entrance?: Point;
}
export interface Proposal {
  plan: InteriorPlan;
  warnings: string[];
}
export type Operation = 'union' | 'intersection' | 'difference';
