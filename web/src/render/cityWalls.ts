/** City walls — fortification structures of Rust `urban::fortification` in plan.
 *
 * One geometry per enclosure: the curtain body as offset
 * centrelines (inner face at -h, body to c - h, broken at land gate passages, water
 * spans as arcades), and filled structures in draw order: ditch, glacis, outworks and
 * bastions, towers, gatehouses, lean-tos. Three back ends read it:
 *  - Canvas 2D for the town plan,
 *  - WebGL2 instances for the curtain and a triangle mesh for the structures,
 *  - SVG paths for exports. */
import { atLeast } from './city/levels';
import { cityPaletteLook, type CityPaletteLook } from './style/cityPalette';
import type { Enclosure, Point, Shape } from '../../../rust/bridge/urban';
import { enclosurePlan, hasDetail, type WallPiece } from './curtainPlan';
import type { Box, CityLod, CityPalette, CityScene } from './city/model/contract';
import { orderedStrokes, META, STROKE_STRIDE, type CityGlStrokes } from './cityGlBuild';
import { earcut } from './cityGlEarcut';
export { enclosureSightLines } from './curtainPlan';
import { moatPlan, type MoatLevel } from './moatLine';
import { MOAT_FIXED_PARTS, MOAT_PARTS, moatFormId, moatFormOf, moatInk, moatPlanInk, moatState, type MoatForm, type MoatPart, type MoatState } from './moatModel';
import { mapSeasonKey } from './seasonPalette';
import { nightRoof } from './cityNight';

// ---------------------------------------------------------------- geometry
type Family = 'stone' | 'earth' | 'brick' | 'rampart' | 'timber' | 'hedge';
/** A part of a moat (moatLine.ts `moatPlan`) at one display level: bed, channel, scarp, fringe... of a reach of one supply (wet,
 * pool, dry) and one fill bucket, cut in one form, in a town of one state. */
type MoatCat = `moat|${MoatLevel}|${MoatPart}|${string}|${number}|${string}|${string}`;
type WorkCat = 'glacis' | 'sluice' | 'dam' | 'work' | 'chain' | 'bastion' | 'citadel' | 'tower' | 'gatehouse' | 'attached' | 'gateRoof';
type Cat = MoatCat | WorkCat;
const isMoat = (cat: Cat): cat is MoatCat => cat.startsWith('moat|');
const moatCat = (level: MoatLevel, part: MoatPart, kind: string, bucket: number, form: string, state: string): MoatCat => (MOAT_FIXED_PARTS.has(part) ? `moat|${level}|${part}|dry|0|${form}|` : `moat|${level}|${part}|${kind}|${bucket}|${form}|${state}`);
const moatCatOf = (cat: MoatCat): { level: MoatLevel; part: MoatPart; kind: string; bucket: number; form: MoatForm; state: MoatState } => {
  const [, level, part, kind, bucket, form, state] = cat.split('|');
  return { level: level as MoatLevel, part: part as MoatPart, kind, bucket: +bucket, form: moatFormOf(form), state: state as MoatState };
};
/** Draw order; ground categories (the moat parts first, in their own order) go under the streets. */
const WORK_CATS: WorkCat[] = ['glacis', 'sluice', 'dam', 'citadel', 'bastion', 'work', 'chain', 'tower', 'gatehouse', 'attached', 'gateRoof'];
const catOrder = (cat: Cat): number => (isMoat(cat) ? MOAT_PARTS.indexOf(moatCatOf(cat).part) : MOAT_PARTS.length + WORK_CATS.indexOf(cat));
const isGround = (cat: Cat): boolean => isMoat(cat) || cat === 'glacis' || cat === 'sluice' || cat === 'dam';
/** Ground categories drawn over the near-view moat detail: the causeways, the glacis, dams and sluices. */
const isGroundTop = (cat: Cat): boolean => isGround(cat) && (!isMoat(cat) || cat.includes('|causeway|'));
const isFarMoat = (cat: Cat): boolean => cat.startsWith('moat|far|');
const CASTS = new Set<Cat>(['citadel', 'bastion', 'work', 'tower', 'gatehouse', 'attached']);
// Bastions and the citadel are the trace itself: they show from the town view.
const CAT_LOD: Record<WorkCat, CityLod> = { glacis: 'mid', sluice: 'mid', dam: 'mid', citadel: 'far', bastion: 'far', work: 'mid', chain: 'mid', tower: 'mid', gatehouse: 'mid', attached: 'near', gateRoof: 'close' };
/** Moat detail of the closest views only. */
const MOAT_CLOSE = new Set<MoatPart>(['lily', 'plotA', 'plotB', 'hatchFine']);
const detailLod = (lod: CityLod): boolean => lod === 'near' || lod === 'close';
/** The moat's near-view detail (fringe, reeds, plots, the hachures of the engraved plans) is drawn at this level of detail: close
 * up, unless the plan lies on a 3D ground that digs the moats (`dug`: the relief shows their scarps). */
export const moatDetailDrawn = (lod: CityLod, dug = false): boolean => detailLod(lod) && !dug;
/** A moat shows its `far` level alone at the far level, its `mid` level from the standard views in, its `detail` over it close up. */
const shown = (cat: Cat, lod: CityLod, stoneOutline = false): boolean => {
  if (stoneOutline && cat === 'tower') return true;
  if (!isMoat(cat)) return atLeast(lod, CAT_LOD[cat]);
  const { level, part } = moatCatOf(cat);
  return level === 'far' ? lod === 'far' : level === 'mid' ? lod !== 'far' : MOAT_CLOSE.has(part) ? lod === 'close' : detailLod(lod);
};

/** `attached`: index in `Enclosure.attached` (lean-tos only). */
interface WallPoly {
  cat: Cat;
  family: Family;
  shape: Shape;
  attached?: number;
}
export interface WallDetail {
  kind: string;
  style: string;
  family: Family;
  /** Curtain width (m, from the inner face outward), the body centre offset (outward) and the dark edge. */
  width: number;
  offset: number;
  edge: number;
  /** Earth bank under a timber palisade (gord), stake line only (palisade, hedge). */
  bank: boolean;
  stakes: boolean;
  pieces: WallPiece[];
  gates: [Point, Point][];
  /** In draw order; the moat's `far` and `mid` levels. */
  polys: WallPoly[];
  /** The moat's near-view `detail` level, built on the first call (a near or close view), in draw order. */
  moatDetail: () => WallPoly[];
  box: Box;
}

