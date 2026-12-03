/**
 * The 3D trees of the Painted map and the Parchment stand on the 2D trees: the Painted map's woods stamps (paintedPlacement.ts,
 * the TS mirror of paintedTrees.glsl paintRoot and paintWoodsKeep; vegetationMix.ts vegetationPick for the brush) and the
 * parchment's wood marks (paperMarks.glsl paperMark at true size), with the same brush, variant, turn and pigment. The tilted
 * view draws them as billboards of that brush (paintedTreesShader.ts), so a tree of the flat map becomes the same tree upright.
 *
 * Instances use the tree layer's TREE_STRIDE layout: x, y (m), ground height (m), crown radius (m) | sprite height (m), brush
 * (index + 1, negative when mirrored), bare brush + turn share (packTurn), range jitter (rad, read by the layer's distance
 * fade) | brush tint rgb, season-free bits (packTree). Nothing in them depends on the date.
 *
 * Root dryness: the ground tests the trunk against the land water share and the drawn river capsules (landRootIsDry,
 * waterRiverRootIsDry); here it is the tree layer's `water` sampler, the drawn sea, lakes and river capsules, plus defined
 * height. Both keep trunks off the drawn water; a tree can differ from its ground crown only on a trunk within a texel of it.
 */
import { forestHash, type ForestField, type ForestOccupation } from '../../../../rust/bridge/terrainForest';
import type { ClimateZone } from '../../../../rust/bridge/terrainClimate';
import { season } from '../ground/modules/climate';
import { paintedWoodsBrushHash, paintedWoodsCells, paintedWoodsKeep, paintedWoodsRoot } from '../ground/modules/painted/paintedPlacement';
import { vegetationMarks, vegetationMix, vegetationPick, vegetationZone } from '../ground/modules/vegetationMix';
import type { MaterialRecipe } from '../style/spec';
import type { TreeInputs } from '../terrain3dTrees';
import { ORCHARD_SPACING, orchardTree, type OrchardTree } from '../orchardRows';
import { TREE_VOLUME_BLOCK } from '../../../../rust/bridge/treeOwnership';
import type { CanopyTree, CityCanopy } from '../cityGrove';
import { PAPER_BRUSH_FAMILIES, PAPER_BRUSH_SPAN } from '../ground/modules/paper/paperBrushes';
import { PAPER_MARKS } from '../ground/modules/paper/paper.params';
import { PATCH_CDF } from '../ground/modules/paper/paper';
import { VEGETATION_FAMILIES } from '../ground/modules/vegetationAtlas';
import { SYMBOL_CELLS } from '../parchmentSymbols';
import { penSymbol, TEX_SALT } from '../cartography/symbols';
import { textureMarks, type TextureLayer } from '../scene';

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
/** The draw uniforms of the brushed trees: the look's pigments and the season's leaf, autumn, spring and crown snow. A season
 * change makes a new palette, never new instances. */
export interface PaintedTreePalette {
  tints: Float32Array;
  /** The mean of the four pigments: the billboard art carries the family's colour, the pigments vary it. */
  leafMean: Float32Array;
  wood: Float32Array;
  ink: Float32Array;
  /** The bare brush's tint (Painted map), white for the parchment. */
  bareTint: Float32Array;
  /** Leaf (the deciduous foliage), larch share, autumn and spring weights (parchment). */
  season: Float32Array;
  /** Parchment autumn hues (gold, rust, red) and spring green. */
  fall: Float32Array;
  spring: Float32Array;
  /** Crown snow by ground height over [0, SNOW_TOP] m, and its colour. */
  snow: Float32Array;
  snowColor: Float32Array;
}
/** Ground height (m) the crown snow table spans; higher trees take its last entry. */
export const SNOW_TOP = 4500;
const snowTable = (at: (metres: number) => number): Float32Array => Float32Array.from({ length: 16 }, (_, i) => Math.min(1, Math.max(0, at((i / 15) * SNOW_TOP))));
/** Painted snow: the painted ground's warm paper white (paintedCommon.glsl PAINT_SNOW), never blue. */
const PAINT_SNOW = [0.925, 0.93, 0.915];

/** The painted map's season for the brushed trees (paintedTrees.glsl: forestEnvironment's foliage, paintPick's leaf fall, the
 * crowns' snow by the calendar's crown snow). `snowAt`: the ground snow at a height (seasonPalette.ts groundSnowAtAltitude). */
