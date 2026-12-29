/**
 * The 3D trees of the Painted map and the Parchment stand on the 2D trees: the Painted map's woods stamps (paintedPlacement.ts,
 * the TS mirror of paintedTrees.glsl paintRoot and paintWoodsKeep; vegetationMix.ts vegetationPick for the brush) and the
 * parchment's wood marks (paperMarks.glsl paperMark at true size), with the same brush, variant, pigment and size. The tilted
 * view draws them as billboards of that specimen's authored side view (paintedTreesShader.ts), its foliage at the 2D crown's
 * colour, so a tree of the flat map becomes the same tree upright.
 *
 * Instances use the tree layer's TREE_STRIDE layout: x, y (m), ground height (m), crown radius (m) | sprite cell side (m), brush
 * (index + 1, negative when mirrored), bare brush + turn share (packTurn), range jitter (rad, read by the layer's distance
 * fade) | brush tint rgb, season-free bits (packTree). Nothing in them depends on the date.
 *
 * Root dryness: the ground tests the trunk against the land water share and the drawn river capsules (landRootIsDry,
 * waterRiverRootIsDry); here it is the tree layer's `water` sampler, the drawn sea, lakes and river capsules, plus defined
 * height. Both keep trunks off the drawn water; a tree can differ from its ground crown only on a trunk within a texel of it.
 * Both also hold a woods root against forestCrown's beach and cliff draw (paintWoodsRooted), the Satellite crowns' rule.
 */
import { forestHash, type ForestField, type LandDetail } from '../../../../rust/bridge/terrainForest';
import type { ClimateZone } from '../../../../rust/bridge/terrainClimate';
import { season } from '../ground/modules/climate';
import { PAINTED_HEDGE_GAP, paintedHedgeRoot, paintedWoodsBrushHash, paintedWoodsCells, paintedWoodsKeep, paintedWoodsRock, paintedWoodsRoot } from '../ground/modules/painted/paintedPlacement';
import { bankOverhang, family, gate, gridByte, markRootDepth, occupationAt, onGrid } from '../vegetation/placement';
import { VEGETATION_BRUSH_SCALE, vegetationMarks, vegetationPick, vegetationZone } from '../ground/modules/vegetationMix';
import { inkedTownSpecimen, townTreeFamily, treeSeason } from '../paintedTrees';
import type { MaterialRecipe } from '../style/spec';
import type { TreeInputs, YardTree } from '../terrain3dTrees';
import { ORCHARD_CLASS_TREES, ORCHARD_SPACING, orchardFits, orchardKeeps, orchardRasterRooted, orchardTree, type OrchardTree } from '../orchardRows';
import { TREE_VOLUME_BLOCK } from '../../../../rust/bridge/treeOwnership';
import type { CanopyTree, CityCanopy } from '../cityGrove';
import { PAPER_BRUSH_SPAN } from '../ground/modules/paper/paperBrushes';
import { PAPER_MARKS } from '../ground/modules/paper/paper.params';
import { uniformName, type GroundParamOverrides } from '../ground/params';
import { PATCH_CDF, scallopSalt } from '../ground/modules/paper/paper';
import { engravedTree, PAPER_SPACING } from './engravedTrees';
import { VEGETATION_FAMILIES, type VegetationFamily } from '../ground/modules/vegetationAtlas';
import { SYMBOL_CELLS } from '../parchmentSymbols';
import { penSymbol, sheetTreeMarks, TEX_SALT } from '../cartography/symbols';
import { textureMarks, type TextureLayer } from '../scene';
import { pointInRing, smoothstep } from '../util';

/** The towns' yard, court, park and square trees (cityGrove.ts yardCanopySteps, as the town layer's stamps take them) by
 * tree block: they stand in 3D with the woods, as billboards or as modelled trees, so the town drape hides their flat stamps only where the
 * tree layer covers the tile (CoverageQuery). Their crowns keep the stamps' radius. */
