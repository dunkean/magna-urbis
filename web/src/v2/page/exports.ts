/**
 * The export dialog: PNG, SVG and Universal VTT maps (whole or cropped), projects, recipes, seeds and heightmaps, and the
 * Save map shortcut. Also opens the page's dialogs, refreshing the export options first for the export dialog.
 */
import { ambienceLook } from '../../render/style/ambience';
import type { PageActions, PageState } from './contract';
import { setText, bindTree, translate, registerMessages, numberLocale, insertHTML } from '../i18n';
import { mapPresentation } from '../mapPresentation';
import { mapRect } from '../mapDimensions';
import { ruralSemanticLegend } from '../../render/semanticLayer';
import { withRuralDetails } from '../../render/ruralDetails';
import { resolveSettingsAppearance, resolvedDisplayOptions } from '../appearance';
import { lookOfVariant, presetComposition } from '../../render/composition';
import { isTerrainStyle } from '../../render/terrainStyle';
import { mapMetadata } from '../exportMetadata';
import { gridMeasure, orthographicExportFrame, tableScene, tokenCell, UVTT_MAX_GRID_PIXELS, UVTT_MIN_GRID_PIXELS, uvttFrame, type SceneLight, type UvttFrame } from '../uvtt';
import { getDistanceUnit } from '../units';
import { encodeVttMap, fileName, isBattlePicture, isVttExport, type PictureExport, type VttExport } from '../vttFormats';
import { withDensity } from '../beta/plate/model';
import { encodeMapMesh, isMeshExport, type MeshExport } from '../meshFormats';
import { viewRect } from '../../render/view';
import type { ExportRect } from '../../ui/exportCropGeometry';
import type { World } from '../../gen/types';
import type { ExportLayers } from '../../render/exportLayers';
import { chooseExportArea, type ExportArea } from '../../ui/exportCrop';
import { exportRetentionNotice, isCompleteProjectExport, supportsSvgExport } from '../exportOptions';
import { heightmapPng } from '../../ui/terrainHeightmap';
import ExportWorker from '../export.worker?worker';
import type { SvgGroundImage } from '../export.worker';
import { migrateUrbanSeeds } from '../urbanSeeds';
import { $ } from './dom';
import { MAX_JSON_PROJECT_BYTES, projectWorld } from '../project';
import { writeProject } from './projectWorkers';
import { recipeExportRequest } from './recipeSharing';
import { sharedSettings } from '../gameNotes';
import { exportChoice, type ExportChoice } from '../beta/notes/exportChoice';
import { exportFramer } from './exportFrame';
import { captureWorldPng } from './worldNavigation';
import { M as INSIDE } from '../interiors/messages';
import type { GlbFilm } from '../beta/film/glbFilm';
import { withPicture } from '../beta/tracing/picture';
import { autosaveHeld } from '../autosave';

