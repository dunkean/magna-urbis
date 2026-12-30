import type { RoomUse, FittingKind } from '../interiors/contract';
import type { Design, InteriorPlan, Point, Shape } from './types';

export type DrawTool = 'select' | 'rectangle' | 'circle' | 'polygon' | 'entrance';
export type EditTool = 'drawWall' | 'pickRoom' | 'room' | 'split' | 'merge' | 'wall' | 'door' | 'window' | 'furniture' | 'stairs' | 'erase' | 'move';
export type Tool = DrawTool | EditTool;
export interface BoardState {
  plot?: Shape;
  design: Design;
  plan?: InteriorPlan;
  level: number;
  selectedRoom?: number;
  selectedItem?: number;
  ghostAbove?: boolean;
  roofMode?: boolean;
  roofSelection?: string[];
  selected?: string;
  tool: Tool;
  snap: number;
  labels: boolean;
  access?: boolean;
  journey?: import('./pilotReview').Journey;
  blockedAddition?: Shape[];
  freeThreshold?: InteriorPlan['storeys'][number]['doors'][number];
  doorWidth?: number;
  changedDoors?: InteriorPlan['storeys'][number]['doors'];
  french: boolean;
}
export interface BoardEvents {
  select(id?: string, additive?: boolean): void;
  draw(shape: Shape): void;
  change(id: string, shape: Shape): void;
  entrance(at: Point): void;
  edit(tool: EditTool, from: Point, to: Point): boolean | void;
  hint(text: string): void;
}
export interface Board {
  update(state: BoardState): void;
  fit(outline?: Point[]): void;
  cancel(): void;
  destroy(): void;
}
export interface EditOptions {
  room: RoomUse;
  purpose?: string;
  furniture: FittingKind;
  width: number;
  angle: number;
  french: boolean;
}
