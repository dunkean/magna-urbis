import { isUnderdarkBiome } from '../gen/biomes';
import type { SvgBrushes } from './brushSvg';
import { brushTextureOn, isBrushKind } from './brushes';
import { bboxOf } from '../gen/geo/poly';
import { GridIndex } from '../gen/geo/spatial';
import { NATURAL_LAND_KINDS } from './countryside';
import { isKinded } from './townbridges';
import type { World, LandArea, LandKind, Farmstead, PolyH } from '../gen/types';
import { FARM_ENCLOSURES, FARM_PLATFORM_EARTH, farmEnclosureKind, farmRidges } from './farms';
import { fieldBoundaryStyle, fieldHedges, fieldHedgeStyle } from './hedges';
import { furrowDegrees, furrowStripe, holdingTone } from './furrows';
import type { Vec2 } from '../gen/core/geom';
import type { RenderColors } from './customColors';
import { type Palette, ruralInk } from './styles';
import { f1, pathD } from './util';
import { regionalBridgeSurface, regionalRoadSurface } from './roadSurfaces';
import { CANOPY_LEVELS, canopyRuns, lookRoadWidth, naturalMarks, roadFeather, regionalRank, roadCanopyOpacity, roadToneAt, type RoadStyle } from './roadStyle';
import { MAP_STROKES, svgMapStroke } from './strokes';
import { fungalBedLook, underdarkPatterns, underdarkMarkSvg } from './underdark';
import { canopyAreaMarks, canopySvg, type VegetationStyle } from './canopy';
import { insideArea } from './scene';
import { forestLandPaint, FOREST_EDGE_WIDTH, FOREST_EDGE_BLUR } from './landuseForestTone';
import { ruralDetailsSvg } from './ruralDetails';
import { ForestRoom, farmClearings, forestCorridors } from './forestRoom';
import { groundRoadLook } from './composition';
import { plantsOrchardTrees } from './style/landClasses';

/** Land-use tints multiply over the hillshaded terrain so relief stays readable under them (browsers; resvg falls back to plain alpha). Dark styles blend normally. */
const mul = (pal: Palette): string => (pal.landBlend === 'multiply' ? ' style="mix-blend-mode:multiply"' : '');

const ringsD = (a: LandArea): string => {
  let d = pathD(a.poly, true);
  if (a.holes) for (const h of a.holes) d += pathD(h, true);
  return d;
};