export function paintedTreePalette(paint: Paint, climate: { temperature: number; rainfall: number; date: number }, zone: ClimateZone | undefined, snowAt: (metres: number) => number): PaintedTreePalette {
  const mean = [0, 1, 2].map(i => paint.crowns.reduce((sum, c) => sum + c[i], 0) / 4);
  const luma = (c: readonly number[]) => 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
  const tints = paint.crowns.flatMap(own => {
    const lightness = luma(own) / Math.max(luma(mean), 0.02);
    return own.map((c, i) => lightness * (1 + (c / Math.max(mean[i] * lightness, 0.02) - 1) * 0.3));
  });
  const at = vegetationZone(zone, climate.temperature, climate.rainfall),
    year = season({ recipe: { climate, terrain: { kind: 'surface', zone: at } } } as never);
  // The bare brush's tint: the first leaf-shedding pick of the zone's woods (one tint per family), the broadleaf's otherwise.
  let bareTint = vegetationPick(at, 0, 0, 2, 0).tint;
  for (let hash = 0; hash < 64; hash++) {
    const pick = vegetationPick(at, 0, 0, -1, Math.imul(hash, 0x9e3779b9) >>> 0);
    if (pick.bare) {
      bareTint = pick.tint;
      break;
    }
  }
  return {
    tints: Float32Array.from(tints),
    leafMean: Float32Array.from([0, 1, 2].map(i => (tints[i] + tints[3 + i] + tints[6 + i] + tints[9 + i]) / 4)),
    wood: Float32Array.from(paint.wood),
    ink: Float32Array.from(paint.crownInk, v => v * 0.5),
    bareTint: Float32Array.from(bareTint),
    season: Float32Array.of(year.broadleaf, year.larch, 0, 0),
    fall: new Float32Array(9),
    spring: new Float32Array(3),
    snow: snowTable(z => 0.75 * snowAt(z) * year.crownSnow),
    snowColor: Float32Array.from(PAINT_SNOW),
  };
}

/** Parchment crowns (paperMarks.glsl paperMark, paperMarkPaint): the symbols' fill toned towards the ink in four steps, the ink
 * for the engraving, the trunks between the two, and the sheet's season (paper.ts paperWoods uPaperSeason). */
export function paperTreePalette(fill: readonly number[], ink: readonly number[], symbols: { leaf: number; autumn: number; snow: number; spring: number }): PaintedTreePalette {
  const toward = (t: number) => fill.map((c, i) => c + (ink[i] - c) * t),
    tones = [0, 1, 2, 3].flatMap(k => toward(0.06 + (0.32 * (k + 0.5)) / 4));
  const marks = PAPER_MARKS.members,
    rgb = (c: unknown) => c as readonly number[];
  return {
    tints: Float32Array.from(tones),
    leafMean: Float32Array.from(toward(0.22)),
    wood: Float32Array.from(toward(0.55)),
    ink: Float32Array.from(ink),
    bareTint: Float32Array.of(1, 1, 1),
    season: Float32Array.of(symbols.leaf, 0, symbols.autumn, symbols.spring),
    fall: Float32Array.from([...rgb(marks.autumnGold.value), ...rgb(marks.autumnRust.value), ...rgb(marks.autumnRed.value)]),
    spring: Float32Array.from(rgb(marks.spring.value)),
    // paperMarkPaint: snow * 0.65 on the shaded side; the billboard spreads it by its height on the crown.
    snow: snowTable(() => 0.65 * symbols.snow),
    snowColor: Float32Array.from(rgb(marks.snow.value)),
  };
}