const dist = (a: Point, b: Point): number => Math.hypot(b.x - a.x, b.y - a.y);

function familyOf(e: Enclosure): Family {
  switch (e.material) {
    case 'stone':
      return 'stone';
    case 'earth-stone':
      return 'rampart';
    case 'rammed-earth':
      return 'earth';
    case 'brick':
      return 'brick';
    case 'timber':
    case 'timber-earth':
      return 'timber';
    case 'thorn':
      return 'hedge';
  }
  return e.kind === 'palisade' ? 'timber' : e.kind === 'hedge' ? 'hedge' : 'stone';
}
const details = new WeakMap<Enclosure, WallDetail | null>();
/** Drawable geometry of a detailed enclosure; undefined for a legacy one. */
export function wallDetail(e: Enclosure): WallDetail | undefined {
  let d = details.get(e);
  if (d === undefined) {
    try {
      d = hasDetail(e) ? (buildDetail(e) ?? null) : null;
    } catch (error) {
      console.warn('Enceinte détaillée illisible, tracé simple conservé', error);
      d = null;
    }
    details.set(e, d);
  }
  return d ?? undefined;
}
function buildDetail(e: Enclosure): WallDetail | undefined {
  const plan = enclosurePlan(e);
  if (!plan) return undefined;
  const { width, offset, pieces, gates } = plan;
  const family = familyOf(e),
    style = e.style ?? '';
  const bank = style === 'gord' || (family === 'timber' && width > 3),
    stakes = family === 'timber' || family === 'hedge';
  const polys: WallPoly[] = [],
    add = (cat: Cat, shape: Shape | undefined, fam: Family = family): void => {
      if ((shape?.outer?.length ?? 0) >= 3) polys.push({ cat, family: fam, shape: shape! });
    };
  // The moat, from the stations of its runs (moatLine.ts `moatPlan`): the far and mid levels now, the near detail on demand.
  // Their colours do not depend on the wall family.
  const formId = moatFormId(e),
    form = moatFormOf(formId),
    town = moatState(e),
    moatPolys = (level: MoatLevel): WallPoly[] => moatPlan(e.moat, form, level).map(p => ({ cat: moatCat(level, p.part, p.kind, p.bucket, formId, town), family: 'stone' as const, shape: p.shape }));
  for (const level of ['far', 'mid'] as const) for (const p of moatPolys(level)) add(p.cat, p.shape, 'stone');
  let detail: WallPoly[] | undefined;
  const moatDetail = (): WallPoly[] => (detail ??= moatPolys('detail'));
  // The detached ditches of the outworks (ravelin trench, citadel ditch: `e.ditch` past one piece per reach): a plain dry bed.
  const reaches = (e.moat?.runs ?? []).reduce((n, r) => n + r.reaches.length, 0);
  for (const d of (e.ditch ?? []).slice(reaches)) add(moatCat('mid', 'bed', 'dry', 0, formId, town), d.shape, 'stone');
  // A dam parts two reaches: a masonry bar across the ditch.
  for (const [a, b] of e.moat?.dams ?? []) {
    const l = dist(a, b);
    if (l < 0.5) continue;
    const t = { x: ((b.x - a.x) / l) * 0.9, y: ((b.y - a.y) / l) * 0.9 };
    add(
      'dam',
      {
        outer: [
          { x: a.x + t.y, y: a.y - t.x },
          { x: b.x + t.y, y: b.y - t.x },
          { x: b.x - t.y, y: b.y + t.x },
          { x: a.x - t.y, y: a.y + t.x },
        ],
        holes: [],
      },
      'stone',
    );
  }
  // A sluice joins the head of a wet ditch to the water it stops short of: its channel, 3 m wide, through the dam left between them.
  for (const [head, shore] of e.moat?.sluices ?? []) {
    const l = dist(head, shore);
    if (l < 0.5) continue;
    const t = { x: (shore.x - head.x) / l, y: (shore.y - head.y) / l },
      at = (along: number, across: number): Point => ({ x: head.x + t.x * along - t.y * across, y: head.y + t.y * along + t.x * across });
    add('sluice', { outer: [at(-2, -1.5), at(l + 2, -1.5), at(l + 2, 1.5), at(-2, 1.5)], holes: [] }, 'stone');
  }
  for (const w of e.outworks ?? []) add(w.kind === 'glacis' ? 'glacis' : w.kind === 'citadel' ? 'citadel' : w.kind === 'river-chain' ? 'chain' : ['bridge-tower', 'facing-tower'].includes(w.kind) ? 'tower' : w.kind === 'bridge-gatehouse' ? 'gatehouse' : 'work', w.shape);
  for (const b of e.bastions ?? []) add('bastion', b.shape);
  const towerFamily: Family = family === 'hedge' ? 'timber' : family;
  for (const t of e.towers_detail ?? []) add('tower', t.footprint, towerFamily);
  for (const jamb of plan.jambs) add('gatehouse', jamb);
  for (const g of e.gatehouses ?? []) {
    const fam: Family = g.kind === 'timber' ? 'timber' : towerFamily;
    // Only the masses are built: the passage between them stays open (no mass, no gatehouse drawn).
    for (const m of g.masses ?? []) add(g.kind === 'ravelin' ? 'work' : 'gatehouse', m, fam);
    if (!['ravelin', 'water', 'shore'].includes(g.kind) && g.masses?.length) add('gateRoof', g.shape, fam);
  }
  (e.attached ?? []).forEach((a, i) => {
    if ((a.shape?.outer?.length ?? 0) >= 3) polys.push({ cat: 'attached', family, shape: a.shape, attached: i });
  });
  polys.sort((a, b) => catOrder(a.cat) - catOrder(b.cat));
  const box = { minX: Infinity, minY: Infinity, maxX: -Infinity, maxY: -Infinity };
  const grow = (p: Point): void => {
    if (p.x < box.minX) box.minX = p.x;
    if (p.y < box.minY) box.minY = p.y;
    if (p.x > box.maxX) box.maxX = p.x;
    if (p.y > box.maxY) box.maxY = p.y;
  };
  plan.points.forEach(grow);
  for (const p of polys) p.shape.outer.forEach(grow);
  box.minX -= width;
  box.minY -= width;
  box.maxX += width;
  box.maxY += width;
  return { kind: e.kind, style, family, width, offset, edge: Math.min(2, Math.max(0.5, width * 0.2)), bank, stakes, pieces, gates, polys, moatDetail, box };
}

