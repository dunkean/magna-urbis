/**
 * The Painted map's woods as 3D sprites: the same lattice stamps the painted ground lays (ground/modules/painted/paintedTrees.glsl
 * paintRoot, paintStampAllowed, paintPick, paintLeafColor; painted_map.rs Painter::stamp at f1f0bcaf), placed per tree block so
 * the tilted view stands one sprite on every painted woods crown. Hedges stay painted on the ground (radius 1 to 1.5 m).
 *
 * Instances use the tree layer's TREE_STRIDE layout: x, y (m), ground height (m), crown radius (m) | sprite height
 * (m), brush (index + 1, negative when mirrored), turn (rad), range jitter (rad, read by the layer's distance fade) | leaf rgb,
 * 0 (not bare).
 *
 * Root dryness: the ground tests the trunk against the land water share and the drawn river capsules (landRootIsDry,
 * waterRiverRootIsDry); here it is the tree layer's `water` sampler, the drawn sea, lakes and river capsules, plus defined
 * height. Both keep trunks off the drawn water; a sprite can differ from its ground crown only on a trunk within a texel of it.
 */
import { forestHash, type ForestField, type ForestOccupation } from '../../../../rust/bridge/terrainForest';
import { season } from '../ground/modules/climate';
import { FAMILY_ROW, familyId, floraClimate, paintedFloraTexture } from '../ground/modules/painted/paintedAtlas';
import type { MaterialRecipe } from '../style/spec';
import type { TreeInputs } from '../terrain3dTrees';

type Paint = Extract<MaterialRecipe, { kind: 'paintedMap' }>['paintedMap']['paint'];

/** What the painted sprites read beside the tree layer's own inputs: the paint and the painted recipe's climate and seed. */
export interface PaintedTreeSource {
  paint: Paint;
  seed: number;
  climate: { temperature: number; rainfall: number; date: number };
  /** Woods shown at all (the painted recipe's `forest`). */
  forest: boolean;
}

/** Radius-to-atlas scale of every brush family (atlas.json `radius`, equal for all): the sprite half-size is radius / 2 / scale. */
export const PAINTED_BRUSH_SCALE = 0.42578125;

const smooth = (a: number, b: number, x: number): number => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};
const mix = (a: number, b: number, t: number): number => a * (1 - t) + b * t;

/** raster.rs Bilinear on a byte grid channel, bytes / 255 (inputs.glsl byteLevel at level 0). */
function byteBilinear(grid: { x: number; y: number; width: number; n: number; rgba: Uint8Array }, wx: number, wy: number, channel: number): number {
  const n = grid.n,
    px = Math.min(Math.max(((wx - grid.x) / grid.width) * n - 0.5, 0), n - 1),
    py = Math.min(Math.max(((wy - grid.y) / grid.width) * n - 0.5, 0), n - 1),
    ix = Math.floor(px),
    iy = Math.floor(py),
    jx = Math.min(ix + 1, n - 1),
    jy = Math.min(iy + 1, n - 1),
    fx = px - ix,
    fy = py - iy,
    at = (x: number, y: number) => grid.rgba[(y * n + x) * 4 + channel];
  const top = at(ix, iy) + (at(jx, iy) - at(ix, iy)) * fx,
    bottom = at(ix, jy) + (at(jx, jy) - at(ix, jy)) * fx;
  return (top + (bottom - top) * fy) / 255;
}

const inside = (grid: { x: number; y: number; width: number }, wx: number, wy: number): boolean => wx >= grid.x && wy >= grid.y && wx <= grid.x + grid.width && wy <= grid.y + grid.width;

