/**
 * The Painted map's woods as 3D trees: the stamps of the painted ground's rules (ground/modules/painted/paintedTrees.glsl
 * paintStampAllowed, paintPick, paintLeafColor; painted_map.rs Painter::stamp at f1f0bcaf) on a turned, fully jittered lattice
 * of the same spacing, placed per tree block. The crown-free ground under them draws no crowns, so they need not stand on its
 * stamps; its own lattice (paintRoot) still shows rows from afar.
 *
 * Instances use the tree layer's TREE_STRIDE layout: x, y (m), ground height (m), crown radius (m) | sprite height
 * (m), brush (index + 1, negative when mirrored), turn (rad), range jitter (rad, read by the layer's distance fade) |
 * brush tint rgb, crown pigment index (plus 4 for a bare brush) plus half the leaf fraction.
 *
 * Root dryness: the ground tests the trunk against the land water share and the drawn river capsules (landRootIsDry,
 * waterRiverRootIsDry); here it is the tree layer's `water` sampler, the drawn sea, lakes and river capsules, plus defined
 * height. Both keep trunks off the drawn water; a sprite can differ from its ground crown only on a trunk within a texel of it.
 */
import { forestHash, type ForestField, type ForestOccupation } from '../../../../rust/bridge/terrainForest';
import { season } from '../ground/modules/climate';
import { FAMILY_NAMES, FAMILY_ROW, familyId, floraClimate, paintedFloraTexture } from '../ground/modules/painted/paintedAtlas';
import type { MaterialRecipe } from '../style/spec';
import type { TreeInputs } from '../terrain3dTrees';
import { ORCHARD_SPACING, orchardTree, type OrchardTree } from '../orchardRows';
import { TREE_VOLUME_BLOCK } from '../../../../rust/bridge/treeOwnership';
import type { CanopyTree, CityCanopy } from '../cityGrove';
import { PAPER_BRUSH_FAMILIES, PAPER_BRUSH_SPAN, type PaperBrushFamily } from '../ground/modules/paper/paperBrushes';

/** The towns' yard, court, park and square trees (cityGrove.ts yardCanopySteps, as the town layer's stamps take them) by
 * tree block: the Painted map stands them in 3D with the woods, so the town drape hides their flat stamps only where the
 * tree layer covers the tile (TreeCoverageQuery). Their crowns keep the stamps' radius. */
export class TreeYards {
  private readonly cells = new Map<number, CanopyTree[]>();
  private readonly keys = new Map<number, string>();
  constructor(readonly groves: readonly CityCanopy[]) {
    for (const grove of groves)
      for (const tree of grove.trees) {
        const key = Math.floor(tree.y / TREE_VOLUME_BLOCK) * 65536 + Math.floor(tree.x / TREE_VOLUME_BLOCK),
          cell = this.cells.get(key);
        if (cell) cell.push(tree);
        else this.cells.set(key, [tree]);
      }
  }
  in(bx: number, by: number): readonly CanopyTree[] {
    return this.cells.get(by * 65536 + bx) ?? [];
  }
  /** What a block's content key needs of its trees. */
  blockKey(bx: number, by: number): string {
    const key = by * 65536 + bx;
    let held = this.keys.get(key);
    if (held === undefined) this.keys.set(key, (held = this.in(bx, by).map(t => `${t.x},${t.y},${t.r},${t.h},${t.seed},${t.site}`).join(';')));
    return held;
  }
}

type Paint = Extract<MaterialRecipe, { kind: 'paintedMap' }>['paintedMap']['paint'];
export type PaintedTreePalette = { tints: Float32Array; wood: Float32Array; ink: Float32Array };

export function paintedTreePalette(paint: Paint): PaintedTreePalette {
  const mean = [0, 1, 2].map(i => paint.crowns.reduce((sum, c) => sum + c[i], 0) / 4);
  const luma = (c: readonly number[]) => 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
  const tints = paint.crowns.flatMap(own => {
    const lightness = luma(own) / Math.max(luma(mean), 0.02);
    return own.map((c, i) => lightness * (1 + (c / Math.max(mean[i] * lightness, 0.02) - 1) * 0.3));
  });
  return { tints: Float32Array.from(tints), wood: Float32Array.from(paint.wood), ink: Float32Array.from(paint.crownInk, v => v * 0.5) };
}

/** Parchment crowns (paperMarks.glsl paperMark): the symbols' fill toned towards the ink in four steps, the ink for the
 * engraving and the trunks between the two. */