/** SVG <pattern> definitions for land-use textures. `s` scales symbols with map size. */
function patterns(world: Pick<World, 'options' | 'mapSize' | 'landuse'> & { seed?: string }, pal: Palette, s: number, scale: number): string {
  if (isUnderdarkBiome(world.options.biome)) return `<defs>${underdarkPatterns(pal, s)}</defs>`;
  const out: string[] = [];
  const pat = (id: string, w: number, h: number, body: string, extra = '') => out.push(`<pattern id="${id}" patternUnits="userSpaceOnUse" width="${f1(w)}" height="${f1(h)}"${extra}>${body}</pattern>`);

  // forest: canopy (blobs), drawn crowns with trunk and shadow arc, or sparse tiny trees
  {
    const W = 30 * s;
    const pts: [number, number, number][] = [
      [4, 5, 3.1],
      [13, 3, 2.7],
      [22, 6, 3.2],
      [8, 13, 3.3],
      [18, 14, 3],
      [27, 15, 2.6],
      [3, 22, 2.8],
      [12, 24, 3.2],
      [22, 23, 3.1],
      [29, 27, 2.5],
      [16, 29, 2.4],
    ];
    let b = '';
    if (pal.treeShape === 'crown') {
      for (const [x, y, r] of pts) {
        const X = x * s,
          Y = y * s,
          R = r * s * 0.95;
        b +=
          `<circle cx="${f1(X)}" cy="${f1(Y)}" r="${f1(R)}"/>` + `<path d="M${f1(X + R * 0.55)} ${f1(Y - R * 0.55)}A${f1(R * 0.78)} ${f1(R * 0.78)} 0 0 1 ${f1(X - R * 0.55)} ${f1(Y + R * 0.55)}" fill="none"/>` + `<path d="M${f1(X)} ${f1(Y + R)}V${f1(Y + R * 1.5)}" fill="none"/>`;
      }
    } else if (pal.treeShape === 'dot') {
      for (const [x, y, r] of pts) b += `<circle cx="${f1(x * s)}" cy="${f1(y * s)}" r="${f1(r * s * 0.5)}"/>`;
    } else for (const [x, y, r] of pts) b += `<circle cx="${f1(x * s)}" cy="${f1(y * s)}" r="${f1(r * s)}"/>`;
    pat('p-forest', W, W, `<g fill="${pal.treeFill}" stroke="${pal.treeInk}" stroke-width="${f1(0.55 * s)}" stroke-linecap="round">${b}</g>`);
  }
  // orchard: regular dot grid with a small stem mark
  {
    const W = 8 * s;
    const R = (pal.treeShape === 'dot' ? 1.5 : 2.3) * s;
    pat(
      'p-orchard',
      W,
      W,
      `<circle cx="${f1(W / 2)}" cy="${f1(W / 2)}" r="${f1(R)}" fill="${pal.treeFill}" stroke="${pal.orchardDot}" stroke-width="${f1(0.5 * s)}"/><circle cx="${f1(W / 2)}" cy="${f1(W / 2)}" r="${f1(0.45 * s)}" fill="${pal.orchardDot}"/>` +
        (pal.treeShape === 'crown' ? `<path d="M${f1(W / 2 + R * 0.5)} ${f1(W / 2 - R * 0.5)}A${f1(R * 0.75)} ${f1(R * 0.75)} 0 0 1 ${f1(W / 2 - R * 0.5)} ${f1(W / 2 + R * 0.5)}" fill="none" stroke="${pal.orchardDot}" stroke-width="${f1(0.4 * s)}"/>` : ''),
    );
  }
  // garden: tiny beds
  {
    const W = 8 * s;
    pat('p-garden', W, W, `<path d="M${f1(1 * s)} ${f1(2 * s)}H${f1(7 * s)}M${f1(1 * s)} ${f1(5 * s)}H${f1(7 * s)}" stroke="${pal.grass}" stroke-width="${f1(0.6 * s)}" fill="none" opacity="0.8"/>`);
  }
  // meadow: short grass ticks
  {
    const W = 17 * s,
      Hh = 13 * s;
    const tuft = (x: number, y: number) => `M${f1(x * s)} ${f1(y * s)}l${f1(-1.3 * s)} ${f1(-3 * s)}M${f1(x * s)} ${f1(y * s)}v${f1(-3.4 * s)}M${f1(x * s)} ${f1(y * s)}l${f1(1.3 * s)} ${f1(-3 * s)}`;
    pat('p-meadow', W, Hh, `<path d="${tuft(4, 6)}${tuft(12, 12)}" stroke="${pal.grass}" stroke-width="${f1(0.6 * s)}" fill="none" stroke-linecap="round"/>`);
  }
  // pasture: sparse tufts + dots
  {
    const W = 26 * s,
      Hh = 20 * s;
    pat(
      'p-pasture',
      W,
      Hh,
      `<path d="M${f1(5 * s)} ${f1(8 * s)}l${f1(-1.2 * s)} ${f1(-2.4 * s)}M${f1(5 * s)} ${f1(8 * s)}l${f1(1.2 * s)} ${f1(-2.4 * s)}M${f1(18 * s)} ${f1(17 * s)}l${f1(-1.2 * s)} ${f1(-2.4 * s)}M${f1(18 * s)} ${f1(17 * s)}l${f1(1.2 * s)} ${f1(-2.4 * s)}" stroke="${pal.grass}" stroke-width="${f1(0.55 * s)}" fill="none" stroke-linecap="round" opacity="0.85"/>` +
        `<circle cx="${f1(15 * s)}" cy="${f1(5 * s)}" r="${f1(0.55 * s)}" fill="${pal.grass}" opacity="0.7"/>`,
    );
  }
  // commons / rough grazing: dots and small scrub crosses
  {
    const W = 20 * s;
    pat(
      'p-commons',
      W,
      W,
      `<g fill="${pal.grass}" opacity="0.75"><circle cx="${f1(4 * s)}" cy="${f1(5 * s)}" r="${f1(0.7 * s)}"/><circle cx="${f1(13 * s)}" cy="${f1(9 * s)}" r="${f1(0.7 * s)}"/><circle cx="${f1(8 * s)}" cy="${f1(16 * s)}" r="${f1(0.7 * s)}"/></g>` +
        `<path d="M${f1(15 * s)} ${f1(17 * s)}l${f1(2 * s)} ${f1(-2 * s)}M${f1(15 * s)} ${f1(15 * s)}l${f1(2 * s)} ${f1(2 * s)}" stroke="${pal.grass}" stroke-width="${f1(0.5 * s)}" fill="none"/>`,
    );
  }
  // marsh: reed hatching
  {
    const W = 15 * s,
      Hh = 11 * s;
    pat(
      'p-marsh',
      W,
      Hh,
      `<path d="M${f1(1 * s)} ${f1(8 * s)}h${f1(5 * s)}M${f1(8 * s)} ${f1(9.5 * s)}h${f1(5 * s)}M${f1(4 * s)} ${f1(8 * s)}v${f1(-3.4 * s)}M${f1(3 * s)} ${f1(8 * s)}l${f1(-1 * s)} ${f1(-2.6 * s)}M${f1(5 * s)} ${f1(8 * s)}l${f1(1 * s)} ${f1(-2.6 * s)}M${f1(11 * s)} ${f1(9.5 * s)}v${f1(-3 * s)}" stroke="${pal.reed}" stroke-width="${f1(0.6 * s)}" fill="none" stroke-linecap="round"/>`,
    );
  }
  // furrows: one rotated pattern per strip angle
  const seen = new Set<number>();
  for (const a of world.landuse?.areas ?? []) {
    if (a.kind !== 'field' || a.stripAngle === undefined) continue;
    seen.add(furrowDegrees(a.stripAngle));
  }
  // The pattern's axes are the stripe's (rotate(deg)): along x, the lines at y = offset modulo the period.
  const { period: sp, offset } = furrowStripe(world.mapSize, 0, 0);
  const orchardAngles = new Set((world.landuse?.areas ?? []).filter(a => a.kind === 'orchard').map(a => furrowDegrees(a.stripAngle ?? 0)));
  for (const deg of orchardAngles) out.push(`<pattern id="p-orchard-${deg}" href="#p-orchard" xlink:href="#p-orchard" patternTransform="rotate(${deg})"/>`);
  for (const deg of seen) {
    pat(`p-fur-${deg}`, 40, sp, `<path d="M0 ${f1(offset)}H40" stroke="${pal.furrow}" ${svgMapStroke(MAP_STROKES.furrow, scale)} opacity="${pal.furrowAlpha}"/>`, ` patternTransform="rotate(${deg})"`);
  }
  return `<defs>${out.join('')}</defs>`;
}