const sceneDetails = new WeakMap<CityScene, Array<WallDetail | undefined>>();
/** Detail of each scene wall (same order as scene.walls); undefined = legacy drawing. */
export function cityWallDetails(scene: CityScene): Array<WallDetail | undefined> {
  let list = sceneDetails.get(scene);
  if (!list) {
    // A lean-to that became a built faubourg lot (provenance `lean-to:<e>:<i>`, a use
    // other than open land) is drawn as that lot's building, not a second time as a
    // wall structure; a lean-to lot left open keeps its lean-to.
    const taken = new Set<string>();
    for (const p of scene.parcels) {
      if (!p.allocation || (p.allocation.role ?? '').startsWith('open.')) continue;
      for (const tag of p.source.provenance ?? []) if (tag.startsWith('lean-to:')) taken.add(`${p.layout}:${tag.slice(8)}`);
    }
    list = scene.layouts.flatMap((l, li) =>
      (l.enclosures ?? []).map((e, ei) => {
        const d = wallDetail(e);
        if (!d || !taken.size || !d.polys.some(p => p.attached !== undefined && taken.has(`${li}:${ei}:${p.attached}`))) return d;
        return { ...d, polys: d.polys.filter(p => p.attached === undefined || !taken.has(`${li}:${ei}:${p.attached}`)) };
      }),
    );
    if (list.length !== scene.walls.length) list = scene.walls.map(() => undefined);
    sceneDetails.set(scene, list);
  }
  return list;
}
// ---------------------------------------------------------------- paint
interface Tone {
  edge: string;
  fill: string;
  tower: string;
  gate: string;
  dark: string;
}
const TONES: Record<Family, Tone> = {
  stone: { edge: '#4b443b', fill: '#b6a793', tower: '#81776a', gate: '#6c6256', dark: '#2f2a24' },
  earth: { edge: '#6a5236', fill: '#cdb084', tower: '#a9895f', gate: '#957650', dark: '#3f2f1d' },
  brick: { edge: '#4f4640', fill: '#aaa094', tower: '#857a6e', gate: '#73695f', dark: '#2c2622' },
  rampart: { edge: '#34332a', fill: '#9d9774', tower: '#7d7a60', gate: '#6d6b55', dark: '#24231a' },
  timber: { edge: '#72533a', fill: '#a08a64', tower: '#6b4a2e', gate: '#93704b', dark: '#3e2a19' },
  hedge: { edge: '#4f6b3a', fill: '#7d9461', tower: '#4f6b3a', gate: '#6b5a3a', dark: '#33452a' },
};
const tone = (family: Family, look: CityPaletteLook): Tone => {
  if (family === 'stone' && look.stoneWall) return look.stoneWall;
  const etched = look.engravedPlan?.wall;
  return etched ? (family === 'hedge' ? { ...etched, edge: '#4f5a33' } : etched) : (look.flatInk?.wall ?? TONES[family]);
};
interface Ink {
  fill?: string;
  fillAlpha: number;
  edge?: string;
  edgeAlpha: number;
}
const ink = (fill: string | undefined, fillAlpha: number, edge: string | undefined, edgeAlpha = 1): Ink => ({ fill, fillAlpha, edge, edgeAlpha });
/** `water`: the town's water (townWaterColour), the colour of the 3D moat sheet. */
function polyInk(cat: Cat, family: Family, look: CityPaletteLook, painted: boolean, water?: string): Ink {
  const t = tone(family, look),
    parch = look.engravedPlan?.wall,
    inkP = look.flatInk?.wall,
    { moat, glacis } = look;
  if (isMoat(cat)) {
    const m = moatCatOf(cat);
    // Engraved plans keep their medium: a wash, one edge in ink (the shaded scarp; at the far level, where no scarp is drawn, the
    // outline of the wash), hachures and signs close up (moatPlanInk).
    if (moat.earth) {
      const { edge } = moat,
        k = moatPlanInk(m.part, m.kind, m.bucket, m.form, water ?? moat.water, moat.earth, edge, m.state),
        outline = m.part === 'wash';
      return ink(k.fill, k.alpha, outline ? edge : undefined, outline ? 0.4 : 0);
    }
    const k = moatInk(m.part, m.kind, m.bucket, m.form, water ?? moat.water, m.state);
    return ink(k.fill, k.alpha, undefined, 0);
  }
  switch (cat) {
    case 'sluice':
      return ink(water ?? moat.water, 1, moat.edge, 0.8);
    case 'dam':
      return ink(moat.dam, 1, t.dark, 0.8);
    case 'glacis':
      return { ...glacis };
    case 'citadel':
      return ink(parch ? '#e6d6a8' : (inkP?.fill ?? '#d4c8a8'), 1, t.edge);
    case 'work':
    case 'bastion':
      return ink(parch ? '#e6d6a8' : t.fill, 1, t.edge);
    case 'chain':
      return ink(t.dark, 1, t.dark);
    case 'tower':
      return ink(t.tower, 1, t.dark);
    case 'gatehouse':
      return ink(t.gate, 1, t.dark);
    case 'attached':
      return parch ? ink('#4a3826', 1, parch.edge) : inkP ? ink('#6b5640', 1, inkP.edge) : ink(painted ? '#8a5c45' : '#7a6a58', 1, '#2e261d', 0.8);
    case 'gateRoof':
      return ink(undefined, 0, t.dark, 0.55);
  }
}
/** Curtain strokes: body (dark edge band, or the earth bank), light core, stakes, arcade. */
function curtainInk(d: WallDetail, look: CityPaletteLook): { body?: string; core?: string; stakes?: string; arcade: string } {
  const t = tone(d.family, look);
  if (d.stakes) return { body: d.bank ? (look.moat.earth ?? t.fill) : undefined, stakes: t.edge, arcade: t.edge };
  return { body: t.edge, core: t.fill, arcade: t.edge };
}
const SHADOW = '#16120a',
  SHADOW_ALPHA = 0.28;
