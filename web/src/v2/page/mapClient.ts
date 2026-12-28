/**
 * The map: the StudioClient on #map-canvas (2D view, minimap, runs), its scale label, the measure tool and the selection
 * outline. Mounted by main.ts right after the shell; every later module reaches the map through `state.client`.
 */
import { byHand } from '../cityCode';
import type { PageActions, PageState } from './contract';
import { setText, numberLocale } from '../i18n';
import { StudioClient } from '../client';
import { createSelectionOverlay } from '../selectionOverlay';
import { mountMeasureTool } from '../measureTool';
import { mountPinTool } from '../pinTool';
import { paintShoreOnMap } from './reshore';
import { landShapes, mountLandEditSync, mountLandShape } from '../landShapes';
import { completeTerrainPreview } from './view3d';
import { mountConstructionLayers } from '../constructionLayers';
import { mountZoneLayerTool } from '../zoneLayerTool';
import type { ScreenProjection } from '../../render/world/camera';
import type { World } from '../../gen/types';
import { F as RUNTIME_FALLBACK } from '../runtimeChoices';
import { $ } from './dom';

export function mountMapClient(state: PageState, actions: PageActions): void {
  state.canvas = $<HTMLCanvasElement>('#map-canvas');
  const map = $('#map');

  // The scale label follows the view at most every SCALE_LABEL_MS, and only when its text changes: written in every
  // frame of a gesture, its attribute and text mutations made the page recompute styles and lay the label out per frame.
  const SCALE_LABEL_MS = 120;

  let scaleLabelText = '',
    scaleLabelAt = 0,
    scaleLabelTimer: ReturnType<typeof setTimeout> | undefined,
    zones: ReturnType<typeof mountZoneLayerTool> | undefined,
    lastProjection: ScreenProjection | undefined,
    lastWorld: World | undefined;

  const writeScaleLabel = (): void => {
    scaleLabelTimer = undefined;
    scaleLabelAt = performance.now();
    const text = `≈ ${Math.round(80 / state.client.viewer.getView().scale).toLocaleString(numberLocale())} m`;
    if (text !== scaleLabelText) {
      scaleLabelText = text;
      setText($('#scale-label'), text);
    }
  };

  state.client = new StudioClient(
    state.canvas,
    map,
    $<HTMLCanvasElement>('#minimap'),
    actions.updateProgress,
    e => void actions.reportGenerationFailure(e.message),
    () => {
      state.selectionOutline?.refresh();
      const projection = state.client.viewer.projection(),
        world = state.previewBase ? undefined : state.world;
      if (projection !== lastProjection || world !== lastWorld) {
        lastProjection = projection;
        lastWorld = world;
        zones?.refresh();
        map.dispatchEvent(new Event('v2-map-view'));
      }
      if (scaleLabelTimer !== undefined) return;
      const wait = SCALE_LABEL_MS - (performance.now() - scaleLabelAt);
      if (wait <= 0) writeScaleLabel();
      else scaleLabelTimer = setTimeout(writeScaleLabel, wait);
    },
  );

  state.client.onNativeLost = () => actions.toast(RUNTIME_FALLBACK.nativeLost);

  // The size of the map, read again only once it changed: reading it in every frame of a gesture laid the page out each time.
  let mapSize: { width: number; height: number } | undefined;
  if (typeof ResizeObserver !== 'undefined') new ResizeObserver(() => (mapSize = undefined)).observe($('#map'));
  const groundAt = (sx: number, sy: number) => {
    const { width, height } = (mapSize ??= { width: $('#map').clientWidth, height: $('#map').clientHeight });
    return state.client.groundAt(sx, sy, width, height);
  };
  mountMeasureTool({ map: $('#map'), canvas: state.canvas, slot: $('.view-strip'), readout: $('#cursor-readout'), projection: () => state.client.viewer.projection(), groundAt, getHeight: () => state.world?.terrain.height, getMapSize: () => state.world?.mapSize });
  mountPinTool({
    map: $('#map'),
    canvas: state.canvas,
    slot: $('.view-strip'),
    getView: () => state.client.viewer.getView(),
    setView: view => state.client.viewer.setView(view),
    projection: () => state.client.viewer.projection(),
    groundAt,
    getWorld: () => state.world,
    getSettings: () => state.settings,
    changed: () => actions.touchRecipe(),
  });

  // E27/E33: diagnostic layers and scoped local land-use / relief edits in the "Terrain and areas" editor section.
  // Edits go through applyDirectMapEdit, so the edit history undoes them and a run in progress refuses them.
  zones = mountZoneLayerTool({
    map: $('#map'),
    canvas: state.canvas,
    host: () => document.querySelector<HTMLElement>('#edit-zones') ?? $('.view-strip'),
    getView: () => state.client.viewer.getView(),
    projection: () => state.client.viewer.projection(),
    groundAt,
    getWorld: () => (state.previewBase ? undefined : state.world),
    roadsVisible: () => state.settings.appearance?.composition?.networks.roads.visible !== false,
    completePreview: () => completeTerrainPreview(state, actions),
    busy: () => state.busy,
    inspectSubdivision: (kind, p, key) => actions.inspectSubdivision(kind, p, key),
    inspectEntity: p => actions.inspectEntity(p),
    paintLand: (path, radius, kind) => landShapes(state, actions).paint(path, radius, kind),
    paintShore: (kind, path, radius) => paintShoreOnMap(state, actions, kind, path, radius),
    apply: next => actions.applyDirectMapEdit(byHand(next), 'Relief'),
    followRelief: terrain => state.client.followRelief(terrain),
    reliefPresented: () => state.client.reliefPresented(),
    toast: (message, error) => actions.toast(message, error),
  });

  const areas = document.querySelector<HTMLElement>('#edit-zones');
  if (areas) {
    mountLandShape(areas, state, actions);
    mountConstructionLayers(areas, state, actions);
  }
  mountLandEditSync(state, actions);

  state.selectionOutline = createSelectionOverlay(
    $('#map'),
    () => state.client.viewer.getView(),
    () => state.client.viewer.projection(),
    volume => state.client.highlightBuilding(volume),
  );

  window.addEventListener('v2-edit-mode', event => {
    const token = (event as CustomEvent<string>).detail;
    // A sticky map selection keeps its outline through tab changes (see editingTools).
    // What is being placed is outlined under the pointer; the last selection is not.
    document.body.classList.toggle('v2-placing', token === 'placement');
    if (['navigate', '3d', 'placement'].includes(token) || (token === 'family' && !$<HTMLInputElement>('#inspect-mode').checked)) state.selectionOutline.set();
  });
}
