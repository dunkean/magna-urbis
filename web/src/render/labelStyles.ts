/**
 * Label typography per map style. Fonts are system stacks (nothing is fetched, so the single-file
 * build stays self-contained): an old-style serif for the parchment look, a humanist sans for the atlas.
 */
import type { NameKind } from '../gen/names/types';
import { PALETTES, MapStyle, Palette } from './styles';
import type { SettlementIconSet } from './settlementIcon';

/** Label font stack per style (defined with the style tokens in styles.ts). */
export const FONT_STACKS: Record<MapStyle, string> = Object.fromEntries((Object.keys(PALETTES) as MapStyle[]).map(k => [k, PALETTES[k].fontFamily])) as Record<MapStyle, string>;

type LabelShape = 'point' | 'area' | 'path';
export type Symbol = 'city' | 'village' | 'hamlet' | 'dot' | 'ring' | 'cross' | 'tri' | 'square';

export const LABEL_FONTS = {
  georgia: "Georgia, 'Times New Roman', serif",
  times: "'Times New Roman', Georgia, serif",
  arial: 'Arial, sans-serif',
  verdana: 'Verdana, Arial, sans-serif',
  monospace: "'Courier New', monospace",
} as const;
export interface LabelTypography {
  family?: keyof typeof LABEL_FONTS;
  color?: string;
  size?: number;
  bold?: boolean;
  italic?: boolean;
  caps?: KindStyle['caps'];
}

