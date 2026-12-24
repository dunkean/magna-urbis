/** Shared screen-space typography and the single source-to-group table. */
import { paintSettlementIcon } from './settlementIcon';
import { mapDrawing } from './style';
import type { NameKind } from '../gen/names/types';
import type { MapLabel, PlacedMapLabel } from './mapLabels';
import { applyLabelTypography, fontString, kindStyles, type KindStyle, type LabelTypography } from './labelStyles';
import type { Palette } from './styles';
import type { CityScene } from './city/model/contract';
import { authoredProper } from '../gen/names/roots';
import { Rng } from '../gen/core/rng';
import { resolveToponymProfile } from '../gen/names/profiles';
import { CULTURAL_TERMS } from '../gen/names/syntax';
import { presentName } from '../gen/names/displayNames';

export const TEXT_GROUPS = ['places', 'water', 'nature', 'countryside', 'city', 'landmarks', 'pins'] as const;
export type TextGroup = (typeof TEXT_GROUPS)[number];
export const NAME_LEVELS = ['places', 'rivers', 'water', 'nature', 'districts', 'streets', 'buildings', 'landmarks', 'pins'] as const;
export type NameLevel = (typeof NAME_LEVELS)[number];
export type CategoryTypography = Partial<Record<NameLevel, LabelTypography>>;
const levelDefaults: Record<NameLevel, number> = { places: 70, rivers: 55, water: 70, nature: 55, districts: 0, streets: 30, buildings: 0, landmarks: 1, pins: 0 };
const quietLimits: Partial<Record<NameLevel, number>> = { places: 10, rivers: 8, water: 6, nature: 8, streets: 3, landmarks: 1 };
export const TEXT_AMOUNTS = ['few', 'normal', 'many', 'all'] as const;
type TextAmount = (typeof TEXT_AMOUNTS)[number];
/** One simple control scales every category; 'all' shows every candidate (collisions still apply). */
const amountFactor: Record<TextAmount, number> = { few: 0.6, normal: 1, many: 1.45, all: Infinity };
export interface TextSettings {
  /** A picture larger than a screen: its names are written, chosen and spaced as on a view that many times smaller. */
  enlarged?: number;
  visible: boolean;
  groups: Record<TextGroup, boolean>;
  look: 'inherit' | 'serif' | 'sans';
  size: number;
  density: 'low' | 'normal' | 'high';
  halo: 'inherit' | 'strong';
  /** 0 = none, 1 = principal feature, 100 = every candidate (collisions still apply). */ levels?: Partial<Record<NameLevel, number>>;
  amount?: TextAmount;
}
const TEXT_SOURCE_GROUP: Record<NameKind | 'district' | 'landmark' | 'rpg' | 'site', TextGroup> = {
  town: 'places',
  village: 'places',
  sea: 'water',
  lake: 'water',
  cove: 'water',
  river: 'water',
  hill: 'nature',
  peak: 'nature',
  island: 'nature',
  forest: 'nature',
  field: 'nature',
  farm: 'countryside',
  road: 'countryside',
  bridge: 'countryside',
  quarter: 'city',
  street: 'city',
  square: 'city',
  district: 'city',
  castle: 'landmarks',
  church: 'landmarks',
  gate: 'landmarks',
  landmark: 'landmarks',
  building: 'landmarks',
  rpg: 'pins',
  site: 'pins',
};
export function defaultText(overrides: Partial<TextSettings> = {}): TextSettings {
  return { visible: true, groups: { places: true, water: true, nature: true, countryside: true, city: true, landmarks: true, pins: true }, look: 'inherit', size: 1, density: 'normal', halo: 'inherit', levels: { ...levelDefaults }, ...overrides };
}
export const DEFAULT_TEXT = defaultText();
export function nameLevel(kind: string): NameLevel {
  if (kind === 'population') return 'places';
  if (['town', 'village', 'farm'].includes(kind)) return 'places';
  if (kind === 'river') return 'rivers';
  if (['lake', 'sea', 'cove'].includes(kind)) return 'water';
  if (['forest', 'hill', 'peak', 'island', 'field'].includes(kind)) return 'nature';
  if (['district', 'quarter'].includes(kind)) return 'districts';
  if (['street', 'road', 'bridge'].includes(kind)) return 'streets';
  if (kind === 'building') return 'buildings';
  if (kind === 'site' || kind === 'free' || kind.startsWith('rpg:')) return 'pins';
  return 'landmarks';
}
export function nameLevelValue(text: Readonly<TextSettings>, category: NameLevel): number {
  return text.levels?.[category] ?? levelDefaults[category];
}
/** The level actually applied: the category level scaled by the global amount. */
function effectiveNameLevel(text: Readonly<TextSettings>, category: NameLevel): number {
  const level = nameLevelValue(text, category);
  if (level <= 0) return 0;
  return Math.min(100, Math.round(level * amountFactor[text.amount ?? 'normal']));
}
/** Same text in the same town and category is one map feature for the reader: show it once. */
const duplicateKey = (l: MapLabel): string => `${l.scope ?? ''}|${l.text.trim().toLocaleLowerCase()}`;
/** Town features repeat generic names (gates, craft streets); natural features legitimately share theirs along a river or across a region. */
const DEDUPLICATED: ReadonlySet<NameLevel> = new Set(['districts', 'streets', 'buildings', 'landmarks']);
/** Monotone selection by semantic importance, then size, then stable id. Never random sampling. */
export function selectNameLevels(labels: MapLabel[], text: Readonly<TextSettings>): MapLabel[] {
  const selected = new Set<MapLabel>(labels.filter(l => l.manual));
  for (const category of NAME_LEVELS) {
    const level = effectiveNameLevel(text, category);
    if (level <= 0) continue;
    const sorted = labels.filter(l => !l.manual && nameLevel(l.kind) === category).sort((a, b) => (a.detail ?? defaultDetail(a)) - (b.detail ?? defaultDetail(b)) || labelExtent(b) - labelExtent(a) || a.id.localeCompare(b.id));
    const seen = new Set<string>(),
      scopes = new Map<string, MapLabel[]>();
    for (const l of sorted) {
      const key = duplicateKey(l);
      if (DEDUPLICATED.has(category) && l.text.trim()) {
        if (seen.has(key)) continue;
        seen.add(key);
      }
      const scope = DEDUPLICATED.has(category) ? (l.scope ?? 'main') : '';
      let candidates = scopes.get(scope);
      if (!candidates) scopes.set(scope, (candidates = []));
      candidates.push(l);
    }
    for (const candidates of scopes.values()) {
      // The first step shows only the most important object; every further step adds candidates.
      let count = level >= 100 ? candidates.length : Math.min(candidates.length, 1 + Math.floor((candidates.length - 1) * Math.pow((level - 1) / 99, 2)));
      if (category === 'streets' && level >= 10) count = Math.max(count, Math.min(3, candidates.length));
      if (level <= levelDefaults[category] && text.amount !== 'all') count = Math.min(count, quietLimits[category] ?? Infinity);
      for (let i = 0; i < count; i++) selected.add(candidates[i]);
      // Major settlements stay readable; the quiet budget mainly limits hamlets and localities.
      if (category === 'places' && level > 1) for (const label of candidates) if (label.kind === 'town' || (label.kind === 'village' && (label.detail ?? defaultDetail(label)) <= 0.35)) selected.add(label);
    }
  }
  return labels.filter(l => selected.has(l));
}
function defaultDetail(l: MapLabel): number {
  if (l.kind === 'town' || l.kind === 'sea') return 0;
  if (l.kind === 'village') return 0.2 + (l.rank ?? 1) * 0.15;
  if (l.kind === 'farm' || l.kind === 'building') return 0.95;
  if (l.kind === 'river') return (l.rank ?? 3) / 10;
  if (l.kind === 'street' || l.kind === 'road') return (l.rank ?? 3) / 5;
  if (l.kind === 'gate') return 0.6;
  if (l.kind === 'square') return 0.5;
  return 0.4;
}
function labelExtent(l: MapLabel): number {
  return l.path?.reduce((n, p, i, ps) => n + (i ? Math.hypot(p.x - ps[i - 1].x, p.y - ps[i - 1].y) : 0), 0) ?? l.span ?? 0;
}
function textGroup(kind: string): TextGroup {
  if (kind === 'population') return 'places';
  return TEXT_SOURCE_GROUP[kind.startsWith('rpg:') ? 'rpg' : (kind as keyof typeof TEXT_SOURCE_GROUP)] ?? 'landmarks';
}
export function textFamily(text: Readonly<TextSettings>, pal: Palette): string {
  return text.look === 'serif' ? "Georgia, 'Times New Roman', serif" : text.look === 'sans' ? 'Verdana, Arial, sans-serif' : pal.fontFamily;
}
export function textStyle(st: KindStyle, text: Readonly<TextSettings>, pal: Palette): KindStyle {
  const ink = mapDrawing(pal).labelInk,
    strong = text.halo === 'strong',
    density = text.density === 'low' ? 1.5 : text.density === 'high' ? 0.65 : 1,
    enlarged = text.enlarged ?? 1,
    size = text.size * enlarged;
  return {
    ...st,
    family: textFamily(text, pal),
    color: ink?.color ?? (strong ? '#26342f' : st.color),
    halo: ink?.halo ?? (strong ? '#fff9e9' : pal.lab.halo),
    haloOpacity: ink?.haloOpacity ?? (strong ? 0.96 : pal.lab.haloOp),
    haloWidth: strong ? 0.36 : 0.26,
    sizeM: st.sizeM * size,
    minPx: st.minPx * size,
    maxPx: st.maxPx * size,
    minScale: st.minScale * density * enlarged,
    maxScale: (st.maxScale / density) * enlarged,
  };
}
export function styleTextLabels(labels: MapLabel[], text: Readonly<TextSettings>, pal: Palette, categoryTypography?: CategoryTypography): MapLabel[] {
  if (!text.visible) return [];
  // Author labels are explicit choices: group toggles and importance levels never hide them.
  return selectNameLevels(
    labels.filter(l => l.author || text.groups[textGroup(l.kind)]),
    text,
  ).map(l => ({ ...l, st: applyLabelTypography(textStyle(l.st, text, pal), categoryTypography?.[nameLevel(l.category ?? l.kind)], l.typography) }));
}
export function textPlacement(text: Readonly<TextSettings>): { maxLabels: number; pad: number } {
  return { maxLabels: text.density === 'low' ? 100 : text.density === 'high' ? 480 : 320, pad: text.density === 'low' ? 6 : text.density === 'high' ? 1.5 : 2.5 };
}
const cityCache = new WeakMap<CityScene, { key: string; labels: MapLabel[] }>();
export function cityTextLabels(scene: CityScene, text: Readonly<TextSettings>, pal: Palette, world?: Pick<import('./mapLabels').MapLabelWorld, 'names' | 'mapAnnotations'>): MapLabel[] {
  if (world?.names?.nativeManaged) return [];
  const presentation = world?.names?.presentation ?? { mode: 'localized' as const, language: 'en' as const };
  const key = JSON.stringify([text, pal.name, pal.ink, pal.lab, presentation, world?.mapAnnotations?.typography]);
  const old = cityCache.get(scene);
  if (old?.key === key) return old.labels;
  const styles = kindStyles(pal.name, pal),
    labels: MapLabel[] = [];
  for (const d of scene.districts)
    if (d.anchor && (d.role || d.label)) {
      const culture = scene.layouts[d.layout]?.culture ?? 'european-organic',
        profile = resolveToponymProfile(culture),
        terms = CULTURAL_TERMS[profile.id];
      const record = authoredProper(profile, 'place', new Rng(scene.layouts[d.layout]?.key ?? 'city').fork(`district:${d.id}`));
      const cultural = terms.order === 'prefix' ? `${terms.ward} ${record.proper}` : `${record.proper} ${terms.ward}`;
      labels.push({
        id: `district:${d.layout}:${d.id}`,
        kind: 'district',
        text: presentName({ kind: 'quarter', proper: record.proper, cultural, opaque: false, profile: profile.id }, presentation),
        ...d.anchor,
        st: { ...styles.quarter, shape: 'point', minScale: 0.09, maxScale: Infinity, stretch: 0 },
      });
    }
  for (const l of scene.landmarks) {
    const culture = scene.layouts[0]?.culture ?? 'european-organic',
      profile = resolveToponymProfile(culture);
    const record = authoredProper(profile, 'place', new Rng(scene.layouts[0]?.key ?? 'city').fork(`landmark:${l.point.x},${l.point.y}`));
    const terms = CULTURAL_TERMS[profile.id],
      role = l.family === 'defence' ? 'defence.castle' : l.family === 'worship' ? 'worship.shrine' : l.family === 'commerce' ? 'commerce.market' : 'civic.hall';
    const term = l.family === 'worship' ? terms.worship : l.family === 'defence' ? terms.castle : terms.square,
      cultural = terms.order === 'prefix' ? `${term} ${record.proper}` : `${record.proper} ${term}`;
    labels.push({
      id: `landmark:${labels.length}`,
      kind: 'landmark',
      text: presentName({ kind: 'building', proper: record.proper, cultural, opaque: false, role, profile: profile.id }, presentation),
      ...l.point,
      st: { ...styles.church, symbol: undefined, minScale: 0.3, maxScale: Infinity },
    });
  }
  const result = styleTextLabels(labels, text, pal, world?.mapAnnotations?.typography);
  cityCache.set(scene, { key, labels: result });
  return result;
}