const shadowShift = (mpp: number): Point => {
  const dx = Math.max(2.2, 1.1 * mpp);
  return { x: dx, y: 0.8 * dx };
};

// ---------------------------------------------------------------- Canvas 2D
export interface CityWallDraw {
  viewport: Box;
  mpp: number;
  lod: CityLod;
  palette: CityPalette;
  night?: boolean;
  /** Moat water (townWaterColour). */
  water?: string;
  /** The moats are dug in a 3D ground under this plan: no hachures, no near-view detail. */
  dug?: boolean;
}
/** Polygons of one category and family in one path, in draw order. */
type PolyGroups = Map<string, { cat: Cat; family: Family; path: Path2D }>;
interface CanvasCache {
  polys: PolyGroups;
  /** The moat's near-view detail, built when first drawn. */
  detail?: PolyGroups;
  solid: Path2D;
  closedSolid: Path2D;
  water: Path2D;
}
const canvasCache = new WeakMap<WallDetail, CanvasCache>();
function polyGroups(polys: readonly WallPoly[]): PolyGroups {
  const groups: PolyGroups = new Map();
  for (const p of polys) {
    const key = `${p.cat}|${p.family}`;
    let g = groups.get(key);
    if (!g) {
      g = { cat: p.cat, family: p.family, path: new Path2D() };
      groups.set(key, g);
    }
    shapePath(g.path, p.shape);
  }
  return groups;
}
function shapePath(path: Path2D, s: Shape): void {
  for (const ring of [s.outer, ...(s.holes ?? [])]) {
    if (!ring || ring.length < 3) continue;
    path.moveTo(ring[0].x, ring[0].y);
    for (let i = 1; i < ring.length; i++) path.lineTo(ring[i].x, ring[i].y);
    path.closePath();
  }
}
function linePath(path: Path2D, points: readonly Point[], closed: boolean): void {
  path.moveTo(points[0].x, points[0].y);
  for (let i = 1; i < points.length; i++) path.lineTo(points[i].x, points[i].y);
  if (closed) path.closePath();
}
function canvasOf(d: WallDetail): CanvasCache {
  let c = canvasCache.get(d);
  if (!c) {
    c = { polys: polyGroups(d.polys), solid: new Path2D(), closedSolid: new Path2D(), water: new Path2D() };
    for (const p of d.pieces) linePath(p.water ? c.water : p.closed ? c.closedSolid : c.solid, p.points, p.closed);
    canvasCache.set(d, c);
  }
  return c;
}
const overlaps = (a: Box, b: Box): boolean => a.minX <= b.maxX && a.maxX >= b.minX && a.minY <= b.maxY && a.maxY >= b.minY;
/** The structures (`ground` false) or the ground works: the moat, its near-view detail, then causeways, glacis, dams and sluices. */
function fillPolys(ctx: CanvasRenderingContext2D, d: WallDetail, o: CityWallDraw, look: CityPaletteLook, ground: boolean, painted: boolean): void {
  const c = canvasOf(d),
    base = [...c.polys.values()];
  if (!ground) fillGroups(ctx, o, look, painted, base, g => !isGround(g.cat));
  else {
    fillGroups(ctx, o, look, painted, base, g => isGround(g.cat) && !isGroundTop(g.cat));
    if (moatDetailDrawn(o.lod, o.dug)) fillGroups(ctx, o, look, painted, (c.detail ??= polyGroups(d.moatDetail())).values(), () => true);
    fillGroups(ctx, o, look, painted, base, g => isGroundTop(g.cat));
  }
}
function fillGroups(ctx: CanvasRenderingContext2D, o: CityWallDraw, look: CityPaletteLook, painted: boolean, groups: Iterable<{ cat: Cat; family: Family; path: Path2D }>, keep: (g: { cat: Cat }) => boolean): void {
  const px = o.mpp;
  for (const g of groups) {
    if (!keep(g) || !shown(g.cat, o.lod, g.family === 'stone' && !!look.stoneWall)) continue;
    const k = polyInk(g.cat, g.family, look, painted, o.water);
    if (o.night) {
      if (k.fill) k.fill = nightRoof(k.fill, !!look.engravedPlan);
      if (k.edge) k.edge = '#8194a9';
    }
    if (k.fill && k.fillAlpha > 0) {
      ctx.globalAlpha = k.fillAlpha;
      ctx.fillStyle = k.fill;
      ctx.fill(g.path, 'nonzero');
    }
    if (k.edge && k.edgeAlpha > 0) {
      ctx.globalAlpha = k.edgeAlpha;
      ctx.strokeStyle = k.edge;
      ctx.lineWidth = px * (look.engravedPlan ? 0.8 : 0.6);
      ctx.stroke(g.path);
    }
  }
  ctx.globalAlpha = 1;
}
/** Ditches and glacis, drawn under the streets (causeways stay visible); at the far level the moat's bed alone. */
export function drawCityWallGround(ctx: CanvasRenderingContext2D, scene: CityScene, o: CityWallDraw): void {
  const look = cityPaletteLook(o.palette),
    painted = !!look.naturalMaterials && !look.monochrome;
  for (const d of cityWallDetails(scene)) if (d && overlaps(d.box, o.viewport)) fillPolys(ctx, d, o, look, true, painted);
}
/** Curtains, outworks, towers, gatehouses and lean-tos of detailed walls. */
export function drawCityWalls(ctx: CanvasRenderingContext2D, scene: CityScene, o: CityWallDraw): void {
  const visible = cityWallDetails(scene).filter((d): d is WallDetail => !!d && overlaps(d.box, o.viewport));
  if (!visible.length) return;
  const px = o.mpp,
    far = o.lod === 'far',
    minPx = px * (far ? 1.6 : 2.4),
    look = cityPaletteLook(o.palette),
    painted = !!look.naturalMaterials && !look.monochrome;
  ctx.save();
  ctx.lineJoin = 'round';
  // Natural grounds: one ground shadow, south-east, under curtain and structures.
  if (painted && !far) {
    const s = shadowShift(px);
    ctx.save();
    ctx.translate(s.x, s.y);
    ctx.globalAlpha = SHADOW_ALPHA;
    ctx.strokeStyle = ctx.fillStyle = SHADOW;
    ctx.lineCap = 'butt';
    for (const d of visible) {
      const c = canvasOf(d);
      ctx.lineWidth = Math.max(d.width, minPx);
      ctx.stroke(c.solid);
      ctx.stroke(c.closedSolid);
      for (const g of c.polys.values()) if (CASTS.has(g.cat) && shown(g.cat, o.lod)) ctx.fill(g.path, 'nonzero');
    }
    ctx.restore();
  }
  for (const d of visible) {
    const c = canvasOf(d),
      k = curtainInk(d, look),
      body = Math.max(d.width, minPx);
    if (o.night) {
      k.body = '#8296aa';
      k.core = '#2c3e54';
      k.arcade = '#70869e';
      if (k.stakes) k.stakes = '#6b7b8a';
    }
    ctx.lineCap = 'butt';
    if (k.body) {
      ctx.strokeStyle = k.body;
      ctx.lineWidth = body;
      ctx.stroke(c.solid);
      ctx.stroke(c.closedSolid);
    }
    if (k.core && (!far || (d.family === 'stone' && look.stoneWall)) && d.width - 2 * d.edge > px * 0.5) {
      ctx.strokeStyle = k.core;
      ctx.lineWidth = d.width - 2 * d.edge;
      ctx.stroke(c.solid);
      ctx.stroke(c.closedSolid);
    }
    if (k.stakes) {
      ctx.strokeStyle = k.stakes;
      ctx.lineWidth = Math.max(d.family === 'hedge' ? 2 : 1.5, minPx);
      ctx.stroke(c.solid);
      ctx.stroke(c.closedSolid);
      ctx.stroke(c.water);
    } else {
      // Arcade over a water gate.
      ctx.strokeStyle = k.arcade;
      ctx.lineWidth = body;
      ctx.stroke(c.water);
    }
    fillPolys(ctx, d, o, look, false, painted);
  }
  ctx.restore();
}

