import type { TextSettings } from './textLayer';
import { cavernDisplayWorld } from './cavernDisplay';
import { cavernPathD, cavernWallsSvg, cavernFungalRoomsSvg } from './caverns';
import { caveTunnelsSvg } from './caveTunnels';
import type { World, LandKind } from '../gen/types';
import { renderView } from '../gen/settlements/merge';
import { offsetRibbon } from '../gen/core/geom';
import { contourSet, ContourSet } from './contours';
import { MAP_STROKES, svgMapStroke } from './strokes';
import { countrysideFringe } from './countryside';
import { currentLandscapeGround } from '../gen/landuse/landscapeGround';
import { worldGroundAppearance } from '../gen/landuse/groundAppearance';
import { worldCampCover } from './campCover';
import { worldForestClearings } from './forestClearings';
import { orientPos } from '../gen/geo/poly';
import { Palette, MapStyle } from './styles';
import { biomePalette } from './biomes';
import { applyRenderColors, type RenderColors } from './customColors';
import { displayWorld } from './displayWorld';
import { planningWaterDistances, worldWaterPixels } from './terrainWater';
import { pngDataUrl, encodePng } from './raster';
import { f1, pathD, seaWithIslands } from './util';
import { landuseLayer, roadsLayer, siteLayer } from './landuse';
import { urbanLayer } from './urban';
import { labelsSvg } from './svgLabels';
import { cartoucheModel, legendModel, panelSvg, type SemanticLegendEntry } from './legend';
import { frameModel, panelMargin } from './frame';
import { waterLiningSvg } from './waterLining';
import { litSvg, shadowSvg, gridSvg, waterLinesSvg } from './extras';
import { FONT_STACKS } from './labelStyles';
import { svgBrushes } from './brushSvg';
import type { BrushSources } from './brushes';
import { supportsPaintedBiome } from './brushes';
import type { Measure } from './mapLabels';
import type { ExportLayers } from './exportLayers';
import type { VegetationStyle } from './canopy';
import { roadGroundTones, setRoadGround, type RoadGroundTones } from './roadStyle';
import { groundRoadLook } from './composition';
import { GROUND_STYLES } from './style';
import { contourBand } from './live/contourInk';
import { contourSteps } from '../gen/units';

export interface RenderOptions {
  text?: Readonly<TextSettings>;
  colors?: RenderColors;
  roadLook?: import('./composition').RoadLook;
  roadGround?: RoadGroundTones;
  roadEmphasis?: number;
  roadNight?: boolean;
  buildings?: boolean;
  /** Independent export layers; omitted flags stay visible. */
  layers?: Partial<ExportLayers>;
  /** Actual export width in pixels; sets decorative hairline weight. Defaults to the 1600 px design size, matching the default bounded hairline scale. */
  width?: number;
  /** Restrict the SVG viewport while keeping the map's coordinates and decoration. */
  viewport?: { viewBox: [number, number, number, number]; width: number; height: number };
  style?: MapStyle;
  contours?: boolean;
  raster?: boolean;
  groundImage?: { href: string; x: number; y: number; width: number; height: number };
  landuse?: boolean;
  debug?: boolean;
  /** Land-use kinds drawn (mask: the others belong to another layer, e.g. the ground material draws the forest). */
  landuseKinds?: (kind: LandKind) => boolean;
  /** Plain field boundaries for the topographic line preset. */
  fieldOutlines?: boolean;
  /** Name labels (default: world.options.labels !== false), legend (default: world.options.legend) and cartouche (default on). */
  labels?: boolean;
  legend?: boolean;
  cartouche?: boolean;
  /** Semantic land-use entries appended to the legend (same model as the live legend). */
  semanticLegend?: readonly SemanticLegendEntry[];
  /** Text width measurer for label placement (browser: canvas based; default: estimate). */
  measure?: Measure;
  /** Optional display-only raster stamps; omitted keeps classic output byte-for-byte. */
  brushes?: BrushSources;
  vegetation?: VegetationStyle;
}

