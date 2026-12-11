/**
 * Land use as areas (drawVector, in this order): the contour lines under the tints, the land-use tints multiplied
 * over the hillshade (forest washes and their clips, brush fills, orchard and garden
 * hedges; the field class hands over to fields.ts), and the mask that keeps the tints off the water on a transparent
 * sheet. The tint painters (landPainters: fillLand, multiply, brush fills and trees) are part of the frame because
 * the farmsteads, the field network and the urban natural ground use them too.
 * Reads: world, scene, palette, the path cache, patterns, the forest washes, activeLight, terrainImg.
 */
import { mapDrawing } from '../style';
import { RecordingContext, setMapInk, type MapInk } from '../gpu/recorder';
import { brushTextureOn, type BrushKind } from '../brushes';
import { isUnderdarkBiome } from '../../gen/biomes';
import { forestLandPaint, getLanduseForestTone } from '../landuseForestTone';
import { CANVAS_MAP_STROKES as MAP_STROKES, mapStrokeWidth } from '../strokes';
import { literalPalette } from './bandRecording';
import { LAND_ORDER, type PolyLayer } from '../scene';
import type { LandKind } from '../../gen/types';
import type { Palette } from '../styles';
import type { CartographyContext } from './context';
import type { FrameBase, LandPainters, VectorFrame } from './frame';
import { forestClip, forestWash } from './forest';
import { paintFieldTexture } from './fields';
import { LAND_CLASSES, LAND_CLASS_HATCH_STEP, LAND_CLASS_LOOKS, landClassHatchName, landClassParent, type LandClass } from '../style/landClasses';

export function paintContours(c: CartographyContext, f: VectorFrame): void {
  const { pal, linesOf } = c;
  const { sc, strokeLines } = f;
  if (c.world.options.contours) {
    for (const l of linesOf(x => x.role === 'contour')) {
      const idx = l.kind === 'index';
      strokeLines([l], pal.contour, () => mapStrokeWidth(idx ? MAP_STROKES.contourIndex : MAP_STROKES.contour, sc, idx ? pal.contourIndexW / 1.6 : (pal.contourThinW ?? 1)), idx ? pal.contourOpacity : pal.contourOpacity * 0.7);
    }
  }
}

export function* paintLandUseSteps(c: CartographyContext, f: VectorFrame, ink = c.ink): Generator<void> {
  const { pal, brushes, polyL, timedRec } = c;
  const { ctx, sc, lod, rect, lw, strokePolys, brushFill, luOn, fillLandSteps, flushWashes, multiply } = f;
  const flat = mapDrawing(pal).flatLanduse;
  for (const kind of LAND_ORDER) {
    if (!luOn) break;
    // The open classes come first in LAND_ORDER: their shared fringe lands before the woods and the cultivated land.
    if (!OPEN_LAND.has(kind)) flushWashes();
    if (!c.activeLight && c.deps.fullLanduse && !c.deps.fullLanduse(kind)) continue;
    const name = 'lu-' + kind;
    if (!polyL(name)) continue;
    // The ground paints the woods (render/treeSymbols.ts).
    if (kind === 'forest' && c.deps.groundTrees?.()) continue;
    if (flat) {
      // The class polygons already describe the land cover for a plain sheet.
      yield* fillLandSteps(name, kind, ink);
      yield* paintLandClassSteps(c, f, kind, ink);
      continue;
    }
    if (kind === 'forest' && !c.activeLight) {
      ctx.save();
      const clip = timedRec('forestClip', () => forestClip(c, rect));
      if (clip) ctx.clip(clip, 'nonzero');
    }
    multiply(true);
    yield* fillLandSteps(name, kind, ink);
    if (kind === 'field' && mapDrawing(pal).engravedVegetation) tintFields(c, f, polyL(name)!, ink);
    multiply(false);
    if (kind === 'field') paintFieldTexture(c, f, kind, ink);
    if (!c.activeLight && brushes && lod.textures && (kind === 'field' || (kind === 'garden' && brushTextureOn(kind, pal, c.world.options.biome)))) brushFill(name, kind, sc);
    if ((kind === 'orchard' || kind === 'garden') && lod.strips) strokePolys(name, ink('hedge'), lw(0.8, 0.8), 0.7);
    if (kind === 'forest' && !c.activeLight) ctx.restore();
    yield* paintLandClassSteps(c, f, kind, ink);
    yield;
  }
  flushWashes();
}

