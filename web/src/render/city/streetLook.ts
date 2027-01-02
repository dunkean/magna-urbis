/**
 * Look of the town streets: which streets a level of detail shows, their width on screen, and the paint of each one
 * (casing or shoulder, bed, kerbs and sidewalks, wear, cobbles, winter slush, bridge rails, stair treads).
 *
 * Part of the town's look (city/look.ts). `streetLook` returns the strokes of one street by draw layer and, near and
 * close, its ground surface (roadSurface.ts rings: square junctions, curb returns, tapers); widths are world metres at
 * the frame's scale. A paint is a colour or a named pattern (`StreetPaint`): the Canvas town (cityCanvas.ts) resolves
 * a pattern with its context, the GPU town (gl/styleTables.ts) with its flat equivalent until it samples the pattern.
 */
import type { Ambience } from '../composition';
import { ambienceLook } from '../style/ambience';
import { cityPaletteLook } from '../style/cityPalette';
import type { CityLayers, CityLod, CityPalette, CityStreet } from './model/contract';
import type { Point } from '../../../../rust/bridge/urban';
import type { RenderColors } from '../customColors';
import { groundRoadLook, type RoadLook } from '../composition';
import { BRIDGE_CLEAR_PX, regionalStreetKind, regionalRoadSurface } from '../roadSurfaces';
import { isBoardwalk } from '../cityGround';
import { BLEND_ROAD_PX, STRUCTURE_ROLES, blendTone, isBlended, softStreet, type BlendTone } from '../groundBlend';
import type { SurfaceEnd } from '../roadSurface';
import { STREET_MIN_PX, cobbleTone, compactedRamp, emphasisAlpha, lookRoadWidth, naturalMarks, pavedMarks, pavedRank, roadFeather, quayFill, roadToneAt, sidewalkTone, streetRank, type RoadRank, type RoadStyle } from '../roadStyle';
import { streetTraffic } from './streetTraffic';
import type { RoadPavement } from '../roadPavement';
import type { StreetPaving } from './streetPaving';
import { streetLayer } from '../buildingMaterials';
import { URBAN_SNOW, mapLandSnow } from '../seasonPalette';
import { CITY_LOD_LIMITS, atLeast } from './levels';
import { SLUSH } from './planLook';

/** Stroked over the street surface. A causeway is not one: it joins the surface as an ordinary raised road. */
export const CROSSINGS = new Set(['bridge', 'ford', 'pier', 'boardwalk', 'walkway']);
/** Stroked even near and close: square-ended structures. */
const SURFACE_SKIP = new Set(['mole', 'port-stairs', 'landing']);
/** Untrodden snow in the shade of a quiet lane. */
const LANE_SNOW = 'rgb(130,151,170)';

/** Ink of a street on the drawn plans: fill and casing. */
export function streetInk(role: string, rank: number, palette: CityPalette): { fill: string; casing: string } {
  if (role === 'track') {
    const ink = cityPaletteLook(palette).street?.track ?? (!!cityPaletteLook(palette).flatInk ? '#776348' : '#a58e65');
    return { fill: ink, casing: ink };
  }
  if (role === 'mole') return { fill: quayFill('stone'), casing: '#2b2015' }; // stone port works: dark outline, legible zoomed out
  const street = cityPaletteLook(palette).street;
  if (street) {
    const crossing = isBoardwalk(role) ? 'timber' : role === 'ford' || role === 'bridge' ? role : undefined;
    return (crossing && street.crossings?.[crossing]) ?? { fill: street.fill, casing: street.casing };
  }
  if (!!cityPaletteLook(palette).flatInk) return { fill: '#6b5640', casing: '#3c3024' };
  if (isBoardwalk(role)) return { fill: '#b49a6d', casing: '#514431' };
  const engraved = cityPaletteLook(palette).engravedPlan?.ink;
  if (engraved) return role === 'ford' ? { fill: engraved.ford, casing: engraved.ink } : role === 'bridge' ? { fill: engraved.bridge, casing: engraved.wall } : { fill: engraved.street, casing: engraved.streetEdge };
  switch (role) {
    case 'bridge':
      return { fill: '#ddd3c2', casing: '#4d4740' };
    case 'causeway':
      return { fill: '#dccaa0', casing: '#76664f' };
    case 'ford':
      return { fill: '#b9d0d6', casing: '#6f8f9a' };
    case 'port-stairs':
      return { fill: '#e6d5b2', casing: '#705d45' };
    case 'market':
      return { fill: '#f5d98f', casing: '#9a7d4f' };
    case 'collective':
      return { fill: '#ccdacf', casing: '#8a9a8d' };
    case 'private':
      return { fill: '#d9cddf', casing: '#9a8ca1' };
    default:
      return { fill: rank <= 1 ? '#f6e3b8' : '#f3dfb3', casing: rank <= 1 ? '#7d6648' : '#9c8664' };
  }
}