// ---------------------------------------------------------------- WebGL2
/** Wall stroke instances for cityGl: legacy walls exactly as before (feature = wall
 * index), detailed walls as body / core / stakes / arcade instances (features
 * walls + 4i + k), so their colours stay in the per-feature tables. */
export function cityWallStrokes(scene: CityScene, origin: Point, previous?: { scene: CityScene; strokes: CityGlStrokes }): CityGlStrokes {
  const details = cityWallDetails(scene),
    n = scene.walls.length;
  const old = previous && cityWallDetails(previous.scene);
  return orderedStrokes(
    scene.walls.map((w, i) => {
      if (previous?.strokes.parts && previous.scene.walls[i] === w && old?.[i] === details[i] && (!details[i] || previous.scene.walls.length === n)) return previous.strokes.parts[i];
      return wallStrokeRecord(w, details[i], i, n, origin);
    }),
  );
}
function wallStrokeRecord(w: CityScene['walls'][number], d: WallDetail | undefined, i: number, n: number, origin: Point): ArrayBuffer {
  const segs = d ? d.pieces.reduce((t, p) => t + (p.points.length - (p.closed ? 0 : 1)) * 3, 0) : w.pieces.reduce((t, p) => t + Math.max(0, p.length - 1), 0);
  const buffer = new ArrayBuffer(Math.max(1, segs) * STROKE_STRIDE * 4),
    f = new Float32Array(buffer),
    u = new Uint32Array(buffer);
  let k = 0;
  const line = (points: readonly Point[], closed: boolean, width: number, minPx: number, feature: number, meta: number, butt: boolean): void => {
    let along = 0,
      first = -1,
      last = -1;
    const m = closed ? points.length : points.length - 1;
    for (let s = 0; s < m; s++) {
      const a = points[s],
        b = points[(s + 1) % points.length],
        len = dist(a, b);
      if (!(len > 1e-4)) continue;
      if (first < 0) first = k;
      last = k;
      const j = k++ * STROKE_STRIDE;
      f[j] = a.x - origin.x;
      f[j + 1] = a.y - origin.y;
      f[j + 2] = b.x - origin.x;
      f[j + 3] = b.y - origin.y;
      f[j + 4] = width;
      f[j + 5] = minPx;
      f[j + 6] = along;
      u[j + 7] = feature;
      u[j + 8] = meta;
      along += len;
    }
    if (butt && first >= 0) {
      u[first * STROKE_STRIDE + 8] |= META.buttStart;
      u[last * STROKE_STRIDE + 8] |= META.buttEnd;
    }
  };

  if (!d) {
    const palisade = w.kind === 'palisade';
    for (const p of w.pieces) line(p, false, palisade ? 2 : 3.5, 2.4, i, 0, true);
  } else {
    const f0 = n + 4 * i;
    for (const p of d.pieces) {
      if (p.water) {
        line(p.points, false, d.stakes ? 1.5 : d.width, 2.4, f0 + 3, 0, true);
        continue;
      }
      if (!d.stakes || d.bank) line(p.points, p.closed, d.width, 2.4, f0, 0, !p.closed);
      // Light core without a pixel floor: a solid band when small, a double line when large.
      if (!d.stakes) line(p.points, p.closed, (d.width - 2 * d.edge) / 0.45, 0, f0 + 1, 0, !p.closed);
      else line(p.points, p.closed, d.family === 'hedge' ? 2 : 1.5, d.bank ? 2 : 2.4, f0 + 2, 0, !p.closed);
    }
  }
  return buffer.slice(0, k * STROKE_STRIDE * 4);
}
const rgbOf = (hex: string): [number, number, number] => {
  const v = parseInt(hex.slice(1), 16);
  return [(v >> 16) & 255, (v >> 8) & 255, v & 255];
};
/** Outer / inner colour tables of cityWallStrokes, and the legacy tower colours. */
export function cityWallColors(scene: CityScene, palette: CityPalette, night = false): { outer: Uint8Array; inner: Uint8Array; tower: [string, string] } {
  const details = cityWallDetails(scene),
    n = scene.walls.length,
    size = Math.max(1, n * 5);
  const outer = new Uint8Array(size * 4),
    inner = new Uint8Array(size * 4),
    look = cityPaletteLook(palette),
    parchment = !!look.engravedPlan;
  const put = (t: Uint8Array, i: number, c: string | undefined): void => {
    if (!c) return;
    const [r, g, b] = rgbOf(night ? nightRoof(c, parchment) : c);
    t.set([r, g, b, 255], i * 4);
  };
  scene.walls.forEach((w, i) => {
    const d = details[i];
    if (!d) {
      const palisade = w.kind === 'palisade';
      put(outer, i, palisade ? '#72533a' : (look.stoneWall?.edge ?? (parchment ? '#3b2c1c' : '#4b443b')));
      put(inner, i, palisade ? undefined : (look.stoneWall?.fill ?? (parchment ? '#6b5540' : '#b6a793')));
      return;
    }
    const k = curtainInk(d, look),
      f0 = n + 4 * i;
    put(outer, f0, k.body);
    put(inner, f0 + 1, k.core);
    put(outer, f0 + 2, k.stakes);
    put(outer, f0 + 3, k.arcade);
  });
  const tower: [string, string] = [look.stoneWall?.tower ?? (parchment ? '#4e3b28' : '#5a5248'), look.stoneWall?.dark ?? (parchment ? '#3b2c1c' : '#2f2a24')];
  return { outer, inner, tower: night ? [nightRoof(tower[0], parchment), nightRoof(tower[1], parchment)] : tower };
}