/** landUse.glsl occAt: signed open / wood distances, nearest class, clearing flag. */
function occupationAt(o: ForestOccupation | undefined, wx: number, wy: number): { open: number; woods: number; cls: number; clearing: boolean } {
  if (!o || !inside(o, wx, wy)) return { open: -1000, woods: -1000, cls: 0, clearing: false };
  const cell = o.width / o.n,
    tx = Math.min(Math.max(Math.floor((wx - o.x) / cell), 0), o.n - 1),
    ty = Math.min(Math.max(Math.floor((wy - o.y) / cell), 0), o.n - 1);
  return {
    open: ((byteBilinear(o, wx, wy, 0) * 255 - 128) * cell) / 16,
    woods: ((byteBilinear(o, wx, wy, 1) * 255 - 128) * cell) / 16,
    cls: o.rgba[(ty * o.n + tx) * 4 + 2],
    clearing: byteBilinear(o, wx, wy, 3) * 255 <= 128,
  };
}

/** The painted recipe's map-wide constants for placement and colour, prepared once per source. */
export class PaintedTreePlacement {
  private readonly flora = paintedFloraTexture().data as Float32Array;
  private readonly biomes: number[];
  private readonly flowering: number;
  private readonly art: readonly number[];
  private readonly broadleaf: number;
  private readonly larch: number;
  private readonly mean: number[];
  private readonly bare = familyId('bare-winter');
  private readonly blossom = familyId('flowering-garden');
  /** Publication stamp for treeInputsKey: a new paint, seed or climate rebuilds the blocks. */
  readonly key: string;
  /** The sprites' ink: the palette's crown ink at half, as on the ground (the brushes were drawn in black). */
  readonly ink: readonly number[];

  constructor(private readonly source: PaintedTreeSource) {
    this.key = JSON.stringify(source);
    this.ink = source.paint.crownInk.map(v => v * 0.5);
    const { temperature, rainfall, date } = source.climate;
    ({ biomes: this.biomes, flowering: this.flowering } = floraClimate(temperature, rainfall, date));
    // The painted map's shared Physical recipe has no terrain (PaintedMapRecipe::prepare): the temperate year of climate.ts.
    const year = season({ recipe: { climate: source.climate } } as never);
    this.art = year.art[0];
    this.broadleaf = year.broadleaf;
    this.larch = year.larch;
    this.mean = [0, 1, 2].map(i => source.paint.crowns.reduce((sum, c) => sum + c[i], 0) / 4);
  }

  /** stand.glsl forestEnvironment: (cover, foliage, needle). */
  private environment(field: ForestField, wx: number, wy: number): [number, number, number] {
    if (!inside(field, wx, wy)) return [0, this.broadleaf, 0];
    const cover = Math.min(byteBilinear(field, wx, wy, 0) * this.art[0], 1),
      needle = mix(byteBilinear(field, wx, wy, 2), this.art[1], this.art[2]);
    return [cover, mix(this.broadleaf, 1, needle * (1 - this.larch)), needle];
  }

  /** paintedCommon.glsl paintPick: the brush (index, turn, mirrored) and its family tint. */
  private pick(setting: number, needle: number, leaf: number, hash: number): { index: number; turn: number; mirror: boolean; tint: number[] } {
    const t = this.flora,
      texel = (x: number, y: number) => (y * 5 + x) * 4,
      fraction = (bits: number, shift: number) => ((bits >>> shift) & 255) / 256;
    const more = forestHash(hash | 0, 7, 0, 0x7ee5),
      f = fraction(hash, 0);
    const b = Math.min(this.biomes.filter(edge => f >= edge).length, 6);
    const row = (b * 5 + setting) * 2 + (setting === 0 && fraction(hash, 8) < needle ? 1 : 0);
    const count = t[texel(4, row)],
      total = t[texel(4, row) + 1];
    let choice = fraction(hash, 16) * total,
      family = t[texel(count - 1, row)];
    for (let k = 0; k < count; k++) {
      const id = t[texel(k, row)],
        weight = t[texel(k, row) + 1];
      if (choice < weight) {
        family = id;
        break;
      }
      choice -= weight;
    }
    if (t[texel(0, FAMILY_ROW + family) + 3] > 0 && (b === 0 || b === 1 || b === 3)) {
      if (fraction(hash, 24) >= leaf) family = this.bare;
      else if (setting === 3 && b === 0 && fraction(more, 24) < this.flowering) family = this.blossom;
    }
    const data = texel(0, FAMILY_ROW + family),
      tint = texel(1, FAMILY_ROW + family);
    return { index: t[data] + (more % t[data + 1]), turn: (fraction(more, 8) - 0.5) * 0.6, mirror: (more & 65536) !== 0, tint: [t[tint], t[tint + 1], t[tint + 2]] };
  }