/** Highest street rank a level of detail shows (crossings show at every level). */
export const streetMaxRank = (lod: CityLod): number => (lod === 'far' ? 1 : lod === 'mid' ? 2 : 9);
export const streetShown = (s: Pick<CityStreet, 'rank' | 'role'>, lod: CityLod): boolean => s.rank <= streetMaxRank(lod) || CROSSINGS.has(s.role);
/** Draw order key: descending rank, crossings last. */
export const streetOrder = (s: Pick<CityStreet, 'rank' | 'role'>): number => (CROSSINGS.has(s.role) ? -1 : s.rank);
/** Minimum on-screen width of a street, CSS px. */
export const streetMinPx = (role: string, rank: number, planPath = false): number => {
  if (isBoardwalk(role)) return 0.8;
  if (role === 'mole') return 3.4;
  const floor = (planPath ? PLAN_PATH_STREET_MIN_PX : STREET_MIN_PX)[Math.min(4, Math.max(0, rank))];
  // The urban stroke is the clear deck: its casing sits entirely outside it.
  return role === 'bridge' ? Math.max(floor, BRIDGE_CLEAR_PX) : floor;
};
/** The plan path's own floors (planPath.ts): ranks 2 to 4 a tenth of a pixel narrower. */
const PLAN_PATH_STREET_MIN_PX: readonly number[] = [3, 2.4, 1.6, 1.1, 0.8];
/** How streets are painted in a frame: a tone of the ground, a translucent wash, or the ink of the plan. */
export type StreetMode = 'natural' | 'soft' | 'ink';
/** Share of an authored ink casing kept at the far limit: from afar a street is mostly its floor width, its casing an outline. */
const AUTHORED_CASING_FAR = 0.3;
/** An authored casing (the look's `casingPx`) is the casing of a street seen close. It narrows with the scale, not by level
 * of detail, from the close limit to the far one, so the outline never steps at a level limit nor between drape tiers. */
const authoredCasingPx = (px: number, mpp: number): number => {
  const t = Math.min(1, Math.max(0, Math.log(mpp / CITY_LOD_LIMITS[0]) / Math.log(CITY_LOD_LIMITS[2] / CITY_LOD_LIMITS[0])));
  return px * (1 - (1 - AUTHORED_CASING_FAR) * t);
};
/** Width of the casing (ink), soft edge (wash) or shoulder (natural, before its 9 % of the street width) on each side, CSS px.
 * `mpp`: metres per CSS pixel of the frame, read by an authored ink casing only (0: as close). */
export const streetEdgePx = (mode: StreetMode, lod: CityLod, street?: { casingPx?: number }, mpp = 0): number =>
  mode === 'natural' ? (lod === 'mid' ? 0.9 : 1.4) : mode === 'soft' ? (lod === 'mid' ? 0.8 : 1.1) : street?.casingPx !== undefined ? authoredCasingPx(street.casingPx, mpp) : lod === 'far' ? (street ? 0.55 : 0) : lod === 'mid' ? 0.7 : 0.9;
/** Casing of bridges and moles on each side: metres, at least 1.4 px. */
const deckEdge = (mpp: number): number => Math.max(1.2, 1.4 * mpp);

/** A colour, or a pattern the renderer resolves: the ground-textured road paint of a rank (roadStyle.ts roadPaint),
 * the aggregate grain (roadGrain), a textured material layer with the colour that stands for it. */