/** What the brushed trees read beside the tree layer's own inputs. Season-free: the season is the palette's (draw uniforms). */
export interface PaintedTreeSource {
  /** The Painted map's woods crown spacing (m): paint.crownSpacing. */
  spacing: number;
  palette: PaintedTreePalette;
  /** The brush atlas: the Painted map's (paintedAtlas.ts) or the parchment's (paperBrushes.ts). */
  atlas: TreeAtlas;
  seed: number;
  climate: { temperature: number; rainfall: number };
  /** The map's climate zone (the painted terrain's), which picks the brushes (vegetationMix.ts). */
  zone?: ClimateZone;
  /** Woods shown at all (the painted recipe's `forest`). */
  forest: boolean;
  /** The parchment's grass tufts (the pen symbols of its meadows, pastures, commons and marshes, cartography/symbols.ts):
   * the 3D view stands them as grass billboards near the camera. `key` names their content. */
  tufts?: { key: number; at(minX: number, minY: number, side: number): readonly GrassTuft[] };
  /** The parchment's mark rules (paper.ts paperWoods: uPaperDensity, uPaperTrees). */
  paper?: { density: number; conifer: number; palm: number; larch: number; zone: ClimateZone };
}
export type TreeAtlas = 'painted' | 'paper';
/** A grass tuft of the flat sheet: its point (m), its symbol size (m) and its variant (0..1). */
export interface GrassTuft {
  x: number;
  y: number;
  size: number;
  k: number;
}
/** The tufts of the parchment sheet in a square, from the vector scene's texture layers, as the sheet's pen symbols lay them
 * (symbols.ts penMarkList, penSymbol: the same marks, salts and choices; tufts only, its reeds, heath and stones stay flat). */
export function sheetTufts(textures: readonly TextureLayer[], seed: string): (minX: number, minY: number, side: number) => GrassTuft[] {
  const layers = textures.filter(t => t.kind === 'meadow' || t.kind === 'pasture' || t.kind === 'commons' || t.kind === 'marsh');
  return (minX, minY, side) => {
    const out: GrassTuft[] = [],
      maxX = minX + side,
      maxY = minY + side;
    for (const layer of layers) {
      const spacing = layer.kind === 'pasture' ? 9 : 7.5;
      for (const tile of layer.index.tilesInRect({ minX, minY, maxX, maxY }))
        for (const m of textureMarks(layer, tile, spacing, (TEX_SALT[layer.kind] ?? 1) + 101, seed)) {
          if (m.x < minX || m.y < minY || m.x >= maxX || m.y >= maxY) continue;
          const symbol = penSymbol(layer.kind, m);
          if (symbol && (SYMBOL_CELLS.tuft as readonly number[]).includes(symbol.cell)) out.push({ x: m.x, y: m.y, size: symbol.size, k: m.k });
        }
    }
    return out;
  };
}
/** The grass ids of the shared billboard atlas (vegetationAtlas.ts). */
const GRASS = VEGETATION_FAMILIES.grass;
/** The share of a tuft's symbol size its 3D billboard stands (the sheet's symbols are drawn larger than life). */
const TUFT_HEIGHT = 0.22;

/** Packs what the season cannot change into instance float 11 (exact in a float): bits 0-1 the crown pigment, bit 2 a brush
 * that sheds its leaves, bits 3-10 its leaf-fall draw (bare when draw / 256 >= the season's foliage), bits 11-18 the needle share
 * (Painted map, x 255) or the autumn hue + 1 (parchment, 0 evergreen). */
const packTree = (pigment: number, sheds: boolean, draw: number, high: number): number => pigment | (sheds ? 4 : 0) | (draw << 3) | (high << 11);
/** Instance float 6: the bare brush (integer part) and the brush turn as a share of a full turn. */
const packTurn = (bare: number, turn: number): number => bare + (((turn / (2 * Math.PI)) % 1) + 1) % 1;

/** Radius-to-atlas scale of every brush family (atlas.json `radius`, equal for all): the sprite half-size is radius / 2 / scale. */
export const PAINTED_BRUSH_SCALE = 0.42578125;
/** The parchment marks' lattice (paperWoods.glsl PAPER_SPACING) and salt (paper.params.ts paperMarks.salt). */
const PAPER_SPACING = 6;

const smooth = (a: number, b: number, x: number): number => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};
const mix = (a: number, b: number, t: number): number => a * (1 - t) + b * t;
const quintic = (t: number): number => t * t * t * (t * (t * 6 - 15) + 10);
const byte = (h: number, shift: number): number => ((h >>> shift) & 255) / 256;