const curvedHalos = new Map<string, { canvas: OffscreenCanvas | HTMLCanvasElement; x: number; y: number; w: number; h: number }>();
/** Rasterize before rotation: Chrome's deferred strokeText tessellation can leave long stray edges on a composited map. */
function curvedHalo(ctx: CanvasRenderingContext2D, ch: string): void {
  // Node render tests supply only a drawing context; browsers always have a surface for the rasterized halo.
  if (typeof OffscreenCanvas === 'undefined' && typeof document === 'undefined') {
    ctx.strokeText(ch, 0, 0);
    return;
  }
  const t = ctx.getTransform(),
    density = Math.max(2, Math.round(Math.hypot(t.a, t.b) * 100) / 100),
    key = JSON.stringify([ch, ctx.font, ctx.lineWidth, ctx.strokeStyle, density]);
  let glyph = curvedHalos.get(key);
  if (!glyph) {
    const m = ctx.measureText(ch),
      pad = ctx.lineWidth / 2 + 2 / density;
    const x = Math.floor((-m.actualBoundingBoxLeft - pad) * density) / density,
      y = Math.floor((-m.actualBoundingBoxAscent - pad) * density) / density;
    const width = Math.max(1, Math.ceil((m.actualBoundingBoxRight + pad - x) * density)),
      height = Math.max(1, Math.ceil((m.actualBoundingBoxDescent + pad - y) * density));
    const canvas = typeof OffscreenCanvas !== 'undefined' ? new OffscreenCanvas(width, height) : Object.assign(document.createElement('canvas'), { width, height });
    const c = canvas.getContext('2d', { willReadFrequently: true }) as CanvasRenderingContext2D;
    c.setTransform(density, 0, 0, density, -x * density, -y * density);
    c.font = ctx.font;
    c.direction = ctx.direction;
    c.textAlign = 'center';
    c.textBaseline = 'middle';
    c.lineJoin = 'round';
    c.lineWidth = ctx.lineWidth;
    c.strokeStyle = ctx.strokeStyle;
    c.strokeText(ch, 0, 0);
    glyph = { canvas, x, y, w: width / density, h: height / density };
    if (curvedHalos.size >= 512) curvedHalos.delete(curvedHalos.keys().next().value!);
    curvedHalos.set(key, glyph);
  }
  ctx.drawImage(glyph.canvas, glyph.x, glyph.y, glyph.w, glyph.h);
}