export type StreetPaint = string | { traffic: 'dust' | 'rut' | 'setts' } | { road: RoadRank; style: RoadStyle; verge?: true } | { grain: true; worn?: boolean } | { material: number; fallback: string };
/** Draw layers of the stroked ways, bottom to top: casings, ways under the surfaced streets, [surface casings, bodies
 * and carriageways], wear and winter marks, crossings, rails and treads. */
export type StreetLayer = 'casing' | 'under' | 'marks2' | 'over' | 'marks';
interface StreetStroke {
  layer: StreetLayer;
  paint: StreetPaint;
  /** World metres. */ width: number;
  alpha?: number;
  cap?: 'round' | 'butt';
  wheels?: boolean;
}
export interface StreetFill {
  paint: StreetPaint;
  alpha?: number;
}
/** A street drawn as its ground surface: `w` its width, `edge` the casing beyond it on each side (when `casing`),
 * `inset`/`inner` the carriageway of a paved street inside its sidewalks, `end` how a loose end stops. */
export interface StreetSurface {
  w: number;
  edge: number;
  casing?: StreetFill;
  fill: StreetFill;
  inset?: number;
  inner?: StreetFill;
  end?: SurfaceEnd;
}
interface StreetLook {
  mode: StreetMode;
  strokes: StreetStroke[];
  surface?: StreetSurface;
  /** Parapet lines of a wide bridge: `offset` from the centreline on each side. */ rails?: { paint: string; width: number; offset: number };
  /** Treads across a stepped way, the only mark that tells it from a lane: they fade in as it comes close. */ stairs?: { paint: string; width: number; alpha: number };
}

interface StreetFrameInput {
  lod: CityLod;
  palette: CityPalette;
  /** Ink streets of another palette than the blocks (the 3D plan). */ streetPalette?: CityPalette;
  /** Metres per CSS pixel. */ mpp: number;
  layers: Pick<CityLayers, 'roadSurface'>;
  night?: boolean;
  /** Stepped streets are 3D flights drawn by the host: the plan draws no treads on them. */ stairMeshes?: boolean;
  roadLook?: RoadLook;
  /** Contrast of the roads against their ground, 0.5–1.5. */ roadEmphasis?: number;
  groundBlend?: boolean;
  materialGround?: boolean;
  /** Texture images are in hand: ink streets take their material. */ textured?: boolean;
  /** The user's road, track and road edge colours. */ colors?: RenderColors;
  /** Colours and ambience of the natural road paint (the building appearance's). */ paintColors?: RenderColors;
  paintNight?: boolean;
}
interface StreetFrame extends StreetFrameInput {
  night: boolean;
  natural: boolean;
  /** Washes instead of ink where the ground gives no tone. */ soft: boolean;
  tone: BlendTone;
  emphasis: number;
  roadStyle: RoadStyle;
  pavedStyle: RoadStyle;
}
export function streetFrame(o: StreetFrameInput): StreetFrame {
  const emphasis = o.roadEmphasis ?? 1;
  // The user's own colours; the night defaults of `colors` belong to the ink look.
  // Town ways: their snow is the town ground's (URBAN_SNOW), never whiter than it.
  const roadStyle: RoadStyle = { look: o.roadLook === 'rendered' ? 'rendered' : 'natural', emphasis, night: !!o.paintNight, colors: o.paintColors, urban: true };
  return { ...o, night: !!o.night, natural: groundRoadLook(o.roadLook), soft: o.roadLook !== 'ink' && (o.groundBlend ?? isBlended()) && !o.textured, tone: o.materialGround ? 'earth' : blendTone(o.palette), emphasis, roadStyle, pavedStyle: { ...roadStyle, pavement: 'asphalt' } };
}
/** What a street's paint reads from its town. */
interface StreetContext {
  /** Surface of the street (roadPavement.ts layoutStreetPavements). */ pavement?: RoadPavement;
  /** What its people lays the street with (streetPaving.ts). */ paving?: StreetPaving;
  /** Population of the street's town: the main streets of a centre are cobbled (rendered roads). */ population?: number;
}
const quarter = (w: number): number => Math.round(w * 4) / 4;

/** Metres per pixel from which the treads of a stepped way fade in, and at which they show in full (a tread every ten pixels). */
const TREADS_MPP = [0.55, 0.25] as const;

