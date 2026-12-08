/** File import controls and reversible heightmap fit (scale, datum, crop). */
import library from './assets/heightmaps/library.json';
import { readHeightmap } from '../ui/terrainHeightmap';
import { acceptHeightmap, fitHeightmap, heightmapImport, heightmapPixels, imageHeightmap, rememberHeightmap, setHeightmapDefinition } from './heightmapModel';
import { adaptedExtent } from './settings';
import { terrainCapability } from '../../../rust/bridge/terrainDefinition';
import type { TerrainSketch } from '../../../rust/bridge/terrainSketch';
import type { V2Settings } from './contracts';
import { registerMessages, setText, setDynamicText, translate, numberLocale } from './i18n';
import { getDistanceUnit, onUnitsChange, convertUnits, displayUnit, formatDistance } from './units';
import { iconImg } from './stageIcons';

const urls = import.meta.glob('./assets/heightmaps/*.png', { eager: true, query: '?url', import: 'default' }) as Record<string, string>;
export interface LibraryEntry {
  id: string;
  file: string;
  name: { en: string; fr: string };
  relief: string;
  size: [number, number];
  extentM: number;
  verticalRangeM: [number, number];
  seaLevelM: number;
  license: string;
}
export const HEIGHTMAP_LIBRARY = (library as unknown as { maps: LibraryEntry[] }).maps;
export const libraryUrl = (entry: LibraryEntry): string | undefined => urls[`./assets/heightmaps/${entry.file}`];

registerMessages({
  'Map width': { en: 'Map width', fr: 'Largeur de la carte' },
  'Pixel size': { en: 'Pixel size', fr: 'Définition' },
  'Automatically prepare rivers and erode the terrain': { en: 'Automatically prepare rivers and erode the terrain', fr: 'Préparer les rivières et éroder le relief automatiquement' },
  'Import a heightmap…': { en: 'Import a heightmap…', fr: 'Importer une heightmap…' },
  'PNG (8 or 16 bits), JPEG, WebP or heightmap JSON.': { en: 'PNG (8 or 16 bits), JPEG, WebP or heightmap JSON.', fr: 'PNG (8 ou 16 bits), JPEG, WebP ou fichier de relief JSON.' },
  'Vertical scale ×': { en: 'Vertical scale ×', fr: 'Échelle verticale ×' },
  'Datum shift (m)': { en: 'Datum shift (m)', fr: 'Décalage du datum (m)' },
  'Central crop (%)': { en: 'Central crop (%)', fr: 'Recadrage central (%)' },
  'Elevation of black (m)': { en: 'Elevation of black (m)', fr: 'Altitude du noir (m)' },
  'Elevation of white (m)': { en: 'Elevation of white (m)', fr: 'Altitude du blanc (m)' },
  'Size read from the file': { en: 'Size read from the file', fr: 'Taille lue dans le fichier' },
  'Restore the source': { en: 'Restore the source', fr: 'Revenir à la source' },
  'No heightmap loaded yet. Import one from the sidebar.': { en: 'No heightmap loaded yet. Import one from the sidebar.', fr: 'Aucune heightmap chargée. Importez-en une depuis la barre latérale.' },
  'Values below 0 m become sea. Increasing the datum lowers the terrain.': { en: 'Values below 0 m become sea. Increasing the datum lowers the terrain.', fr: 'Les altitudes sous 0 m deviennent la mer. Augmenter le datum abaisse le terrain.' },
});

interface Source {
  name: string;
  input: TerrainSketch;
  sketch: TerrainSketch;
  width?: number;
  range?: [number, number];
  sizeEdited?: boolean;
}
let source: Source | undefined, produced: TerrainSketch | undefined;
const fit = { scale: 1, datum: 0, crop: 100, black: 0, white: 1200 };

export async function loadLibraryHeightmap(entry: LibraryEntry): Promise<import('../ui/terrainHeightmap').HeightmapFile> {
  const url = libraryUrl(entry);
  if (!url) throw new Error(`Missing library file ${entry.file}`);
  const response = await fetch(url);
  if (!response.ok) throw new Error(`${entry.file}: HTTP ${response.status}`);
  const file = new File([await response.blob()], entry.file, { type: 'image/png' });
  return readHeightmap(file, entry.verticalRangeM[0], entry.verticalRangeM[1]);
}

