/**
 * The Painted map woods lattice in TS: the same formulas as paintedTrees.glsl (paintCell, paintRoot, paintWoodsKeep) and
 * paintedCommon.glsl (paintWash), with the same parameters (PAINTED_STAMPS). The 3D trees (render/world/paintedTrees3d.ts) call
 * these, so a 3D tree stands on its 2D stamp; groundPainted.test.ts pins the GLSL to them.
 *
 * Woods cells are `gap` = 0.6 crown spacings wide on a lattice turned `woodsTurn` off the map axes: cell (cx, cy) covers
 * u in [cx, cx + 1) gap, v in [cy, cy + 1) gap with u = x cos + y sin, v = y cos - x sin.
 */
import { forestHash, type LandDetail } from '../../../../../../rust/bridge/terrainForest';
import { PAINTED_STAMPS } from './painted.params';
import { gridByte, onGrid, rockRooted } from '../../../vegetation/placement';

const P = PAINTED_STAMPS.members;
const value = (member: keyof typeof P): number => P[member].value as number;
export const PAINTED_WOODS = { turn: value('woodsTurn'), jitter: value('woodsJitter'), woodsSalt: value('woodsSalt'), brushSalt: value('brushSalt'), clusterWavelength: value('clusterWavelength'), clusterSalt: value('clusterSalt'), clusterGain: value('clusterGain') } as const;
export const PAINTED_HEDGE_GAP = 4.4;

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
  return { x: u * cos - v * sin, y: u * sin + v * cos, h, radius: gap * (0.34 + 0.5 * byte(h, 16)) };
}

/** The brush hash of a woods cell (vegetationPick's `hash`). */
export const paintedWoodsBrushHash = (cx: number, cy: number, seed: number): number => forestHash(cx, cy, 1, (seed + PAINTED_WOODS.brushSalt) >>> 0);

/** The z of the woods cell hash drawn against beach and cliff (paintedTrees.glsl PAINT_ROCK_DRAW): crowns.glsl forestCrown's
 * (level * 2 + 37) at level 0, apart from the root (0) and brush (1) hashes of the cell. */
export const PAINTED_ROCK_DRAW = 37;

/** The woods cell's draw against beach and cliff (forestCommon.glsl draw of the PAINTED_ROCK_DRAW hash). */
export const paintedWoodsRock = (cx: number, cy: number, seed: number): number => ((forestHash(cx, cy, PAINTED_ROCK_DRAW, (seed + PAINTED_WOODS.woodsSalt) >>> 0) & 255) + 0.5) / 256;

/** paintedTrees.glsl paintWoodsRooted's draw (the stand height test is the caller's): forestCrown's beach and cliff draw on a
 * woods root (render/vegetation/placement.ts rockRooted), so the brushed woods keep off sand and rock faces as the Satellite
 * crowns do. */
export const paintedWoodsRooted = (cx: number, cy: number, seed: number, beach: number, slope: number): boolean => rockRooted(paintedWoodsRock(cx, cy, seed), beach, slope);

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

/** paintedTrees.glsl paintRoot: move the candidate towards the outside edge of the holding. */
export function paintedHedgeRoot(cx: number, cy: number, seed: number, detail: LandDetail): { x: number; y: number; radius: number; h: number } | undefined {
  const h = forestHash(cx, cy, 0, (seed + value('hedgeSalt')) >>> 0),
    x = (cx + 0.2 + 0.6 * byte(h, 0)) * PAINTED_HEDGE_GAP,
    y = (cy + 0.2 + 0.6 * byte(h, 8)) * PAINTED_HEDGE_GAP;
  if (!onGrid(detail, x, y)) return;
  const range = Math.max(2.5 * (detail.width / detail.n), 6);
  const distance = (x: number, y: number): number => {
    if (!onGrid(detail, x, y)) return Infinity;
    const edge = gridByte(detail, x, y, 2);
    return edge > 0 && edge < 1 ? (2 * edge - 1) * range : Infinity;
  };
  const d = distance(x, y);
  if (d < -4.5 || d > 0) return;
  const wavelength = value('hedgeBreakWavelength'),
    growth = paintWash(x / wavelength, y / wavelength, (seed + value('hedgeBreakSalt')) >>> 0);
  if (growth < -0.23) return;
  const gx = distance(x + 0.7, y) - distance(x - 0.7, y),
    gy = distance(x, y + 0.7) - distance(x, y - 0.7),
    norm = Math.hypot(gx, gy);
  if (!Number.isFinite(norm) || norm < 0.6) return;
  // Keep the entire brush inside the three-cell search at each ground pixel.
  const shift = Math.max(-1.5, Math.min(1.5, -0.55 - 1.15 * byte(h, 24) - d)) / norm;
  return { x: x + gx * shift, y: y + gy * shift, radius: 1.15 + 0.95 * byte(h, 16), h };
}

/**
 * paintWoodsKeep: whether a woods root of hash `h` stands, given the stand cover there (max of the stand cover and the woods'
 * occupation term, as paintStampAllowed computes it). The cluster wash makes groves and glades. The stand cover is already the
 * biome's (the forest field and the zone's art): no second openness factor thins open zones again.
 */
export function paintedWoodsKeep(h: number, cover: number, x: number, y: number, seed: number): boolean {
  if (cover < 0.018) return false;
  const cluster = paintWash(x / PAINTED_WOODS.clusterWavelength, y / PAINTED_WOODS.clusterWavelength, (seed + PAINTED_WOODS.clusterSalt) >>> 0);
  return byte(h, 24) <= (0.13 + 0.94 * cover) * (1 + PAINTED_WOODS.clusterGain * cluster);
}