/** The paint of one street for a frame. */
export function streetLook(f: StreetFrame, s: CityStreet, town: StreetContext = {}): StreetLook {
  const look = streetPaint(f, s, town),
    alpha = Math.min(1, (TREADS_MPP[0] - f.mpp) / (TREADS_MPP[0] - TREADS_MPP[1]));
  if (alpha > 0 && f.lod === 'close' && ((s.role === 'stairs' && !f.stairMeshes) || s.role === 'port-stairs')) look.stairs = { paint: '#705d45', width: 0.6 * f.mpp, alpha };
  return look;
}
function streetPaint(f: StreetFrame, s: CityStreet, town: StreetContext): StreetLook {
  const { lod, mpp, night } = f,
    px = (n: number): number => n * mpp,
    strokes: StreetStroke[] = [];
  const add = (layer: StreetLayer, paint: StreetPaint, width: number, alpha?: number, cap?: 'round' | 'butt'): void => {
    strokes.push({ layer, paint, width, alpha, cap });
  };
  // Near and close: streets are their ground surface — square ends at junctions, curb returns, tapers — filled once
  // per style, so nothing shows twice. Decks, quays and fords keep their stroked art.
  const surfaceOk = (): boolean => f.layers.roadSurface !== false && atLeast(lod, 'near') && !CROSSINGS.has(s.role) && !SURFACE_SKIP.has(s.role);
  // Stroked ways under the surfaced streets, crossings over them.
  const body: StreetLayer = CROSSINGS.has(s.role) ? 'over' : 'under';
  const ink = streetInk(s.role, s.rank, f.streetPalette ?? f.palette);
  if (night) {
    ink.fill = cityPaletteLook(f.palette).nightStreet;
    ink.casing = '#172538';
  }
  // The stretch of a through road the town has paved is one of its streets.
  const region = f.natural && town.paving ? undefined : regionalStreetKind(s.role, s.rank);
  const custom = s.role === 'track' || region === 'track' ? f.colors?.track : f.colors?.road;
  ink.fill = custom ?? ink.fill;
  ink.casing = f.colors?.roadEdge ?? ink.casing;
  const surface = region && region !== 'track' && f.roadLook === 'ink' ? regionalRoadSurface(region, 1 / mpp, s.width) : undefined;
  const wash = region && region !== 'track' && f.roadLook === 'wash';
  let w = surface?.fill ?? Math.max(s.width, px(wash ? BLEND_ROAD_PX[region === 'major' ? 'highway' : 'local'] : streetMinPx(s.role, s.rank))),
    w2 = quarter(w);
  const structure = STRUCTURE_ROLES.has(s.role);
  if (f.natural && !structure) {
    // The snow of the land the street crosses (at its middle): its slush, ruts and banks are never whiter than that ground.
    const mid = s.street.path[s.street.path.length >> 1],
      land = mid ? mapLandSnow(mid.x, mid.y, region ? 0 : URBAN_SNOW) : 0,
      roadStyle: RoadStyle = { ...f.roadStyle, snow: land, urban: !region },
      pavedStyle: RoadStyle = { ...f.pavedStyle, snow: land, urban: !region };
    // Natural grounds: a street narrower than the pixel is not inflated to a plan stroke. It thins to about one
    // pixel and fades with its true share of that pixel, so a town seen from afar is its ground and its roofs,
    // not a street diagram laid over the land.
    const rendered = f.roadLook === 'rendered';
    const floor = region && !rendered ? lookRoadWidth('natural', region, 0, 1 / mpp) : px(rendered ? 1 : 1.1),
      thin = Math.max(rendered ? 0.1 : 0.35, Math.min(1, s.width / floor));
    if (region || s.width < w) {
      w = region ? lookRoadWidth(f.roadStyle.look, region, s.width, 1 / mpp) : Math.max(s.width, floor);
      w2 = quarter(w);
    }
    const rank = region ?? streetRank(s.role, s.rank);
    if (pavedRank(rank, town.pavement)) {
      // Paved town street (roadPavement.ts): an asphalt carriageway, pale kerb and sidewalk strips inside the street
      // space of the wider streets, a centre line on the main ones; lanes and alleys are plain. Squares keep their paving.
      const paintRoad: StreetPaint = town.paving && town.paving.bond !== 'earth' && !f.paintColors?.road ? cobbleTone(pavedStyle, town.paving.tone) : { road: rank, style: pavedStyle },
        snow = f.pavedStyle.night ? 0 : land;
      const walk = !region && s.rank <= 2 && w >= 9 ? Math.min(3, Math.max(1.4, w * 0.16)) : 0,
        road = quarter(w - 2 * walk);
      const paved = pavedMarks(rank, road, 1 / mpp, pavedStyle, s.rank <= 1 && road >= 7, false);
      paved.bed *= thin;
      const bed: StreetFill = { paint: paintRoad, alpha: paved.bed };
      if (snow && road / mpp >= 4) {
        // Same winter as the earth streets: slush over a busy carriageway, a beaten line on a quiet one.
        const busy = s.rank <= 1 ? 1 : s.rank === 2 ? 0.62 : 0.24;
        add('marks2', busy > 0.5 ? SLUSH : LANE_SNOW, road * (0.5 + 0.32 * busy), (0.2 + 0.32 * busy) * snow, 'butt');
        add('marks2', paintRoad, road * (0.16 + 0.18 * busy), paved.bed * (0.55 + 0.45 * busy), 'butt');
      }
      for (const k of paved.strokes) add('marks2', k.paint ?? paintRoad, k.width, k.alpha, k.cap as 'round' | 'butt');
      if (paved.grain) add('marks2', { grain: true }, road, paved.grain, 'butt');
      const sidewalk = walk ? sidewalkTone(pavedStyle) : undefined;
      if (surfaceOk()) return { mode: 'natural', strokes, surface: { w, edge: 0, fill: sidewalk ? { paint: sidewalk, alpha: paved.bed } : bed, inset: walk, inner: sidewalk ? bed : undefined, end: 'square' } };
      if (sidewalk) add('casing', sidewalk, w2, paved.bed, 'butt');
      add(body, paintRoad, sidewalk ? road : w2, paved.bed, 'butt');
      return { mode: 'natural', strokes };
    }
    // Same paint as the regional roads: a tone of the local ground, a soft shoulder instead of a casing, wear up close.
    const laid = town.paving && town.paving.bond !== 'earth' ? town.paving : undefined;
    const traffic = f.roadStyle.look === 'rendered' ? (laid ? 'stone' : streetTraffic(s, town.pavement, town.population)) : undefined;
    const marks = naturalMarks(rank, w, 1 / mpp, roadStyle),
      bedAlpha = (traffic ? Math.min(1, 0.91 * emphasisAlpha(f.emphasis)) : marks.bed.alpha) * thin,
      edge = Math.max(px(streetEdgePx('natural', lod)), w * 0.09),
      shoulder = marks.shadow && { ...marks.shadow, alpha: marks.shadow.alpha * 0.8 };
    const paintRoad: StreetPaint = compactedRamp(s.role, s.rank) ? { road: 'street', style: { ...roadStyle, urban: true } } : { road: rank, style: roadStyle };
    const snow = f.roadStyle.night ? 0 : land;
    // Rendered surface: the main streets of a town centre are cobbled (weathered setts), lanes stay packed earth.
    const stone = (laid || traffic === 'stone') && !f.paintColors?.road;
    const bedPaint = stone ? cobbleTone(roadStyle, laid?.tone) : paintRoad;
    if (traffic && !roadStyle.night && land < 0.85 && w2 / mpp >= 3) {
      const detail = Math.min(1, 0.65 / mpp) * (1 - land);
      // Feet and hooves polish a broad, dusty strip; stones and loose soil collect on its flanks.
      add('marks2', { traffic: 'dust' }, w2 * (traffic === 'foot' ? 0.57 : 0.71), 0.31 * detail, 'butt');
      if (stone && mpp < 0.26) add('marks2', { traffic: 'setts' }, w2 * 0.92, 0.54 * Math.min(1, (0.26 - mpp) / 0.16), 'butt');
      if (traffic === 'cart' && mpp < 0.85) strokes.push({ layer: 'marks2', wheels: true, paint: { traffic: 'rut' }, width: 0.46, alpha: 0.48 * detail, cap: 'round' });
    }
    if (snow && rank !== 'path' && w2 / mpp >= 4) {
      // Main streets are trodden to a grey-brown slush over most of their width; back lanes and tracks keep
      // their snow, with a cool shade and one narrow beaten line.
      const busy = s.role === 'track' ? 0.3 : s.rank <= 1 ? 1 : s.rank === 2 ? 0.62 : 0.24;
      add('marks2', busy > 0.5 ? SLUSH : LANE_SNOW, w2 * (0.5 + 0.32 * busy), (0.2 + 0.32 * busy) * snow, 'butt');
      add('marks2', paintRoad, w2 * (0.16 + 0.18 * busy), bedAlpha * (0.55 + 0.45 * busy), 'butt');
    }
    if (marks.wear && !traffic) add('marks2', marks.wear.color, w2 * marks.wear.share, marks.wear.alpha, 'butt');
    if (marks.grain) add('marks2', { grain: true, worn: roadStyle.look === 'rendered' && !snow && !roadStyle.night }, w2, marks.grain, 'butt');
    // The inset uses the same joined junction polygon as the bed, including its curb returns and tapered ends.
    const feather = f.roadStyle.look === 'rendered' ? Math.min(traffic ? Math.min(0.6, 0.11 * w) : Infinity, roadFeather(rank, w, 1 / mpp)) : 0;
    const verge: StreetPaint | undefined = shoulder && (feather && !snow && !roadStyle.night ? { ...paintRoad, verge: true } : shoulder.color);
    const margin = feather ? Math.max(edge, feather) : edge;
    const fill = { paint: traffic && feather && !snow && !roadStyle.night ? '#90816b' : bedPaint, alpha: bedAlpha * (traffic ? 0.88 : feather ? 0.48 : 1) };
    const core = feather ? { paint: bedPaint, alpha: bedAlpha } : undefined;
    if (surfaceOk()) return { mode: 'natural', strokes, surface: { w, edge: margin, casing: verge && shoulder && lod !== 'far' ? { paint: verge, alpha: shoulder.alpha } : undefined, fill, inset: feather || undefined, inner: core, end: s.role === 'lane' ? 'butt' : 'taper' } };
    if (verge && shoulder && lod !== 'far') add('casing', verge, w2 + 2 * margin, shoulder.alpha, 'butt');
    add(body, fill.paint, w2, fill.alpha, 'butt');
    if (core) add(body, core.paint, w2 - 2 * feather, core.alpha, 'butt');
    return { mode: 'natural', strokes };
  }
  if (!night && f.soft && !structure) {
    // Blended: earth wash at rank-decaying opacity and a faint soft edge instead of the dark casing.
    const soft = softStreet(s.role, wash && region === 'major' ? 0 : s.rank, f.tone);
    if (wash) {
      soft.alpha = Math.min(1, soft.alpha * emphasisAlpha(f.emphasis));
      soft.edgeAlpha *= emphasisAlpha(f.emphasis);
    }
    soft.fill = custom ?? soft.fill;
    soft.edge = f.colors?.roadEdge ?? soft.edge;
    const edge = px(wash ? 0.8 : streetEdgePx('soft', lod));
    if (surfaceOk()) return { mode: 'soft', strokes, surface: { w, edge, casing: lod !== 'far' ? { paint: soft.edge, alpha: soft.edgeAlpha } : undefined, fill: { paint: soft.fill, alpha: soft.alpha } } };
    if (lod !== 'far') add('casing', soft.edge, w2 + 2 * edge, soft.edgeAlpha, 'butt');
    add(body, soft.fill, w2, soft.alpha, 'butt');
    return { mode: 'soft', strokes };
  }
  const street = cityPaletteLook(f.streetPalette ?? f.palette).street;
  const deck = s.role === 'bridge' || s.role === 'mole',
    edge = deck ? deckEdge(mpp) : surface ? (surface.casing - surface.fill) / 2 : px(streetEdgePx('ink', lod, street, mpp)),
    cap = 'butt' as const;
  const bodyPaint: StreetPaint = !custom && f.roadLook !== 'ink' && f.textured ? { material: streetLayer(s.role, s.rank), fallback: ink.fill } : ink.fill;
  const inkEdge = edge * Math.max(1, f.emphasis),
    inkAlpha = Math.min(1, emphasisAlpha(f.emphasis)),
    casingAlpha = inkAlpha * ((!night && !deck ? street?.casingAlpha : undefined) ?? 1);
  if (surfaceOk()) return { mode: 'ink', strokes, surface: { w, edge: inkEdge, casing: edge > 0 ? { paint: ink.casing, alpha: casingAlpha } : undefined, fill: { paint: bodyPaint, alpha: inkAlpha } } };
  if (edge > 0) add('casing', ink.casing, w2 + 2 * inkEdge, casingAlpha, cap);
  add(body, bodyPaint, w2, inkAlpha, cap);
  const look: StreetLook = { mode: 'ink', strokes };
  if (s.role === 'bridge' && w2 > px(3.5)) look.rails = { paint: ink.casing, width: Math.max(0.25, px(0.55)), offset: w2 / 2 - Math.max(0.4, px(0.8)) };
  return look;
}
/** The stroke of a street's body (its bed or ink fill) and of its casing (shoulder, soft edge or ink casing), whether the street is a surface or a stroked way: what a renderer without the marks draws. */
export function streetBase(look: StreetLook): { fill?: StreetFill; casing?: StreetFill } {
  if (look.surface) return { fill: look.surface.inner ?? look.surface.fill, casing: look.surface.inner ? look.surface.fill : look.surface.casing };
  let fill: StreetFill | undefined, casing: StreetFill | undefined;
  for (const k of look.strokes) {
    if (k.layer === 'under' || k.layer === 'over') fill = k;
    else if (k.layer === 'casing') casing = k;
  }
  return { fill, casing };
}
/** The material (satellite) ground shows its unlit albedo tile about 1.45 times brighter than the building pass shows the
 * same colour on a level face: a street of albedo rgb(149,142,107) reads rgb(218,205,146) next to a tread of rgb(149,142,107)
 * (town-italian, 2026-11-20, web/out/stairs-3d-2026-11-20). A mesh that must read as that street takes the shown colour. */