export function createExportsActions(state: PageState, actions: PageActions) {
  function download(blob: Blob, name: string): void {
    const url = URL.createObjectURL(blob),
      a = document.createElement('a');
    a.href = url;
    a.download = name;
    document.body.append(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 30000);
  }

  /** For the players or for the master, when the map has notes or fog. */
  const choice = (): ExportChoice => exportChoice(state, () => $('#export-map-options'));

  /** The last SVG was written without its relief background. */
  let missingRelief = false;

  async function svgExport(world: World, width: number, { settings, resolved }: ReturnType<typeof exportAppearance>, layers: Partial<ExportLayers>, area?: ExportArea): Promise<Blob> {
    if (!supportsSvgExport(resolved)) throw new Error(translate('SVG is unavailable for the current style. Use PNG.'));
    if (!resolved.cartography.roads) {
      layers.roads = false;
      layers.streets = false;
    }
    if (!resolved.ground.layers.water) layers.water = false;
    const display = resolvedDisplayOptions(resolved);
    if (!resolved.ground.layers.relief) display.raster = false;
    const lu = resolved.composition.landuse;
    if (layers.landuse !== false && lu.rural !== 'off') display.semanticLegend = ruralSemanticLegend(world.landuse, lu.classes, lu.rural); // urban entries need the city scenes (composite path only)
    const brushes = resolved.cartography.painted ? (await import('../../render/assets/brushAssets')).BRUSH_SOURCES : undefined;
    const frame = mapExportFrame(world, width, area?.rect);
    const rect = frameBounds(frame);
    let ground: SvgGroundImage | undefined;
    if (display.raster !== false && layers.terrain !== false) {
      try {
        const png = await state.client.exportMapPng(world, settings, resolved, frame, { ...layers, water: false, landuse: false }, true);
        ground = { png, rect };
      } catch (error) {
        // Only this background picture needs the graphics card: the vector map is still worth having without it.
        actions.log(`SVG relief background: ${error instanceof Error ? error.message : String(error)}`);
        display.raster = false;
        missingRelief = true;
      }
    }
    const worker = new ExportWorker();
    try {
      return await new Promise<Blob>((resolve, reject) => {
        const timer = setTimeout(() => reject(new Error('SVG export timed out')), 120000);
        worker.onmessage = ({ data }) => {
          clearTimeout(timer);
          data.error ? reject(new Error(data.error)) : resolve(data.blob);
        };
        worker.onerror = e => {
          clearTimeout(timer);
          reject(new Error(e.message));
        };
        worker.onmessageerror = () => {
          clearTimeout(timer);
          reject(new Error('Could not read the SVG export.'));
        };
        try {
          worker.postMessage({
            id: 1,
            world: exportWorld(withRuralDetails(mapPresentation(world, settings), layers.landuse === false ? {} : resolved.cartography.rural)),
            options: {
              width,
              viewport: (area || world.options.mapDimensions) && { viewBox: [rect.x, rect.y, rect.width, rect.height], width: frame.width, height: frame.height },
              style: resolved.palette.mapStyle,
              layers,
              roadLook: resolved.composition.networks.roads.look,
              roadEmphasis: resolved.composition.networks.roads.emphasis,
              roadNight: ambienceLook(resolved.composition.ambience).moonlight,
            },
            display,
            brushes,
            ground,
          });
        } catch (error) {
          clearTimeout(timer);
          reject(error);
        }
      });
    } finally {
      worker.terminate();
    }
  }

  function exportLayers(): Partial<ExportLayers> {
    return Object.fromEntries(Array.from($('#export-dialog').querySelectorAll<HTMLInputElement>('[data-layer]')).map(c => [c.dataset.layer, c.checked]));
  }

  function mapExportFrame(world: World, width: number, rect = mapRect(world)) {
    return orthographicExportFrame(rect, width);
  }

  function frameBounds(frame: ReturnType<typeof orthographicExportFrame>): ExportRect {
    const { minX, minY, maxX, maxY } = viewRect(frame.view, frame.width, frame.height);
    return { x: minX, y: minY, width: maxX - minX, height: maxY - minY };
  }

  async function pngMapExport(width: number, crop: boolean): Promise<Blob | null> {
    const world = state.world!;
    const appearance = exportAppearance(world);
    const { settings } = appearance;
    const names = exportFramer()?.names(width) ?? 1,
      { composition } = appearance.resolved,
      resolved = names === 1 ? appearance.resolved : { ...appearance.resolved, composition: { ...composition, text: { ...composition.text, enlarged: names } } };
    const layers = exportLayers();
    const area = crop ? await mapExportArea(world, width, appearance, layers) : undefined;
    if (area === null) return null;
    setText($('#export-note'), 'Rendering the export…');
    const frame = mapExportFrame(world, width, area?.rect);
    const picture = await choice().picture(await state.client.exportMapPng(world, settings, resolved, frame, layers), frame);
    return area && exportFramer() ? exportFramer()!.picture(picture, area.rect) : picture;
  }

  async function svgMapExport(width: number, crop: boolean): Promise<{ blob: Blob; missingRelief: boolean } | null> {
    missingRelief = false;
    const world = state.world!;
    const appearance = exportAppearance(world);
    const layers = exportLayers();
    let area: ExportArea | null | undefined;
    try {
      area = crop ? await mapExportArea(world, width, appearance, layers) : undefined;
    } catch (error) {
      // No picture to choose the area on without WebGL: the vector map is exported whole.
      actions.log(`SVG area preview: ${error instanceof Error ? error.message : String(error)}`);
      appearance.resolved.ground.layers.relief = false;
      area = undefined;
      missingRelief = true;
    }
    if (area === null) return null;
    setText($('#export-note'), 'Rendering the export…');
    const blob = await svgExport(world, width, appearance, layers, area);
    return { blob, missingRelief };
  }

  function exportAppearance(world: World | undefined, detailed = false) {
    const base = state.settings;
    const initial = resolveSettingsAppearance(base, world, 'export');
    const requested = $<HTMLSelectElement>('#export-style').value;
    const explicit = isTerrainStyle(requested);
    if (!explicit && !detailed) return { settings: base, resolved: initial };
    const current = initial.composition.recipe;
    const selected = explicit ? presetComposition(lookOfVariant(requested)) : current;
    const composition = explicit ? { ...selected, annotations: current.annotations, ground: { ...selected.ground, variant: requested }, effects: { ...current.effects, relief: selected.effects.relief } } : selected;
    const settings = {
      ...base,
      appearance: {
        ...base.appearance,
        style: base.options.style,
        diagnostic: 'none' as const,
        city: detailed ? { ...base.appearance?.city, view: 'buildings' as const, diagnostic: 'none' as const, layers: { ...base.appearance?.city?.layers, enclosures: true } } : base.appearance?.city,
        composition: detailed ? { ...composition, buildings: { ...composition.buildings, visible: true, look: 'detailed-volumes' as const, roof: 'crafted' as const }, annotations: { legend: false, cartouche: false } } : composition,
      },
    };
    return { settings, resolved: resolveSettingsAppearance(settings, world, 'export') };
  }

  async function mapExportArea(world: World, width: number, appearance: ReturnType<typeof exportAppearance>, layers: Partial<ExportLayers>, validate?: (rect: ExportRect) => string | undefined): Promise<ExportArea | null> {
    const framed = exportFramer()?.area(width);
    if (framed) {
      const problem = validate?.(framed.rect);
      if (problem) throw new Error(problem);
      return framed;
    }
    setText($('#export-note'), 'Preparing the map preview…');
    const bounds = mapRect(world);
    const { settings, resolved } = appearance;
    const png = await state.client.exportMapPng(world, settings, resolved, mapExportFrame(world, 960), layers);
    return chooseExportArea(png, bounds, width, bindTree, validate);
  }

  async function mapExportRect(world: World, width: number, crop: boolean, appearance: ReturnType<typeof exportAppearance>, layers: Partial<ExportLayers>): Promise<ExportRect | null> {
    return crop ? ((await mapExportArea(world, width, appearance, layers))?.rect ?? null) : mapRect(world);
  }

  function areaName(name: string, area: ExportRect, crop: boolean): string {
    const style = $<HTMLSelectElement>('#export-style').value;
    const base = isTerrainStyle(style) ? `${name}-${style}` : name;
    if (!crop) return base;
    const [x, y, w, h] = [area.x, area.y, area.width, area.height].map(Math.round);
    return `${base}-${x}-${y}-${w}x${h}`;
  }

  /** An inch a square, on the screen of a table or on paper. */
  async function battleFile(format: PictureExport, png: Blob, rect: ExportRect, frame: UvttFrame): Promise<{ blob: Blob; extension: string }> {
    if (format === 'battle-png') return { blob: new Blob([withDensity(new Uint8Array(await png.arrayBuffer()), frame.pixelsPerGrid)], { type: 'image/png' }), extension: 'png' };
    const { A4, battlePdf, LETTER, SHEET_SQUARES } = await import('../battlemap/paper');
    const squares = [rect.width / frame.metresPerGrid, rect.height / frame.metresPerGrid] as const;
    if ((squares[0] * squares[1]) / (SHEET_SQUARES[0] * SHEET_SQUARES[1]) > 60) throw new Error(translate('This would take more than 60 sheets. Frame a smaller area, or put more metres in a square.'));
    const image = await createImageBitmap(png),
      canvas = new OffscreenCanvas(image.width, image.height);
    canvas.getContext('2d')!.drawImage(image, 0, 0);
    const pixels = [image.width, image.height] as const;
    image.close();
    const jpeg = new Uint8Array(await (await canvas.convertToBlob({ type: 'image/jpeg', quality: 0.92 })).arrayBuffer());
    const { pdf } = battlePdf(jpeg, pixels, squares, /^en-(US|CA)/.test(navigator.language) ? LETTER : A4);
    return { blob: new Blob([pdf], { type: 'application/pdf' }), extension: 'pdf' };
  }

  async function uvttMapExport(format: VttExport, name: string, width: number, crop: boolean): Promise<{ blob: Blob; extension: string; metres: number } | null> {
    const world = state.world!;
    const appearance = exportAppearance(world, true);
    const layers = exportLayers();
    const grid = $<HTMLInputElement>('#export-vtt-grid');
    if (!grid.checkValidity()) throw new Error(translate('Enter a positive distance per VTT grid cell.'));
    const universal = format === 'dd2vtt';
    const requestedMetres = grid.value === '' ? undefined : grid.valueAsNumber;
    const unit = getDistanceUnit();
    const tokenCellMetres = requestedMetres ?? tokenCell(unit);
    // The square of a figure wherever the picture is fine enough to show it, else a round one.
    const frameOf = (area: ExportRect): UvttFrame => {
      const figure = uvttFrame(area, width, tokenCellMetres, unit);
      return universal || requestedMetres !== undefined || figure.pixelsPerGrid >= 50 ? figure : uvttFrame(area, width, undefined, unit);
    };
    const gridProblem = (frame: UvttFrame): string | undefined => {
      const { pixelsPerGrid } = frame;
      if (!Number.isFinite(pixelsPerGrid) || pixelsPerGrid > width) return translate('The VTT grid cell is larger than the export area.');
      if (!universal && pixelsPerGrid < 50) return translate('Use a larger distance per cell, a higher resolution, or a smaller export area. The VTT grid needs at least 50 pixels per cell.');
      if (universal && pixelsPerGrid < UVTT_MIN_GRID_PIXELS) {
        const maxSide = Math.floor((width * tokenCellMetres) / UVTT_MIN_GRID_PIXELS);
        return translate('With this resolution and grid scale, select an area up to {length} m on its longest side.').replace('{length}', maxSide.toLocaleString(numberLocale()));
      }
      if (universal && pixelsPerGrid > UVTT_MAX_GRID_PIXELS) return translate('Select a larger area, use a lower resolution, or reduce the distance per cell. MapTool supports up to 350 pixels per cell.');
    };
    const rect = crop ? (await mapExportArea(world, width, appearance, layers, area => gridProblem(frameOf(area))))?.rect : mapRect(world);
    if (!rect) return null;
    const frame = frameOf(rect);
    const problem = gridProblem(frame);
    if (problem) throw new Error(problem);
    setText($('#export-note'), 'Rendering the VTT map…');
    const battle = exportFramer()?.battle?.();
    let png = await state.client.exportMapPng(world, appearance.settings, appearance.resolved, frame, battle && !battle.names ? { ...layers, labels: false } : layers);
    const roofless = layers.city !== false && $<HTMLInputElement>('#export-vtt-inside').checked ? await import('../interiors/battle') : undefined,
      opened = (await roofless?.openHouses(world, rect, state.settings.interiors, (done, all) => setText($('#export-note'), translate(INSIDE.opening).replace('{done}', String(done)).replace('{all}', String(all))))) ?? [];
    if (roofless) png = await roofless.openPicture(png, rect, opened, isBattlePicture(format));
    if (battle) png = await battle.picture(png, world, appearance.settings, rect, opened);
    if (isBattlePicture(format)) return { ...(await battleFile(format, png, rect, frame)), metres: frame.metresPerGrid };
    const obstacles = $<HTMLInputElement>('#export-vtt-building-walls').checked;
    const light = $<HTMLSelectElement>('#export-vtt-light').value as SceneLight;
    const closed = tableScene(world, rect, obstacles, layers.city !== false),
      scene = (obstacles && roofless?.openScene(closed, opened)) || closed;
    const middle = { x: rect.x + rect.width / 2, y: rect.y + rect.height / 2 };
    const away = (place: { center: { x: number; y: number } }): number => Math.hypot(place.center.x - middle.x, place.center.y - middle.y);
    const place = crop ? (world.settlements ?? []).filter(item => item.name && away(item) < item.radius + rect.width / 2).sort((a, b) => away(a) - away(b))[0]?.name : undefined;
    const metadata = $<HTMLInputElement>('#export-metadata').checked ? mapMetadata(mapPresentation(world, appearance.settings), rect, layers, { settings: state.settings, mods: state.mods }) : undefined;
    const archive = await encodeVttMap(format, scene, frame, png, fileName(place ?? '') || areaName(name, rect, crop), { light, unit }, metadata, place);
    return { ...archive, metres: frame.metresPerGrid };
  }

  async function meshMapExport(format: MeshExport, name: string, width: number, crop: boolean, film?: (origin: { x: number; y: number }) => GlbFilm): Promise<{ blob: Blob; extension: string } | null> {
    const world = state.world!;
    const appearance = exportAppearance(world, true);
    const layers = exportLayers();
    const rect = await mapExportRect(world, width, crop, appearance, layers);
    if (!rect) return null;
    setText($('#export-note'), 'Building the 3D export…');
    const frame = orthographicExportFrame(rect, width);
    const area = frameBounds(frame);
    let texture: Uint8Array | undefined;
    if (layers.terrain !== false) {
      const png = await state.client.exportMapPng(world, appearance.settings, appearance.resolved, frame, { ...layers, city: false, labels: false });
      texture = new Uint8Array(await png.arrayBuffer());
    }
    const { mapMesh } = await import('../mapMesh');
    const resolution = Number($<HTMLSelectElement>('#export-mesh-grid').value);
    const trees = $<HTMLInputElement>('#export-mesh-trees').checked ? await (await import('../exportTrees')).exportTreeInputs(world, appearance.settings) : undefined;
    const facts = mapMetadata(mapPresentation(world, appearance.settings), area, layers, { settings: state.settings, mods: state.mods }),
      metadata = $<HTMLInputElement>('#export-metadata').checked ? facts : undefined,
      separate = $<HTMLInputElement>('#export-mesh-objects').checked;
    const scene = await mapMesh(world, area, resolution, layers, !appearance.resolved.underdark && appearance.resolved.city.groundShaping, appearance.resolved.city.terraces, trees, metadata, separate);
    if (!scene.parts.length) throw new Error(translate('The selected area and layers contain no 3D meshes.'));
    const { bytes, extension, type } = await encodeMapMesh(scene, format, areaName(name, rect, crop), texture, {
      separate,
      film: film?.(scene.origin),
      names: new Map(facts.features.flatMap(f => (f.name && f.sourceId !== undefined ? [[String(f.sourceId), f.name] as const] : []))),
    });
    return { blob: new Blob([bytes as Uint8Array<ArrayBuffer>], { type }), extension };
  }

  /** The SVG export never reads the native town snapshots: they are not cloned into its worker. */
  function exportWorld(world: World): World {
    if (!world.debug?.v2RustCities) return world;
    const { v2RustCities: _cities, ...debug } = world.debug;
    return { ...world, debug };
  }

  async function heightmapBlob(): Promise<{ blob: Blob; metadata: Blob }> {
    if (!state.world) throw new Error('Create a map first.');
    const grid = state.world.terrain.height;
    if (grid.w !== grid.h) throw new Error('The heightmap export needs a square map.');
    let lo = Infinity,
      hi = -Infinity;
    for (const value of grid.data) {
      lo = Math.min(lo, value);
      hi = Math.max(hi, value);
    }
    // The same 16-bit file as the relief editor's: its metre range is embedded, an import gives the same altitudes back.
    const dimensions = state.world.options.mapDimensions;
    const png = heightmapPng({ version: 1, resolution: grid.w, heights: grid.data as unknown as number[] }, state.world.mapSize, dimensions);
    actions.log(`16-bit heightmap: black ${lo.toFixed(3)} m, white ${hi.toFixed(3)} m. Use a JSON project to retain FP32.`);
    const pixels = new DataView(png.buffer, png.byteOffset, png.byteLength);
    const metadata = new Blob([JSON.stringify({ format: 'magna-urbis-heightmap', version: 1, width: pixels.getUint32(16), height: pixels.getUint32(20), mapSize: state.world.mapSize, dimensions, minHeight: lo, maxHeight: hi, seed: state.world.seed }, null, 2)], {
      type: 'application/json',
    });
    return { blob: new Blob([png as Uint8Array<ArrayBuffer>], { type: 'image/png' }), metadata };
  }

  function syncExportOptions(): void {
    const svg = $<HTMLOptionElement>('#export-format option[value="svg"]'),
      available = supportsSvgExport(exportAppearance(state.world).resolved);
    svg.disabled = !available;
    setText(svg, available ? 'SVG vector map' : 'SVG vector map · unavailable for this style');
    const select = $<HTMLSelectElement>('#export-format');
    if (!available && select.value === 'svg') select.value = 'png';
    const format = select.value;
    $('#export-map-options').hidden = !['png', 'svg'].includes(format) && !isVttExport(format) && !isMeshExport(format);
    $('#export-vtt-options').hidden = !isVttExport(format);
    for (const id of ['light', 'building-walls']) $(`#export-vtt-${id}`).parentElement!.hidden = isBattlePicture(format);
    $<HTMLInputElement>('#export-vtt-grid').placeholder = format === 'dd2vtt' ? tokenCell(getDistanceUnit()).toLocaleString(numberLocale()) : translate('Automatic');
    $('#export-mesh-options').hidden = !isMeshExport(format);
    // A model carries neither the lettering nor the frame of the drawing.
    for (const id of ['labels', 'decor']) $(`#export-dialog [data-layer="${id}"]`).closest('label')!.hidden = isMeshExport(format);
    $('#export-metadata-options').hidden = !isMeshExport(format) && (!isVttExport(format) || isBattlePicture(format));
    const explicit: Record<string, string> = {
      project: 'The JSON project is a readable interchange format. Use Save map for a smaller file.',
      heightmap: '65,536-level PNG with its elevation range, ready to import again. Save map retains the exact FP32 grids.',
      recipe: 'Faithful reproduction requires the same engine version.',
      foundry: 'Includes a Foundry 14 scene JSON and its background image.',
      owlbear: 'Includes a PNG for the scene importer and UVTT for Smoke & Spectre!.',
      roll20: 'Import this UVTT from the Roll20 page menu using Upload Background.',
      'battle-png': 'The picture alone, for any table on a screen. Printed at its own size, a square is an inch wide.',
      'battle-pdf': 'Sheets of paper to cut along the marks and lay edge to edge. Print at actual size: a square is an inch wide.',
      dd2vtt: 'One square is the space of one figure. Crop to a town or a district for correctly sized tokens in MapTool.',
      capture: 'Capture the current view, top or tilted, at the displayed size.',
      obj: 'A model at its real size, in metres, Y up, with its materials and its ground picture. Unzip it before opening the OBJ.',
      godot: 'A Godot 4 project with the model at its real size, in metres. Unzip it, then import the folder from the project list.',
      unity: 'A model at its real size, in metres. In Unity: Assets > Import Package > Custom Package.',
    };
    const note = explicit[format] ?? (isMeshExport(format) ? 'A model at its real size, in metres, Y up. Blender: File > Import > glTF. Resolution controls the texture size.' : '');
    setText($('#export-note'), note);
    const scope = document.getElementById('export-retention');
    if (scope) {
      const hasCommittedMap = !!projectWorld(state);
      scope.classList.toggle('warning', !isCompleteProjectExport(format) || !hasCommittedMap || !!state.previewBase);
      const kind = isVttExport(format) ? 'vtt' : isMeshExport(format) ? 'mesh' : format;
      setText(scope, exportRetentionNotice(kind, hasCommittedMap, !!state.previewBase));
      choice().sync(format);
    }
  }
  return { choice, download, svgMapExport, pngMapExport, uvttMapExport, meshMapExport, heightmapBlob, syncExportOptions };
}