export class TreeYards {
  private readonly cells = new Map<number, CanopyTree[]>();
  private readonly keys = new Map<number, string>();
  constructor(
    readonly groves: readonly CityCanopy[],
    private readonly biome?: string,
  ) {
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
  /** The trees of the block as the modelled looks plant them (terrain3dTrees.ts), of the kind their flat stamp shows. */
  modelled(bx: number, by: number): YardTree[] {
    return this.in(bx, by).map(tree => {
      const { tree: trunk, conifer, palm, deciduous } = townTreeFamily(tree, this.biome);
      return { x: tree.x, y: tree.y, radius: tree.r, tint: (forestHash(tree.seed | 0, 17, 0, 0x5eed) >>> 24) / 256, kind: conifer ? 'conifer' : palm ? 'palm' : trunk ? 'broadleaf' : 'shrub', deciduous };
    });
  }
  /** What a block's content key needs of its trees. */
  blockKey(bx: number, by: number): string {
    const key = by * 65536 + bx;
    let held = this.keys.get(key);
    if (held === undefined)
      this.keys.set(
        key,
        (held = this.in(bx, by)
          .map(t => `${t.x},${t.y},${t.r},${t.h},${t.seed},${t.site}`)
          .join(';')),
      );
    return held;
  }
}

type Paint = Extract<MaterialRecipe, { kind: 'paintedMap' }>['paintedMap']['paint'];
/** The draw uniforms of the brushed trees: the look's pigments and the season's leaf, autumn, spring and crown snow. A season
 * change makes a new palette, never new instances. */
export interface PaintedTreePalette {
  /** Painted map: the four pigments' factors on a brush tint (paintLeafColor's lightness and 30 % of the hue); Parchment: the
   * symbols' fill and ink. */
  tints: Float32Array;
  /** The colour the leaves turn toward (paintLeafColor), the trunks' between fill and ink on the parchment. */
  wood: Float32Array;
  ink: Float32Array;
  /** Leaf (the deciduous foliage), larch share, autumn and spring weights (parchment). */
  season: Float32Array;
  /** Leaf cover, autumn and spring of the inked town stamps. */
  townSeason: Float32Array;
  /** Parchment autumn hues (gold, rust, red) and spring green. */
  fall: Float32Array;
  spring: Float32Array;
  /** Crown snow by ground height over [0, SNOW_TOP] m, and its colour. */
  snow: Float32Array;
  snowColor: Float32Array;
  /** Parchment's sheet colour, used to wash the foliage pigments. */
  sheet: Float32Array;
  /** The soft spot at the foot of the billboards (paintedTreesShader.ts uShadow): ink rgb and strength (0: none). */
  shadow: Float32Array;
}
/** Strength of the spot at a billboard's foot, at its centre. */
const FOOT_SHADOW = 0.3;
/** Ground height (m) the crown snow table spans; higher trees take its last entry. */
export const SNOW_TOP = 4500;
const snowTable = (at: (metres: number) => number): Float32Array => Float32Array.from({ length: 16 }, (_, i) => Math.min(1, Math.max(0, at((i / 15) * SNOW_TOP))));
/** Painted snow: the painted ground's warm paper white (paintedCommon.glsl PAINT_SNOW), never blue. */
const PAINT_SNOW = [0.925, 0.93, 0.915];

/** The painted map's season for the brushed trees (paintedTrees.glsl: forestEnvironment's foliage, paintPick's leaf fall, the
 * crowns' snow by the calendar's crown snow). `snowAt`: the ground snow at a height (seasonPalette.ts groundSnowAtAltitude). */
export function paintedTreePalette(paint: Paint, painted: Extract<MaterialRecipe, { kind: 'paintedMap' }>['paintedMap'], snowAt: (metres: number) => number): PaintedTreePalette {
  // The ground's own recipe (zone and calendar), so a shedding tree is bare in 3D exactly when the 2D woods are (uClimateSeason.y).
  const year = season({ recipe: painted } as never),
    mean = [0, 1, 2].map(i => paint.crowns.reduce((sum, c) => sum + c[i], 0) / 4),
    luma = (c: readonly number[]) => 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
  // paintLeafColor's factor of each pigment on the brush tint (uPaintCrownMean: the pigments' mean).
  const tints = paint.crowns.flatMap(own => {
    const lightness = luma(own) / Math.max(luma(mean), 0.02);
    return own.map((c, i) => lightness * (1 + (c / Math.max(mean[i] * lightness, 0.02) - 1) * 0.3));
  });
  const town = paint.crownAtlas === 'inked' ? treeSeason(0) : undefined;
  return {
    tints: Float32Array.from(tints),
    wood: Float32Array.from(paint.wood),
    ink: Float32Array.from(paint.crownInk, v => v * 0.5),
    season: Float32Array.of(year.broadleaf, year.larch, 0, 0),
    townSeason: Float32Array.of(town?.leaf ?? 0, town?.autumn ?? 0, town?.spring ?? 0),
    fall: new Float32Array(9),
    spring: new Float32Array(3),
    snow: snowTable(z => 0.75 * snowAt(z) * year.crownSnow),
    snowColor: Float32Array.from(PAINT_SNOW),
    sheet: new Float32Array(3),
    shadow: Float32Array.of(...paint.crownInk, FOOT_SHADOW),
  };
}

/** The symbols' leaf and ink pigments, seasonal colours and paper wash, shared with the overhead crown marks. */
export function paperTreePalette(fill: readonly number[], ink: readonly number[], symbols: { leaf: number; autumn: number; snow: number; spring: number }, sheet: { color: readonly number[]; params?: GroundParamOverrides | null }): PaintedTreePalette {
  const toward = (t: number) => fill.map((c, i) => c + (ink[i] - c) * t);
  const marks = PAPER_MARKS.uniforms(sheet.params),
    rgb = (member: string) => marks[uniformName(PAPER_MARKS.group, member)] as readonly number[];
  return {
    tints: Float32Array.from([...fill, ...ink, 0, 0, 0, 0, 0, 0]),
    wood: Float32Array.from(toward(0.55)),
    ink: Float32Array.from(ink),
    season: Float32Array.of(symbols.leaf, 0, symbols.autumn, symbols.spring),
    townSeason: new Float32Array(3),
    fall: Float32Array.from([...rgb('autumnGold'), ...rgb('autumnRust'), ...rgb('autumnRed')]),
    spring: Float32Array.from(rgb('spring')),
    // paperMarkPaint: snow * 0.65.
    snow: snowTable(() => 0.65 * symbols.snow),
    snowColor: Float32Array.from(rgb('snow')),
    sheet: Float32Array.from(sheet.color),
    shadow: Float32Array.of(...ink, FOOT_SHADOW),
  };
}

/** What the brushed trees read beside the tree layer's own inputs. Season-free: the season is the palette's (draw uniforms). */
export interface PaintedTreeSource {
  /** The Painted map's woods crown spacing (m): paint.crownSpacing. */
  spacing: number;
  palette: PaintedTreePalette;
  /** The brush atlas: the Painted map's (paintedAtlas.ts) or the parchment's (paperBrushes.ts). */
  atlas: TreeAtlas;
  biome?: string;
  townValue?: number;
  seed: number;
  climate: { temperature: number; rainfall: number };
  /** The map's climate zone (the painted terrain's), which picks the brushes (vegetationMix.ts). */
  zone?: ClimateZone;
  /** Woods shown at all (the painted recipe's `forest`). */
  forest: boolean;
  /** The parchment's grass tufts (the pen symbols of its meadows, pastures, commons and marshes, cartography/symbols.ts):
   * the 3D view stands them as grass billboards near the camera. `key` names their content. */
  tufts?: { key: number; at(minX: number, minY: number, side: number): readonly GrassTuft[] };
  engravedTrees?: { key: number; at(minX: number, minY: number, side: number): readonly SheetTree[] };
  /** The parchment's mark rules (paper.ts paperWoods: uPaperDensity, uPaperTrees). */
  paper?: { density: number; conifer: number; palm: number; larch: number; zone: ClimateZone; scalloped?: boolean };
}
export type TreeAtlas = 'painted' | 'inked' | 'paper';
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
interface SheetTree {
  x: number;
  y: number;
  r: number;
  k: number;
  orchard: boolean;
}
export function parchmentTrees(textures: readonly TextureLayer[], seed: string): (minX: number, minY: number, side: number) => SheetTree[] {
  const layers = textures.filter(layer => layer.kind === 'orchard' || layer.kind === 'garden');
  return (minX, minY, side) => {
    const rect = { minX, minY, maxX: minX + side, maxY: minY + side };
    const trees: SheetTree[] = [];
    for (const layer of layers) for (const tile of layer.index.tilesInRect(rect)) for (const mark of sheetTreeMarks(layer, tile, seed)) if (mark.x >= minX && mark.x < rect.maxX && mark.y >= minY && mark.y < rect.maxY) trees.push({ ...mark, orchard: layer.kind === 'orchard' });
    return trees;
  };
}
/** The grass ids of the shared billboard atlas (vegetationAtlas.ts). */
const GRASS = VEGETATION_FAMILIES.grass;
/** The share of a tuft's symbol size its 3D billboard stands (the sheet's symbols are drawn larger than life). */
const TUFT_HEIGHT = 0.22;

/** Packs what the season cannot change into instance float 11 (exact in a float): bits 0-1 the crown pigment, bit 2 a brush
 * that sheds its leaves, bits 3-10 its leaf-fall draw (bare when draw / 256 >= the season's foliage), bits 11-18 the needle
 * share (Painted map, x 255) or the tone byte (parchment), bits 19-20 the parchment autumn hue (gold, rust, red). */
const packTree = (pigment: number, sheds: boolean, draw: number, high: number, hue: number): number => pigment | (sheds ? 4 : 0) | (draw << 3) | (high << 11) | (hue << 19);
/** Look up foliage and tint the tree as its inked town stamp does. */
const INKED_TOWN_TREE = 1 << 21;
const PAINTED_ORCHARD = 1 << 22;
/** Instance float 6: the bare brush (integer part) and the brush turn as a share of a full turn. */
const packTurn = (bare: number, turn: number): number => bare + ((((turn / (2 * Math.PI)) % 1) + 1) % 1);
/** The z of a parchment mark cell's cliff draw (paperWoods.glsl PAPER_ROCK_DRAW), apart from its placement (1201), species
 * (1202) and tone (1203) hashes. */
const PAPER_ROCK_DRAW = 1237;
/** Lattice rows placed between two work steps of a block (treeBlockSteps): 24 m of parchment marks, a like band of woods. */
const ROW_BAND = 4;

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

const PAINTED = family('painted'),
  PAPER = family('paper');

/** The look's map-wide constants for placement and brush choice, prepared once per source. Season-free: a new date keeps the
 * blocks (the season is the palette's). */
export class PaintedTreePlacement {
  private readonly zone: ClimateZone;
  private readonly art: readonly number[];
  private readonly engravingSalt: number;
  /** A change of lattice must retire the old sprites before the next stand streams in. */
  readonly standKey: string;
  /** Only placement and brush selection enter the block key. Pigments and season are draw uniforms. */
  readonly key: string;
  readonly palette: PaintedTreePalette;
  readonly atlas: TreeAtlas;

