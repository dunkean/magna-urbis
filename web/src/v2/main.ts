import { onEffectsChange } from '../render/visualEffects';
import { onStudioRefused } from '../render/studioLight';
/**
 * Entry of the V2 page (web/v2.html): loads the page's styles and modules, then runs the start-up below, top to
 * bottom. Each step mounts one part of the page. Every operation a control calls (`actions`) is built before the first
 * mount and runs only later (user events, runs, the boot).
 *
 * Why this order: mounts append into shared containers (the style control, the header tools, the settings dialog, the
 * chain's stages) and add listeners to the same window events (`v2-edit-mode`, pointer and key events, language
 * changes), which run in registration order. The comments below name the dependencies that are not just DOM order.
 */

// Module evaluation order. These modules inject a stylesheet, or register messages or listeners, when they load: they
// load in this order so the CSS cascade (a later sheet wins at equal specificity) and the message table (a later
// registration of the same text wins) stay as they are. A new styled or self-registering module joins this list.
import { onPageLeft } from './pageLeft';
import './i18n';
import './ui.css';
import './editing.css';
import './workbench.css';
import './workbenchLayout'; // with cultureBrowser, advancedPanel, cityPatternChoices, renderSettingsPanel, nameVisibilityControls, sectionIndex, renderPassControls, settlementPopulationPanel
import './localFacts';
import './sceneControls';
import './editingTools';
import '../ui/exportCrop';
import './client'; // with desktopNeural, desktopUpdates
import './urbanControlSchema'; // with urbanParameterHelp
import './terrainControls'; // with terrainSketchControls
import './urbanControls'; // with regionalExitsPanel, regionControls, styleMixEditor
import './stageChain'; // with heightmapLibrary
import './neuralModelManager';
import './desktopModules';
import './illustration';
import './nameOriginControls';
import './placeRename';
import './townMoveEditor';
import './measureTool';
import './page/entitySheet';
import './viewLoadingIndicator';
import './autosave';
import './editHistory.css';
import './settingsReset';
import './touch.css'; // control sizes on coarse pointers, after every sheet whose sizes it raises
import './page/phoneLayout'; // last: its compact rules win at equal specificity

import { createPageState } from './page/state';
import { createPageActions } from './page/actions';
import { mountPageStartup } from './page/startup';
import { mountPageShell } from './page/elements';
import { mountMapClient } from './page/mapClient';
import { mountAppearanceControls } from './page/appearance';
import { mountView3d } from './page/view3d';
import { mountGenerationControls, mountStageControls, mountUrbanStageForms } from './page/stageChain';
import { mountRuntimeSettings, mountNeuralModels } from './page/runtime';
import { mountMapEditing } from './page/mapEditing';
import { mountShapeTools } from './page/shapeTools';
import { mountPlaces } from './page/places';
import { mountEditingToolbar } from './page/editingToolbar';
import { mountBuildingWindow } from './page/buildingWindow';
import { mountLiveRoofs } from './interiors/live';
import { mountRecipeTracking } from './page/settings';
import { mountBackgroundPlaces } from './page/generation';
import { mountToolbar } from './page/toolbar';
import { mountProjectFiles } from './page/projects';
import { mountExports } from './page/exports';
import { mountPageDisposal } from './page/disposal';
import { mountPreferences } from './page/preferences';
import { mountPageBoot } from './page/bootstrap';
import { mountPhoneLayout } from './page/phoneLayout';
import { mountEditHistory } from './page/editHistory';
import { mountSimpleInterface } from './simple/shell';
import { mountBetaInterface } from './beta/index';
import { startJournal } from './deviceJournal';
import { onDisplayQualityChange } from '../render/displayQuality';
import { registerMessages, translate } from './i18n';
import { STUDIO_REFUSED } from './page/studioTexts';

const state = createPageState();
const actions = createPageActions(state);

mountPageStartup();
mountPageShell(state.localEdition);
mountMapClient(state, actions);
// The render status (appearance) precedes the 3D buttons in the style control.
mountAppearanceControls(state, actions);
mountView3d(state, actions);
// The forms mount first; the chain, two steps below, moves them into its stage rows.
mountGenerationControls(state, actions);
mountRuntimeSettings(state, actions);
mountStageControls(state, actions);
mountMapEditing(state, actions);
mountShapeTools(state, actions);
// These two fill stages of the chain: the urban forms its city stages, the neural model shortcut its relief stage.
mountUrbanStageForms(state, actions);
mountNeuralModels(state, actions);
mountPlaces(state, actions);
mountEditingToolbar(state, actions);
// Its tool button follows the select tool, before the workbench layout moves the strip into its toolbar row.
mountBuildingWindow(state, actions);
mountLiveRoofs(state, actions);
// Seeds the regional parent from the recipe as the forms above left it.
mountRecipeTracking(state);
mountBackgroundPlaces(state, actions);
mountToolbar(state, actions);
mountProjectFiles(state, actions);
mountExports(state, actions);
// Once the page is left, it disposes the controls mounted above.
mountPageDisposal(state, actions);
// Quality and Detail are browser choices: one redraw when the effective value changes, and the project stays clean.
const unlistenQuality = onDisplayQualityChange(({ changed }) => {
  if (changed && state.world) {
    state.client.viewer.resizeForInterface();
    actions.scheduleAppearance(true);
  }
});
onPageLeft(unlistenQuality);
onPageLeft(
  onEffectsChange(({ resize, ground }) => {
    if (resize) state.client.viewer.resizeForInterface();
    // The town layers read the other effects at each frame.
    if (!state.world) return;
    if (ground || resize) actions.scheduleAppearance(true);
    else state.client.viewer.invalidate();
  }),
);
onStudioRefused(() => actions.toast(translate(STUDIO_REFUSED), true));
// Mounted after every form it syncs; it also runs initializeLanguage once every language listener exists.
mountPreferences(state, actions);
startJournal(String(import.meta.env.VITE_BUILD_COMMIT ?? 'local'));
// After the workbench layout (mounted with the preferences) built the toolbar row and moved the inspector.
mountPhoneLayout();
// Undo/Redo before the boot's New button, both ahead of Open; its key listener defers to every editor's own.
mountEditHistory(state);
// The second interface drives every control mounted above.
mountSimpleInterface(state, actions);
// The new interface borrows the same controls; its code loads only when it is chosen. Never awaited here: in a built page
// that code imports this module, and each would wait for the other forever.
void mountBetaInterface(state, actions)
  .catch(error => actions.toast(String(error), true))
  .then(() => mountPageBoot(state, actions))
  .catch(reportError);