export function landuseLayer(world: Pick<World, 'options' | 'mapSize' | 'landuse'> & { seed?: string }, pal: Palette, u: number, scale = 1600 / world.mapSize, brushes?: SvgBrushes, forestMask = '', vegetation?: VegetationStyle, clearings: PolyH[] = []): string {
  const lu = world.landuse;
  if (!lu) return '';
  const s = Math.max(1, u);
  const orchards = lu.areas.filter(a => a.kind === 'orchard');
  const orchardClip = orchards.length ? ' clip-path="url(#lu-forest-orchards)"' : '';
  let out = patterns(world, pal, s, scale);
  if (orchards.length) out += `<defs><clipPath id="lu-forest-orchards"><path clip-rule="evenodd" d="M0 0H${world.mapSize}V${world.mapSize}H0Z${orchards.map(ringsD).join('')}"/></clipPath></defs>`;
  const individualTrees = scale >= 0.7 && (vegetation === 'canopy' || !!brushes) && !isUnderdarkBiome(world.options.biome);
  const room = individualTrees ? new ForestRoom(forestCorridors(world as World), farmClearings(lu)) : undefined;
  const order: LandKind[] = ['meadow', 'marsh', 'pasture', 'commons', 'forest', 'garden', 'orchard', 'field'];
  out += `<g class="layer-landuse" stroke-linejoin="round">`;
  for (const kind of order) {
    const list = lu.areas.filter(a => a.kind === kind);
    if (!list.length) continue;
    out += `<g class="lu-${kind}"${kind === 'forest' ? forestMask + orchardClip : ''}>`;
    if (kind === 'field' && !isUnderdarkBiome(world.options.biome)) {
      out += `<g fill="${pal.land.field}" fill-opacity="${pal.landOpacity}" fill-rule="evenodd"${mul(pal)}>${list.map(a => `<path d="${ringsD(a)}"/>`).join('')}</g>`;
      // strips: each holder's strip has its own tone; one furrow-textured path per furlong (its own direction)
      const tone: string[] = ['', '', '', ''];
      let fi = 0;
      for (const a of list) {
        if (a.fieldLayout === 'parcel' && !a.strips?.length && a.stripAngle !== undefined) {
          const d = ringsD(a);
          tone[holdingTone(a.poly)] += d;
          out += `<path d="${d}" fill="url(#p-fur-${furrowDegrees(a.stripAngle)})" fill-rule="evenodd"/>`;
          continue;
        }
        if (!a.strips || a.stripAngle === undefined) continue;
        const deg = furrowDegrees(a.stripAngle);
        let all = '';
        a.strips.forEach((st, i) => {
          const d = pathD(st, true);
          all += d;
          tone[(i * 5 + fi * 3 + (i >> 2)) & 3] += d;
        });
        fi++;
        out += `<path d="${all}" fill="url(#p-fur-${deg})" stroke="${pal.furrow}" ${svgMapStroke(MAP_STROKES.strip, scale)} stroke-opacity="${Math.min(1, pal.furrowAlpha * 0.9)}"/>`;
      }
      const mk = [0.5, 0.75, 0.3, 0.9];
      tone.forEach((d, k) => {
        if (d) out += `<path d="${d}" fill="${k & 1 ? pal.stripB : pal.stripA}" fill-opacity="${Math.min(1, pal.stripAlpha[k & 1] * mk[k])}" fill-rule="evenodd"${mul(pal)}/>`;
      });
      // furlong edges: a faint line where the strips end (open fields carry no hedges)
      out += `<g fill="none" stroke="${pal.furrow}" ${svgMapStroke(MAP_STROKES.furlong, scale)} stroke-opacity="0.55" stroke-linejoin="round">${list
        .filter(a => a.fieldLayout === 'parcel' || !(a as Enc).enclosed)
        .map(a => `<path d="${ringsD(a)}"/>`)
        .join('')}</g>`;
    } else {
      out += coverAreasSvg(kind, list, pal, s, true, brushes, world.options.biome, individualTrees && (kind === 'forest' || kind === 'orchard'));
    }
    if (brushes && kind === 'field') out += `<path d="${list.map(ringsD).join('')}" fill="url(#${brushes.pattern('field')})" fill-rule="evenodd"/>`;
    out += '</g>';
  }
  out += fieldNetwork(world, pal, s, scale, brushes);
  if (individualTrees && scale >= 0.7)
    for (const kind of ['forest', 'orchard'] as const) {
      if (!pal.tex[kind]) continue;
      const marks = canopyAreaMarks(
        lu.areas.filter(a => a.kind === kind && (kind === 'forest' || plantsOrchardTrees(a))),
        kind,
        world.mapSize,
        world.seed ?? '',
      ).filter(m => kind !== 'forest' || (room!.keeps(m.x, m.y, (m.k * 37.17) % 1, (brushes ? 4.75 : 6.1) * m.r) && !orchards.some(a => insideArea(a, m.x, m.y)) && !clearings.some(p => insideArea({ kind, poly: p.outer, holes: p.holes }, m.x, m.y))));
      if (!marks.length) continue;
      const stamps = brushes ? marks.map(m => `<g opacity="${0.88 + 0.12 * m.k}">${brushes.tree(m.x, m.y, (kind === 'orchard' ? 3.5 : 4.75) * m.r, kind === 'orchard')}</g>`).join('') : canopySvg(marks, kind, world.seed ?? '', pal);
      out += `<g class="lu-${kind}-stamps"${kind === 'forest' ? orchardClip : ''}>${stamps}</g>`;
    }
  out += '</g>';
  return out;
}