  constructor(private readonly source: PaintedTreeSource) {
    this.engravingSalt = source.paper?.scalloped ? scallopSalt(source.seed) : 0;
    this.standKey = JSON.stringify([source.atlas, source.spacing, source.paper, source.seed, source.zone, source.forest]);
    this.key = JSON.stringify([source.spacing, source.seed, source.climate, source.zone, source.forest, source.atlas, source.biome, source.townValue, source.paper, source.tufts?.key, source.engravedTrees?.key]);
    this.palette = source.palette;
    this.atlas = source.atlas;
    this.zone = vegetationZone(source.zone, source.climate.temperature, source.climate.rainfall);
    // The zone's needle art (season-free), as the painted ground's season() takes it from the painted terrain.
    this.art = season({ recipe: { climate: { ...source.climate, date: 0.5 }, terrain: { kind: 'surface', zone: this.zone } } } as never).art[0];
  }

  /** stand.glsl forestEnvironment without the season: (cover, needle). The foliage follows in the shader from the needle. */
  private environment(field: ForestField, wx: number, wy: number): [number, number] {
    if (!onGrid(field, wx, wy)) return [0, 0];
    return [Math.min(gridByte(field, wx, wy, 0) * this.art[0], 1), mix(gridByte(field, wx, wy, 2), this.art[1], this.art[2])];
  }

