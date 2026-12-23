/**
 * One stroke of the relief brush on the displayed world. The brush works on the grid the display and the towns read (the
 * spline controls of the engine terrain); `preview` gives that relief to the live view while the pointer moves, `finish`
 * the world with every height grid moved by the same amount. The source world is never changed, so undo restores it.
 */
import type { TerrainData } from '../../../../rust/bridge/terrain';
import type { World } from '../../gen/types';
import { noteHeightPatch, unionRect, type GridRect } from '../../render/heightPatch';
import { retainProductIdentity } from '../../render/displayProduct';
import type { V2TerrainLayer } from '../terrainProjection';
import { SculptStroke, type SculptBrush } from './brush';
import { brushWeight } from './locks';

/** Height the display's encoding holds above the highest ground (materialInputs.ts), less a margin. */
const HEADROOM = 56;

const surfaceOf = (native: TerrainData): { n: number; data: Float32Array } => (native.field ? { n: native.field.n, data: native.field.data } : { n: native.resolution, data: native.height });

/** The relief brush needs the engine's own terrain; an underground map has rock, not relief. */
export function canSculpt(world: World | undefined): world is World {
  const native = (world?.terrain as V2TerrainLayer | undefined)?.v2NativeTerrain;
  return !!native && !native.caveMask.length && !native.field?.cave?.length;
}

export class SculptSession {
  private readonly native: TerrainData;
  private readonly n: number;
  private readonly cell: number;
  private readonly before: Float32Array;
  private readonly values: Float32Array;
  private readonly stroke: SculptStroke;
  private last: { x: number; y: number };
  private readonly spacing: number;
  private dirty?: GridRect;
  private shown: TerrainData;

  constructor(
    readonly world: World,
    brush: SculptBrush,
    at: { x: number; y: number },
  ) {
    const layer = world.terrain as V2TerrainLayer;
    this.native = this.shown = layer.v2NativeTerrain!;
    const surface = surfaceOf(this.native);
    this.n = surface.n;
    this.cell = this.native.width / surface.n;
    this.before = surface.data;
    this.values = surface.data.slice();
    const original = layer.v2SculptBase?.n === surface.n ? layer.v2SculptBase.height : surface.data;
    this.stroke = new SculptStroke({ n: this.n, cell: this.cell, values: this.values }, brush, original, brushWeight(world, this.n, brush.radius), world.terrain.seaLevel + 0.5, at.x, at.y);
    this.last = { ...at };
    this.spacing = Math.max(this.cell * 0.5, brush.radius / 5);
    this.press();
  }

  /** Draws the brush to a point: evenly spaced dabs, whatever the speed of the pointer. */
  moveTo(at: { x: number; y: number }): void {
    for (;;) {
      const dx = at.x - this.last.x,
        dy = at.y - this.last.y,
        left = Math.hypot(dx, dy);
      if (left < this.spacing) return;
      this.last = { x: this.last.x + (dx / left) * this.spacing, y: this.last.y + (dy / left) * this.spacing };
      this.press();
    }
  }
  /** Keeps pressing in place while the button is held. */
  hold(share: number): void {
    this.press(share);
  }
  private press(share = 1): void {
    const rect = this.stroke.dab(this.last.x, this.last.y, share);
    if (rect) this.dirty = unionRect(this.dirty, rect);
  }

  get changed(): boolean {
    return !!this.stroke.rect;
  }

  /** The engine terrain with the relief as it stands now. The same object until another dab changes it. */
  preview(): TerrainData {
    const rect = this.dirty;
    if (!rect) return this.shown;
    this.dirty = undefined;
    const data = this.values.slice();
    noteHeightPatch(surfaceOf(this.shown).data, data, rect);
    let top = this.shown.globalMaxHeight;
    for (let y = rect.y0; y <= rect.y1; y++) for (let x = rect.x0; x <= rect.x1; x++) if (data[y * this.n + x] > top + HEADROOM) top = data[y * this.n + x] + 200;
    // Colours and height encoding follow the range of the map: it only grows, and by steps, or each dab would redraw it all.
    const range = top === this.shown.globalMaxHeight ? {} : { globalMaxHeight: top, maxHeight: Math.max(top, this.shown.maxHeight) };
    return (this.shown = { ...this.shown, ...range, ...(this.shown.field ? { field: { ...this.shown.field, data } } : { height: data }) });
  }