/** Identical cover marks in the base landscape and in restored urban ground; pattern defs live in landuseLayer. */
function coverAreasSvg(kind: LandKind, list: LandArea[], pal: Palette, s: number, edges = true, brushes?: SvgBrushes, biome?: string, individualTrees = false): string {
  const d = list.map(ringsD).join('');
  const wood = kind === 'forest' ? forestLandPaint(pal) : undefined,
    alpha = wood?.alpha ?? pal.landOpacity,
    tone = wood?.color ?? pal.land[kind];
  let out = `<path d="${d}" fill="${tone}" fill-opacity="${alpha}" fill-rule="evenodd" stroke="${tone}" stroke-width="${f1(0.6 * s)}"${mul(pal)}/>`;
  if (!individualTrees) {
    if (brushes && isBrushKind(kind) && brushTextureOn(kind, pal, biome)) out += `<path d="${d}" fill="url(#${brushes.pattern(kind)})" fill-rule="evenodd"/>`;
    // A vineyard keeps the orchard's tone and hedge, not its trees (style/landClasses.ts plantsOrchardTrees).
    else if (pal.tex[kind])
      out +=
        kind === 'orchard'
          ? list
              .filter(plantsOrchardTrees)
              .map(a => `<path d="${ringsD(a)}" fill="url(#p-orchard-${furrowDegrees(a.stripAngle ?? 0)})" fill-rule="evenodd"/>`)
              .join('')
          : `<path d="${d}" fill="url(#p-${kind})" fill-rule="evenodd"/>`;
  }
  if (kind === 'orchard' || kind === 'garden') out += `<path d="${d}" fill="none" stroke="${pal.hedge}" stroke-width="${f1(0.8 * s)}" stroke-opacity="0.7"/>`;
  return kind === 'forest' && !isUnderdarkBiome(biome) ? featherForestSvg(list, out) : out;
}