/** paperMarks.glsl paperForestNoise (forest.rs forest_noise, value only). */
function paperForestNoise(px: number, py: number, ox: number, oy: number, seed: number): number {
  const bx = Math.floor(px),
    by = Math.floor(py),
    x = px - bx,
    y = py - by,
    cx = bx + ox,
    cy = by + oy,
    s = (seed ^ 0x6a09e667) >>> 0,
    draw = (h: number, shift: number) => ((((h >>> shift) & 255) + 0.5) / 256) * 2 - 1,
    corner = (i: number, j: number, dx: number, dy: number) => {
      const h = forestHash(cx + i, cy + j, 991, s);
      return draw(h, 0) * dx + draw(h, 8) * dy;
    };
  const n00 = corner(0, 0, x, y),
    n10 = corner(1, 0, x - 1, y),
    n01 = corner(0, 1, x, y - 1),
    n11 = corner(1, 1, x - 1, y - 1),
    u = quintic(x),
    v = quintic(y);
  return n00 + u * (n10 - n00) + v * (n01 - n00) + u * v * (n00 - n10 - n01 + n11);
}

/** paperMarks.glsl paperMosaic (forest.rs stand_mosaic): (glade, threshold). */
function paperMosaic(x: number, y: number, seed: number): [number, number] {
  const marks = PAPER_MARKS.members,
    fineWavelength = marks.mosaicFineWavelength.value as number,
    fine = paperForestNoise(x / fineWavelength, y / fineWavelength, 0, 0, seed),
    broad = marks.mosaicBroadWavelength.value as number,
    n = paperForestNoise((x * 0.83 + y * -0.21) / broad + 43.1, (x * 0.39 + y * 1.27) / broad - 17.7, 7919, -4421, seed),
    glade = 0.5 * fine + 0.866 * n,
    index = Math.min(Math.max(glade * 0.6 + 0.5, 0), 1) * 16,
    i = Math.min(Math.floor(index), 15);
  return [glade, PATCH_CDF[i] + (PATCH_CDF[i + 1] - PATCH_CDF[i]) * (index - i)];
}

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

/** paperWoods.glsl paperMarkless: orchard, garden, building, lane, farmstead clearing, hard. */
const paperMarkless = (cls: number): boolean => cls === 4 || cls === 5 || cls === 8 || cls === 9 || cls === 11 || cls === 12;

/** The look's map-wide constants for placement and brush choice, prepared once per source. Season-free: a new date keeps the
 * blocks (the season is the palette's). */
export class PaintedTreePlacement {
  private readonly zone: ClimateZone;
  private readonly open: number;
  private readonly art: readonly number[];
  /** Only placement and brush selection enter the block key. Pigments and season are draw uniforms. */
  readonly key: string;
  readonly palette: PaintedTreePalette;
  readonly atlas: TreeAtlas;
  /** Crown radius to brush uv (the sprite half-size is radius / 2 / scale). */
  private readonly scale: number;

  constructor(private readonly source: PaintedTreeSource) {
    this.key = JSON.stringify([source.spacing, source.seed, source.climate, source.zone, source.forest, source.atlas, source.paper, source.tufts?.key]);
    this.palette = source.palette;
    this.atlas = source.atlas;
    this.scale = source.atlas === 'paper' ? PAPER_BRUSH_SPAN / 2 : PAINTED_BRUSH_SCALE;
    this.zone = vegetationZone(source.zone, source.climate.temperature, source.climate.rainfall);
    this.open = vegetationMix(this.zone)[1];
    // The zone's needle art (season-free), as the painted ground's season() takes it from the painted terrain.
    this.art = season({ recipe: { climate: { ...source.climate, date: 0.5 }, terrain: { kind: 'surface', zone: this.zone } } } as never).art[0];
  }

  /** stand.glsl forestEnvironment without the season: (cover, needle). The foliage follows in the shader from the needle. */
  private environment(field: ForestField, wx: number, wy: number): [number, number] {
    if (!inside(field, wx, wy)) return [0, 0];
    return [Math.min(byteBilinear(field, wx, wy, 0) * this.art[0], 1), mix(byteBilinear(field, wx, wy, 2), this.art[1], this.art[2])];
  }