export function paperTreePalette(fill: readonly number[], ink: readonly number[]): PaintedTreePalette {
  const toward = (t: number) => fill.map((c, i) => c + (ink[i] - c) * t);
  return { tints: Float32Array.from([0, 1, 2, 3].flatMap(k => toward(0.06 + (0.32 * k) / 3))), wood: Float32Array.from(toward(0.55)), ink: Float32Array.from(ink) };
}

/** What the brushed trees read beside the tree layer's own inputs: the look's spacing, palette and brush atlas, and the
 * recipe's climate and seed. The Parchment stands the Painted map's placement over the same land cover. */
export interface PaintedTreeSource {
  /** The woods' crown spacing (m): the Painted map's paint.crownSpacing. */
  spacing: number;
  palette: PaintedTreePalette;
  /** The brush atlas: the Painted map's (paintedAtlas.ts) or the parchment's (paperBrushes.ts). */
  atlas: TreeAtlas;
  seed: number;
  climate: { temperature: number; rainfall: number; date: number };
  /** Woods shown at all (the painted recipe's `forest`). */
  forest: boolean;
  /** How the tilted view stands the trees: camera-facing brush sprites, or the hybrid of brushed volumes near and sprites
   * beyond (default). */
  treeVolume?: TreeVolume;
}
export type TreeVolume = 'sprite' | 'brushed';
export type TreeAtlas = 'painted' | 'paper';

/** The parchment family of each painted family (the parchment sheet has fewer kinds). */
const PAPER_FAMILY_OF: Readonly<Record<string, PaperBrushFamily>> = {
  spruce: 'conifer',
  'narrow-cypress-poplar': 'conifer',
  'umbrella-pine': 'conifer',
  'bare-winter': 'dead',
  'fruit-orchard': 'fruit',
  'flowering-garden': 'fruit',
  olive: 'fruit',
  'coconut-palm': 'palm',
  'date-palm': 'palm',
  'doum-palm': 'palm',
  'banana-clump': 'palm',
  'shrub-bush': 'shrub',
  'desert-scrub': 'shrub',
  'hedge-clump': 'shrub',
  'fern-thicket': 'shrub',
  'cactus-succulent': 'shrub',
  bamboo: 'clump',
  mangrove: 'clump',
  'jungle-broadleaf': 'clump',
};

/** Turn of the woods lattice (rad) off the map axes, which the camera's usual headings follow. */
const LATTICE_TURN = 0.4637;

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

/** Even-odd test of a point in a ring. */
function insideRing(ring: readonly { x: number; y: number }[], x: number, y: number): boolean {
  let hit = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const a = ring[i],
      b = ring[j];
    if (a.y > y !== b.y > y && x < ((b.x - a.x) * (y - a.y)) / (b.y - a.y) + a.x) hit = !hit;
  }
  return hit;
}

const inside = (grid: { x: number; y: number; width: number }, wx: number, wy: number): boolean => wx >= grid.x && wy >= grid.y && wx <= grid.x + grid.width && wy <= grid.y + grid.width;

/** landUse.glsl occAt: signed open / wood distances, nearest class, clearing flag. */
function occupationAt(o: ForestOccupation | undefined, wx: number, wy: number): { open: number; woods: number; cls: number; clearing: boolean } {
  if (!o || !inside(o, wx, wy)) return { open: -1000, woods: -1000, cls: 0, clearing: false };
  const cell = o.width / o.n,
    tx = Math.min(Math.max(Math.floor((wx - o.x) / cell), 0), o.n - 1),
    ty = Math.min(Math.max(Math.floor((wy - o.y) / cell), 0), o.n - 1);
  return { open: ((byteBilinear(o, wx, wy, 0) * 255 - 128) * cell) / 16, woods: ((byteBilinear(o, wx, wy, 1) * 255 - 128) * cell) / 16, cls: o.rgba[(ty * o.n + tx) * 4 + 2], clearing: byteBilinear(o, wx, wy, 3) * 255 <= 128 };
}

/** The painted recipe's map-wide constants for placement and colour, prepared once per source. */
export class PaintedTreePlacement {
  private readonly flora = paintedFloraTexture().data as Float32Array;
  private readonly biomes: number[];
  private readonly flowering: number;
  private readonly art: readonly number[];
  private readonly broadleaf: number;
  private readonly larch: number;
  private readonly bare = familyId('bare-winter');
  private readonly blossom = familyId('flowering-garden');
  /** The parchment brush of each painted family id. */
  private readonly paperFamily: readonly { first: number; count: number }[];
  /** Crown radius to brush uv (the sprite half-size is radius / 2 / scale). */
  private readonly scale: number;
  /** Only placement and brush selection enter the block key. Pigments are draw uniforms. */
  readonly key: string;
  readonly palette: PaintedTreePalette;
  readonly atlas: TreeAtlas;
  /** A draw choice: the same instances serve both, so it is not part of the key. */
  readonly volume: TreeVolume;

