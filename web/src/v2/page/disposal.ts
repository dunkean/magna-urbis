/**
 * Releases what the page holds (GPU contexts, workers, timers) when it is left. Mounted by main.ts after the controls
 * it disposes.
 */
import { onPageLeft } from '../pageLeft';
import type { PageActions, PageState } from './contract';

export function mountPageDisposal(state: PageState, actions: PageActions): void {
  onPageLeft(() => {
    clearTimeout(state.renderTimer);
    state.renderControls.dispose();
    state.terrainControls.dispose();
    state.urbanControls.dispose();
    state.regionControls.dispose();
    state.neuralModelManager.dispose();
    actions.disposeInspectorForms();
    state.client.destroy();
  });
}
