export interface BattlemapChoices { style: string; grid: 'none' | 'square' | 'hex'; cellMetres: number; /** #rrggbb */ gridColour: string; /** 0..1 */ gridStrength: number }
export const BATTLEMAP_STYLES: readonly string[];
export const CELLS: readonly number[];
export function battlemapChoices(): BattlemapChoices;
export function keepBattlemapChoices(changed: Partial<BattlemapChoices>): void;
export function gridLineWidth(cellPixels: number): number;
export function gridFade(cellPixels: number): number;