  /** One Painted map tree: vegetationPick's brush at the 2D crown's size, and the leafless brush the ground lays once it is bare.
   * `sized`: a woods tree, whose lattice radius takes its family's size as in paintedTrees.glsl. */
  private paint(out: number[], x: number, y: number, ground: number, lattice: number, setting: number, needle: number, hash: number, pigment: number, jitter: number, sized = false): void {
    const pick = vegetationPick(this.zone, setting, needle, hash),
      [r, g, b] = pick.tint,
      radius = sized ? lattice * pick.size : lattice;
    out.push(
      x,
      y,
      ground,
      radius,
      radius / VEGETATION_BRUSH_SCALE,
      (pick.index + 1) * (pick.mirror ? -1 : 1),
      packTurn(pick.bare, pick.turn),
      jitter,
      r,
      g,
      b,
      packTree(pigment, pick.sheds, (hash >>> 24) & 255, Math.round(needle * 255), 0) | (setting === 3 ? PAINTED_ORCHARD : 0),
    );
  }

  /** The trees whose root falls in [minX, minX + side) x [minY, minY + side), as tree-layer instances (world x, y:
   * treeBlockSteps filters them by the town footprints and makes them block-local, as it does the modelled trees). Yields
   * between lattice row bands and orchard parcels so that one block never takes a whole work slice. */
  *blockSteps(inputs: TreeInputs, minX: number, minY: number, side: number, yards?: TreeYards): Generator<void, Float32Array> {
    const out: number[] = [];
    if (this.atlas === 'paper') {
      yield* this.marks(inputs, minX, minY, side, out);
      this.sheetTrees(inputs, minX, minY, side, out);
      this.farms(inputs, minX, minY, side, out);
      this.grass(inputs, minX, minY, side, out);
      return Float32Array.from(out);
    }
    this.yards(inputs, minX, minY, side, yards, out);
    this.farms(inputs, minX, minY, side, out);
    if (this.source.forest) {
      yield* this.woods(inputs, minX, minY, side, out);
      yield* this.hedges(inputs, minX, minY, side, out);
    }
    yield* this.orchards(inputs, minX, minY, side, out);
    return Float32Array.from(out);
  }