const CLASSES_OF = new Map<LandKind, LandClass[]>(LAND_ORDER.map(kind => [kind, LAND_CLASSES.filter(id => landClassParent(id) === kind)]));
/** The refined classes of a parent (scene.ts lc-<class> layers): the style's own look (tint, hatch, outline) for the classes
 * its palette lists, the parent's look for the others (style/landClasses.ts). */
function* paintLandClassSteps(c: CartographyContext, f: VectorFrame, kind: LandKind, ink = c.ink): Generator<void> {
  const { pal, polyL } = c;
  const { ctx, sc, lod, lw, polyPaths, fillPolys, strokePolys, fillLandSteps, multiply } = f;
  const style = pal.landClasses,
    flat = mapDrawing(pal).flatLanduse;
  for (const id of CLASSES_OF.get(kind) ?? []) {
    const name = 'lc-' + id;
    if (!polyL(name)) continue;
    if (!flat) multiply(true);
    if (!style.classes.includes(id)) {
      yield* fillLandSteps(name, kind, ink);
      multiply(false);
      continue;
    }
    fillPolys(name, ink(`lc-${id}`), pal.landOpacity);
    multiply(false);
    const look = LAND_CLASS_LOOKS[id],
      hatch = look.hatch;
    const seen = hatch ? Math.min(1, (hatch.spacing * sc - 2) / 2) : 0;
    if (hatch && style.hatch && seen > 0 && lod.strips && !c.activeLight && ctx instanceof RecordingContext) {
      setMapInk(ctx, 'fillStyle', ink(hatch.ink));
      ctx.globalAlpha = hatch.alpha * seen;
      const width = Math.max(hatch.width * hatch.spacing, 0.6 / sc);
      for (let degrees = 0; degrees < 180; degrees += LAND_CLASS_HATCH_STEP) {
        const layer = polyL(landClassHatchName(id, degrees));
        if (!layer) continue;
        const theta = ((degrees + (hatch.across ? 90 : 0)) * Math.PI) / 180;
        for (const turn of hatch.cross ? [0, Math.PI / 2] : [0]) {
          const stripe = { nx: -Math.sin(theta + turn), ny: Math.cos(theta + turn), period: hatch.spacing, offset: 0, width };
          for (const path of polyPaths(layer)) ctx.fillStripes(path, stripe, 'evenodd');
        }
      }
      ctx.globalAlpha = 1;
    }
    if ((look.fence || style.outline) && lod.strips) strokePolys(name, ink('hedge'), lw(0.8, 0.8), 0.75);
    yield;
  }
}
const OPEN_LAND = new Set<LandKind>(['meadow', 'marsh', 'pasture', 'commons']);

/** Parchment fields: a hand-tinted map washes each field a little apart, greener, deeper or paler (fb5 P1). A field keeps one
 * of these washes over the class tint, picked by a hash of its first vertex so it holds across frames and rebuilds; a
 * quarter keep the plain tint. Seasonal palettes tint them all alike. */