const WALL_VS = `#version 300 es
layout(location = 0) in vec2 aPos;
layout(location = 1) in uint aClass;
uniform vec4 uView; uniform int uLines;
uniform vec4 uFill[120]; uniform vec4 uEdge[120];
out vec4 vColor;
void main() {
  int c = int(aClass);
  vec4 color = uLines == 1 ? uEdge[c] : uFill[c];
  bool visible = color.a > 0.0;
  vColor = color;
  gl_Position = visible ? vec4(aPos * uView.xy + uView.zw, 0.0, 1.0) : vec4(2.0, 2.0, 2.0, 1.0);
}`;
const WALL_FS = `#version 300 es
precision mediump float;
in vec4 vColor;
out vec4 outColor;
void main() { outColor = vec4(vColor.rgb * vColor.a, vColor.a); }`;
/** Fill and edge colours are uniforms: twice this many vectors, under the 256 a WebGL2 vertex shader is sure to have. */
const MAX_CLASSES = 120;

interface WallMesh {
  positions: Float32Array;
  classes: Uint8Array;
  triangles: Uint32Array;
  lines: Uint32Array;
  classes_: Array<{ cat: Cat; family: Family }>;
  /** Index ranges (elements): the moat of the far level, the ground under the moat detail, the ground over it (causeways,
   * glacis, dams, sluices), the wall structures and their outlines. */
  far: Range;
  ground: Range;
  top: Range;
  works: Range;
  farEdges: Range;
  edges: Range;
}
type Range = [number, number];
type MeshSection = 'far' | 'ground' | 'top' | 'works';
/** Collects polygons into one triangle mesh, section by section; polygons with `lines` also get their outline as line pairs. */
function meshBuilder(origin: Point) {
  const pos: number[] = [],
    cls: number[] = [],
    tri: number[] = [],
    lin: number[] = [],
    classes: WallMesh['classes_'] = [],
    classIndex = new Map<string, number>();
  const classOf = (cat: Cat, family: Family): number => {
    const key = `${cat}|${family}`;
    let c = classIndex.get(key);
    if (c === undefined) {
      c = Math.min(MAX_CLASSES - 1, classes.length);
      if (classes.length < MAX_CLASSES) classes.push({ cat, family });
      classIndex.set(key, c);
    }
    return c;
  };
  const polygon = (s: Shape, cls_: number, lines: boolean): void => {
    const rings = [s.outer, ...(s.holes ?? [])].filter(r => r && r.length >= 3),
      v0 = pos.length / 2,
      flat: number[] = [],
      holes: number[] = [];
    for (const ring of rings) {
      if (flat.length) holes.push(flat.length / 2);
      const closed = ring.length > 3 && ring[0].x === ring[ring.length - 1].x && ring[0].y === ring[ring.length - 1].y,
        m = closed ? ring.length - 1 : ring.length,
        r0 = flat.length / 2;
      for (let i = 0; i < m; i++) flat.push(ring[i].x - origin.x, ring[i].y - origin.y);
      if (lines) for (let i = 0; i < m; i++) lin.push(v0 + r0 + i, v0 + r0 + ((i + 1) % m));
    }
    if (!flat.length) return;
    pos.push(...flat);
    for (let i = 0; i < flat.length / 2; i++) cls.push(cls_);
    for (const t of earcut(flat, holes)) tri.push(v0 + t);
  };
  const ranges: Record<MeshSection, Range> = { far: [0, 0], ground: [0, 0], top: [0, 0], works: [0, 0] },
    lineMarks = { far: 0, edges: 0 };
  return {
    classOf,
    polygon,
    section(name: MeshSection, fill: () => void): void {
      const a = tri.length;
      fill();
      ranges[name] = [a, tri.length];
    },
    /** The lines so far are the far moat's. */
    markFar(): void {
      lineMarks.far = lin.length;
    },
    /** The lines from now on are the structures'. */
    markEdges(): void {
      lineMarks.edges = lin.length;
    },
    mesh: (): WallMesh => ({ positions: new Float32Array(pos), classes: new Uint8Array(cls), triangles: new Uint32Array(tri), lines: new Uint32Array(lin), classes_: classes, ...ranges, farEdges: [0, lineMarks.far], edges: [lineMarks.edges, lin.length] }),
  };
}
/** Structures of the detailed walls as one triangle mesh; the moat's far and mid levels. */
function cityWallMesh(scene: CityScene, origin: Point): WallMesh | undefined {
  const details = cityWallDetails(scene).filter((d): d is WallDetail => !!d);
  if (!details.length) return undefined;
  const b = meshBuilder(origin),
    ground = (keep: (cat: Cat) => boolean): void => {
      for (const d of details) for (const p of d.polys) if (isGround(p.cat) && keep(p.cat)) b.polygon(p.shape, b.classOf(p.cat, p.family), isFarMoat(p.cat));
    };
  b.section('far', () => ground(isFarMoat));
  b.markFar();
  b.section('ground', () => ground(cat => !isFarMoat(cat) && !isGroundTop(cat)));
  b.section('top', () => ground(cat => !isFarMoat(cat) && isGroundTop(cat)));
  b.markEdges();
  b.section('works', () => {
    for (const casts of [true, false]) {
      for (const d of details) for (const p of d.polys) if (!isGround(p.cat) && CASTS.has(p.cat) === casts) b.polygon(p.shape, b.classOf(p.cat, p.family), true);
    }
  });
  return b.mesh();
}
/** The moat's near-view detail of the detailed walls as a mesh of its own (`ground` range), built on the first near view. */
function cityWallDetailMesh(scene: CityScene, origin: Point): WallMesh | undefined {
  const details = cityWallDetails(scene).filter((d): d is WallDetail => !!d),
    b = meshBuilder(origin);
  b.section('ground', () => {
    for (const d of details) for (const p of d.moatDetail()) b.polygon(p.shape, b.classOf(p.cat, p.family), false);
  });
  const mesh = b.mesh();
  return mesh.triangles.length ? mesh : undefined;
}