  /** Field-edge stamps, evaluated in the same 4.4 m cells as the painted ground. */
  private *hedges(inputs: TreeInputs, minX: number, minY: number, side: number, out: number[]): Generator<void> {
    const { occupation } = inputs,
      detail = occupation?.detail,
      maxX = minX + side,
      maxY = minY + side;
    if (!detail || detail.x + detail.width < minX || detail.y + detail.width < minY || detail.x >= maxX || detail.y >= maxY) return;
    const gap = PAINTED_HEDGE_GAP,
      x0 = Math.floor(minX / gap) - 1,
      y0 = Math.floor(minY / gap) - 1,
      x1 = Math.floor(maxX / gap) + 1,
      y1 = Math.floor(maxY / gap) + 1;
    for (let cy = y0; cy <= y1; cy++) {
      if (cy > y0 && (cy - y0) % ROW_BAND === 0) yield;
      for (let cx = x0; cx <= x1; cx++) {
        const root = paintedHedgeRoot(cx, cy, this.source.seed, detail);
        if (!root || root.x < minX || root.y < minY || root.x >= maxX || root.y >= maxY) continue;
        const { x, y, radius, h } = root,
          place = occupationAt(occupation, x, y);
        if (place.room <= 0 || (place.cls > 3 && place.cls !== 6) || inputs.water(x, y) >= 0.05) continue;
        const ground = inputs.height(x, y);
        if (ground === undefined || !Number.isFinite(ground)) continue;
        this.paint(out, x, y, ground, radius, 4, 0, h, (h >>> 21) & 3, byte(h, 24) * 2 * Math.PI);
      }
    }
  }

  /** The painted ground's woods stamps (paintedTrees.glsl paintRoot, paintStampAllowed through paintedPlacement.ts). */
  private *woods(inputs: TreeInputs, minX: number, minY: number, side: number, out: number[]): Generator<void> {
    const { seed, spacing } = this.source,
      { field, occupation } = inputs,
      { x0, x1, y0, y1 } = paintedWoodsCells(minX, minY, minX + side, minY + side, spacing);
    for (let cy = y0; cy <= y1; cy++) {
      if (cy > y0 && (cy - y0) % ROW_BAND === 0) yield;
      for (let cx = x0; cx <= x1; cx++) {
        const { x, y, h, radius } = paintedWoodsRoot(cx, cy, seed, spacing);
        if (x < minX || y < minY || x >= minX + side || y >= minY + side) continue;
        const place = occupationAt(occupation, x, y),
          cls = place.cls;
        // forestCrown's stand height: no tree above the treeline or outside the forest field, whatever the land use says.
        if (!onGrid(field, x, y) || gridByte(field, x, y, 1) <= 0) continue;
        const [standCover, needle] = this.environment(field, x, y);
        if (!paintedWoodsKeep(h, Math.max(standCover, smoothstep(-6, 16, place.woods) * 0.97), x, y, seed)) continue;
        // The shared root gate (paintStampAllowed, paintWoodsRooted): classes, the way width rule, exact ways and clearings,
        // dry defined ground, the beach and cliff draw.
        const ground = gate(inputs, PAINTED, x, y, radius, paintedWoodsRock(cx, cy, seed), place);
        if (ground === undefined) continue;
        this.paint(out, x, y, ground, radius, cls === 3 || cls === 6 ? 1 : cls === 10 ? 2 : 0, needle, paintedWoodsBrushHash(cx, cy, seed), (h >>> 21) & 3, byte(h, 24) * 2 * Math.PI, true);
      }
    }
  }

  private sheetTrees(inputs: TreeInputs, minX: number, minY: number, side: number, out: number[]): void {
    for (const tree of this.source.engravedTrees?.at(minX, minY, side) ?? []) if (inputs.water(tree.x, tree.y) < 0.05) this.sheetTree(inputs, tree, out);
  }