export function drawMapLabels(ctx: CanvasRenderingContext2D, placed: PlacedMapLabel[], pal: Palette, family: string): void {
  ctx.lineJoin = 'round';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  for (const pl of placed) {
    const st = pl.label.st;
    const halo = Math.max(2.4, pl.size * (st.haloWidth ?? 0.26));
    const curved = pl.glyphs.some(g => g.a !== 0);
    for (const pass of [0, 1] as const) {
      ctx.globalAlpha = (pl.opacity ?? 1) * (pass === 0 ? (st.haloOpacity ?? pal.lab.haloOp) : 1);
      ctx.strokeStyle = st.halo ?? pal.lab.halo;
      ctx.fillStyle = st.color;
      ctx.lineWidth = halo;
      let lastSize = -1;
      for (const g of pl.glyphs) {
        if (g.ch === ' ') continue;
        if (g.size !== lastSize) {
          ctx.font = fontString(st, Math.round(g.size * 10) / 10, st.family ?? family);
          lastSize = g.size;
        }
        ctx.direction = /[\u0590-\u08ff]/u.test(g.ch) ? 'rtl' : 'ltr';
        if (curved) {
          ctx.save();
          ctx.translate(g.x, g.y);
          ctx.rotate(g.a);
          if (pass === 0) curvedHalo(ctx, g.ch);
          else ctx.fillText(g.ch, 0, 0);
          ctx.restore();
        } else if (pass === 0) ctx.strokeText(g.ch, g.x, g.y);
        else ctx.fillText(g.ch, g.x, g.y);
      }
    }
    ctx.globalAlpha = pl.opacity ?? 1;
    if (pl.symbol) {
      const { x, y, r } = pl.symbol;
      ctx.lineWidth = 1.1;
      ctx.strokeStyle = st.color;
      ctx.fillStyle = st.color;
      ctx.beginPath();
      switch (st.symbol) {
        case 'city':
        case 'village':
        case 'hamlet':
          ctx.strokeStyle = st.halo ?? pal.lab.halo;
          ctx.lineWidth = halo;
          ctx.globalAlpha = (pl.opacity ?? 1) * (st.haloOpacity ?? pal.lab.haloOp);
          paintSettlementIcon(ctx, st.symbol, x, y, r, st.iconSet);
          ctx.stroke();
          ctx.globalAlpha = pl.opacity ?? 1;
          ctx.fill();
          break;
        case 'cross':
          ctx.moveTo(x, y - r * 1.25);
          ctx.lineTo(x, y + r * 1.25);
          ctx.moveTo(x - r * 0.85, y - r * 0.3);
          ctx.lineTo(x + r * 0.85, y - r * 0.3);
          ctx.lineWidth = 1.6;
          ctx.stroke();
          break;
        case 'tri':
          ctx.moveTo(x, y - r * 1.1);
          ctx.lineTo(x + r * 1.1, y + r * 0.8);
          ctx.lineTo(x - r * 1.1, y + r * 0.8);
          ctx.closePath();
          ctx.fill();
          break;
        case 'square':
          ctx.rect(x - r * 0.9, y - r * 0.9, r * 1.8, r * 1.8);
          ctx.fill();
          break;
        case 'ring':
          ctx.arc(x, y, r * 0.7, 0, Math.PI * 2);
          ctx.stroke();
          break;
        default:
          ctx.arc(x, y, r * 0.75, 0, Math.PI * 2);
          ctx.fill();
      }
    }
  }
  ctx.globalAlpha = 1;
  ctx.direction = 'inherit';
  ctx.textAlign = 'start';
  ctx.textBaseline = 'alphabetic';
}

const widths = new WeakMap<CanvasRenderingContext2D, Map<string, number>>();
export function measureTextCached(ctx: CanvasRenderingContext2D, text: string, size: number, st: KindStyle, family: string): number {
  let cache = widths.get(ctx);
  if (!cache) widths.set(ctx, (cache = new Map()));
  const font = fontString(st, Math.round(size * 10) / 10, st.family ?? family),
    key = `${font}|${text}`;
  let width = cache.get(key);
  if (width === undefined) {
    ctx.font = font;
    width = ctx.measureText(text).width;
    if (cache.size > 20000) cache.clear();
    cache.set(key, width);
  }
  return width;
}