  constructor(private readonly source: PaintedTreeSource) {
    this.key = JSON.stringify([source.spacing, source.seed, source.climate, source.forest, source.atlas]);
    this.palette = source.palette;
    this.atlas = source.atlas;
    this.scale = source.atlas === 'paper' ? PAPER_BRUSH_SPAN / 2 : PAINTED_BRUSH_SCALE;
    this.paperFamily = FAMILY_NAMES.map(name => PAPER_BRUSH_FAMILIES[PAPER_FAMILY_OF[name] ?? 'broadleaf']);
    // `?treeVolume=sprite|brushed` overrides the style for a side-by-side comparison, as `?gpu=layers` times the layers.
    const asked = typeof location === 'undefined' ? null : new URLSearchParams(location.search).get('treeVolume');
    this.volume = asked === 'sprite' || asked === 'brushed' ? asked : (source.treeVolume ?? 'brushed');
    const { temperature, rainfall, date } = source.climate;
    ({ biomes: this.biomes, flowering: this.flowering } = floraClimate(temperature, rainfall, date));
    // The painted map's shared Physical recipe has no terrain (PaintedMapRecipe::prepare): the temperate year of climate.ts.
    const year = season({ recipe: { climate: source.climate } } as never);
    this.art = year.art[0];
    this.broadleaf = year.broadleaf;
    this.larch = year.larch;
  }

  /** stand.glsl forestEnvironment: (cover, foliage, needle). */
  private environment(field: ForestField, wx: number, wy: number): [number, number, number] {
    if (!inside(field, wx, wy)) return [0, this.broadleaf, 0];
    const cover = Math.min(byteBilinear(field, wx, wy, 0) * this.art[0], 1),
      needle = mix(byteBilinear(field, wx, wy, 2), this.art[1], this.art[2]);
    return [cover, mix(this.broadleaf, 1, needle * (1 - this.larch)), needle];
  }

  /** paintedCommon.glsl paintPick: the brush (index, turn, mirrored) and its family tint. */
  private pick(setting: number, needle: number, leaf: number, hash: number): { index: number; turn: number; mirror: boolean; tint: number[]; bare: boolean } {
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
    const turn = (fraction(more, 8) - 0.5) * 0.6,
      mirror = (more & 65536) !== 0,
      bare = family === this.bare;
    if (this.atlas === 'paper') {
      // Untinted: the parchment's fill is the palette's.
      const paper = this.paperFamily[family];
      return { index: paper.first + (more % paper.count), turn, mirror, tint: [1, 1, 1], bare };
    }
    return { index: t[data] + (more % t[data + 1]), turn, mirror, tint: [t[tint], t[tint + 1], t[tint + 2]], bare };
  }

  /** The woods stamps whose root falls in [minX, minX + side) x [minY, minY + side), as tree-layer instances (world x, y:
   * treeBlockSteps filters them by the town footprints and makes them block-local, as it does the modelled trees). */
  block(inputs: TreeInputs, minX: number, minY: number, side: number, yards?: TreeYards): Float32Array {
    const out: number[] = [];
    this.yards(inputs, minX, minY, side, yards, out);
    if (!this.source.forest) return Float32Array.from(out);
    const seed = this.source.seed,
      gap = this.source.spacing * 0.6,
      field = inputs.field,
      occupation = inputs.occupation;
    // The lattice of the woods cells, turned off the map axes and jittered over nearly the whole cell: an axis-aligned
    // grid jittered over two thirds of its cells showed rows of trees in a tilted view from afar (PM9).
    const c = Math.cos(LATTICE_TURN),
      s = Math.sin(LATTICE_TURN),
      corners = [0, 1].flatMap(i => [0, 1].map(j => [minX + i * side, minY + j * side])),
      us = corners.map(([x, y]) => (x * c + y * s) / gap),
      vs = corners.map(([x, y]) => (y * c - x * s) / gap);
    const x0 = Math.floor(Math.min(...us)) - 1,
      x1 = Math.floor(Math.max(...us)),
      y0 = Math.floor(Math.min(...vs)) - 1,
      y1 = Math.floor(Math.max(...vs));
    for (let cy = y0; cy <= y1; cy++)
      for (let cx = x0; cx <= x1; cx++) {
        const h = forestHash(cx, cy, 0, (seed + 911) >>> 0),
          f = (shift: number) => ((h >>> shift) & 255) / 255,
          u = (cx + 0.04 + 0.92 * f(0)) * gap,
          v = (cy + 0.04 + 0.92 * f(8)) * gap,
          rx = u * c - v * s,
          ry = u * s + v * c;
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
          [r, g, b] = brush.tint,
          half = radius / 2 / this.scale;
        out.push(rx, ry, ground, radius, 2 * half, (brush.index + 1) * (brush.mirror ? -1 : 1), brush.turn, f(24) * 2 * Math.PI, r, g, b, ((h >>> 21) & 3) + (brush.bare ? 4 : 0) + 0.5 * foliage);
      }
    this.orchards(inputs, minX, minY, side, out);
    return Float32Array.from(out);
  }

