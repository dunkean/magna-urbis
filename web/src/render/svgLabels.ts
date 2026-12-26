import { DEFAULT_TEXT, textPlacement, type TextSettings } from './textLayer';
/**
 * SVG export of the name labels: the same placement engine as the canvas (collision avoidance,
 * priority) run once for a notional export scale; rivers/streets use `<textPath>`.
 */
import type { World } from '../gen/types';
import type { Palette } from './styles';
import { buildMapLabels, placeMapLabels, estimateWidth, Measure, PlacedMapLabel, shapedText, type MapLabelWorld } from './mapLabels';
import { settlementIcon } from './settlementIcon';
import { FONT_STACKS } from './labelStyles';
import { f1 } from './util';

const esc = (s: string): string => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

/** Notional export scale (px per meter): about 1300 px across the whole map, so big maps keep only the major names. */
function exportScale(mapSize: number): number {
  return Math.max(0.3, Math.min(1.6, 1300 / mapSize));
}

export function placeForExport(world: World & MapLabelWorld, pal: Palette, measure: Measure = (t, s, st) => estimateWidth(t, s, st), legend = false, text: Readonly<TextSettings> = DEFAULT_TEXT): { placed: PlacedMapLabel[]; scale: number } {
  const S = world.mapSize;
  const sc = exportScale(S);
  const labels = buildMapLabels(world, pal.name, pal, text);
  // keep the cartouche (top-left) and the legend (bottom-left) free; panel units are 1/u meters, u = S/1600
  const u = S / 1600,
    k = sc;
  const reserved = [{ x0: 14 * u * k, y0: 14 * u * k, x1: 22 * u * k + 252 * u * k, y1: 22 * u * k + 112 * u * k }];
  if (legend) reserved.push({ x0: 14 * u * k, y0: S * k - (22 + 330) * u * k, x1: 22 * u * k + 340 * u * k, y1: S * k });
  const placed = placeMapLabels(labels, { cx: S / 2, cy: S / 2, scale: sc }, S * sc, S * sc, measure, { ...textPlacement(text), margin: 14, visScale: sc * 0.45, reserved });
  return { placed, scale: sc };
}

export function labelsSvg(world: World & MapLabelWorld, pal: Palette, measure?: Measure, legend = false, text: Readonly<TextSettings> = DEFAULT_TEXT): string {
  if (!world.names && !world.mapAnnotations?.enabled && !world.mapAnnotations?.population && !world.site) return '';
  const { placed, scale } = placeForExport(world, pal, measure, legend, text);
  return placedMapLabelsSvg(placed, pal, scale);
}