  /** One Painted map tree: vegetationPick's leafy brush, and its bare brush when its family sheds its leaves. */
  private paint(out: number[], x: number, y: number, ground: number, radius: number, setting: number, needle: number, hash: number, pigment: number, jitter: number): void {
    // leaf 2 never sheds; leaf -1 always does, where the zone's family can (vegetationMix winterBare).
    const leafy = vegetationPick(this.zone, setting, needle, 2, hash),
      bare = vegetationPick(this.zone, setting, needle, -1, hash),
      [r, g, b] = leafy.tint;
    out.push(x, y, ground, radius, radius / this.scale, (leafy.index + 1) * (leafy.mirror ? -1 : 1), packTurn(bare.index, leafy.turn), jitter, r, g, b, packTree(pigment, bare.bare && !leafy.bare, (hash >>> 24) & 255, Math.round(needle * 255)));
  }

  /** The trees whose root falls in [minX, minX + side) x [minY, minY + side), as tree-layer instances (world x, y:
   * treeBlockSteps filters them by the town footprints and makes them block-local, as it does the modelled trees). */
  block(inputs: TreeInputs, minX: number, minY: number, side: number, yards?: TreeYards): Float32Array {
    const out: number[] = [];
    if (this.atlas === 'paper') {
      this.marks(inputs, minX, minY, side, out);
      this.grass(inputs, minX, minY, side, out);
      return Float32Array.from(out);
    }
    this.yards(inputs, minX, minY, side, yards, out);
    if (this.source.forest) this.woods(inputs, minX, minY, side, out);
    this.orchards(inputs, minX, minY, side, out);
    return Float32Array.from(out);
  }

  /** The painted ground's woods stamps (paintedTrees.glsl paintRoot, paintStampAllowed through paintedPlacement.ts). */
  private woods(inputs: TreeInputs, minX: number, minY: number, side: number, out: number[]): void {
    const { seed, spacing } = this.source,
      { field, occupation } = inputs,
      { x0, x1, y0, y1 } = paintedWoodsCells(minX, minY, minX + side, minY + side, spacing);
    for (let cy = y0; cy <= y1; cy++)
      for (let cx = x0; cx <= x1; cx++) {
        const { x, y, h, radius } = paintedWoodsRoot(cx, cy, seed, spacing);
        if (x < minX || y < minY || x >= minX + side || y >= minY + side) continue;
        const place = occupationAt(occupation, x, y),
          cls = place.cls;
        if (place.clearing || (place.open > 0 && place.woods < 0) || cls === 1 || cls === 4 || cls === 5 || (cls >= 7 && cls <= 9)) continue;
        const [standCover, needle] = this.environment(field, x, y);
        if (!paintedWoodsKeep(h, Math.max(standCover, smooth(-6, 16, place.woods) * 0.97), x, y, seed, this.open)) continue;
        const ground = inputs.height(x, y);
        if (ground === undefined || !Number.isFinite(ground) || inputs.water(x, y) >= 0.05) continue;
        this.paint(out, x, y, ground, radius, cls === 3 || cls === 6 ? 1 : cls === 10 ? 2 : 0, needle, paintedWoodsBrushHash(cx, cy, seed), (h >>> 21) & 3, byte(h, 24) * 2 * Math.PI);
      }
  }

  /** The sheet's grass tufts as grass billboards. A negative range jitter marks them: the layer gives them the short grass
   * range (treesLayer.ts GRASS_RANGE). */
  private grass(inputs: TreeInputs, minX: number, minY: number, side: number, out: number[]): void {
    for (const tuft of this.source.tufts?.at(minX, minY, side) ?? []) {
      const ground = inputs.height(tuft.x, tuft.y);
      if (ground === undefined || !Number.isFinite(ground) || inputs.water(tuft.x, tuft.y) >= 0.05) continue;
      const variant = Math.floor(tuft.k * 9973) % GRASS.count,
        size = tuft.size * TUFT_HEIGHT;
      out.push(tuft.x, tuft.y, ground, 0.3 * size, size, (GRASS.first + variant + 1) * (tuft.k * 7.7 % 1 < 0.5 ? -1 : 1), packTurn(GRASS.first + variant, 0), -1 - tuft.k * 2 * Math.PI, 1, 1, 1, packTree(Math.min(3, Math.floor(tuft.k * 4)), false, 0, 0));
    }
  }