export function isLabelTypography(value: unknown): value is LabelTypography {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const { family, color, size, bold, italic, caps } = value as Record<string, unknown>;
  return (family === undefined || (typeof family === 'string' && Object.hasOwn(LABEL_FONTS, family)))
    && (color === undefined || (typeof color === 'string' && /^#[0-9a-f]{6}$/i.test(color)))
    && (size === undefined || (typeof size === 'number' && size >= 0.25 && size <= 4))
    && (bold === undefined || typeof bold === 'boolean') && (italic === undefined || typeof italic === 'boolean')
    && (caps === undefined || caps === 'none' || caps === 'upper' || caps === 'small');
}

export function applyLabelTypography(st: KindStyle, category?: LabelTypography, individual?: LabelTypography): KindStyle {
  if (!category && !individual) return st;
  const { family, color, size = 1, bold, italic, caps } = { ...category, ...individual };
  return {
    ...st, family: family ? LABEL_FONTS[family] : st.family, color: color ?? st.color,
    bold: bold ?? st.bold, italic: italic ?? st.italic, caps: caps ?? st.caps,
    sizeM: st.sizeM * size, minPx: st.minPx * size, maxPx: st.maxPx * size,
  };
}

export interface KindStyle {
  family?: string;
  halo?: string;
  haloOpacity?: number;
  haloWidth?: number;
  shape: LabelShape;
  italic: boolean;
  bold: boolean;
  caps: 'none' | 'upper' | 'small';
  /** Letter spacing in em. */
  spacing: number;
  /** Extra stretch allowed for area labels (em). */
  stretch: number;
  color: string;
  /** Font size = clamp(sizeM * scale, minPx, maxPx). */
  sizeM: number;
  minPx: number;
  maxPx: number;
  minScale: number;
  maxScale: number;
  priority: number;
  symbol?: Symbol;
  /** Icon set of a settlement symbol. */
  iconSet?: SettlementIconSet;
}

const INF = 1e9;

export function kindStyles(_style: MapStyle, pal: Palette): Record<NameKind, KindStyle> {
  const ink = pal.ink,
    soft = pal.inkSoft;
  const water = pal.lab.water,
    wood = pal.lab.wood;
  const wi = pal.lab.waterItalic;
  const areaCaps = pal.lab.areaCaps;
  const base: KindStyle = { shape: 'point', italic: false, bold: false, caps: 'none', spacing: 0, stretch: 0, color: ink, sizeM: 6, minPx: 10, maxPx: 14, minScale: 0, maxScale: INF, priority: 30 };
  const k = (o: Partial<KindStyle>): KindStyle => ({ ...base, ...o });
  return {
    town: k({ shape: 'area', caps: areaCaps, color: pal.lab.town, bold: true, spacing: 0.1, stretch: 0.12, sizeM: 60, minPx: 17, maxPx: 34, minScale: 0, maxScale: 0.85, priority: 100 }),
    quarter: k({ shape: 'area', caps: areaCaps, spacing: 0.13, stretch: 0.3, color: soft, sizeM: 26, minPx: 10, maxPx: 20, minScale: 0.1, maxScale: 0.6, priority: 48 }),
    street: k({ shape: 'path', sizeM: 7, minPx: 10, maxPx: 15, minScale: 0.1, priority: 40 }),
    road: k({ shape: 'path', italic: true, color: soft, sizeM: 8, minPx: 10, maxPx: 12, minScale: 0.03, maxScale: 0.7, priority: 36 }),
    square: k({ shape: 'point', italic: true, sizeM: 9, minPx: 10, maxPx: 13, minScale: 0.32, priority: 52 }),
    church: k({ shape: 'point', symbol: 'cross', sizeM: 9, minPx: 10.5, maxPx: 14, minScale: 0.26, priority: 62 }),
    castle: k({ shape: 'point', symbol: 'square', bold: true, sizeM: 10, minPx: 11, maxPx: 15, minScale: 0.18, priority: 64 }),
    gate: k({ shape: 'point', symbol: 'ring', italic: true, color: soft, sizeM: 7, minPx: 10, maxPx: 12, minScale: 0.25, priority: 50 }),
    river: k({ shape: 'path', italic: wi, color: water, spacing: 0.1, sizeM: 14, minPx: 11, maxPx: 20, priority: 70 }),
    lake: k({ shape: 'area', italic: wi, color: water, spacing: 0.1, stretch: 0.25, sizeM: 18, minPx: 11, maxPx: 22, priority: 80 }),
    sea: k({ shape: 'area', italic: wi, color: water, spacing: 0.22, stretch: 0.5, sizeM: 40, minPx: 13, maxPx: 28, priority: 90 }),
    cove: k({ shape: 'area', italic: wi, color: water, spacing: 0.1, stretch: 0.18, sizeM: 12, minPx: 10, maxPx: 17, minScale: 0.06, priority: 60 }),
    forest: k({ shape: 'area', caps: areaCaps, color: wood, spacing: 0.2, stretch: 0.3, sizeM: 20, minPx: 12.5, maxPx: 20, minScale: 0.03, maxScale: 0.9, priority: 44 }),
    hill: k({ shape: 'point', symbol: 'tri', italic: true, color: soft, sizeM: 12, minPx: 10, maxPx: 14, maxScale: 0.7, priority: 42 }),
    peak: k({ symbol: 'tri', italic: true, color: soft, sizeM: 12, minPx: 10, maxPx: 14, maxScale: 0.7, priority: 42 }),
    island: k({ shape: 'area', italic: true, color: soft, spacing: 0.12, stretch: 0.22, sizeM: 18, minPx: 11, maxPx: 20, minScale: 0.03, priority: 57 }),
    field: k({ italic: true, color: soft, minScale: 0.22, priority: 28 }),
    village: k({ shape: 'point', symbol: 'dot', bold: false, sizeM: 14, minPx: 11.5, maxPx: 16, maxScale: 0.7, priority: 75 }),
    farm: k({ shape: 'point', italic: true, color: soft, sizeM: 6, minPx: 9.5, maxPx: 11, minScale: 0.22, priority: 28 }),
    bridge: k({ shape: 'point', italic: true, sizeM: 6, minPx: 10, maxPx: 12, minScale: 0.5, priority: 34 }),
    building: k({ shape: 'point', sizeM: 5, minPx: 9, maxPx: 12, minScale: 0.7, priority: 25 }),
  };
}

/** Street labels: visibility and weight depend on the street rank (0 arterial ... 4 lane). */
export function streetRankStyle(base: KindStyle, rank: number): KindStyle {
  // mid zoom (0.06..0.3 px/m): arterial streets only; the lesser ranks come in as the view gets closer
  const r = Math.max(0, Math.min(4, rank));
  const minScale = [0.09, 0.3, 0.46, 0.75, 1.0][r];
  return { ...base, minScale, minPx: r === 0 ? 11.5 : 10.5, priority: base.priority + (4 - r) * 6, bold: r === 0, sizeM: base.sizeM * (r === 0 ? 1.15 : 1) };
}

export function fontString(st: Pick<KindStyle, 'italic' | 'bold' | 'family'>, sizePx: number, family: string): string {
  return `${st.italic ? 'italic ' : ''}${st.bold ? '600 ' : ''}${sizePx}px ${st.family ?? family}`;
}