  /** The farmsteads' trees, with the orchard brush of the look (terrain3dTrees.ts stands the same ones in the physical looks). */
  private farms(inputs: TreeInputs, minX: number, minY: number, side: number, out: number[]): void {
    for (const { x, y, radius, tint, shape } of inputs.farms?.in(minX, minY, minX + side, minY + side) ?? []) {
      if (this.atlas === 'paper') {
        this.sheetTree(inputs, { x, y, r: radius, k: shape, orchard: true }, out);
        continue;
      }
      const ground = inputs.height(x, y);
      if (ground === undefined || !Number.isFinite(ground)) continue;
      this.paint(out, x, y, ground, radius, 3, 0, Math.floor(shape * 0xffffffff) >>> 0, Math.floor(tint * 4) & 3, tint * 2 * Math.PI);
    }
  }

  private sheetTree(inputs: TreeInputs, tree: SheetTree, out: number[]): void {
    const families = vegetationMarks(this.zone),
      z = inputs.height(tree.x, tree.y);
    if (z !== undefined && Number.isFinite(z)) {
      const family = VEGETATION_FAMILIES[families[tree.orchard ? 5 : 0]],
        leafless = VEGETATION_FAMILIES[families[2]],
        index = family.first + Math.floor(((tree.k * 11.7) % 1) * family.count),
        bare = leafless.first + Math.floor(((tree.k * 11.7) % 1) * leafless.count),
        draw = Math.floor(tree.k * 255);
      out.push(tree.x, tree.y, z, tree.r, (2 * tree.r) / PAPER_BRUSH_SPAN, index + 1, packTurn(bare, 0), tree.k * 2 * Math.PI, 1, 1, 1, packTree(0, true, draw, draw, draw % 3));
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
      out.push(tuft.x, tuft.y, ground, 0.3 * size, size, (GRASS.first + variant + 1) * ((tuft.k * 7.7) % 1 < 0.5 ? -1 : 1), packTurn(GRASS.first + variant, 0), -1 - tuft.k * 2 * Math.PI, 1, 1, 1, packTree(0, false, 0, Math.floor(tuft.k * 255), 0));
    }
  }

  /** The parchment's wood marks at true size (paperMarks.glsl paperMark at scale 1, paperMarkPaint's brush), so a mark of the
   * flat sheet stands as the same engraved tree. */
  private *marks(inputs: TreeInputs, minX: number, minY: number, side: number, out: number[]): Generator<void> {
    const rules = this.source.paper;
    if (!rules) return;
    const seed = this.source.seed >>> 0,
      salt = (seed ^ (PAPER_MARKS.members.salt.value as number)) >>> 0,
      // paperMarks.glsl uPaperBrushFamily: the zone's family of each mark kind (vegetationMix.ts vegetationMarks).
      slots = vegetationMarks(rules.zone),
      x0 = Math.floor(minX / PAPER_SPACING),
      x1 = Math.ceil((minX + side) / PAPER_SPACING),
      y0 = Math.floor(minY / PAPER_SPACING),
      y1 = Math.ceil((minY + side) / PAPER_SPACING);
    for (let cy = y0; cy < y1; cy++) {
      if (cy > y0 && (cy - y0) % ROW_BAND === 0) yield;
      for (let cx = x0; cx < x1; cx++) {
        if (rules.scalloped) {
          const mark = engravedTree(inputs, cx, cy, this.engravingSalt, rules);
          if (!mark || mark.x < minX || mark.y < minY || mark.x >= minX + side || mark.y >= minY + side) continue;
          const { x, y, ground, radius, needle, variant, jitter, tone } = mark,
            family = VEGETATION_FAMILIES[slots[needle ? 1 : 0]],
            brush = family.first + Math.floor(variant * family.count);
          // Scalloped crowns keep their ink in winter. Only snow changes with the season.
          out.push(x, y, ground, radius, (2 * radius) / PAPER_BRUSH_SPAN, brush + 1, packTurn(brush, 0), jitter, 1, 1, 1, packTree(0, false, 0, needle ? 128 + Math.round(0.65 * tone) : tone, 0));
          continue;
        }
        const placement = forestHash(cx, cy, 1201, salt),
          species = forestHash(cx, cy, 1202, salt);
        if (byte(species, 0) >= rules.density) continue;
        const x = (cx + 0.15 + 0.7 * byte(placement, 0)) * PAPER_SPACING,
          y = (cy + 0.15 + 0.7 * byte(placement, 8)) * PAPER_SPACING;
        if (x < minX || y < minY || x >= minX + side || y >= minY + side) continue;
        const size = byte(placement, 16),
          radius = size < 0.22 ? 3.2 + 2.4 * (size / 0.22) : 5.6 + 2.2 * ((size - 0.22) / 0.78),
          o = occupationAt(inputs.occupation, x, y);
        if (o.woods <= 0) continue;
        const overhang = bankOverhang(inputs.occupation, o, x, y);
        if (o.woods < markRootDepth(o, radius, overhang)) continue;
        const [glade, threshold] = paperMosaic(x, y, seed);
        if (threshold >= mix(0.78, 0.95, overhang === undefined ? smoothstep(0, 24, o.woods) : 1)) continue;
        // The shared root gate (paperMark, paperMarkRooted): classes, the way width rule, exact ways and clearings, dry
        // defined ground and the cliff draw: no engraved tree on a rock face.
        const ground = gate(inputs, PAPER, x, y, radius, byte(forestHash(cx, cy, PAPER_ROCK_DRAW, salt), 0), o);
        if (ground === undefined) continue;
        const pick = byte(species, 24),
          needle = rules.conifer > 0 && byte(species, 8) < Math.min(Math.max(rules.conifer + 0.9 * glade, 0), 1),
          palm = !needle && pick < rules.palm,
          larch = needle && pick < rules.larch,
          deciduous = larch || (!needle && !palm),
          shrub = !needle && !palm && (o.cls === 6 || (size < 0.12 && o.woods < 18)),
          variant = byte(species, 16),
          // paperMarkPaint's brush of the mark's kind, and its leafless brush once it is bare (uPaperBrushFamily slot 2).
          family: VegetationFamily = slots[needle ? 1 : palm ? 3 : shrub ? 4 : (variant * 5.3) % 1 < 0.18 ? 5 : 0],
          brush = (f: VegetationFamily) => VEGETATION_FAMILIES[f].first + Math.floor(((variant * 7.13) % 1) * VEGETATION_FAMILIES[f].count),
          tone = forestHash(cx, cy, 1203, salt) & 255,
          hue = larch || pick < 0.34 ? 0 : pick < 0.68 ? 1 : 2;
        out.push(x, y, ground, radius, (2 * radius) / PAPER_BRUSH_SPAN, brush(family) + 1, packTurn(brush(slots[2]), ((variant * 3.71) % 1) * 2 * Math.PI), byte(placement, 8) * 2 * Math.PI, 1, 1, 1, packTree(0, deciduous, (placement >>> 24) & 255, tone, hue));
      }
    }
  }