  /** The world with this stroke, or undefined when it moved nothing. */
  finish(): World | undefined {
    const rect = this.stroke.rect;
    if (!rect) return undefined;
    const shown = this.preview(),
      { data } = surfaceOf(shown),
      { width } = this.native,
      before = this.before,
      n = this.n;
    const deltas = new Map<number, Float32Array>();
    /** A copy of a grid of the map with the change of the stroke. */
    const moved = (values: Float32Array, side: number): Float32Array => {
      const out = values.slice(),
        ratio = n / side,
        x0 = Math.max(0, Math.floor(rect.x0 / ratio) - 1),
        x1 = Math.min(side - 1, Math.ceil((rect.x1 + 1) / ratio) + 1),
        y0 = Math.max(0, Math.floor(rect.y0 / ratio) - 1),
        y1 = Math.min(side - 1, Math.ceil((rect.y1 + 1) / ratio) + 1);
      let delta = deltas.get(side);
      if (!delta) {
        deltas.set(side, (delta = new Float32Array((x1 - x0 + 1) * (y1 - y0 + 1))));
        for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) delta[(y - y0) * (x1 - x0 + 1) + x - x0] = change(x, y, ratio);
      }
      for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) out[y * side + x] += delta[(y - y0) * (x1 - x0 + 1) + x - x0];
      return out;
    };
    const at = (x: number, y: number): number => {
      const i = Math.max(0, Math.min(n - 1, y)) * n + Math.max(0, Math.min(n - 1, x));
      return data[i] - before[i];
    };
    /** The change at the centre of a cell `ratio` working cells wide: their mean when it covers several, else interpolated. */
    const change = (x: number, y: number, ratio: number): number => {
      if (ratio === 1) return at(x, y);
      if (ratio > 1) {
        let sum = 0,
          count = 0;
        for (let j = Math.floor(y * ratio); j < Math.ceil((y + 1) * ratio); j++)
          for (let i = Math.floor(x * ratio); i < Math.ceil((x + 1) * ratio); i++) {
            sum += at(i, j);
            count++;
          }
        return sum / count;
      }
      const gx = (x + 0.5) * ratio - 0.5,
        gy = (y + 0.5) * ratio - 0.5,
        ix = Math.floor(gx),
        iy = Math.floor(gy),
        u = gx - ix,
        v = gy - iy;
      return (at(ix, iy) * (1 - u) + at(ix + 1, iy) * u) * (1 - v) + (at(ix, iy + 1) * (1 - u) + at(ix + 1, iy + 1) * u) * v;
    };
    const layer = this.world.terrain as V2TerrainLayer & { v2CityGround?: unknown; v2DisplayPreparation?: unknown },
      { v2CityGround: _ground, v2DisplayPreparation: _preparation, ...kept } = layer,
      grid = layer.height,
      heights = { ...grid, data: moved(grid.data, grid.w) },
      slope = { ...layer.slope, data: slopeAround(layer.slope.data, heights, rect, n) };
    const native: TerrainData = { ...shown, height: shown.field ? moved(this.native.height, this.native.resolution) : data, ...(this.native.physical ? { physical: { ...this.native.physical, height: moved(this.native.physical.height, this.native.physical.n) } } : {}) };
    Object.assign(native, normalsAround(this.native, native.height, rect, n, width));
    const terrain: V2TerrainLayer = { ...kept, height: heights, slope, filled: moved(layer.filled, grid.w), v2NativeTerrain: native, v2SculptBase: layer.v2SculptBase?.n === n ? layer.v2SculptBase : { n, height: before } };
    // The water, the woods and the ground the towns occupy did not move: their display products carry over.
    retainProductIdentity(terrain, layer);
    return { ...this.world, terrain };
  }
}

/** Cells of a grid of `side` cells touched by a rectangle of the working grid, with their neighbours. */
function around(rect: GridRect, n: number, side: number): GridRect {
  const ratio = side / n;
  return { x0: Math.max(0, Math.floor(rect.x0 * ratio) - 2), y0: Math.max(0, Math.floor(rect.y0 * ratio) - 2), x1: Math.min(side - 1, Math.ceil((rect.x1 + 1) * ratio) + 2), y1: Math.min(side - 1, Math.ceil((rect.y1 + 1) * ratio) + 2) };
}
function gradient(data: Float32Array, side: number, cell: number, x: number, y: number): [number, number] {
  const xl = Math.max(0, x - 1),
    xr = Math.min(side - 1, x + 1),
    yt = Math.max(0, y - 1),
    yb = Math.min(side - 1, y + 1);
  return [(data[y * side + xr] - data[y * side + xl]) / ((xr - xl) * cell), (data[yb * side + x] - data[yt * side + x]) / ((yb - yt) * cell)];
}
function slopeAround(slope: Float32Array, height: World['terrain']['height'], rect: GridRect, n: number): Float32Array {
  const out = slope.slice(),
    side = height.w,
    r = around(rect, n, side);
  for (let y = r.y0; y <= r.y1; y++) for (let x = r.x0; x <= r.x1; x++) out[y * side + x] = Math.hypot(...gradient(height.data, side, height.cell, x, y));
  return out;
}
function normalsAround(native: TerrainData, height: Float32Array, rect: GridRect, n: number, width: number): Pick<TerrainData, 'normalX' | 'normalY' | 'normalZ'> {
  const side = native.resolution,
    normalX = native.normalX.slice(),
    normalY = native.normalY.slice(),
    normalZ = native.normalZ.slice(),
    r = around(rect, n, side);
  if (normalZ.length === side * side)
    for (let y = r.y0; y <= r.y1; y++)
      for (let x = r.x0; x <= r.x1; x++) {
        const [dx, dy] = gradient(height, side, width / side, x, y),
          length = Math.hypot(dx, dy, 1),
          at = y * side + x;
        normalX[at] = -dx / length;
        normalY[at] = -dy / length;
        normalZ[at] = 1 / length;
      }
  return { normalX, normalY, normalZ };
}