const MATERIAL_GROUND_SHOWN = 1.45;
const materialGroundShown = (css: string): string => {
  const m = /rgba?\(\s*([\d.]+)[,\s]+([\d.]+)[,\s]+([\d.]+)/.exec(css);
  return m ? `rgb(${[m[1], m[2], m[3]].map(v => Math.min(255, Math.round(Number(v) * MATERIAL_GROUND_SHOWN))).join(',')})` : css;
};
/** Options of a ground pass that decide the colour of a stepped street (see `stairStreetColor`). */
export type StairPaintOptions = Pick<StreetFrameInput, 'palette' | 'roadLook' | 'roadEmphasis' | 'streetPalette' | 'colors' | 'groundBlend' | 'materialGround' | 'night'> & { appearance?: { colors?: RenderColors; ambience?: Ambience } };
/** Bed colour of a stepped street in a ground drawn with `stairMeshes`, read once per flight for the treads and ramps of
 * its 3D steps (city3dStairs.ts): the branches and sources of `streetLook` for that street (natural road tone at
 * the flight's middle, blended wash, or the plan's street paint), each pattern given as its base colour. */
export function stairStreetColor(street: { path: readonly Point[]; role: string; rank: number }, o: StairPaintOptions): string {
  const palette = o.palette,
    night = !!o.night,
    custom = o.colors?.road;
  if (custom) return custom;
  if (groundRoadLook(o.roadLook)) {
    const mid = street.path[street.path.length >> 1];
    const style: RoadStyle = { look: o.roadLook === 'rendered' ? 'rendered' : 'natural', emphasis: o.roadEmphasis ?? 1, night: ambienceLook(o.appearance?.ambience).moonlight, colors: o.appearance?.colors };
    const tone = roadToneAt(mid.x, mid.y, streetRank(street.role, street.rank), style);
    return o.materialGround ? materialGroundShown(tone) : tone;
  }
  if (!night && o.roadLook !== 'ink' && (o.groundBlend ?? isBlended())) return softStreet(street.role, street.rank, o.materialGround ? 'earth' : blendTone(palette)).fill;
  return night ? cityPaletteLook(palette).nightStreet : streetInk(street.role, street.rank, o.streetPalette ?? palette).fill;
}