const FIELD_TINTS: readonly [kind: keyof Palette['land'], alpha: number][] = [
  ['meadow', 0.32],
  ['field', 0.5],
  ['pasture', 0.36],
];
const fieldTints = new WeakMap<PolyLayer, { polys: PolyLayer['polys']; keys: PolyLayer['tileKeys']; layers: PolyLayer[] }>();
function fieldTint(v: { x: number; y: number }): number {
  let h = Math.imul(Math.round(v.x * 4) ^ Math.imul(Math.round(v.y * 4), 0x27d4eb2d), 0x165667b1);
  h ^= h >>> 15;
  return (h >>> 0) % (FIELD_TINTS.length + 1);
}
/** One layer per wash with the same index, its other fields emptied (polyPath skips them). */
function fieldTintLayers(l: PolyLayer): PolyLayer[] {
  const held = fieldTints.get(l);
  if (held && held.polys === l.polys && held.keys === l.tileKeys && held.layers[0].polys.length === l.polys.length) return held.layers;
  const tint = l.polys.map(p => (p.length ? fieldTint(p[0]) : 0));
  const layers = FIELD_TINTS.map((_, t) => ({ ...l, name: `${l.name}-tint${t}`, polys: l.polys.map((p, i) => (tint[i] === t + 1 ? p : [])), holes: l.holes?.map((h, i) => (tint[i] === t + 1 ? h : undefined)) }));
  fieldTints.set(l, { polys: l.polys, keys: l.tileKeys, layers });
  return layers;
}
function tintFields(c: CartographyContext, f: VectorFrame, l: PolyLayer, ink: CartographyContext['ink']): void {
  const { ctx, polyPaths } = f;
  const layers = fieldTintLayers(l);
  for (let t = 0; t < layers.length; t++) {
    const [kind, alpha] = FIELD_TINTS[t];
    setMapInk(ctx, 'fillStyle', ink(kind));
    ctx.globalAlpha = c.pal.landOpacity * alpha;
    for (const path of polyPaths(layers[t])) ctx.fill(path, 'evenodd');
  }
  ctx.globalAlpha = 1;
}

export function paintLandMask(c: CartographyContext, f: VectorFrame): void {
  const { deps, S } = c;
  const { ctx, luOn } = f;
  // On a transparent sheet the backdrop's alpha is the land: the tints stay off the water below.
  // The land with the woods the ground paints (terrain() leaves them out: render/treeSymbols.ts punchWoods).
  const land = deps.land?.() ?? c.terrainImg;
  if (luOn && deps.transparentBackground && land) {
    ctx.globalCompositeOperation = 'destination-in';
    ctx.drawImage(land as CanvasImageSource, 0, 0, S, S);
    ctx.globalCompositeOperation = 'source-over';
  }
}