  /** paintedCommon.glsl paintLeafColor. */
  private leafColor(tint: number[], color: number, foliage: number): number[] {
    const own = this.source.paint.crowns[color],
      luma = (c: readonly number[]) => 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2],
      lightness = luma(own) / Math.max(luma(this.mean), 0.02),
      wood = this.source.paint.wood;
    return [0, 1, 2].map(i => {
      const hue = own[i] / Math.max(this.mean[i] * lightness, 0.02);
      const varied = tint[i] * lightness * (1 + (hue - 1) * 0.3);
      return varied + (wood[i] - varied) * (1 - foliage) * 0.32;
    });
  }

  /** The woods stamps whose root falls in [minX, minX + side) x [minY, minY + side), as tree-layer instances (world x, y:
   * treeBlockSteps filters them by the town footprints and makes them block-local, as it does the modelled trees). */
  block(inputs: TreeInputs, minX: number, minY: number, side: number): Float32Array {
    const out: number[] = [];
    if (!this.source.forest) return new Float32Array(0);
    const { seed, paint } = this.source,
      gap = paint.crownSpacing * 0.6,
      field = inputs.field,
      occupation = inputs.occupation;
    const x0 = Math.floor(minX / gap) - 1,
      x1 = Math.floor((minX + side) / gap),
      y0 = Math.floor(minY / gap) - 1,
      y1 = Math.floor((minY + side) / gap);
    for (let cy = y0; cy <= y1; cy++)
      for (let cx = x0; cx <= x1; cx++) {
        // paintRoot: the jittered root of the woods cell.
        const h = forestHash(cx, cy, 0, (seed + 911) >>> 0),
          f = (shift: number) => ((h >>> shift) & 255) / 255,
          rx = (cx + 0.16 + 0.68 * f(0)) * gap,
          ry = (cy + 0.16 + 0.68 * f(8)) * gap;
        if (rx < minX || ry < minY || rx >= minX + side || ry >= minY + side) continue;
        // paintStampAllowed (woods).
        const place = occupationAt(occupation, rx, ry),
          cls = place.cls;
        if (place.clearing || (place.open > 0 && place.woods < 0) || cls === 1 || cls === 4 || cls === 5 || (cls >= 7 && cls <= 9)) continue;
        const [standCover, foliage, needle] = this.environment(field, rx, ry);
        const cover = Math.max(standCover, smooth(-6, 16, place.woods) * 0.97);
        if (cover < 0.018 || f(24) > 0.13 + 0.94 * cover) continue;
        const ground = inputs.height(rx, ry);
        if (ground === undefined || !Number.isFinite(ground) || inputs.water(rx, ry) >= 0.05) continue;
        const setting = cls === 3 || cls === 6 ? 1 : cls === 10 ? 2 : 0,
          radius = gap * mix(0.46, 0.72, f(16)),
          brush = this.pick(setting, needle, foliage, forestHash(cx, cy, 1, (seed + 912) >>> 0)),
          leaf = this.leafColor(brush.tint, (h >>> 21) & 3, foliage),
          half = radius / 2 / PAINTED_BRUSH_SCALE;
        out.push(rx, ry, ground, radius, 2 * half, (brush.index + 1) * (brush.mirror ? -1 : 1), brush.turn, f(24) * 2 * Math.PI, leaf[0], leaf[1], leaf[2], 0);
      }
    return Float32Array.from(out);
  }
}