  /** The town trees rooted in the block, with a garden brush for yards and courts and a woods brush for parks and squares. */
  private yards(inputs: TreeInputs, minX: number, minY: number, side: number, yards: TreeYards | undefined, out: number[]): void {
    if (!yards) return;
    for (const tree of yards.in(Math.floor(minX / side), Math.floor(minY / side))) {
      const ground = inputs.height(tree.x, tree.y);
      if (ground === undefined || !Number.isFinite(ground)) continue;
      if (this.atlas === 'inked') {
        const pick = inkedTownSpecimen(tree, this.source.biome, this.source.townValue ?? 1);
        out.push(tree.x, tree.y, ground, tree.r, tree.r / VEGETATION_BRUSH_SCALE, (pick.index + 1) * (pick.mirror ? -1 : 1), packTurn(pick.bare, pick.turn), (pick.draw / 256) * 2 * Math.PI, ...pick.tint, packTree(0, pick.sheds, pick.draw, 0, 0) | INKED_TOWN_TREE);
        continue;
      }
      const hash = forestHash(tree.seed | 0, 17, 0, 0x5eed) >>> 0;
      this.paint(out, tree.x, tree.y, ground, tree.r, tree.site === 'park' || tree.site === 'square' ? 0 : 3, 0, hash, (hash >>> 24) & 3, (((hash >>> 8) & 255) / 255) * 2 * Math.PI);
    }
  }