/** Match the canvas's inward wash and sparse crowns, keeping the exact cover. */
function featherForestSvg(list: LandArea[], body: string): string {
  const d = list.map(ringsD).join('');
  let hash = 2166136261;
  for (let i = 0; i < d.length; i++) hash = Math.imul(hash ^ d.charCodeAt(i), 16777619);
  const id = `forest-edge-${hash >>> 0}`;
  const boxes = list.map(a => bboxOf(a.poly)),
    margin = FOREST_EDGE_WIDTH * 2;
  const x = Math.min(...boxes.map(b => b.x0)) - margin,
    y = Math.min(...boxes.map(b => b.y0)) - margin;
  const width = Math.max(...boxes.map(b => b.x1)) + margin - x,
    height = Math.max(...boxes.map(b => b.y1)) + margin - y;
  return `<defs><filter id="${id}-blur" x="-100%" y="-100%" width="300%" height="300%"><feGaussianBlur stdDeviation="${FOREST_EDGE_BLUR}"/></filter><mask id="${id}" maskUnits="userSpaceOnUse" x="${x}" y="${y}" width="${width}" height="${height}"><path d="${d}" fill="white" fill-rule="evenodd"/><path d="${d}" fill="none" stroke="black" stroke-opacity=".94" stroke-width="${FOREST_EDGE_WIDTH}" stroke-linejoin="round" filter="url(#${id}-blur)"/></mask></defs><g mask="url(#${id})">${body}</g>`;
}

/** Replays actual natural areas under a caller's occupation clip; it never invents forest or draws agriculture. */
export function naturalLanduseLayer(world: World, pal: Palette, u: number, ground?: PolyH[], cover: LandArea[] = [], brushes?: SvgBrushes, forestMask = ''): string {
  const s = Math.max(1, u);
  // A region has thousands of woods and of town grounds: each wood only meets the grounds near it.
  const near = ground && new GridIndex<ReturnType<typeof bboxOf>>(512);
  for (const p of ground ?? []) {
    const b = bboxOf(p.outer);
    near!.insertBox(b.x0, b.y0, b.x1, b.y1, b);
  }
  const relevant = (a: LandArea): boolean => {
    if (!near) return true;
    const b = bboxOf(a.poly);
    return near.query(b.x0 - s, b.y0 - s, b.x1 + s, b.y1 + s).some(g => b.x0 <= g.x1 + s && b.x1 >= g.x0 - s && b.y0 <= g.y1 + s && b.y1 >= g.y0 - s);
  };
  let out = '<g class="u-natural-cover" stroke-linejoin="round">';
  for (const kind of NATURAL_LAND_KINDS) {
    const areas = (world.landuse?.areas ?? []).filter(a => a.kind === kind && relevant(a));
    if (areas.length) out += `<g class="lu-${kind}"${kind === 'forest' ? forestMask : ''}>${coverAreasSvg(kind, areas, pal, s, true, brushes, world.options.biome)}</g>`;
    const added = cover.filter(a => a.kind === kind && relevant(a));
    if (added.length) out += `<g class="u-cover-${kind}"${kind === 'forest' ? forestMask : ''}>${coverAreasSvg(kind, added, pal, s, false, brushes, world.options.biome)}</g>`;
  }
  return out + '</g>';
}

type Enc = LandArea & { enclosed?: boolean };
type Net = { ways?: Vec2[][]; headlands?: Vec2[][] };