export function landPainters(c: CartographyContext, f: FrameBase): LandPainters {
  const { pal, deps, brushes, polyL, visibleClip } = c;
  const { ctx, rect, dpr, polyPaths, fillPolys } = f;
  const world = c.world;
  const brushFill = (name: string, kind: BrushKind, scale: number): void => {
    if (c.activeLight) return;
    const l = polyL(name);
    if (!l?.polys.length) return;
    const pattern = brushes?.pattern(ctx, kind, scale, dpr);
    if (!pattern) return;
    ctx.fillStyle = pattern;
    for (const p of polyPaths(l)) ctx.fill(p, 'evenodd');
  };
  const brushTrees = (name: string, orchard = false): void => {
    if (c.activeLight) return;
    const l = polyL(name);
    if (!l || !brushes) return;
    for (const i of l.index.query(rect)) {
      const p = l.polys[i];
      if (!p.length) continue;
      const x0 = Math.min(...p.map(v => v.x)),
        x1 = Math.max(...p.map(v => v.x));
      const y0 = Math.min(...p.map(v => v.y)),
        y1 = Math.max(...p.map(v => v.y));
      brushes.tree(ctx, (x0 + x1) / 2, (y0 + y1) / 2, Math.min(x1 - x0, y1 - y0) / 2, orchard);
    }
  };
  const luOn = deps.mask?.landuse !== undefined ? deps.mask.landuse !== false : world.options.landuse;
  const luAlpha = pal.landOpacity;
  // Forest class: tone chosen by the shared « forest land use » setting (landuseForestTone.ts).

  const flat = mapDrawing(pal).flatLanduse;
  const landAlpha = (kind: keyof Palette['land']): number => (kind === 'forest' ? forestLandPaint(literalPalette(pal)).alpha : luAlpha);
  const fillLandSteps = function* (name: string, kind: keyof Palette['land'], ink = c.ink): Generator<void> {
    const landFill = (kind: keyof Palette['land']) => ink(kind === 'forest' ? (getLanduseForestTone() === 'ground' ? 'groundForest' : 'markedForest') : kind);
    if (flat || c.activeLight) {
      fillPolys(name, landFill(kind), landAlpha(kind));
      if (flat) yield;
      return;
    }
    if (kind === 'forest' && !isUnderdarkBiome(world.options.biome)) {
      const wash = forestWash(c, name);
      if (wash) {
        const clip = visibleClip(polyL(name)!, rect);
        if (!clip) return;
        ctx.save();
        ctx.clip(clip, 'nonzero');
        yield;
        fillPolys(name, landFill(kind), landAlpha(kind) * 0.18);
        yield;
        const gains = [0.2, 0.24, 0.32, 0.46];
        for (let i = 0; i < wash.levels.length; i++) {
          ctx.globalAlpha = landAlpha(kind) * gains[i];
          setMapInk(ctx, 'fillStyle', landFill(kind));
          for (const path of polyPaths(wash.levels[i])) ctx.fill(path, 'evenodd');
          yield;
        }
        ctx.restore();
        ctx.globalAlpha = 1;
      }
    } else {
      fillPolys(name, landFill(kind), landAlpha(kind));
      yield;
      const engraved = mapDrawing(pal).engravedVegetation && (kind === 'meadow' || kind === 'pasture' || kind === 'marsh');
      const layer = polyL(name),
        wash = layer && (kind === 'commons' || engraved) && !isUnderdarkBiome(world.options.biome) ? forestWash(c, 'lu-forest') : undefined;
      if (wash) {
        const clip = visibleClip(layer!, rect);
        if (!clip) return;
        // Deferred: the open-land classes share one fringe, stamped once inside all their outlines (flushWashes).
        const stamped = !!mapDrawing(pal).engravedVegetation,
          key = `${ctx.globalCompositeOperation}|${stamped}`;
        const held = washes.find(w => w.ink === ink && w.key === key);
        if (held) held.clips.push(clip);
        else washes.push({ ink, key, composite: ctx.globalCompositeOperation, stamped, fringe: wash.fringe, clips: [clip] });
      }
    }
  };
  /** Washes waiting for the last open-land class: each offset stamp of the fringe was one full-map draw per class. */
  const washes: { ink: CartographyContext['ink']; key: string; composite: GlobalCompositeOperation; stamped: boolean; fringe: PolyLayer[]; clips: Path2D[] }[] = [];
  const flushWashes = (): void => {
    for (const { ink, composite, stamped, fringe, clips } of washes.splice(0)) {
      let clip = clips[0];
      if (clips.length > 1) {
        clip = new c.recordedP();
        for (const part of clips) clip.addPath(part);
      }
      ctx.save();
      ctx.globalCompositeOperation = composite;
      ctx.clip(clip, 'nonzero');
      setMapInk(ctx, 'fillStyle', ink(getLanduseForestTone() === 'ground' ? 'groundForest' : 'markedForest'));
      // Parchment: one narrow engraved rim instead of the stepped halo (the steps read as contour rings).
      if (!stamped)
        for (const level of fringe) {
          ctx.globalAlpha = landAlpha('forest') * 0.06;
          for (const path of polyPaths(level)) ctx.fill(path, 'evenodd');
        }
      else {
        // The 14 m band stamped at small offsets: a smooth gradient, dark on the shadow side (south-east), faintly lit north-west.
        const stamp = (dx: number, dy: number, color: MapInk, alpha: number, op: GlobalCompositeOperation): void => {
          ctx.save();
          ctx.globalCompositeOperation = op;
          ctx.translate(dx, dy);
          setMapInk(ctx, 'fillStyle', color);
          ctx.globalAlpha = alpha;
          for (const path of polyPaths(fringe[0])) ctx.fill(path, 'evenodd');
          ctx.restore();
        };
        if (fringe[0]) {
          for (let k = 1; k <= 3; k++) stamp(-3.5 * k, -4 * k, ink('paper'), 0.05, 'source-over');
          for (let k = 0; k <= 6; k++) stamp(1.8 * k, 2.1 * k, ink('treeInk'), 0.042, 'multiply');
        }
      }
      ctx.restore();
      ctx.globalAlpha = 1;
    }
  };
  const fillLand = (name: string, kind: keyof Palette['land']): void => {
    for (const _ of fillLandSteps(name, kind)) {
      /* Synchronous painter. */
    }
    flushWashes();
  };
  const multiply = (on: boolean): void => {
    ctx.globalCompositeOperation = on && pal.landBlend === 'multiply' ? 'multiply' : 'source-over';
  };
  return { brushFill, brushTrees, luOn, fillLand, fillLandSteps, flushWashes, multiply };
}