  /** The parchment's wood marks at true size (paperMarks.glsl paperMark at scale 1, paperMarkPaint's brush), so a mark of the
   * flat sheet stands as the same engraved tree. */
  private marks(inputs: TreeInputs, minX: number, minY: number, side: number, out: number[]): void {
    const rules = this.source.paper;
    if (!rules) return;
    const seed = this.source.seed >>> 0,
      salt = (seed ^ (PAPER_MARKS.members.salt.value as number)) >>> 0,
      families = PAPER_BRUSH_FAMILIES,
      // paperMarks.glsl uPaperBrushFamily: the zone's family of each mark kind (vegetationMix.ts vegetationMarks).
      slots = vegetationMarks(rules.zone),
      x0 = Math.floor(minX / PAPER_SPACING) - 1,
      x1 = Math.floor((minX + side) / PAPER_SPACING),
      y0 = Math.floor(minY / PAPER_SPACING) - 1,
      y1 = Math.floor((minY + side) / PAPER_SPACING);
    for (let cy = y0; cy <= y1; cy++)
      for (let cx = x0; cx <= x1; cx++) {
        const placement = forestHash(cx, cy, 1201, salt),
          species = forestHash(cx, cy, 1202, salt);
        if (byte(species, 0) >= rules.density) continue;
        const x = (cx + 0.15 + 0.7 * byte(placement, 0)) * PAPER_SPACING,
          y = (cy + 0.15 + 0.7 * byte(placement, 8)) * PAPER_SPACING;
        if (x < minX || y < minY || x >= minX + side || y >= minY + side) continue;
        const size = byte(placement, 16),
          radius = size > 0.94 ? 7.8 : 4.7 + 3.5 * size * size,
          o = occupationAt(inputs.occupation, x, y);
        if (o.woods < radius * 1.2 || o.clearing || paperMarkless(o.cls)) continue;
        const [glade, threshold] = paperMosaic(x, y, seed);
        if (threshold >= mix(0.78, 0.95, smooth(0, 24, o.woods))) continue;
        const ground = inputs.height(x, y);
        if (ground === undefined || !Number.isFinite(ground) || inputs.water(x, y) >= 0.05) continue;
        const pick = byte(species, 24),
          needle = rules.conifer > 0 && byte(species, 8) < Math.min(Math.max(rules.conifer + 0.9 * glade, 0), 1),
          palm = !needle && pick < rules.palm,
          larch = needle && pick < rules.larch,
          deciduous = larch || (!needle && !palm),
          shrub = !needle && !palm && (o.cls === 6 || (size < 0.12 && o.woods < 18)),
          variant = byte(species, 16),
          family = families[slots[needle ? 1 : palm ? 3 : shrub ? 4 : (variant * 5.3) % 1 < 0.18 ? 5 : 0]],
          dead = families[slots[2]],
          pickBrush = (f: { first: number; count: number }) => f.first + Math.floor(((variant * 7.13) % 1) * f.count),
          tone = byte(forestHash(cx, cy, 1203, salt), 0),
          fall = deciduous ? (larch || pick < 0.34 ? 1 : pick < 0.68 ? 2 : 3) : 0;
        out.push(x, y, ground, radius, radius / this.scale, pickBrush(family) + 1, packTurn(pickBrush(dead), ((variant * 3.71) % 1) * 2 * Math.PI), byte(placement, 8) * 2 * Math.PI, 1, 1, 1, packTree(Math.min(3, Math.floor(tone * 4)), deciduous, (placement >>> 24) & 255, fall));
      }
  }

  /** The town trees rooted in the block, with a garden brush for yards and courts and a woods brush for parks and squares. */
  private yards(inputs: TreeInputs, minX: number, minY: number, side: number, yards: TreeYards | undefined, out: number[]): void {
    if (!yards) return;
    for (const tree of yards.in(Math.floor(minX / side), Math.floor(minY / side))) {
      const ground = inputs.height(tree.x, tree.y);
      if (ground === undefined || !Number.isFinite(ground)) continue;
      const hash = forestHash(tree.seed | 0, 17, 0, 0x5eed) >>> 0;
      this.paint(out, tree.x, tree.y, ground, tree.r, tree.site === 'park' || tree.site === 'square' ? 0 : 3, 0, hash, (hash >>> 24) & 3, (((hash >>> 8) & 255) / 255) * 2 * Math.PI);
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
          this.paint(out, x, y, ground, radius, 3, 0, h2, (h2 >>> 24) & 3, (((h2 >>> 8) & 255) / 255) * 2 * Math.PI);
        }
    }
  }
}