/** A sketch written by the importer or the editor becomes the new fit source. */
function capture(settings: V2Settings): void {
  // Recipes containing the former image input join the same metre-based fit path.
  if (settings.options.importedHeight) {
    const image = settings.options.importedHeight,
      loaded = imageHeightmap(image);
    if (loaded.elevationRange) {
      const black = -(settings.options.importSea ?? 0),
        white = (settings.options.heightScale ?? 1200) + black;
      loaded.terrain = fitHeightmap(loaded.terrain, { scale: 1, datum: 0, crop: 100, black, white }, loaded.elevationRange);
      loaded.elevationRange = [black, white];
    }
    acceptHeightmap(settings, { ...loaded, width: adaptedExtent(settings) }, image.name ?? translate('Imported heightmap'));
  }
  const sketch = settings.terrain?.sketch;
  if (!sketch?.processing || sketch === produced || sketch === source?.input) return;
  const imported = heightmapImport(sketch) ?? settings.terrain?.heightmap;
  source = { name: imported?.name ?? translate('Imported heightmap'), input: sketch, sketch, width: imported?.width, range: imported?.elevationRange };
  fit.scale = 1;
  fit.datum = 0;
  fit.crop = 100;
  [fit.black, fit.white] = source.range ?? [0, 1200];
}
function applyFit(settings: V2Settings): void {
  if (!source) return;
  settings.terrain ??= {};
  produced = settings.terrain.sketch = fitHeightmap(source.sketch, fit, source.range);
  delete settings.terrain.sampleSpacing;
  // Saved recipes retain the fitted endpoints, so reopening still offers black/white editing.
  const fittedRange = source.range ? ([fit.black, fit.white].map(h => Math.max(-12000, Math.min(12000, (h - fit.datum) * fit.scale))) as [number, number]) : undefined;
  settings.terrain.heightmap = { ...settings.terrain.heightmap, name: source.name, width: source.width, elevationRange: fittedRange };
  rememberHeightmap(produced, { terrain: produced, width: source.width, elevationRange: fittedRange }, source.name);
}

export interface HeightmapFitBindings {
  getSettings(): V2Settings;
  onChange(): void;
  disabled?(): boolean;
}

/** Present the same scale controls in the relief source and the open-project dialog. */
export function mountHeightmapImportOptions(host: HTMLElement, bindings: HeightmapFitBindings): { sync(): void } {
  const panel = document.createElement('div');
  panel.className = 'parameter-form';
  const field = (message: string, setting: string, unit: () => string): HTMLInputElement => {
    const row = document.createElement('label');
    row.className = 'parameter-field parameter-number';
    const caption = document.createElement('span');
    setDynamicText(caption, () => `${translate(message)} (${unit()})`);
    const input = document.createElement('input');
    input.type = 'number';
    input.step = 'any';
    input.dataset.heightmapSetting = setting;
    row.append(caption, input);
    panel.append(row);
    return input;
  };
  const extent = field('Map width', 'extent', () => displayUnit('km', getDistanceUnit()));
  const definition = field('Pixel size', 'definition', () => `${displayUnit('m', getDistanceUnit())}/px`);
  const preparation = document.createElement('label');
  preparation.className = 'parameter-field';
  const prepare = document.createElement('input');
  prepare.type = 'checkbox';
  prepare.dataset.heightmapSetting = 'prepare-rivers';
  const label = document.createElement('span');
  setText(label, 'Automatically prepare rivers and erode the terrain');
  preparation.append(prepare, label);
  panel.append(preparation);
  host.append(panel);

  const update = (input: HTMLInputElement, definitionEdited: boolean): void => {
    const settings = bindings.getSettings(),
      pixels = heightmapPixels(settings);
    if (!pixels || bindings.disabled?.()) return;
    const metres = convertUnits(input.valueAsNumber, displayUnit(definitionEdited ? 'm' : 'km', getDistanceUnit()), 'm');
    const before = adaptedExtent(settings);
    if (!setHeightmapDefinition(settings, definitionEdited ? metres : metres / pixels)) {
      input.setAttribute('aria-invalid', 'true');
      return;
    }
    input.removeAttribute('aria-invalid');
    if (adaptedExtent(settings) !== before) bindings.onChange();
    sync();
  };
  extent.onchange = () => update(extent, false);
  definition.onchange = () => update(definition, true);
  prepare.onchange = () => {
    const terrain = bindings.getSettings().terrain;
    if (!terrain?.sketch?.processing || bindings.disabled?.()) return;
    terrain.heightmap ??= { name: translate('Imported heightmap') };
    terrain.heightmap.prepareRivers = prepare.checked;
    bindings.onChange();
    sync();
  };
  const dialog = host.closest('dialog');
  function sync(): void {
    const settings = bindings.getSettings(),
      pixels = heightmapPixels(settings);
    panel.hidden = !pixels;
    if (!pixels || (dialog && !dialog.open)) return;
    const { minWidth, maxWidth } = terrainCapability({ sourceNativeResolution: pixels });
    const metres = adaptedExtent(settings);
    for (const [input, base, factor] of [
      [extent, 'km', 1],
      [definition, 'm', pixels],
    ] as const) {
      const unit = displayUnit(base, getDistanceUnit());
      input.min = String(convertUnits(minWidth / factor, 'm', unit));
      input.max = String(convertUnits(maxWidth / factor, 'm', unit));
      input.disabled = !!bindings.disabled?.();
      if (!input.matches(':focus[aria-invalid="true"]')) input.value = String(Number(convertUnits(metres / factor, 'm', unit).toFixed(6)));
    }
    prepare.checked = settings.terrain?.heightmap?.prepareRivers !== false;
    prepare.disabled = !!bindings.disabled?.();
  }
  onUnitsChange(sync);
  return { sync };
}