  /** The orchard trees of the block: the one orchard lattice (orchardRows.ts) of every parcel, with the orchard brushes the
   * ground lays (paintPick setting 3). The crown-free ground draws no orchard crowns, so without them the orchards were bare.
   * Only the parcels whose bounds reach the block are visited, in list order, and each walks only the lattice cells that can
   * root inside both its bounds and the block (orchardsReaching): the same trees in the same order, one parcel per step. */
  private *orchards(inputs: TreeInputs, minX: number, minY: number, side: number, out: number[]): Generator<void> {
    const occupation = inputs.occupation,
      detail = occupation?.detail;
    if (!detail?.orchards?.length) return;
    const seed = inputs.seed,
      tree = {} as OrchardTree,
      maxX = minX + side,
      maxY = minY + side;
    let visited = false;
    for (const { patch, x0, y0, x1, y1 } of orchardsReaching(detail.orchards, minX, minY, side)) {
      if (x1 < minX || y1 < minY || x0 >= maxX || y0 >= maxY) continue;
      if (visited) yield;
      visited = true;
      // A root passes only inside the block and the ring, hence inside its bounds (padded for the crossing test's rounding).
      // The lattice range of that smaller rectangle is a subset of the block's that still holds every such root (a root
      // sits within 0.26 cells of its cell centre, the range keeps half a cell or more on each side).
      const rx0 = Math.max(minX, x0 - 1),
        rx1 = Math.min(maxX, x1 + 1),
        ry0 = Math.max(minY, y0 - 1),
        ry1 = Math.min(maxY, y1 + 1);
      const [ca, sa] = patch.along,
        us = [rx0 * ca + ry0 * sa, rx1 * ca + ry0 * sa, rx0 * ca + ry1 * sa, rx1 * ca + ry1 * sa],
        vs = [-rx0 * sa + ry0 * ca, -rx1 * sa + ry0 * ca, -rx0 * sa + ry1 * ca, -rx1 * sa + ry1 * ca];
      const i0 = Math.floor(Math.min(...us) / ORCHARD_SPACING) - 1,
        i1 = Math.ceil(Math.max(...us) / ORCHARD_SPACING),
        j0 = Math.floor(Math.min(...vs) / ORCHARD_SPACING) - 1,
        j1 = Math.ceil(Math.max(...vs) / ORCHARD_SPACING);
      for (let j = j0; j <= j1; j++)
        for (let i = i0; i <= i1; i++) {
          const { x, y, h, h2 } = orchardTree(i, j, ca, sa, seed, tree);
          if (!orchardKeeps(patch.landClass, h)) continue;
          const radius = tree.radius * (ORCHARD_CLASS_TREES[patch.landClass ?? '']?.radius ?? 1);
          if (x < minX || y < minY || x >= maxX || y >= maxY || !pointInRing(patch.poly, x, y) || patch.holes?.some(hole => pointInRing(hole, x, y))) continue;
          const place = occupationAt(occupation, x, y);
          if (place.cls !== 4 || place.room <= 0 || !orchardRasterRooted(detail, x, y, ca, sa, radius) || !orchardFits(patch, x, y, radius)) continue;
          const ground = inputs.height(x, y);
          if (ground === undefined || !Number.isFinite(ground) || inputs.water(x, y) >= 0.05) continue;
          this.paint(out, x, y, ground, radius, 3, 0, h2, (h2 >>> 24) & 3, (((h2 >>> 8) & 255) / 255) * 2 * Math.PI);
        }
    }
  }
}

type Orchard = NonNullable<LandDetail['orchards']>[number];
interface OrchardBounds {
  patch: Orchard;
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}
/** Orchard parcels by tree block, built once per published orchard list (the 3D view's blocks used to scan every parcel of
 * the map and recompute its bounds). A parcel enters every block its bounds reach, padded by a metre so that rounding at a
 * block edge never leaves one out; the exact bounds test stays with the caller. Parcels with non-finite vertices are left
 * out, as the tree content key (treesContent.ts Geometry) leaves them out. */
const orchardIndexes = new WeakMap<readonly Orchard[], { all: OrchardBounds[]; blocks: Map<number, OrchardBounds[]> }>();
function orchardsReaching(patches: readonly Orchard[], minX: number, minY: number, side: number): readonly OrchardBounds[] {
  let index = orchardIndexes.get(patches);
  if (!index) {
    index = { all: [], blocks: new Map() };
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
      if (![x0, y0, x1, y1].every(Number.isFinite)) continue;
      const entry = { patch, x0, y0, x1, y1 };
      index.all.push(entry);
      for (let by = Math.floor((y0 - 1) / TREE_VOLUME_BLOCK); by <= Math.floor((y1 + 1) / TREE_VOLUME_BLOCK); by++)
        for (let bx = Math.floor((x0 - 1) / TREE_VOLUME_BLOCK); bx <= Math.floor((x1 + 1) / TREE_VOLUME_BLOCK); bx++) {
          const key = by * 65536 + bx,
            cell = index.blocks.get(key);
          if (cell) cell.push(entry);
          else index.blocks.set(key, [entry]);
        }
    }
    orchardIndexes.set(patches, index);
  }
  const bx = minX / TREE_VOLUME_BLOCK,
    by = minY / TREE_VOLUME_BLOCK;
  // Any other square (never asked by the tree layer) walks the whole list, still in order.
  if (side !== TREE_VOLUME_BLOCK || !Number.isInteger(bx) || !Number.isInteger(by)) return index.all;
  return index.blocks.get(by * 65536 + bx) ?? [];
}
