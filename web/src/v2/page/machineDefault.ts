/** The page side of the performance level. Every start follows it with its display quality (Economy: Light) and pixel
 * ratio; at Minimal the untouched default recipe also swaps to the Minimal preset (machineDefaultPreset). That swap is
 * never saved (the autosave keeps the user's composition) and is undone once the level recovers.
 */
import { basePresetSpec } from '../../render/style';
import type { PageState, PageActions } from './contract';
import type { V2Settings } from '../contracts';
import { machineStyleProtected, protectMachineStyle, onMachineDecision, reportMachineGpuLoss, claimPerformancePreference, machineDefaultPreset, type MachineDecision } from '../machineTier';
import { MAP_GPU_FAILED_EVENT, MAP_GPU_LIGHTER_EVENT } from '../../ui/glContextRecovery';
import { choosePerformance, performanceKnobs } from '../machineView';
import { showMachineNotice } from '../machineNotice';
import { currentComposition } from '../renderControls';
import { defaultSettings } from '../settings';
import { presetComposition, styleChanged, type CompositionRecipe, type PresetId } from '../../render/composition';
import { setDisplayPixelRatioCap, setDisplayQualityPolicy } from '../../render/displayQuality';

/** Mounted before the machine inspection publishes, on every start including links and tests. */
export function mountPerformancePolicy(): void {
  onMachineDecision(decision => {
    const knobs = performanceKnobs(decision);
    setDisplayQualityPolicy(knobs.quality);
    // The viewer re-sizes its canvases, at the new ratio, on a window resize.
    if (setDisplayPixelRatioCap(knobs.pixelRatioCap)) window.dispatchEvent(new Event('resize'));
  });
  for (const type of [MAP_GPU_LIGHTER_EVENT, MAP_GPU_FAILED_EVENT]) window.addEventListener(type, reportMachineGpuLoss);
  // The live compositor's own context loss teaches the level too (captured: the event does not bubble). A loss while
  // the tab is hidden is the browser reclaiming a background tab, not a level too heavy for the GPU.
  window.addEventListener('webglcontextlost', () => document.hidden || reportMachineGpuLoss(), true);
}

/** A copy of the scene clock: the environment is chosen independently of the map style. */
function keepSceneClock(target: CompositionRecipe, source: CompositionRecipe): void {
  const { season, ambience, lighting, calendar } = source.effects;
  Object.assign(target.effects, { season, ambience, lighting: { ...lighting }, ...(calendar ? { calendar: { ...calendar } } : {}) });
}

let swap: { settings: V2Settings; full: CompositionRecipe; shown: PresetId } | undefined;
/** The user's composition while a machine preset stands in for it in `settings`. A picked style, or an edit that makes the
 * shown composition the user's own, ends the swap. The scene clock is edited independently of the style: it follows. */
function standing(settings: V2Settings): CompositionRecipe | undefined {
  if (!swap || swap.settings !== settings) return undefined;
  const shown = currentComposition(settings);
  // Any style edit on the stand-in (a pass, not only another preset) makes it the user's: autosave keeps it.
  if (machineStyleProtected() || shown.preset !== swap.shown || styleChanged(shown, presetComposition(swap.shown))) {
    swap = undefined;
    return undefined;
  }
  keepSceneClock(swap.full, shown);
  return swap.full;
}
/** The recipe the autosave keeps: never the machine's stand-in preset. */
export function persistedSettings(settings: V2Settings): V2Settings {
  const full = standing(settings);
  return full && settings.appearance ? { ...settings, appearance: { ...settings.appearance, composition: full } } : settings;
}

/** One-shot, on the first fresh start with performance levels: older saves persisted a machine-chosen Minimal preset;
 * give it back its full style. */
export function repairMachinePreset(settings: V2Settings): void {
  if (!claimPerformancePreference()) return;
  const composition = settings.appearance?.composition,
    preset = composition?.preset;
  const fullPreset = basePresetSpec(preset)?.machineFallback ? ((defaultSettings().appearance?.composition?.preset ?? 'satellite') as PresetId) : undefined;
  if (!composition || !fullPreset) return;
  const full = presetComposition(fullPreset);
  keepSceneClock(full, composition);
  settings.appearance!.composition = full;
}

export function mountMachineDefault(state: PageState, actions: PageActions, choice: MachineDecision): void {
  const settings = state.settings;
  let removeNotice: (() => void) | undefined, noticed: string | undefined;
  const show = (composition: CompositionRecipe): void => {
    settings.appearance ??= { style: settings.options.style };
    settings.appearance.composition = composition;
    actions.syncDisplayWidgets();
    state.renderControls.sync();
    void actions.refreshAppearance();
  };
  const restore = (): void => {
    const full = standing(settings);
    swap = undefined;
    if (full) show(full);
  };
  const apply = (next: MachineDecision): void => {
    // A handheld that starts at Economy for its GPU family gets no notice: Settings › Performance shows its level.
    // Without a compositor the simplified map says so itself, with the way back (display/minimalFallback.ts).
    const quiet = next.reason === 'preference' || next.reason === 'compositor' || (next.handheld && next.reason === 'resources');
    const key = !quiet && (next.level === 'minimal' || next.level === 'economy') ? `${next.level}|${next.reason}` : undefined;
    if (key !== noticed) {
      noticed = key;
      removeNotice?.();
      // On a handheld the notice only informs: a heavier level there can cost the GPU context, so it is chosen in Settings.
      removeNotice = !key
        ? undefined
        : next.handheld
          ? showMachineNotice(next)
          : showMachineNotice(next, () => {
              // A hard limit keeps the level at Minimal: only protecting the style shows the full look then.
              if (next.reason === 'software' || next.reason === 'webgl' || next.reason === 'compositor') {
                if (!machineStyleProtected()) restore();
                protectMachineStyle();
              }
              choosePerformance('high');
            });
    }
    // A picked style, a loaded project or a restored autosave protects the recipe: its composition is the user's.
    if (machineStyleProtected() || state.settings !== settings) return;
    const full = standing(settings) ?? structuredClone(currentComposition(settings)),
      // A style changed by hand or a saved style of the user's is theirs: it never stands in for a machine preset.
      preset = settings.appearance?.base || styleChanged(full, presetComposition(full.preset)) ? full.preset : machineDefaultPreset(next.level, full.preset);
    if (preset === full.preset) return restore();
    if (currentComposition(settings).preset === preset) return;
    const shown = presetComposition(preset);
    keepSceneClock(shown, full);
    swap = { settings, full, shown: preset };
    show(shown);
  };
  onMachineDecision(apply);
  apply(choice);
}
