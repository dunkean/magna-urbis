import { parseAzgaarBurg } from './externalCity/azgaar';
import { payloadOptions } from './cityEmbedOptions';
import type { ExternalCityHints } from './externalCity/types';
import type { Rect4, View } from '../render/view';

/** Public embed input: the existing export JSON or FMG's flat city parameters. */
export function cityEmbedSource(url: URL): string {
  const fragment = new URLSearchParams(url.hash.slice(1));
  const burg = fragment.get('burg');
  if (burg !== null) {
    if (burg.length > 65536) throw new Error('City payload is too large.');
    let data: unknown;
    try {
      data = JSON.parse(burg);
    } catch {
      throw new Error('Invalid city payload.');
    }
    if (!data || typeof data !== 'object' || !('format' in data) || data.format !== 'fmg-burg-v1') throw new Error('Expected an fmg-burg-v1 city payload.');
    return burg;
  } else {
    const p = url.searchParams;
    if (!['name', 'seed', 'population', 'size'].some(key => p.has(key))) throw new Error('No city data supplied.');
    // Let the shared importer interpret Watabou flags, size and sea direction. Additional FMG context
    // uses the same units and culture mapping as our console export (population is already people).
    const n = (key: string) => (p.has(key) && p.get(key) !== '' && Number.isFinite(Number(p.get(key))) ? Number(p.get(key)) : undefined);
    const flag = (key: string) => (/^(1|true)$/i.test(p.get(key) ?? '') ? true : /^(0|false)$/i.test(p.get(key) ?? '') ? false : undefined);
    const watabou = new URL('https://watabou.github.io/city-generator/');
    watabou.search = p.toString();
    watabou.searchParams.delete('lang');
    const history = p.has('populationFrom') || p.has('populationTarget');
    if (history) {
      // The fallback seed comes from this URL. A different slider position
      // must not change its seed when the host omitted an explicit one.
      watabou.searchParams.delete('populationFrom');
      watabou.searchParams.delete('populationTarget');
      if (p.has('populationTarget')) watabou.searchParams.set('population', p.get('populationTarget')!);
    }
    return JSON.stringify({
      format: 'fmg-burg-v1',
      i: p.get('id') ?? 0,
      mfcg: watabou.href,
      ...(history && { population: n('population'), populationFrom: n('populationFrom') ?? null }),
      ...(p.has('populationTarget') && { populationTarget: n('populationTarget') ?? null }),
      group: p.get('group'),
      capital: flag('capital'),
      port: flag('port'),
      elevation: n('elevation'),
      temperature: n('temperature'),
      precipitation: n('precipitation'),
      culture: { name: p.get('culture'), base: p.get('cultureBase'), type: p.get('cultureType') },
      biome: { id: n('biomeId'), name: p.get('biome') },
    });
  }
}

/** The payload's forced culture and settlement form (`magnaUrbis`) replace the automatic picks; the toponym language stays the source's. */
export function cityEmbedHints(source: string): ExternalCityHints {
  const hints = parseAzgaarBurg(source);
  if (!hints) throw new Error('Invalid city payload.');
  const { culture, form } = payloadOptions(source) ?? {};
  return { ...hints, ...(culture && { culture }), ...(form && { form }) };
}

export function cityEmbedEditorUrl(url: URL, source = cityEmbedSource(url)): string {
  const editor = new URL('./v2.html', url);
  const language = url.searchParams.get('lang');
  if (language) editor.searchParams.set('lang', language);
  editor.hash = new URLSearchParams({ city: source }).toString();
  return editor.href;
}

/** Zooming out stops once the generated map fills the frame; never above the overview. */
export function cityEmbedMinZoom(bounds: Rect4, width: number, height: number, mapSize: number): number {
  return Math.min(1, Math.max(width, height) / (mapSize * cityEmbedView(bounds, width, height).scale));
}

/** Keep the navigation camera (an offset from the overview, in overview pixels) over the generated map. The overview
 * itself stays reachable when the town's frame reaches past a map edge. */
export function cityEmbedClampCamera(camera: View, bounds: Rect4, width: number, height: number, mapSize: number): View {
  const base = cityEmbedView(bounds, width, height),
    scale = base.scale * camera.scale;
  const axis = (offset: number, center: number, px: number): number => {
    const half = px / (2 * scale),
      reach = px / (2 * base.scale),
      low = Math.min(0, center - reach) + half,
      high = Math.max(mapSize, center + reach) - half;
    const c = center + offset / base.scale;
    return ((low <= high ? Math.max(low, Math.min(high, c)) : (low + high) / 2) - center) * base.scale;
  };
  const cx = axis(camera.cx, base.cx, width),
    cy = axis(camera.cy, base.cy, height);
  return Math.abs(cx - camera.cx) < 1e-6 && Math.abs(cy - camera.cy) < 1e-6 ? camera : { ...camera, cx, cy };
}

/** Use the dry town's bounds. Water and external approaches can extend beyond the frame. */
export function cityEmbedView({ minX, minY, maxX, maxY }: Rect4, width: number, height: number, mapSize?: number): View {
  // The town bounds already include breathing room. A second inset wastes space on long villages.
  const view = { cx: (minX + maxX) / 2, cy: (minY + maxY) / 2, scale: Math.min(Math.max(1, width) / Math.max(80, maxX - minX), Math.max(1, height) / Math.max(80, maxY - minY)) };
  return mapSize === undefined ? view : clampCityEmbedView(view, width, height, mapSize);
}

/** The paper outside the generated square is not terrain. Keep the whole viewport over the real map. */
export function clampCityEmbedView(view: View, width: number, height: number, mapSize: number): View {
  const scale = Math.max(view.scale, Math.max(1, width, height) / mapSize);
  const axis = (center: number, pixels: number) => {
    const half = pixels / (2 * scale);
    return Math.max(half, Math.min(mapSize - half, center));
  };
  return { ...view, scale, cx: axis(view.cx, width), cy: axis(view.cy, height) };
}