/** Field ways (cart tracks), narrow headlands and the hedgerows of the closes, with an occasional tree. */
function fieldNetwork(world: Pick<World, 'landuse'>, pal: Palette, s: number, scale: number, brushes?: SvgBrushes): string {
  const lu = world.landuse as (World['landuse'] & Net) | undefined;
  if (!lu) return '';
  let out = '';
  const ways = lu.ways ?? [];
  if (ways.length) {
    const d = ways.map(w => pathD(w, false)).join('');
    // subtle earth-toned hairlines, never paper-white bands across the fields
    out += `<g class="lu-ways" fill="none" stroke-linecap="butt" stroke-linejoin="round"><path d="${d}" stroke="${ruralInk(pal)}" stroke-width="${f1(Math.max(1.4, 0.55 * s))}" stroke-opacity="${pal.rural.way}"/></g>`;
  }
  const hl = lu.headlands ?? [];
  if (hl.length) {
    const d = hl.map(w => pathD(w, false)).join('');
    out += `<g class="lu-headlands" fill="none"><path d="${d}" stroke="${pal.furrow}" ${svgMapStroke(MAP_STROKES.headland, scale)} stroke-opacity="${pal.rural.headland}"/></g>`;
  }
  if (pal.hedgeOn) {
    const hedges = fieldHedges(lu.areas, s),
      style = fieldHedgeStyle(pal, s);
    const d = hedges.lines.map(line => pathD(line, false)).join('');
    const trees = hedges.trees.map(({ center: p, radius }) => (brushes ? brushes.tree(p.x, p.y, radius) : `<circle cx="${f1(p.x)}" cy="${f1(p.y)}" r="${f1(radius)}"/>`)).join('');
    for (const [lines, material] of [
      [hedges.walls, 'wall'],
      [hedges.fences, 'fence'],
    ] as const) {
      if (!lines.length) continue;
      const k = fieldBoundaryStyle(pal, s, material);
      out += `<path class="lu-${material}s" d="${lines.map(line => pathD(line, false)).join('')}" fill="none" stroke="${k.color}" stroke-width="${f1(k.width)}" stroke-opacity="${k.alpha}"/>`;
    }
    out +=
      `<g class="lu-hedges"><path d="${d}" fill="none" stroke="${style.color}" stroke-width="${f1(style.width)}" stroke-opacity="${style.alpha}" stroke-linecap="round"/>` +
      `<g fill="${pal.treeFill}" fill-opacity="0.75" stroke="${pal.treeInk}" stroke-width="${f1(0.3 * s)}" stroke-opacity="0.5">${trees}</g></g>`;
  }
  return out;
}

/** One farmstead at true size: lot pieces (garden, orchard, paddock, pond), hedged lot, yard, walls, trees, buildings with ridges. */
function farmSvg(f: Farmstead, pal: Palette, brushes?: SvgBrushes, fungal = f.cultivation === 'fungal'): string {
  const plots = (k: string) =>
    (f.plots ?? [])
      .filter(p => p.kind === k)
      .map(p => pathD(p.poly, true))
      .join('');
  const fill = (k: string, c: string, extra = '') => {
    const d = plots(k);
    return d ? `<path d="${d}" fill="${c}"${extra}/>` : '';
  };
  let o = `<g class="farm" data-type="${f.type ?? ''}" data-size="${f.size ?? ''}">`;
  // A fungal bed (render/underdark.ts fungalBedLook): dark compost ringed by a light farm ink, its caps from p-fungal-farm.
  const bed = fungal ? fungalBedLook(pal) : undefined;
  o += (bed ? fill('garden', bed.bed, bed.edge ? ` stroke="${bed.edge}" stroke-width="0.3" stroke-opacity="0.45"` : '') : fill('garden', pal.land.garden, ` stroke="${pal.hedge}" stroke-width="0.4"`)) + fill('orchard', pal.land.orchard) + fill('paddock', pal.land.pasture);
  if (brushes) o += (fungal ? '' : fill('garden', `url(#${brushes.pattern('garden')})`)) + fill('orchard', `url(#${brushes.pattern('orchard')})`);
  if (fungal) o += fill('garden', 'url(#p-fungal-farm)');
  o += fill('platform', FARM_PLATFORM_EARTH, ` fill-opacity="0.48" stroke="${pal.farmInk}" stroke-width="0.5" stroke-opacity="0.7" stroke-dasharray="3 2"`);
  o += `<path d="${pathD(f.yard, true)}" fill="${pal.farmYard}" fill-opacity="0.9"/>`;
  o += fill('pen', pal.farmYard, ` stroke="${pal.farmInk}" stroke-width="0.3"`) + fill('threshing-floor', pal.farmYard, ` stroke="${pal.farmInk}" stroke-width="0.4"`);
  o += fill('pond', pal.water.stops[0][1], ` stroke="${pal.waterEdge}" stroke-width="0.5"`);
  const kind = farmEnclosureKind(f);
  if (kind !== 'none' && f.walls?.length) {
    const look = FARM_ENCLOSURES[kind];
    o += `<path d="${f.walls.map(w => pathD(w, false)).join('')}" fill="none" stroke="${kind === 'wall' ? pal.farmInk : look.color}" stroke-width="${look.width}" stroke-opacity="${look.alpha}" stroke-linecap="butt"/>`;
  }
  if (f.trees?.length) o += `<g fill="${pal.treeFill}" stroke="${pal.treeInk}" stroke-width="0.3">${f.trees.map(t => (brushes ? brushes.tree(t.x, t.y, 2.2, true) : `<circle cx="${f1(t.x)}" cy="${f1(t.y)}" r="2.2"/>`)).join('')}</g>`;
  o += `<g fill="${pal.farmRoof}" stroke="${pal.farmInk}" stroke-width="0.5">${f.buildings.map(b => `<path d="${pathD(b, true)}"/>`).join('')}</g>`;
  const rg = farmRidges(f);
  if (rg.length) o += `<path d="${rg.map(r => pathD(r, false)).join('')}" fill="none" stroke="${pal.farmInk}" stroke-width="0.35" stroke-opacity="0.8"/>`;
  return o + '</g>';
}

