/**
 * The 3D and preview buttons of the workbench bar. Mounted by main.ts after the appearance controls, whose status
 * line it shares.
 *
 * The map has one camera: the "3D" button eases it to a tilt and back to the top view, and its label and pressed
 * state follow the camera however it was tilted (`mountTiltButton`); the padlock before it holds the map in the top
 * view (`mountViewLock`, a browser preference, also enforced when 3D is unavailable). While tilted, a bar at the end
 * of the toolbar holds the navigation (worldNavigation.ts), the modelled trees (worldTrees.ts) and the PNG of the view
 * (in the Advanced panel's header in the top view).
 */
import { WEBGL_BACK_EVENT } from '../../render/softwareGl';
import type { PageActions, PageState } from './contract';
import { insertHTML, registerMessages, setText, setDynamicText, translate } from '../i18n';
import { liveStats } from '../../render/live/liveStats';
import { isTilted } from '../../render/world/camera';
import { $ } from './dom';
import { mountWorldTreeControls } from './worldTrees';
import { mountWorldNavigation } from './worldNavigation';
import { mountWorldDepthControl } from './worldDepth';
import { mountWorldCloudControl } from './worldClouds';
import { mountWorldReliefControl } from './worldRelief';
import { FIREFOX_3D_UNAVAILABLE, mountViewLock } from './viewLock';
import { isFirefox } from '../../ui/firefox';

/** Only the composed view tilts; its fallback draws the top view alone (after a lost graphics context, for example). */
const NOT_COMPOSED = '3D is unavailable for now: the map is drawn without the graphics compositor ({reason}).';
registerMessages({ [NOT_COMPOSED]: { en: NOT_COMPOSED, fr: 'La 3D est indisponible pour l’instant : la carte est dessinée sans le compositeur graphique ({reason}).' } });

/** Pitch the "3D" button eases the camera to: 57 degrees from the vertical. */
const BUTTON_PITCH = 1;

/** The "3D" button: tilts the map in place, and comes back to the top view. */
function mountTiltButton(state: PageState, actions: PageActions): void {
  const button = $<HTMLButtonElement>('#view3d'),
    viewer = state.client.viewer;
  let tilted = false,
    /** On its way back to the top view. */
    flattening = false,
    /** The last orbit, for the next press. */
    last = { pitch: BUTTON_PITCH, yaw: 0 };
  // Pressed for any view that is not the plain map, a turned top view included: "2D" then brings the map back.
  viewer.onCamera(view => {
    if (tilted === isTilted(view)) return;
    tilted = !tilted;
    if (!tilted) flattening = false;
    setText(button, tilted ? '2D' : '3D');
    button.setAttribute('aria-pressed', String(tilted));
    // Plan-only tools stop as the camera tilts. Map selection and the Names panel also work in the tilted view.
    if (tilted) window.dispatchEvent(new CustomEvent('v2-edit-mode', { detail: $<HTMLInputElement>('#inspect-mode').checked ? 'buildings' : '3d' }));
    state.editingTools.sync();
    state.contourEditor.sync();
    state.wallShapeEditor.sync();
  });
  button.onclick = () => {
    if (button.disabled) return;
    if (!state.world) {
      actions.toast('Create the terrain first.');
      return;
    }
    // A press that cannot tilt says why: the viewer tilts only the frame source marked so (mapView.ts, canTilt).
    if (!tilted && !document.querySelector('[data-camera="tilt"]')) {
      actions.toast(isFirefox() ? FIREFOX_3D_UNAVAILABLE : translate(NOT_COMPOSED).replace('{reason}', liveStats().reason ?? ''), true);
      return;
    }
    // "2D" is the map, north up; "3D" comes back to the angle left.
    if (tilted && !flattening) {
      const { pitch = BUTTON_PITCH, yaw = 0, eye } = viewer.getView();
      last = { pitch: eye === undefined && pitch > 0.2 ? pitch : BUTTON_PITCH, yaw };
      flattening = true;
      viewer.tiltTo(0, 0);
    } else {
      flattening = false;
      viewer.tiltTo(last.pitch, last.yaw);
    }
  };
}

export async function restoreTerrainPreviewBase(state: PageState, actions: PageActions): Promise<boolean> {
  const base = state.previewBase;
  if (!base || state.busy) return false;
  state.world = base.world;
  state.pristine = base.pristine;
  state.previewBase = undefined;
  if (state.world) await state.client.show(state.world, true);
  else {
    await state.client.clear();
    state.chain.clearResults();
    state.canvas.hidden = true;
    $('#empty-map').hidden = false;
    setText($('#footer-status'), 'Terrain and water, in one click');
  }
  actions.updateWorld();
  return true;
}

/** The tools that edit the map need a whole one: the preview of a terrain stage gives way to the map it covers, or is
 * finished into a terrain with its natural cover. Undefined: nothing to do. */
export function completeTerrainPreview(state: PageState, actions: PageActions): Promise<boolean> | undefined {
  if (!state.previewBase || state.busy) return;
  const editable = state.previewBase.world ? restoreTerrainPreviewBase(state, actions) : actions.generate('terrain');
  return editable.catch(error => {
    actions.reportAppearanceError(error);
    return false;
  });
}

export function mountView3d(state: PageState, actions: PageActions): void {
  window.addEventListener(WEBGL_BACK_EVENT, () => state.world && void state.client.show(state.world, true).catch(actions.reportAppearanceError));
  insertHTML($('.style-control'), 'beforeend', '<button id="view3d" type="button" aria-pressed="false">3D</button><button id="capture-view" type="button">PNG</button>');

  insertHTML($('#map-style'), 'afterend', '<button id="preview-close" type="button" class="quiet small" hidden></button>');

  setDynamicText($('#preview-close'), () => 'Close preview');
  mountViewLock(state.client.viewer);

  $('#preview-close').onclick = () => void restoreTerrainPreviewBase(state, actions).catch(actions.reportAppearanceError);

  mountTiltButton(state, actions);
  // The navigation makes the bar the trees' controls join.
  mountWorldNavigation(state, actions);
  mountWorldReliefControl(state, actions);
  mountWorldTreeControls(state, actions);
  mountWorldDepthControl(state);
  mountWorldCloudControl(state);
}