function contourLayer(world: World, pal: Palette, u: number, scale: number): string {
  // A survey style keeps the steps the screen shows at this scale.
  const steps = GROUND_STYLES[pal.name]?.surveySteps,
    cs = contourSet(world, u, steps && contourSteps(steps, world.options.distanceUnit)[contourBand(scale)]);
  const dOf = (l: ContourSet['thin']): string => l.map(c => pathD(c.pts, c.closed)).join('');
  const thin = dOf(cs.thin),
    index = dOf(cs.index);
  return (
    `<g id="terrain-contour-ground" class="layer-contours" fill="none" stroke="${pal.contour}" stroke-linejoin="round" stroke-linecap="round">` +
    (thin ? `<path d="${thin}" ${svgMapStroke(MAP_STROKES.contour, scale)} opacity="${pal.contourOpacity * 0.7}"/>` : '') +
    (index ? `<path d="${index}" ${svgMapStroke(MAP_STROKES.contourIndex, scale, pal.contourIndexW / 1.6)} opacity="${pal.contourOpacity}"/>` : '') +
    '</g>'
  );
}

function decor(world: World, pal: Palette, u: number): string {
  const W = world.mapSize / u;
  return panelSvg({ w: W, h: W, prims: frameModel(W, W, pal, true) }, 0, 0, u, FONT_STACKS[pal.name] ?? pal.fontFamily, 'layer-decor');
}

