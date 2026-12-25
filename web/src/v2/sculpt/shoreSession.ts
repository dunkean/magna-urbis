/**
 * A stroke of the sea or land brush while it is drawn: the relief on screen follows it, and the sea its new shore. What the
 * map becomes is computed at the release, by the engine (shoreStroke.ts); this is its picture meanwhile.
 */
import type { TerrainData } from '../../../../rust/bridge/terrain';
import type { Vec2, World } from '../../gen/types';
import { noteHeightPatch, unionRect, type GridRect } from '../../render/heightPatch';
import { noteMovedShore } from '../display/materialInputs';
import type { V2TerrainLayer } from '../terrainProjection';
import { strokeDepth } from './landStroke';
import { brushWeight } from './locks';
import { canSculpt } from './session';
import { bankOf, shoreHeight } from './shoreStroke';

/** Undefined where the picture cannot follow: a map without a sea, or without the engine's own terrain. */
export function shoreSession(world: World | undefined, kind: 'land' | 'sea', radius: number, from: Vec2): ShoreSession | undefined {
  if (!canSculpt(world)) return undefined;
  const native = (world.terrain as V2TerrainLayer).v2NativeTerrain!;
  return native.globalMinHeight < -2 ? new ShoreSession(world, native, kind, radius, from) : undefined;
}

export class ShoreSession {
  private readonly n: number;
  private readonly cell: number;
  private readonly before: Float32Array;
  private readonly values: Float32Array;
  private readonly weight: (cell: number) => number;
  private readonly bank: number;
  private readonly sea: number;
  private dirty?: GridRect;
  private shown: TerrainData;

  constructor(
    world: World,
    /** The ground before the stroke. */
    readonly native: TerrainData,
    private readonly kind: 'land' | 'sea',
    private readonly radius: number,
    private last: Vec2,
  ) {
    this.shown = native;
    this.before = native.field?.data ?? native.height;
    this.n = native.field?.n ?? native.resolution;
    this.cell = native.width / this.n;
    this.values = this.before.slice();
    this.weight = brushWeight(world, this.n, radius, false);
    this.bank = bankOf(radius, this.cell);
    this.sea = world.terrain.seaLevel || 0;
    this.moveTo(last);
  }

  moveTo(to: Vec2): void {
    const { n, cell, last } = this,
      pad = this.radius * 1.4 + this.bank,
      clamp = (v: number): number => Math.max(0, Math.min(n - 1, Math.floor(v / cell))),
      x0 = clamp(Math.min(last.x, to.x) - pad),
      x1 = clamp(Math.max(last.x, to.x) + pad),
      y0 = clamp(Math.min(last.y, to.y) - pad),
      y1 = clamp(Math.max(last.y, to.y) + pad),
      w = x1 - x0 + 1,
      inside = strokeDepth([last, to], this.radius, { x: (x0 + 0.5) * cell, y: (y0 + 0.5) * cell, cell, w, h: y1 - y0 + 1 }, this.bank);
    this.last = to;
    let moved = false;
    for (let i = 0; i < inside.length; i++) {
      if (inside[i] < -this.bank) continue;
      const at = (y0 + Math.floor(i / w)) * n + x0 + (i % w),
        ground = this.before[at],
        next = ground + (Math.max(this.native.globalMinHeight, shoreHeight(this.kind, inside[i], ground, this.sea)) - ground) * this.weight(at);
      if (this.kind === 'land' ? next <= this.values[at] : next >= this.values[at]) continue;
      this.values[at] = next;
      moved = true;
    }
    if (moved) this.dirty = unionRect(this.dirty, { x0, y0, x1, y1 });
  }

  /** The terrain as the stroke leaves it now. The same object until it goes on. */
  preview(): TerrainData {
    const rect = this.dirty;
    if (!rect) return this.shown;
    this.dirty = undefined;
    const data = this.values.slice();
    noteHeightPatch(this.shown.field?.data ?? this.shown.height, data, rect);
    this.shown = { ...this.shown, ...(this.shown.field ? { field: { ...this.shown.field, data } } : { height: data }) };
    noteMovedShore(this.shown, rect);
    return this.shown;
  }
}
