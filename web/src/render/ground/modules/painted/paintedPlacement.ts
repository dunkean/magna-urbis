/**
 * The Painted map woods lattice in TS: the same formulas as paintedTrees.glsl (paintCell, paintRoot, paintWoodsKeep) and
 * paintedCommon.glsl (paintWash), with the same parameters (PAINTED_STAMPS). The 3D trees (render/world/paintedTrees3d.ts) call
 * these, so a 3D tree stands on its 2D stamp; groundPainted.test.ts pins the GLSL to them.
 *
 * Woods cells are `gap` = 0.6 crown spacings wide on a lattice turned `woodsTurn` off the map axes: cell (cx, cy) covers
 * u in [cx, cx + 1) gap, v in [cy, cy + 1) gap with u = x cos + y sin, v = y cos - x sin.
 */
import { forestHash } from '../../../../../../rust/bridge/terrainForest';
import { PAINTED_STAMPS } from './painted.params';

const P = PAINTED_STAMPS.members;
const value = (member: keyof typeof P): number => P[member].value as number;
export const PAINTED_WOODS = {
  turn: value('woodsTurn'),
  jitter: value('woodsJitter'),
  woodsSalt: value('woodsSalt'),
  brushSalt: value('brushSalt'),
  clusterWavelength: value('clusterWavelength'),
  clusterSalt: value('clusterSalt'),
  clusterGain: value('clusterGain'),
} as const;

/** Woods cell width (m) of a crown spacing (the paint's crownSpacing). */
export const paintedWoodsGap = (spacing: number): number => spacing * 0.6;

const cos = Math.cos(PAINTED_WOODS.turn),
  sin = Math.sin(PAINTED_WOODS.turn);

/** The woods cell under a world point. */
export function paintedWoodsCell(x: number, y: number, spacing: number): [number, number] {
  const gap = paintedWoodsGap(spacing);
  return [Math.floor((x * cos + y * sin) / gap), Math.floor((y * cos - x * sin) / gap)];
}

/** The inclusive cell range whose cells can hold a root inside [minX, maxX] x [minY, maxY]. */
export function paintedWoodsCells(minX: number, minY: number, maxX: number, maxY: number, spacing: number): { x0: number; x1: number; y0: number; y1: number } {
  const corners = [paintedWoodsCell(minX, minY, spacing), paintedWoodsCell(maxX, minY, spacing), paintedWoodsCell(minX, maxY, spacing), paintedWoodsCell(maxX, maxY, spacing)];
  return { x0: Math.min(...corners.map(c => c[0])), x1: Math.max(...corners.map(c => c[0])), y0: Math.min(...corners.map(c => c[1])), y1: Math.max(...corners.map(c => c[1])) };
}

const byte = (h: number, shift: number): number => ((h >>> shift) & 255) / 255;

/** paintRoot (woods): the cell's root (world m), its hash (the keep fraction is byte 24) and its crown radius (m). */
export function paintedWoodsRoot(cx: number, cy: number, seed: number, spacing: number): { x: number; y: number; h: number; radius: number } {
  const gap = paintedWoodsGap(spacing),
    h = forestHash(cx, cy, 0, (seed + PAINTED_WOODS.woodsSalt) >>> 0),
    margin = 0.5 * (1 - PAINTED_WOODS.jitter),
    u = (cx + margin + PAINTED_WOODS.jitter * byte(h, 0)) * gap,
    v = (cy + margin + PAINTED_WOODS.jitter * byte(h, 8)) * gap;
  return { x: u * cos - v * sin, y: u * sin + v * cos, h, radius: gap * (0.46 + (0.72 - 0.46) * byte(h, 16)) };
}

/** The brush hash of a woods cell (vegetationPick's `hash`). */
export const paintedWoodsBrushHash = (cx: number, cy: number, seed: number): number => forestHash(cx, cy, 1, (seed + PAINTED_WOODS.brushSalt) >>> 0);

/** paintedCommon.glsl paintWash: smoothstep value noise in [-1, 1] over forestHash lattice values. */
export function paintWash(px: number, py: number, seed: number): number {
  const ax = Math.floor(px),
    ay = Math.floor(py);
  let ux = px - ax,
    uy = py - ay;
  ux = ux * ux * (3 - 2 * ux);
  uy = uy * uy * (3 - 2 * uy);
  const at = (x: number, y: number) => (forestHash(x, y, 0, seed >>> 0) & 1023) / 511.5 - 1;
  const top = at(ax, ay) + (at(ax + 1, ay) - at(ax, ay)) * ux,
    bottom = at(ax, ay + 1) + (at(ax + 1, ay + 1) - at(ax, ay + 1)) * ux;
  return top + (bottom - top) * uy;
}

/**
 * paintWoodsKeep: whether a woods root of hash `h` stands, given the stand cover there (max of the stand cover and the woods'
 * occupation term, as paintStampAllowed computes it) and the zone's openness (vegetationMix open). The cluster wash makes
 * groves and glades; open zones (savanna) keep fewer crowns.
 */
export function paintedWoodsKeep(h: number, cover: number, x: number, y: number, seed: number, open: number): boolean {
  if (cover < 0.018) return false;
  const cluster = paintWash(x / PAINTED_WOODS.clusterWavelength, y / PAINTED_WOODS.clusterWavelength, (seed + PAINTED_WOODS.clusterSalt) >>> 0);
  return byte(h, 24) <= (0.13 + 0.94 * cover) * open * (1 + PAINTED_WOODS.clusterGain * cluster);
}