export function renderSvgDocument(world0: World, opts: RenderOptions, defaultGround?: (world: World, palette: Palette) => NonNullable<RenderOptions['groundImage']>): string {
  if (groundRoadLook(opts.roadLook))
    setRoadGround(world0.landuse, world0.mapSize, opts.roadGround ?? roadGroundTones(false, applyRenderColors(biomePalette(opts.style ?? world0.options.style, world0.options.biome), opts.colors)), !!opts.roadNight, opts.roadLook === 'rendered' ? world0.terrain : undefined);
  if (opts.landuseKinds && world0.landuse) world0 = { ...world0, landuse: { ...world0.landuse, areas: world0.landuse.areas.filter(area => opts.landuseKinds!(area.kind)) } };
  world0 = cavernDisplayWorld(displayWorld(world0, undefined, opts.buildings));
  const world = renderView(world0);
  const style = opts.style ?? world.options.style;
  const pal = applyRenderColors(biomePalette(style, world.options.biome), opts.colors);
  const S = world.mapSize;
  const u = S / 1600;
  const width = opts.width !== undefined && Number.isFinite(opts.width) ? Math.max(1, opts.width) : 1600;
  const scale = width / S;
  const t = world.terrain;
  const layers = opts.layers ?? {};
  const raster = layers.terrain !== false && opts.raster !== false;
  const contours = layers.terrain !== false && (opts.contours ?? world.options.contours);
  const landuse = layers.landuse !== false && (opts.landuse ?? world.options.landuse);
  const painted = opts.brushes && supportsPaintedBiome(world.options.biome) ? svgBrushes(world, pal, opts.brushes) : undefined;
  const parts: string[] = [];
  const clearings = opts.debug ? [] : worldForestClearings(world0);
  const forestMask = clearings.length ? ' mask="url(#forest-clearance)"' : '';
  const seedAttribute = world.seed.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  const viewport = opts.viewport ?? { viewBox: [0, 0, S, S], width, height: width };
  parts.push(`<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" viewBox="${viewport.viewBox.join(' ')}" width="${viewport.width}" height="${viewport.height}" data-seed="${seedAttribute}" data-style="${style}">`);
  if (clearings.length)
    parts.push(
      `<defs><mask id="forest-clearance" maskUnits="userSpaceOnUse" x="0" y="0" width="${S}" height="${S}" style="mask-type:luminance"><rect width="${S}" height="${S}" fill="white"/>${clearings.map(p => `<path d="${pathD(orientPos(p.outer), true) + p.holes.map(h => pathD(orientPos(h).slice().reverse(), true)).join('')}" fill="black" fill-rule="nonzero"/>`).join('')}</mask></defs>`,
    );
  parts.push(`<defs><clipPath id="mapclip"><rect x="0" y="0" width="${S}" height="${S}"/></clipPath></defs>`);
  if (painted) parts.push(painted.defs);
  if (layers.background !== false) parts.push(`<rect x="0" y="0" width="${S}" height="${S}" fill="${pal.paper}"/>`);
  parts.push('<g clip-path="url(#mapclip)">');

  const image = raster ? (opts.groundImage ?? defaultGround?.(world, pal)) : undefined;
  if (image) {
    parts.push(`<g class="layer-terrain"><image id="terrain-ground" x="${image.x}" y="${image.y}" width="${image.width}" height="${image.height}" preserveAspectRatio="none" xlink:href="${image.href}"/></g>`);
  }
  if (t.caverns) parts.push(`<defs><clipPath id="cavern-floor"><path d="${cavernPathD(t.caverns.floor)}" clip-rule="evenodd"/></clipPath></defs><g clip-path="url(#cavern-floor)">`);
  if (layers.decor !== false && pal.grid) parts.push(gridSvg(world, pal, u));
  // A survey reads its heights through the land washes.
  const survey = !!GROUND_STYLES[pal.name]?.surveySteps;
  if (contours && !survey) parts.push(contourLayer(world, pal, u, scale));

  if (landuse) parts.push(landuseLayer(world, pal, u, scale, painted?.brushes, forestMask, opts.vegetation, clearings));
  if (layers.landuse !== false && opts.fieldOutlines && world.landuse) {
    const paths = world.landuse.areas.filter(area => area.kind === 'field').map(area => pathD(area.poly, true) + (area.holes ?? []).map(hole => pathD(hole, true)).join('') + (area.strips ?? []).map(strip => pathD(strip, true)).join(''));
    if (paths.length) parts.push(`<g class="layer-field-outlines" fill="none" stroke="rgb(184,131,26)" stroke-opacity="0.55" stroke-width="${+(0.6 / scale).toPrecision(3)}" stroke-linejoin="round">${paths.map(d => `<path d="${d}"/>`).join('')}</g>`);
  }

  if (contours && survey) parts.push(contourLayer(world, pal, u, scale));

  // rivers: casing first, then fill so confluences merge cleanly; a style with bank lines tapers its courses to a hairline
  const banks = !!GROUND_STYLES[pal.name]?.riverInk?.banks,
    minW = (banks ? 0.2 : 1.1) * u;
  const ribbons: string[] = [];
  for (const r of t.rivers) {
    if (r.path.length < 2) continue;
    const w = r.width.map((v, i) => {
      const taper = r.main || r.edgeFed ? 1 : banks ? Math.min(1, (i + 1) / 12) : Math.min(1, 0.35 + (0.65 * i) / 7);
      return Math.max(minW, v * taper);
    });
    ribbons.push(pathD(offsetRibbon(r.path, w), true));
  }
  if (layers.water !== false && ribbons.length) {
    parts.push(
      `<g class="layer-rivers">` +
        `<g fill="${pal.riverEdge}" stroke="${pal.riverEdge}" stroke-width="${f1((banks ? 0.8 : 1.7) * u)}" stroke-linejoin="round">${ribbons.map(d => `<path d="${d}"/>`).join('')}</g>` +
        `<g fill="${pal.riverFill}">${ribbons.map(d => `<path d="${d}"/>`).join('')}</g></g>`,
    );
  }

  // water
  let water = '<g class="layer-water">';
  // islands are holes of the sea polygon they lie in (evenodd), so the land shows through
  const swi = seaWithIslands(t.coastline, t.islands);
  const seaD = swi.sea.map((poly, i) => pathD(poly, true) + swi.holes[i].map(h => pathD(h, true)).join(''));
  const lakeDWater = t.lakes.map(poly => pathD(poly, true)).join('');
  if (layers.water !== false && (seaD.length || lakeDWater)) {
    const material = worldWaterPixels(world, pal),
      url = pngDataUrl(encodePng(material.rgb, material.n, material.n));
    water += `<defs><clipPath id="styled-water-clip"><path d="${seaD.join('') + lakeDWater}" clip-rule="evenodd"/></clipPath></defs><image width="${S}" height="${S}" xlink:href="${url}" clip-path="url(#styled-water-clip)"/>`;
    for (const d of seaD) water += `<path d="${d}" fill="none" stroke="${pal.waterEdge}" stroke-width="${f1(1.5 * u)}" stroke-linejoin="round"/>`;
    for (const poly of t.lakes) water += `<path d="${pathD(poly, true)}" fill="none" stroke="${pal.waterEdge}" stroke-width="${f1(1.3 * u)}" stroke-linejoin="round"/>`;
  }
  const lining = GROUND_STYLES[pal.name]?.waterLining,
    grid = t.height.w;
  water += lining && (seaD.length || lakeDWater) ? waterLiningSvg({ distance: planningWaterDistances(t.water, grid, S), n: grid, width: S, x: 0, y: 0 }, lining, scale) : waterLinesSvg(world, pal);
  water += '</g>';
  if (layers.water !== false) parts.push(water);

  // roads and tracks never spill over the sea or the lakes (bridges over rivers are not masked)
  const lakeD = t.lakes
    .filter(p => p.length >= 3)
    .map(p => pathD(p, true))
    .join('');
  const masked = seaD.length > 0 || lakeD.length > 0;
  if (masked) parts.push(`<clipPath id="landclip"><path d="M-50 -50H${S + 50}V${S + 50}H-50Z${seaD.join('')}${lakeD}" clip-rule="evenodd"/></clipPath>`);
  parts.push(`<g id="regional-road-ground"${masked ? ' clip-path="url(#landclip)"' : ''}>${roadsLayer(world, pal, u, painted?.brushes, { roads: layers.roads !== false, city: layers.city !== false }, opts.roadLook, opts.colors, opts.roadEmphasis, opts.roadNight)}</g>`);
  if (world.urban && (layers.city !== false || layers.streets !== false || layers.water !== false)) {
    const landscape = world0.landuse?.landscapeGround !== undefined;
    parts.push(
      urbanLayer(
        world,
        pal,
        u,
        !!opts.debug,
        opts.debug || landscape ? { bands: [], ground: [], streets: [] } : countrysideFringe(world0),
        raster,
        landuse,
        opts.debug || landscape ? [] : (world0.landuse?.naturalGround ?? []),
        contours,
        opts.debug ? [] : currentLandscapeGround(world0, true),
        worldGroundAppearance(world0),
        opts.debug ? [] : worldCampCover(world0),
        painted?.brushes,
        forestMask,
        layers,
      ),
    );
    if (!opts.debug && layers.city !== false) {
      parts.push(shadowSvg(world, pal, u));
      parts.push(litSvg(world, pal, u));
    }
  } else if (layers.city !== false) parts.push(siteLayer(world, pal, u, !!opts.debug, false));

  if (t.caverns && landuse) parts.push(cavernFungalRoomsSvg(world, pal));
  if (t.caverns) {
    parts.push('</g>');
    if (layers.terrain !== false) parts.push(cavernWallsSvg(world, pal, raster), caveTunnelsSvg(t.caverns.tunnels));
  }
  parts.push('</g>');
  if (layers.labels !== false && (opts.labels ?? world.options.labels !== false)) parts.push(labelsSvg(world, pal, opts.measure, !!(opts.legend ?? world.options.legend), opts.text));
  if (layers.decor !== false) parts.push(decor(world, pal, u));
  const fam = FONT_STACKS[style] ?? pal.fontFamily;
  const pm = panelMargin(pal) * u;
  if (layers.decor !== false && opts.cartouche !== false) parts.push(panelSvg(cartoucheModel(world, pal, 1 / u), pm, pm, u, fam, 'cartouche'));
  if (layers.decor !== false && (opts.legend ?? !!world.options.legend)) {
    const lg = legendModel(world, pal, opts.semanticLegend ?? []);
    parts.push(panelSvg(lg, pm, S - pm - lg.h * u, u, fam, 'legend'));
  }
  parts.push('</svg>');
  return parts.join('\n');
}