function bridgeShape(a: Vec2, b: Vec2, w: number, pad: number): { deck: string; rails: string; ends: string } {
  const dx = b.x - a.x,
    dy = b.y - a.y,
    l = Math.hypot(dx, dy) || 1;
  const tx = dx / l,
    ty = dy / l,
    nx = -ty,
    ny = tx;
  const h = w / 2;
  const a2 = { x: a.x - tx * pad, y: a.y - ty * pad },
    b2 = { x: b.x + tx * pad, y: b.y + ty * pad };
  const P = (p: Vec2, s: number): Vec2 => ({ x: p.x + nx * h * s, y: p.y + ny * h * s });
  const deck = pathD([P(a2, 1), P(b2, 1), P(b2, -1), P(a2, -1)], true);
  const rails = pathD([P(a2, 1), P(b2, 1)], false) + pathD([P(a2, -1), P(b2, -1)], false);
  const e = 0.9;
  const ends = pathD([P(a2, e + 0.25), P(a2, -e - 0.25)], false) + pathD([P(b2, e + 0.25), P(b2, -e - 0.25)], false);
  return { deck, rails, ends };
}

export function roadsLayer(world: World, pal: Palette, u: number, brushes?: SvgBrushes, layers = { roads: true, city: true }, roadLook?: import('./composition').RoadLook, colors?: RenderColors, roadEmphasis = 1, roadNight = false): string {
  const roads = world.roads ?? [];
  if ((!layers.roads || !roads.length) && (!layers.city || !world.landuse?.farmsteads.length)) return '';
  const s = Math.max(1, u * 0.85);
  const kinds: ('track' | 'minor' | 'major')[] = ['track', 'minor', 'major'];
  const by = (k: string) =>
    roads
      .filter(r => r.kind === k)
      .map(r => pathD(r.path, false))
      .join('');
  let out = '<g class="layer-roads" fill="none" stroke-linecap="round" stroke-linejoin="round">';
  // farm drives + farmsteads first (below roads)
  const farms = world.landuse?.farmsteads ?? [];
  if ((layers.city || layers.roads) && farms.length) {
    if (isUnderdarkBiome(world.options.biome) || farms.some(f => f.cultivation === 'fungal')) out += `<defs><pattern id="p-fungal-farm" patternUnits="userSpaceOnUse" width="8" height="8">${underdarkMarkSvg('garden', 4, 4, 3.4, pal)}</pattern></defs>`;
    out += `<g class="farmsteads">`;
    for (const f of farms) {
      const dl = f.drive.length > 1 ? Math.hypot(f.drive[f.drive.length - 1].x - f.drive[0].x, f.drive[f.drive.length - 1].y - f.drive[0].y) : 0;
      if (layers.roads && dl > 0.5) out += `<path d="${pathD(f.drive, false)}" stroke="${pal.trackFill}" stroke-width="${f1(Math.min(2 * s, 3.2))}" stroke-opacity="0.7" stroke-linecap="butt"/>`;
      if (!layers.city) continue;
      if (!f.lot) {
        out += `<path d="${pathD(f.yard, true)}" fill="${pal.farmYard}" fill-opacity="0.9" stroke="${pal.farmInk}" stroke-width="${f1(0.5 * s)}"/>`;
        out += `<g fill="${pal.farmRoof}" stroke="${pal.farmInk}" stroke-width="${f1(0.7 * s)}">${f.buildings.map(b => `<path d="${pathD(b, true)}"/>`).join('')}</g>`;
        continue;
      }
      out += farmSvg(f, pal, brushes, f.cultivation === 'fungal' || isUnderdarkBiome(world.options.biome));
    }
    out += '</g>';
  }
  if (world.landuse) out += ruralDetailsSvg(world.landuse, pal);
  for (const k of layers.roads ? kinds : []) {
    const d = by(k);
    if (!d) continue;
    // hierarchy: cased major roads, thinner minor roads, tracks as thin earth lines
    if (groundRoadLook(roadLook)) {
      // Same marks as the canvas painter, flat: SVG has no ground texture, so each road takes the tone of its midpoint.
      const style: RoadStyle = { look: roadLook === 'rendered' ? 'rendered' : 'natural', emphasis: roadEmphasis, night: roadNight, colors };
      for (const road of roads.filter(r => r.kind === k)) {
        const rank = k === 'track' && road.width < 2 ? 'path' : regionalRank(k),
          width = lookRoadWidth(style.look, rank, road.width, 1 / u);
        for (const run of canopyRuns(road.path)) {
          const canopy = run.level / (CANOPY_LEVELS - 1),
            mid = run.pts[run.pts.length >> 1],
            marks = naturalMarks(rank, width, 1 / u, style),
            d = pathD(run.pts, false);
          if (marks.shadow) out += `<path d="${d}" stroke="${marks.shadow.color}" stroke-opacity="${(marks.shadow.alpha * (1 - canopy)).toFixed(2)}" stroke-width="${f1(width + marks.shadow.extra)}"/>`;
          const bed = roadToneAt(mid.x, mid.y, rank, style),
            alpha = marks.bed.alpha * roadCanopyOpacity(rank, canopy);
          const feather = style.look === 'rendered' ? roadFeather(rank, width, 1 / u) : 0;
          if (feather) out += `<path d="${d}" stroke="${bed}" stroke-opacity="${(alpha * 0.35).toFixed(2)}" stroke-width="${f1(width + feather)}" stroke-linecap="butt"/>`;
          out += `<path d="${d}" stroke="${bed}" stroke-opacity="${alpha.toFixed(2)}" stroke-width="${f1(width - 2 * feather)}" stroke-linecap="butt"/>`;
        }
      }
    } else if (k === 'track') {
      for (const road of roads.filter(r => r.kind === k))
        for (const run of canopyRuns(road.path))
          out += `<path d="${pathD(run.pts, false)}" stroke="${ruralInk(pal)}" stroke-width="${f1(Math.max(1.6, 0.6 * s))}" stroke-linecap="butt" stroke-opacity="${(pal.rural.track * roadCanopyOpacity('track', run.level / (CANOPY_LEVELS - 1))).toFixed(2)}"/>`;
    } else {
      const road = regionalRoadSurface(k, 1 / u);
      out += `<path d="${d}" stroke="${pal.roadEdge}" stroke-width="${f1(road.casing)}"/>`;
      out += `<path d="${d}" stroke="${pal.roadFill}" stroke-width="${f1(road.fill)}"/>`;
    }
  }
  // bridges
  const br = world.bridges ?? [];
  if (layers.roads && br.length) {
    out += '<g class="layer-bridges">';
    for (const b of br) {
      // (small town bridges, footbridges, arches and fords, are drawn at true size over the street space: urban.ts)
      if (isKinded(b)) continue;
      const bridge = regionalBridgeSurface(b.width, 1 / u);
      const sh = bridgeShape(b.a, b.b, bridge.deck, bridge.pad);
      out +=
        `<path d="${sh.deck}" fill="${pal.bridgeDeck}" stroke="none"/>` +
        `<path d="${sh.rails}" stroke="${pal.bridgeInk}" stroke-width="${f1(bridge.rail)}" stroke-linecap="butt"/>` +
        `<path d="${sh.ends}" stroke="${pal.bridgeInk}" stroke-width="${f1(Math.max(1.4, u))}" stroke-linecap="butt"/>`;
    }
    out += '</g>';
  }
  out += '</g>';
  return out;
}