  /** The town trees rooted in the block, with a garden brush for yards and courts and a woods brush for parks and squares. */
  private yards(inputs: TreeInputs, minX: number, minY: number, side: number, yards: TreeYards | undefined, out: number[]): void {
    if (!yards) return;
    for (const tree of yards.in(Math.floor(minX / side), Math.floor(minY / side))) {
      const ground = inputs.height(tree.x, tree.y);
      if (ground === undefined || !Number.isFinite(ground)) continue;
      const hash = forestHash(tree.seed | 0, 17, 0, 0x5eed) >>> 0,
        brush = this.pick(tree.site === 'park' || tree.site === 'square' ? 0 : 3, 0, this.broadleaf, hash),
        [r, g, b] = brush.tint,
        half = tree.r / 2 / this.scale;
      out.push(tree.x, tree.y, ground, tree.r, 2 * half, (brush.index + 1) * (brush.mirror ? -1 : 1), brush.turn, ((hash >>> 8) & 255) / 255 * 2 * Math.PI, r, g, b, ((hash >>> 24) & 3) + (brush.bare ? 4 : 0) + 0.5 * this.broadleaf);
    }
  }

  /** The orchard trees of the block: the one orchard lattice (orchardRows.ts) of every parcel, with the orchard brushes the
   * ground lays (paintPick setting 3). The crown-free ground draws no orchard crowns, so without them the orchards were bare. */
  private orchards(inputs: TreeInputs, minX: number, minY: number, side: number, out: number[]): void {
    const occupation = inputs.occupation,
      patches = occupation?.detail?.orchards;
    if (!patches?.length) return;
    const seed = inputs.seed,
      tree = {} as OrchardTree,
      maxX = minX + side,
      maxY = minY + side;
    for (const patch of patches) {
      let x0 = Infinity,
        y0 = Infinity,
        x1 = -Infinity,
        y1 = -Infinity;
      for (const p of patch.poly) {
        x0 = Math.min(x0, p.x);
        y0 = Math.min(y0, p.y);
        x1 = Math.max(x1, p.x);
        y1 = Math.max(y1, p.y);
      }
      if (x1 < minX || y1 < minY || x0 >= maxX || y0 >= maxY) continue;
      const [ca, sa] = patch.along,
        us = [minX * ca + minY * sa, maxX * ca + minY * sa, minX * ca + maxY * sa, maxX * ca + maxY * sa],
        vs = [-minX * sa + minY * ca, -maxX * sa + minY * ca, -minX * sa + maxY * ca, -maxX * sa + maxY * ca];
      const i0 = Math.floor(Math.min(...us) / ORCHARD_SPACING) - 1,
        i1 = Math.ceil(Math.max(...us) / ORCHARD_SPACING),
        j0 = Math.floor(Math.min(...vs) / ORCHARD_SPACING) - 1,
        j1 = Math.ceil(Math.max(...vs) / ORCHARD_SPACING);
      for (let j = j0; j <= j1; j++)
        for (let i = i0; i <= i1; i++) {
          const { x, y, radius, h2 } = orchardTree(i, j, ca, sa, seed, tree);
          if (x < minX || y < minY || x >= maxX || y >= maxY || !insideRing(patch.poly, x, y) || patch.holes?.some(hole => insideRing(hole, x, y))) continue;
          if (occupationAt(occupation, x, y).cls !== 4) continue;
          const ground = inputs.height(x, y);
          if (ground === undefined || !Number.isFinite(ground) || inputs.water(x, y) >= 0.05) continue;
          const brush = this.pick(3, 0, this.broadleaf, h2),
            [r, g, b] = brush.tint,
            half = radius / 2 / this.scale;
          out.push(x, y, ground, radius, 2 * half, (brush.index + 1) * (brush.mirror ? -1 : 1), brush.turn, ((h2 >>> 8) & 255) / 255 * 2 * Math.PI, r, g, b, ((h2 >>> 24) & 3) + (brush.bare ? 4 : 0) + 0.5 * this.broadleaf);
        }
    }
  }
}
