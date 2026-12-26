import { terrainCapability } from '../../../../rust/bridge/terrainDefinition';
import { Noise2D } from '../../gen/core/noise';
import { Rng } from '../../gen/core/rng';
import type { V2Settings, V2UrbanControls } from '../contracts';
import { fmgGroupVariant } from '../externalCity/fmgSettlementForm';
import { acceptHeightmap } from '../heightmapModel';
import { setTownGrowth } from '../townGrowth';
import { regionSpec } from '../regionSettings';
import { defaultSettings } from '../settings';
import { fitFmgCrop, fmgBurgsInCrop, type FmgCrop, type FmgMap } from './fmgMap';

const RESOLUTION = 256;
const IMPORT_CAPABILITY = terrainCapability({ sketch: { version: 1, resolution: RESOLUTION, processing: 'surface', heights: [] } });
export const FMG_CROP_TOO_MANY_BURGS = 'Choose a smaller area. A region supports up to 1,000 burgs.';
export const FMG_CROP_LIMIT = 1000;

export function fmgCropExtent(map: Pick<FmgMap, 'metresPerPixel'>, crop: FmgCrop, customWidth?: number) {
  const original = map.metresPerPixel === undefined ? undefined : crop.side * map.metresPerPixel;
  const requested = original ?? (customWidth !== undefined && Number.isFinite(customWidth) ? customWidth : 6000);
  const width = Math.round(Math.max(IMPORT_CAPABILITY.minWidth, Math.min(IMPORT_CAPABILITY.maxWidth, requested)));
  return { width, original, resized: original !== undefined && (original < IMPORT_CAPABILITY.minWidth || original > IMPORT_CAPABILITY.maxWidth) };
}

/** The land between two cells of an Azgaar map, in metres. A cell is often wider than the region: without shapes of its own
 * the ground is one even ramp whose streams run side by side, and the shore is the straight edge of a cell. Read at the
 * places of the world, so that neighbouring regions agree. Around a burg the shore stays where Azgaar draws it. */
function cellRelief(map: FmgMap, { x: left, y: top, side }: FmgCrop, metresPerPixel: number): (x: number, y: number) => number {
  const rng = new Rng(`fmg-cell-relief:${map.seed}`),
    reach = map.spacing / 3,
    burgs = map.burgs.filter(({ x, y }) => x > left - reach && x < left + side + reach && y > top - reach && y < top + side + reach),
    octaves: { wavelength: number; height: number; hills: Noise2D; east: Noise2D; south: Noise2D }[] = [];
  for (let wavelength = map.spacing / 2; wavelength > side / 24; wavelength /= 2) {
    const own = (name: string) => new Noise2D(rng.fork(`${name}:${octaves.length}`));
    octaves.push({ wavelength, height: Math.min(160, 0.012 * wavelength * metresPerPixel), hills: own('hills'), east: own('east'), south: own('south') });
  }
  if (!octaves.length) return map.elevationAt;
  return (x, y) => {
    const near = Math.min(1, ...burgs.map(burg => Math.hypot(burg.x - x, burg.y - y) / reach)),
      bend = 0.3 * near * near;
    let dx = 0,
      dy = 0,
      detail = 0;
    for (const { wavelength, height, hills, east, south } of octaves) {
      const u = x / wavelength,
        v = y / wavelength;
      dx += bend * wavelength * east.noise(u, v);
      dy += bend * wavelength * south.noise(u, v);
      detail += height * hills.noise(u, v);
    }
    const base = map.elevationAt(x + dx, y + dy);
    return base > 0 ? Math.max(base * 0.4, base + (detail * base) / (base + 80)) : base;
  };
}

export function fmgCropSettings(map: FmgMap, crop: FmgCrop, filename: string, customWidth?: number): V2Settings {
  crop = fitFmgCrop(map, crop);
  const { width } = fmgCropExtent(map, crop, customWidth);
  const { x, y, side } = crop;
  // Keep the main key, per-town seeds and positions stable across dates.
  const burgs = fmgBurgsInCrop(map, crop).sort((a, b) => (b.growth?.target ?? b.population) - (a.growth?.target ?? a.population) || a.id - b.id);
  if (burgs.length > FMG_CROP_LIMIT) throw new Error(FMG_CROP_TOO_MANY_BURGS);
  const relief = cellRelief(map, crop, width / side);
  const heights = Array.from({ length: RESOLUTION ** 2 }, (_, index) => {
    const px = x + (((index % RESOLUTION) + 0.5) * side) / RESOLUTION,
      py = y + ((Math.floor(index / RESOLUTION) + 0.5) * side) / RESOLUTION;
    return relief(px, py);
  });
  // FMG places coastal burgs on its packed graph; the coarser height grid can put
  // those exact positions in water. Keep the immediate settlement samples dry.
  for (const burg of burgs) {
    const tx = Math.floor(((burg.x - x) * RESOLUTION) / side);
    const ty = Math.floor(((burg.y - y) * RESOLUTION) / side);
    for (let yy = Math.max(0, ty - 1); yy <= Math.min(RESOLUTION - 1, ty + 1); yy++) {
      for (let xx = Math.max(0, tx - 1); xx <= Math.min(RESOLUTION - 1, tx + 1); xx++) {
        const i = yy * RESOLUTION + xx;
        if (heights[i] <= 0) heights[i] = 5;
      }
    }
  }

  const settings = defaultSettings();
  const main = burgs[0];
  const name = filename.slice(0, 1000);
  const culture = main?.culture ?? settings.options.culture;
  settings.options.seed = `fmg-${map.seed}-${x.toFixed(5)}-${y.toFixed(5)}-${side.toFixed(5)}`;
  settings.options.population = main?.growth?.target ?? main?.population ?? 0;
  settings.options.culture = culture;
  settings.naming = { title: map.name ?? name.replace(/\.map$/i, '').slice(0, 240), mode: 'cultural', script: 'source' };
  acceptHeightmap(settings, { terrain: { version: 1, processing: 'surface', resolution: RESOLUTION, heights }, width }, name);
  const local: Record<string, V2UrbanControls> = {};
  const list = burgs.map((burg, index) => {
    const key = index ? `fmg:${burg.id}` : 'main';
    const population = burg.growth?.target ?? burg.population;
    const settlementForm = fmgGroupVariant(burg.group, population, burg.port);
    if (settlementForm) local[key] = { layout: { settlementForm } };
    return { ...regionSpec(key, population), name: burg.name, culture: burg.culture ?? culture, position: { x: ((burg.x - x) * width) / side, y: ((burg.y - y) * width) / side } };
  });
  if (Object.keys(local).length) settings.urban = { ...settings.urban, local };
  burgs.forEach((burg, index) => {
    if (burg.growth) setTownGrowth(settings, list[index].key, burg.growth);
  });
  const duplicates = new Set(map.duplicateBurgIds);
  const fmgSource =
    map.worldId && map.seed
      ? { worldId: map.worldId, seed: map.seed, width: map.width, height: map.height, crop, burgs: burgs.flatMap(({ id, x, y, sourceCulture, walls }, index) => (duplicates.has(id) ? [] : [{ key: list[index].key, id, x, y, sourceCulture, walls }])) }
      : undefined;
  settings.region = { autoBuildPopulation: 0, resolution: RESOLUTION, placement: { mode: 'list', list }, ...(fmgSource && { fmgSource }) };
  return settings;
}