/** Placeholder for the town: reserve outline and center marker (M3 replaces this with the town). */
export function siteLayer(world: World, pal: Palette, u: number, debug: boolean, labels = true): string {
  const site = world.site;
  if (!site) return '';
  const c = site.center;
  let out = `<g class="layer-site" fill="none">`;
  for (const p of world.landuse?.reserve ?? []) out += `<path d="${pathD(p, true)}" stroke="${pal.ink}" stroke-width="${f1(1.5 * u)}" opacity="0.7"/>`;
  if (!labels) return out + '</g>';
  out += `<circle cx="${f1(c.x)}" cy="${f1(c.y)}" r="${f1(9 * u)}" fill="none" stroke="${pal.ink}" stroke-width="${f1(1.6 * u)}"/>`;
  out += `<circle cx="${f1(c.x)}" cy="${f1(c.y)}" r="${f1(3.4 * u)}" fill="${pal.ink}"/>`;
  if (debug) {
    const mk = (p: Vec2 | undefined, label: string) => {
      if (!p) return '';
      return `<circle cx="${f1(p.x)}" cy="${f1(p.y)}" r="${f1(6 * u)}" stroke="${pal.marker}" stroke-width="${f1(1.6 * u)}"/><text x="${f1(p.x + 8 * u)}" y="${f1(p.y)}" font-size="${f1(11 * u)}" fill="${pal.marker}" stroke="none" font-family="sans-serif">${label}</text>`;
    };
    out += mk(site.crossing, 'crossing') + mk(site.harbor, 'harbor') + mk(site.citadelSpot, 'citadel');
  }
  out += '</g>';
  return out;
}
