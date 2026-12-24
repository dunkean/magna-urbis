/**
 * The selection tool of the view strip, the one selection level selector (moved into the Editor's selection section by
 * editingTools.ts), and the editing tools that switch the map between navigation, selection and the editors of the workbench bar.
 */
import type { PageActions, PageState } from './contract';
import { insertHTML, registerMessages } from '../i18n';
import { mountEditingTools, networkAccess } from '../editingTools';
import { isFreeEye, isTilted } from '../../render/world/camera';
import { restoreTerrainPreviewBase } from './view3d';
import { $ } from './dom';

registerMessages({
  Select: { en: 'Select', fr: 'Sélectionner' },
  'Select on the map: click a place, a building, a road, a wall or a river to see its sheet.': {
    en: 'Select on the map: click a place, a building, a road, a wall or a river to see its sheet.',
    fr: 'Sélectionner sur la carte : cliquez un lieu, un bâtiment, une route, une enceinte ou une rivière pour voir sa fiche.',
  },
  Anything: { en: 'Anything', fr: 'Tout' },
});
const SELECT_ICON =
  '<svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><path fill="none" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round" d="M5 3.5 18.5 12l-6 1.6L9 19.5z"/><path fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" d="m13.5 14.5 4 6"/></svg>';

export function mountEditingToolbar(state: PageState, actions: PageActions): void {
  insertHTML(
    $('#measure-tool'),
    'beforebegin',
    `<button id="select-tool" type="button" class="measure-tool-button" aria-pressed="false" aria-label="Select" title="Select on the map: click a place, a building, a road, a wall or a river to see its sheet.">${SELECT_ICON}</button>`,
  );
  insertHTML(
    $('#inspect-mode').parentElement!,
    'beforeend',
    `<select id="inspect-target" aria-label="Inspection level" style="width:90px;padding:3px 5px;font-size:10px"><option value="any">Anything</option><option value="settlement">Settlements</option><option value="quarter">Quarter</option><option value="block">Block</option><option value="parcel">Parcel</option><option value="house">House</option></select>`,
  );

  const canSelect = (): boolean => !!state.world && !state.busy && !state.previewBase;
  // A road session is finished (one rebuild of the affected towns) or cancelled from the bar's Finish and Close; a wall
  // shape session is validated by Finish and cancelled by Close.
  state.editingTools = mountEditingTools({
    canSelect,
    // Names are picked through the camera (worldPicking.ts), so the names editor opens in the tilted view too.
    canEditLabels: canSelect,
    networkAccess: () => networkAccess({ world: !!state.world, busy: state.busy, preview: !!state.previewBase }),
    leavePreview: () =>
      restoreTerrainPreviewBase(state, actions).catch(error => {
        actions.reportAppearanceError(error);
        return false;
      }),
    roadSession: () => state.roadEditor.active() || state.roadEditor.pending(),
    finishRoads: () => state.roadEditor.validate(),
    cancelRoads: () => state.roadEditor.cancel(),
    wallSession: () => state.wallShapeEditor.active(),
    finishWalls: () => state.wallShapeEditor.validate(),
    wallDraft: () => state.wallShapeEditor.pending(),
  });
  raiseAfterEditing(state);
}

/** The camera a plan editor brought down. */
let lowered: { pitch: number; yaw: number } | undefined, raising: ReturnType<typeof setTimeout> | undefined;
/** Tilts the map again once the plan editor is put down, unless another one is taken in the same gesture. */
function raiseAfterEditing(state: PageState): void {
  window.addEventListener('v2-edit-mode', event => {
    const token = (event as CustomEvent<string>).detail;
    clearTimeout(raising);
    if (!lowered || token === 'busy' || token === 'family' || token.startsWith('network:') || token === 'walls' || token === 'contours') return;
    raising = setTimeout(() => {
      const view = state.client.viewer.getView(),
        back = lowered;
      if (state.busy || state.roadEditor.active() || state.riverEditor.active() || state.wallShapeEditor.active()) return;
      lowered = undefined;
      if (back && !isTilted(view)) state.client.viewer.setView({ ...view, ...back });
    });
  });
}

/** The network, contour and wall shape editors draw over the flat map; names, settlement controls and map selection use
 * camera picking. A plan editor started from a tilted or turned view brings the camera down first, at the same scale,
 * over `focus` when given (the picked feature), else over the same spot; `centre` also centres a top view on `focus`.
 * The tilt comes back when the tool is put down. */
export function showPlanView(state: PageState, focus?: { x: number; y: number }, centre = false): void {
  const view = state.client.viewer.getView();
  clearTimeout(raising);
  if (!isTilted(view) && !(centre && focus)) return;
  // A walk is not taken up again where the map was edited: the orbit is.
  if (isTilted(view)) lowered = isFreeEye(view) ? undefined : { pitch: view.pitch ?? 0, yaw: view.yaw ?? 0 };
  state.client.viewer.setView({ cx: focus?.x ?? view.cx, cy: focus?.y ?? view.cy, scale: view.scale, pitch: 0, yaw: 0 });
}