export function mountExports(state: PageState, actions: PageActions): void {
  // The export operations that are not page actions (pngMapExport, svgExport, heightmapBlob).
  const exporter = createExportsActions(state, actions);

  registerMessages({
    'SVG is unavailable for the current style. Use PNG.': { en: 'SVG is unavailable for the current style. Use PNG.', fr: 'Le SVG n’est pas disponible pour le style actuel. Utilisez le PNG.' },
    'SVG vector map · unavailable for this style': { en: 'SVG vector map · unavailable for this style', fr: 'Carte vectorielle SVG · indisponible pour ce style' },
    'Current map style': { en: 'Current map style', fr: 'Style courant de la carte' },
    '3D trees': { en: '3D trees', fr: 'Arbres 3D' },
    'Feature names and metadata': { en: 'Feature names and metadata', fr: 'Noms et métadonnées de la carte' },
    'Universal VTT · .dd2vtt': { en: 'Universal VTT · .dd2vtt', fr: 'Universal VTT · .dd2vtt' },
    'Foundry VTT 14 · Scene ZIP': { en: 'Foundry VTT 14 · Scene ZIP', fr: 'Foundry VTT 14 · Scène ZIP' },
    'Owlbear Rodeo · Map and UVTT ZIP': { en: 'Owlbear Rodeo · Map and UVTT ZIP', fr: 'Owlbear Rodeo · Carte et UVTT ZIP' },
    'Godot 4 · Project ZIP': { en: 'Godot 4 · Project ZIP', fr: 'Godot 4 · Projet ZIP' },
    'Terrain mesh subdivisions': { en: 'Terrain mesh subdivisions', fr: 'Subdivisions du maillage de terrain' },
    'Includes a Foundry 14 scene JSON and its background image.': { en: 'Includes a Foundry 14 scene JSON and its background image.', fr: 'Contient la scène JSON Foundry 14 et son image de fond.' },
    'Includes a PNG for the scene importer and UVTT for Smoke & Spectre!.': { en: 'Includes a PNG for the scene importer and UVTT for Smoke & Spectre!.', fr: 'Contient un PNG pour l’import de scène et un UVTT pour Smoke & Spectre!.' },
    'Import this UVTT from the Roll20 page menu using Upload Background.': { en: 'Import this UVTT from the Roll20 page menu using Upload Background.', fr: 'Dans le menu des pages de Roll20, choisissez Upload Background pour importer cet UVTT.' },
    'A model at its real size, in metres, Y up. Blender: File > Import > glTF. Resolution controls the texture size.': {
      en: 'A model at its real size, in metres, Y up. Blender: File > Import > glTF. Resolution controls the texture size.',
      fr: 'Une maquette à sa taille réelle, en mètres, axe Y vers le haut. Blender : Fichier > Importer > glTF. La résolution règle la taille de la texture.',
    },
    'Building the 3D export…': { en: 'Building the 3D export…', fr: 'Préparation de l’export 3D…' },
    'The selected area and layers contain no 3D meshes.': { en: 'The selected area and layers contain no 3D meshes.', fr: 'La zone et les calques sélectionnés ne contiennent aucun maillage 3D.' },
    'Metres per VTT grid cell': { en: 'Metres per VTT grid cell', fr: 'Mètres par case VTT' },
    'Buildings block vision': { en: 'Buildings block vision', fr: 'Les bâtiments bloquent la vision' },
    'With this resolution and grid scale, select an area up to {length} m on its longest side.': {
      en: 'With this resolution and grid scale, select an area up to {length} m on its longest side.',
      fr: 'Avec cette résolution et cette échelle de grille, sélectionnez une zone de {length} m maximum sur son côté le plus long.',
    },
    'Select a larger area, use a lower resolution, or reduce the distance per cell. MapTool supports up to 350 pixels per cell.': {
      en: 'Select a larger area, use a lower resolution, or reduce the distance per cell. MapTool supports up to 350 pixels per cell.',
      fr: 'Agrandissez la zone, baissez la résolution ou réduisez la distance par case. MapTool accepte jusqu’à 350 pixels par case.',
    },
    'Enter a positive distance per VTT grid cell.': { en: 'Enter a positive distance per VTT grid cell.', fr: 'Saisissez une distance positive par case VTT.' },
    'Use a larger distance per cell, a higher resolution, or a smaller export area. The VTT grid needs at least 50 pixels per cell.': {
      en: 'Use a larger distance per cell, a higher resolution, or a smaller export area. The VTT grid needs at least 50 pixels per cell.',
      fr: 'Augmentez la distance par case ou la résolution, ou réduisez la zone. La grille VTT nécessite au moins 50 pixels par case.',
    },
    'The VTT grid cell is larger than the export area.': { en: 'The VTT grid cell is larger than the export area.', fr: 'La case VTT est plus grande que la zone à exporter.' },
    'Rendering the VTT map…': { en: 'Rendering the VTT map…', fr: 'Rendu de la carte VTT…' },
    'Encoding PNG…': { en: 'Encoding PNG…', fr: 'Encodage du PNG…' },
    'Overhead map · PNG': { en: 'Overhead map · PNG', fr: 'Carte vue du dessus · PNG' },
    'Current view · PNG': { en: 'Current view · PNG', fr: 'Vue actuelle · PNG' },
    '5,600 px · large': { en: '5,600 px · large', fr: '5 600 px · grand format' },
    'Capture the current view, top or tilted, at the displayed size.': { en: 'Capture the current view, top or tilted, at the displayed size.', fr: 'Capture la vue actuelle, de dessus ou inclinée, à la taille affichée.' },
    'Preparing the map preview…': { en: 'Preparing the map preview…', fr: 'Préparation de l’aperçu de la carte…' },
    'Rendering the export…': { en: 'Rendering the export…', fr: 'Rendu de l’export…' },
    'Recadrer l’export': { en: 'Crop the export', fr: 'Recadrer l’export' },
    'Tracez le cadre sur la carte, puis déplacez-le ou tirez ses poignées.': { en: 'Drag on the map to select an area. Move the frame or drag its handles to adjust it.', fr: 'Tracez le cadre sur la carte, puis déplacez-le ou tirez ses poignées.' },
    'Aperçu de la carte à exporter': { en: 'Map export preview', fr: 'Aperçu de la carte à exporter' },
    'Dimensions sur la carte': { en: 'Map dimensions', fr: 'Dimensions sur la carte' },
    'Taille en pixels': { en: 'Pixel dimensions', fr: 'Taille en pixels' },
    'Carte entière': { en: 'Whole map', fr: 'Carte entière' },
    'Coordonnées et dimensions': { en: 'Coordinates and dimensions', fr: 'Coordonnées et dimensions' },
    'Largeur (m)': { en: 'Width (m)', fr: 'Largeur (m)' },
    'Hauteur (m)': { en: 'Height (m)', fr: 'Hauteur (m)' },
    'Names · JSON': { en: 'Names · JSON', fr: 'Noms · JSON' },
    'Faithful reproduction requires the same engine version.': { en: 'Faithful reproduction requires the same engine version.', fr: 'Une reconstruction fidèle exige la même version du moteur.' },
    'JSON project downloaded, but it is too large to be opened here again (256 MiB maximum). Use Save map to keep this map.': {
      en: 'JSON project downloaded, but it is too large to be opened here again (256 MiB maximum). Use Save map to keep this map.',
      fr: 'Projet JSON téléchargé, mais il est trop gros pour être rouvert ici (256 Mio maximum). Utilisez Enregistrer la carte pour conserver cette carte.',
    },
    'SVG downloaded without its relief background: WebGL is unavailable. Reload the page to try again.': {
      en: 'SVG downloaded without its relief background: WebGL is unavailable. Reload the page to try again.',
      fr: 'SVG téléchargé sans son fond de relief : WebGL est indisponible. Rechargez la page pour réessayer.',
    },
    'Wait for the current edit to finish before exporting.': { en: 'Wait for the current edit to finish before exporting.', fr: 'Attendez la fin de la retouche en cours avant d’exporter.' },
  });

  insertHTML($('#export-note'), 'beforebegin', '<p id="export-retention" class="hint" role="status"></p>');
  $('#export-format').setAttribute('aria-describedby', 'export-retention');
  $('#export-go').setAttribute('aria-describedby', 'export-retention');
  $<HTMLSelectElement>('#export-format').onchange = actions.syncExportOptions;
  $<HTMLSelectElement>('#export-style').onchange = actions.syncExportOptions;

  $('#export-go').onclick = async () => {
    if (state.busy || $<HTMLButtonElement>('#export-go').disabled) return;
    const format = $<HTMLSelectElement>('#export-format').value;
    if (autosaveHeld()) {
      actions.toast('Wait for the current edit to finish before exporting.');
      return;
    }
    const savedWorld = projectWorld(state);
    if (isCompleteProjectExport(format) && !savedWorld) {
      actions.toast(exportRetentionNotice(format));
      return;
    }
    migrateUrbanSeeds(state.settings);
    $<HTMLInputElement>('#seed').value = state.settings.options.seed;
    if (!isCompleteProjectExport(format) && !state.world && !['recipe', 'seed', 'names'].includes(format)) {
      actions.toast('Create a map first.');
      return;
    }
    $<HTMLButtonElement>('#export-go').disabled = true;
    $<HTMLButtonElement>('#save-map').disabled = true;
    const dialog = $<HTMLDialogElement>('#export-dialog'),
      opened = dialog.open;
    let exportError: string | undefined;
    let success = 'Export downloaded.',
      cancelled = false;
    const cancel = (): void => void (cancelled = true);
    if (opened) dialog.addEventListener('close', cancel, { once: true });
    /** Closing the window gives the file up. */
    const give = (blob: Blob, file: string): void => {
      if (cancelled) throw new Error('Export cancelled.');
      actions.download(blob, file);
    };
    try {
      const name = `magna-urbis-${state.settings.options.seed.replace(/[^\w-]/g, '_').slice(0, 45)}`;
      if (format === 'binary') {
        give(await writeProject('binary', { settings: await withPicture(state.settings), world: savedWorld, mods: state.mods }), `${name}.project.muproj`);
      } else if (format === 'capture') {
        exporter.choice().check(format);
        give(await exporter.choice().view(await captureWorldPng(state)), `${name}.view${exporter.choice().suffix(format)}.png`);
      } else if (format === 'project' || format === 'recipe') {
        const file = await writeProject('json', format === 'recipe' ? recipeExportRequest(state.settings, state.mods, savedWorld?.mapSize) : { settings: sharedSettings(state.settings), world: savedWorld, mods: state.mods });
        give(file, `${name}.${format}.json`);
        if (file.size > MAX_JSON_PROJECT_BYTES) success = 'JSON project downloaded, but it is too large to be opened here again (256 MiB maximum). Use Save map to keep this map.';
      } else if (format === 'names') {
        const naming = state.settings.naming ?? {};
        give(new Blob([JSON.stringify({ format: 'magna-urbis-v2-names', version: 1, places: naming.places ?? {}, labels: naming.labels ?? {} }, null, 2)], { type: 'application/json' }), `${name}.names.json`);
      } else if (format === 'seed') {
        give(new Blob([JSON.stringify({ format: 'magna-urbis-v2-seed', version: 1, seed: state.settings.options.seed })], { type: 'application/json' }), `${name}.seed.json`);
      } else if (format === 'heightmap') {
        const result = await exporter.heightmapBlob();
        give(result.blob, `${name}.heightmap.png`);
        give(result.metadata, `${name}.heightmap.metadata.json`);
      } else {
        exporter.choice().check(format);
        actions.toast('Preparing map layers…');
        setText($('#export-note'), 'Preparing map layers…');
        await new Promise<void>(resolve => setTimeout(resolve, 0));
        const width = Number($<HTMLSelectElement>('#export-resolution').value),
          crop = $<HTMLInputElement>('#export-crop').checked;
        let blob: Blob | null,
          extension = format;
        if (format === 'png') blob = await exporter.pngMapExport(width, crop);
        else if (isVttExport(format)) {
          const result = await exporter.uvttMapExport(format, name, width, crop);
          blob = result?.blob ?? null;
          extension = result?.extension ?? format;
          if (result && format !== 'foundry' && !isBattlePicture(format)) {
            const { distance, units } = gridMeasure(result.metres, getDistanceUnit());
            success = translate('VTT export downloaded. On your table, one square is {distance}.').replace('{distance}', `${distance.toLocaleString(numberLocale(), { maximumSignificantDigits: 4 })} ${units}`);
          }
        } else if (isMeshExport(format)) {
          const result = await exporter.meshMapExport(format, name, width, crop);
          blob = result?.blob ?? null;
          extension = result?.extension ?? format;
        } else {
          const result = await exporter.svgMapExport(width, crop);
          blob = result?.blob ?? null;
          if (result?.missingRelief) success = 'SVG downloaded without its relief background: WebGL is unavailable. Reload the page to try again.';
        }
        if (!blob) return;
        give(blob, `${name}${exporter.choice().suffix(format)}.${extension}`);
      }
      dialog.removeEventListener('close', cancel);
      actions.log(`Export : ${format}`);
      actions.toast(success);
      $<HTMLDialogElement>('#export-dialog').close();
    } catch (e) {
      exportError = e instanceof Error ? e.message : String(e);
      if (cancelled) exportError = 'Export cancelled.';
      actions.toast(exportError, !cancelled);
    } finally {
      dialog.removeEventListener('close', cancel);
      $<HTMLButtonElement>('#export-go').disabled = false;
      $<HTMLButtonElement>('#save-map').disabled = state.busy;
      actions.syncExportOptions();
      if (exportError) setText($('#export-note'), exportError);
    }
  };

  $('#save-map').onclick = () => {
    $<HTMLSelectElement>('#export-format').value = 'binary';
    $('#export-go').click();
  };
}