/** Import actions and the selected local heightmap in the relief sidebar. */
export function mountHeightmapSource(host: HTMLElement, bindings: HeightmapFitBindings & { importFile(): void }): { sync(): void } {
  host.classList.add('heightmap-source');
  const actions = document.createElement('div');
  actions.className = 'heightmap-actions';
  const file = document.createElement('button');
  file.type = 'button';
  file.id = 'heightmap-library-import';
  file.append(iconImg('source-heightmap', 22));
  const fileText = document.createElement('span');
  setText(fileText, 'Import a heightmap…');
  file.append(fileText);
  file.onclick = bindings.importFile;
  const formats = document.createElement('p');
  formats.className = 'hint';
  setText(formats, 'PNG (8 or 16 bits), JPEG, WebP or heightmap JSON.');
  actions.append(file);
  host.append(actions, formats);
  return mountHeightmapImportOptions(host, bindings);
}

/** Fit is applied to a retained copy of the loaded source, so it is reversible and exact. */
export function mountHeightmapFit(host: HTMLElement, bindings: HeightmapFitBindings): { sync(): void; quick: HTMLElement; summary: HTMLElement } {
  host.classList.add('heightmap-fit');
  const status = document.createElement('p');
  status.className = 'hint heightmap-fit-status';
  const form = document.createElement('div');
  form.className = 'parameter-form';
  const field = (label: string, key: keyof typeof fit, min: number, max: number, step: number): HTMLInputElement => {
    const row = document.createElement('label');
    row.className = 'parameter-field parameter-number';
    const caption = document.createElement('span');
    caption.className = 'parameter-caption';
    setDynamicText(caption, () => (key === 'datum' || key === 'black' || key === 'white' ? `${translate(label).replace(/\s*[（(][^()（）]*[)）]\s*$/, '')} (${displayUnit('m', getDistanceUnit())})` : translate(label)));
    const input = document.createElement('input');
    input.type = 'number';
    input.min = String(min);
    input.max = String(max);
    input.step = String(step);
    input.id = `heightmap-fit-${key}`;
    input.addEventListener('change', () => {
      const value = key === 'datum' || key === 'black' || key === 'white' ? convertUnits(Number(input.value), displayUnit('m', getDistanceUnit()), 'm') : Number(input.value),
        settings = bindings.getSettings();
      const minimum = key === 'crop' && source ? Math.max(min, Math.min(100, Math.ceil((Math.max(16, adaptedExtent(settings) / 1000) / source.sketch.resolution) * 100))) : min;
      if (!input.value.trim() || !Number.isFinite(value) || value < minimum || value > max) {
        input.setAttribute('aria-invalid', 'true');
        return;
      }
      input.removeAttribute('aria-invalid');
      fit[key] = value;
      applyFit(settings);
      bindings.onChange();
      sync();
    });
    row.append(caption, input);
    form.append(row);
    return input;
  };
  const scale = field('Vertical scale ×', 'scale', 0.05, 10, 0.05),
    datum = field('Datum shift (m)', 'datum', -5000, 5000, 1),
    crop = field('Central crop (%)', 'crop', 25, 100, 1);
  const black = field('Elevation of black (m)', 'black', -12000, 12000, 1),
    white = field('Elevation of white (m)', 'white', -12000, 12000, 1);
  form.prepend(black.closest('label')!, white.closest('label')!);
  const hint = document.createElement('p');
  hint.className = 'hint';
  setText(hint, 'Values below 0 m become sea. Increasing the datum lowers the terrain.');
  const sizeNote = document.createElement('p');
  sizeNote.className = 'hint';
  setText(sizeNote, 'Size read from the file');
  // Size controls are moved between stage panels. Observe their edit events so
  // the provenance note disappears immediately, even before the next chain sync.
  const dismissSizeNote = (event: Event): void => {
    const target = event.target as HTMLElement | null;
    const selector = event.type === 'click' ? '[data-extent]' : '[data-setting-path="extent"], [data-slider-path="extent"], [data-field-path="terrain.sampleSpacing"], [data-heightmap-setting="extent"], [data-heightmap-setting="definition"]';
    if (!target?.closest?.(selector)) return;
    const sketch = bindings.getSettings().terrain?.sketch;
    if (!source || !sketch?.processing || (sketch !== source.input && sketch !== produced)) return;
    source.sizeEdited = true;
    sizeNote.hidden = true;
  };
  document.addEventListener('input', dismissSizeNote, true);
  document.addEventListener('change', dismissSizeNote, true);
  document.addEventListener('click', dismissSizeNote, true);
  const reset = document.createElement('button');
  reset.type = 'button';
  reset.className = 'small';
  setText(reset, 'Restore the source');
  reset.onclick = () => {
    fit.scale = 1;
    fit.datum = 0;
    fit.crop = 100;
    [fit.black, fit.white] = source?.range ?? [0, 1200];
    applyFit(bindings.getSettings());
    bindings.onChange();
    sync();
  };
  const summary = document.createElement('div');
  summary.className = 'heightmap-fit-summary';
  summary.append(status, sizeNote);
  host.append(summary, form, hint, reset);
  // Collapsed-row access: the vertical scale, bound to the same fit model.
  const quick = document.createElement('label');
  quick.className = 'parameter-field parameter-number quick-field';
  const quickCaption = document.createElement('span');
  quickCaption.className = 'parameter-caption';
  setText(quickCaption, 'Vertical scale ×');
  const quickInput = document.createElement('input');
  quickInput.type = 'number';
  quickInput.min = '.05';
  quickInput.max = '10';
  quickInput.step = '.05';
  quickInput.id = 'heightmap-fit-scale-quick';
  quickInput.addEventListener('change', () => {
    scale.value = quickInput.value;
    scale.dispatchEvent(new Event('change'));
  });
  quick.append(quickCaption, quickInput);
  let rangeSketch: TerrainSketch | undefined,
    lo = Infinity,
    hi = -Infinity;
  function sync(): void {
    const settings = bindings.getSettings();
    capture(settings);
    const sketch = settings.terrain?.sketch,
      active = !!sketch?.processing && !!source;
    for (const input of [black, white, scale, datum, crop, quickInput]) input.disabled = !active || !!bindings.disabled?.();
    reset.disabled = !active || !!bindings.disabled?.();
    if (document.activeElement !== scale) scale.value = String(fit.scale);
    if (document.activeElement !== quickInput) quickInput.value = String(fit.scale);
    if (document.activeElement !== datum) datum.value = String(convertUnits(fit.datum, 'm', displayUnit('m', getDistanceUnit())));
    if (document.activeElement !== crop) crop.value = String(fit.crop);
    crop.min = String(source ? Math.max(25, Math.min(100, Math.ceil((Math.max(16, adaptedExtent(settings) / 1000) / source.sketch.resolution) * 100))) : 25);
    for (const [key, input] of [
      ['black', black],
      ['white', white],
      ['datum', datum],
    ] as const) {
      if (document.activeElement !== input) input.value = String(convertUnits(fit[key], 'm', displayUnit('m', getDistanceUnit())));
      input.min = String(convertUnits(key === 'datum' ? -5000 : -12000, 'm', displayUnit('m', getDistanceUnit())));
      input.max = String(convertUnits(key === 'datum' ? 5000 : 12000, 'm', displayUnit('m', getDistanceUnit())));
      input.step = 'any';
    }
    black.closest('label')!.hidden = white.closest('label')!.hidden = !active || !source?.range;
    if (active && source && source.width !== settings.extent) source.sizeEdited = true;
    sizeNote.hidden = !active || source?.width === undefined || !!source.sizeEdited || source.width !== settings.extent;
    if (!active || !sketch) {
      setText(status, 'No heightmap loaded yet. Import one from the sidebar.');
      return;
    }
    if (rangeSketch !== sketch) {
      rangeSketch = sketch;
      lo = Infinity;
      hi = -Infinity;
      for (const h of sketch.heights) {
        lo = Math.min(lo, h);
        hi = Math.max(hi, h);
      }
    }
    setDynamicText(
      status,
      () =>
        `${source!.name} · ${sketch.resolution.toLocaleString(numberLocale())} × ${sketch.resolution.toLocaleString(numberLocale())} px · ${formatDistance(adaptedExtent(settings), getDistanceUnit(), numberLocale())} · ${convertUnits(adaptedExtent(settings) / sketch.resolution, 'm', displayUnit('m', getDistanceUnit())).toLocaleString(numberLocale(), { maximumFractionDigits: 2 })} ${displayUnit('m', getDistanceUnit())}/px · ${formatDistance(lo, getDistanceUnit(), numberLocale())} → ${formatDistance(hi, getDistanceUnit(), numberLocale())}`,
    );
  }
  registerMessages({ 'Imported heightmap': { en: 'Imported heightmap', fr: 'Heightmap importée' } });
  onUnitsChange(sync);
  sync();
  return { sync, quick, summary };
}