interface CityGlWallDraw {
  view: number[];
  lod: CityLod;
  palette: CityPalette;
  enabled: boolean;
  night?: boolean;
  /** Moat water (townWaterColour). */
  water?: string;
  /** The moats are dug in a 3D ground under this plan: no near-view detail (CityWallDraw.dug). */
  dug?: boolean;
}
export interface CityGlWalls {
  upload(scene: CityScene | undefined, origin: Point): void;
  ready(lod: CityLod, dug: boolean | undefined, enabled: boolean): boolean;
  prepare(lod: CityLod, dug: boolean | undefined, enabled: boolean): void;
  /** Ditches and glacis before streets, wall structures after the curtain strokes. */
  draw(pass: 'ground' | 'works', o: CityGlWallDraw): number;
  readonly bytes: number;
  dispose(): void;
}
/** A wall mesh on the GPU with its colour tables (one per mesh: each has its own classes). */
interface Gpu {
  mesh: WallMesh;
  vao: WebGLVertexArrayObject;
  buffers: WebGLBuffer[];
  bytes: number;
  fills: Float32Array;
  edges: Float32Array;
}
/** GPU side of the detailed walls: one VAO (and one for the moat detail of the near views), one small program, a few draw calls a frame. */
export function createCityGlWalls(gl: WebGL2RenderingContext): CityGlWalls {
  const compile = (type: number, src: string): WebGLShader => {
    const s = gl.createShader(type)!;
    gl.shaderSource(s, src);
    gl.compileShader(s);
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(`cityWalls shader: ${gl.getShaderInfoLog(s)}`);
    return s;
  };
  const program = gl.createProgram()!;
  for (const [t, s] of [
    [gl.VERTEX_SHADER, WALL_VS],
    [gl.FRAGMENT_SHADER, WALL_FS],
  ] as const) {
    const sh = compile(t, s);
    gl.attachShader(program, sh);
    gl.deleteShader(sh);
  }
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw new Error(`cityWalls link: ${gl.getProgramInfoLog(program)}`);
  const u = Object.fromEntries(['uView', 'uLines', 'uFill', 'uEdge'].map(n => [n, gl.getUniformLocation(program, n === 'uFill' || n === 'uEdge' ? `${n}[0]` : n)]));
  let main: Gpu | undefined,
    // The moat's near-view detail: built and sent on the first near view of the uploaded scene.
    detail: Gpu | undefined,
    uploaded: { scene: CityScene; origin: Point } | undefined,
    colorKey = '';
  const send = (mesh: WallMesh): Gpu => {
    const g: Gpu = { mesh, vao: gl.createVertexArray()!, buffers: [], bytes: 0, fills: new Float32Array(MAX_CLASSES * 4), edges: new Float32Array(MAX_CLASSES * 4) };
    const buffer = (target: number, data: ArrayBufferView): void => {
      const b = gl.createBuffer()!;
      gl.bindBuffer(target, b);
      gl.bufferData(target, data, gl.STATIC_DRAW);
      g.buffers.push(b);
      g.bytes += data.byteLength;
    };
    gl.bindVertexArray(g.vao);
    buffer(gl.ARRAY_BUFFER, mesh.positions);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    buffer(gl.ARRAY_BUFFER, mesh.classes);
    gl.enableVertexAttribArray(1);
    gl.vertexAttribIPointer(1, 1, gl.UNSIGNED_BYTE, 0, 0);
    // One element buffer: triangles, then line pairs.
    const all = new Uint32Array(mesh.triangles.length + mesh.lines.length);
    all.set(mesh.triangles);
    all.set(mesh.lines, mesh.triangles.length);
    buffer(gl.ELEMENT_ARRAY_BUFFER, all);
    gl.bindVertexArray(null);
    return g;
  };
  const free = (g: Gpu | undefined): void => {
    if (!g) return;
    g.buffers.forEach(b => gl.deleteBuffer(b));
    gl.deleteVertexArray(g.vao);
  };
  const release = (): void => {
    free(main);
    free(detail);
    main = detail = uploaded = undefined;
  };
  const paintTables = (g: Gpu, o: CityGlWallDraw, look: CityPaletteLook): void => {
    g.fills.fill(0);
    g.edges.fill(0);
    g.mesh.classes_.forEach((c, i) => {
      if (!shown(c.cat, o.lod, c.family === 'stone' && !!look.stoneWall)) return;
      const k = polyInk(c.cat, c.family, look, false, o.water);
      if (k.fill && k.fillAlpha > 0) {
        const [r, gr, b] = rgbOf(o.night && k.fill !== o.water ? nightRoof(k.fill, !!look.engravedPlan) : k.fill);
        g.fills.set([r / 255, gr / 255, b / 255, k.fillAlpha], i * 4);
      }
      if (k.edge && k.edgeAlpha > 0) {
        const [r, gr, b] = rgbOf(o.night ? nightRoof(k.edge, !!look.engravedPlan) : k.edge);
        g.edges.set([r / 255, gr / 255, b / 255, k.edgeAlpha], i * 4);
      }
    });
  };
  const colors = (o: CityGlWallDraw): void => {
    const key = `${o.palette}|${o.lod}|${o.water}|${Number(!!o.night)}|${mapSeasonKey()}|${detail ? 1 : 0}`;
    if (key === colorKey || !main) return;
    colorKey = key;
    const look = cityPaletteLook(o.palette);
    paintTables(main, o, look);
    if (detail) paintTables(detail, o, look);
  };
  return {
    upload(scene, origin) {
      release();
      colorKey = '';
      const mesh = scene && cityWallMesh(scene, origin);
      if (!mesh) return;
      main = send(mesh);
      uploaded = { scene: scene!, origin };
    },
    ready(lod, dug, enabled) {
      return !enabled || !main || !uploaded || !moatDetailDrawn(lod, dug);
    },
    prepare(lod, dug, enabled) {
      if (!enabled || !main || !uploaded || !moatDetailDrawn(lod, dug)) return;
      const mesh = cityWallDetailMesh(uploaded.scene, uploaded.origin);
      if (mesh) detail = send(mesh);
      uploaded = undefined;
    },
    draw(pass, o) {
      if (!main || !o.enabled) return 0;
      const near = moatDetailDrawn(o.lod, o.dug);
      colors(o);
      gl.useProgram(program);
      gl.uniform4fv(u.uView, o.view);
      gl.uniform1i(u.uLines, 0);
      let calls = 0;
      const bind = (g: Gpu): void => {
        gl.bindVertexArray(g.vao);
        gl.uniform4fv(u.uFill, g.fills);
        gl.uniform4fv(u.uEdge, g.edges);
      };
      const tris = (r: Range): void => {
        if (r[1] > r[0]) {
          gl.drawElements(gl.TRIANGLES, r[1] - r[0], gl.UNSIGNED_INT, r[0] * 4);
          calls++;
        }
      };
      const lines = (g: Gpu, [a, b]: Range): void => {
        if (b <= a) return;
        gl.uniform1i(u.uLines, 1);
        gl.drawElements(gl.LINES, b - a, gl.UNSIGNED_INT, (g.mesh.triangles.length + a) * 4);
        gl.uniform1i(u.uLines, 0);
        calls++;
      };
      const m = main.mesh;
      bind(main);
      if (pass === 'ground' && o.lod === 'far') {
        // The far level: the moat's bed alone, outlined on the engraved plans.
        tris(m.far);
        lines(main, m.farEdges);
      } else if (pass === 'ground') {
        tris(m.ground);
        if (detail && near) {
          bind(detail);
          tris(detail.mesh.ground);
          bind(main);
        }
        tris(m.top);
      } else {
        tris(m.works);
        lines(main, m.edges);
      }
      gl.bindVertexArray(null);
      return calls;
    },
    get bytes() {
      return (main?.bytes ?? 0) + (detail?.bytes ?? 0);
    },
    dispose() {
      release();
      gl.deleteProgram(program);
    },
  };
}

