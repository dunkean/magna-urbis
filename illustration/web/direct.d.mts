type Context = Record<string, unknown>;
export const PAGE: 'page:';
export function bounds(context: Context): number[];
export function gridLines(context: Context, settings: { grid?: string; cellMetres?: string | number }, width: number, height: number): number[][];
export function layGrid(target: CanvasRenderingContext2D, context: Context, choices: { grid: string; cellMetres: number; gridColour: string; gridStrength: number }, width: number, height: number): void;
export function overlap(target: number[], other: number[], size: number[], source: number[]): { from: number[]; to: number[] } | undefined;
export function mosaicLayout(jobs: { id: string; status: string; settings: { output?: string }; context: Context; outputSize: number[]; continuation?: { rootId: string } }[]): { tiles: { x: number; y: number; width: number; height: number }[]; width: number; height: number };