/** Shared serializer: placement may come from the normal map or a pinned raster view. */
export function placedMapLabelsSvg(placed: PlacedMapLabel[], pal: Palette, scale = 1): string {
  if (!placed.length) return '';
  const k = 1 / scale; // screen px -> meters
  const family = FONT_STACKS[pal.name] ?? pal.fontFamily;
  let defs = '',
    halos = '',
    body = '';
  placed.forEach((pl, i) => {
    const st = pl.label.st;
    const size = pl.size * k;
    const halo = Math.max(2.4, pl.size * (st.haloWidth ?? 0.26)) * k;
    // Every halo lies under every letter, as on screen, and one name's halo is one flat shape: drawn letter by letter over their neighbours they washed the small names out.
    const outline = `fill="${st.halo ?? pal.lab.halo}" stroke="${st.halo ?? pal.lab.halo}" stroke-width="${f1(halo)}" stroke-linejoin="round"`;
    const under = (shape: string): void => {
      halos += `<g opacity="${+((st.haloOpacity ?? pal.lab.haloOp) * (pl.opacity ?? 1)).toFixed(3)}">${shape}</g>`;
    };
    const attrs =
      `font-family="${esc(st.family ?? family)}" font-size="${f1(size)}"${st.italic ? ' font-style="italic"' : ''}${st.bold ? ' font-weight="600"' : ''}` +
      (pl.spacing && !shapedText(pl.label.text) ? ` letter-spacing="${f1(pl.spacing * k)}"` : '') +
      (shapedText(pl.label.text) ? ` direction="${/[\u0590-\u08ff]/u.test(pl.label.text) ? 'rtl' : 'ltr'}" unicode-bidi="plaintext"` : '');
    // runs of equal glyph size (small caps produce several)
    const runs: { s: string; size: number }[] = [];
    for (const g of pl.glyphs) {
      const last = runs[runs.length - 1];
      if (last && last.size === g.size) last.s += g.ch;
      else runs.push({ s: g.ch, size: g.size });
    }
    const tspans = runs.map(r => `<tspan${r.size !== pl.size ? ` font-size="${f1(r.size * k)}"` : ''} xml:space="preserve">${esc(r.s)}</tspan>`).join('');
    const annotation = [pl.label.description, pl.label.activity].filter(Boolean).join('\n');
    if (pl.opacity !== undefined) body += `<g opacity="${pl.opacity}">`;
    if (annotation) body += `<g><desc>${esc(annotation)}</desc>`;
    const dy = f1(pl.size * 0.34 * k);
    if (pl.path && pl.path.length >= 2) {
      const d = pl.path.map(([x, y], j) => (j ? 'L' : 'M') + f1(x * k) + ' ' + f1(y * k)).join('');
      defs += `<path id="lp${i}" d="${d}"/>`;
      const text = (paint: string): string => `<text ${attrs} ${paint}><textPath xlink:href="#lp${i}" href="#lp${i}" startOffset="50%" text-anchor="middle"><tspan dy="${dy}">${tspans}</tspan></textPath></text>`;
      under(text(outline));
      body += text(`fill="${st.color}"`);
    } else {
      const shaped = shapedText(pl.label.text),
        x0 = shaped ? pl.glyphs[0].x : pl.glyphs[0].x - pl.glyphs[0].w / 2;
      const text = (paint: string): string => `<text x="${f1(x0 * k)}" y="${f1(pl.cy * k + pl.size * 0.34 * k)}" ${attrs}${shaped ? ' text-anchor="middle"' : ''} ${paint}>${tspans}</text>`;
      under(text(outline));
      body += text(`fill="${st.color}"`);
    }
    if (pl.symbol) {
      const { x, y, r } = pl.symbol;
      const X = x * k,
        Y = y * k,
        R = r * k;
      const c = st.color;
      switch (st.symbol) {
        case 'city':
        case 'village':
        case 'hamlet': {
          const d = settlementIcon(st.symbol, X, Y, R, st.iconSet)
            .map(ring => 'M' + ring.map(f1).join(' ') + 'Z')
            .join(' ');
          under(`<path d="${d}" ${outline}/>`);
          body += `<path d="${d}" fill="${c}"/>`;
          break;
        }
        case 'cross':
          body += `<path d="M${f1(X)} ${f1(Y - R * 1.25)}V${f1(Y + R * 1.25)}M${f1(X - R * 0.85)} ${f1(Y - R * 0.3)}H${f1(X + R * 0.85)}" stroke="${c}" stroke-width="${f1(1.6 * k)}" fill="none"/>`;
          break;
        case 'tri':
          body += `<path d="M${f1(X)} ${f1(Y - R * 1.1)}L${f1(X + R * 1.1)} ${f1(Y + R * 0.8)}L${f1(X - R * 1.1)} ${f1(Y + R * 0.8)}Z" fill="${c}"/>`;
          break;
        case 'square':
          body += `<rect x="${f1(X - R * 0.9)}" y="${f1(Y - R * 0.9)}" width="${f1(R * 1.8)}" height="${f1(R * 1.8)}" fill="${c}"/>`;
          break;
        case 'ring':
          body += `<circle cx="${f1(X)}" cy="${f1(Y)}" r="${f1(R * 0.7)}" fill="none" stroke="${c}" stroke-width="${f1(1.1 * k)}"/>`;
          break;
        default:
          body += `<circle cx="${f1(X)}" cy="${f1(Y)}" r="${f1(R * 0.75)}" fill="${c}"/>`;
      }
    }
    if (annotation) body += '</g>';
    if (pl.opacity !== undefined) body += '</g>';
  });
  return `<g class="layer-labels" font-family="${esc(family)}"><defs>${defs}</defs><g class="label-halos">${halos}</g>${body}</g>`;
}