// ---------------------------------------------------------------- SVG
export interface CityWallSvgPart {
  d: string;
  fill: string;
  stroke: string;
  width: number;
  opacity?: number;
}
const svgCache = new WeakMap<Enclosure, Map<string, CityWallSvgPart[]>>();
const f2 = (v: number): string => (Math.round(v * 100) / 100).toString();
const svgShape = (s: Shape): string =>
  [s.outer, ...(s.holes ?? [])]
    .filter(r => r && r.length >= 3)
    .map(r => `M${r.map(p => `${f2(p.x)} ${f2(p.y)}`).join('L')}Z`)
    .join('');
/** SVG paths (world units) of a detailed enclosure, in draw order; undefined = legacy. */
export function cityWallSvg(e: Enclosure, palette: CityPalette): CityWallSvgPart[] | undefined {
  const d = wallDetail(e);
  if (!d) return undefined;
  let byPalette = svgCache.get(e);
  if (!byPalette) {
    byPalette = new Map();
    svgCache.set(e, byPalette);
  }
  let parts = byPalette.get(palette);
  if (parts) return parts;
  parts = [];
  const look = cityPaletteLook(palette);
  const polys = (ground: boolean): void => {
    // The polygons are in draw order: so are their categories. The moat shows its standard-view level.
    for (const cat of new Set(d.polys.map(p => p.cat))) {
      if (isGround(cat) !== ground || (isMoat(cat) && !shown(cat, 'mid'))) continue;
      const of = d.polys.filter(p => p.cat === cat),
        families = [...new Set(of.map(p => p.family))];
      for (const family of families) {
        const k = polyInk(cat, family, look, false),
          path = of
            .filter(p => p.family === family)
            .map(p => svgShape(p.shape))
            .join('');
        if (path) parts!.push({ d: path, fill: k.fill ?? 'none', stroke: k.edge ?? 'none', width: 0.3, opacity: k.fill ? k.fillAlpha : k.edgeAlpha });
      }
    }
  };
  const lines = (water: boolean): string =>
    d.pieces
      .filter(p => p.water === water)
      .map(p => `M${p.points.map(q => `${f2(q.x)} ${f2(q.y)}`).join('L')}${p.closed ? 'Z' : ''}`)
      .join('');
  polys(true);
  const k = curtainInk(d, look),
    solid = lines(false),
    water = lines(true);
  if (k.body && solid) parts.push({ d: solid, fill: 'none', stroke: k.body, width: d.width });
  if (k.core && solid) parts.push({ d: solid, fill: 'none', stroke: k.core, width: Math.max(0.4, d.width - 2 * d.edge) });
  if (k.stakes) {
    const all = solid + water;
    if (all) parts.push({ d: all, fill: 'none', stroke: k.stakes, width: d.family === 'hedge' ? 2 : 1.5 });
  } else if (water) parts.push({ d: water, fill: 'none', stroke: k.arcade, width: d.width });
  polys(false);
  byPalette.set(palette, parts);
  return parts;
}
