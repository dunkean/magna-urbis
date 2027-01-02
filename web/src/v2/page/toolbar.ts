/**
 * The page's direct controls: recipe fields of the staging area, the seed, run buttons, cancel, zoom, the style
 * selector, the mobile toggle, and the map click that picks a label, a placement position or what to inspect (in the
 * top view or tilted: worldPicking.ts).
 */
import type { PageActions, PageState } from './contract';
import { adaptedExtent } from '../settings';
import { buildingAt, nearestSettlement } from '../edits';
import { migrateUrbanSeeds } from '../urbanSeeds';
import { seedRoot } from '../../../../rust/bridge/generationSeed';
import { $ } from './dom';
import { pickOnMap } from './worldPicking';
import { isSharedRecipe, nextRootSeed, rootSeedFromText } from '../cityCode';
import { translate } from '../i18n';
import { automaticCulture } from '../environmentCultures';
import { revive } from '../beta/tracing/blank';
import { inDesktopApp } from '../desktopEngine';
import { openGalleryInside } from './buildingGallery';

export function mountToolbar(state: PageState, actions: PageActions): void {
  $('#project-links-open').onclick = () => actions.dialog('#project-links-dialog');
  if (inDesktopApp()) openGalleryInside($<HTMLAnchorElement>('#building-gallery-open'));

  document.querySelectorAll<HTMLInputElement | HTMLSelectElement>('[data-option]').forEach(input =>
    input.addEventListener('change', () => {
      const key = input.dataset.option!,
        value = input instanceof HTMLInputElement && input.type === 'number' ? (input.value === '' ? undefined : input.valueAsNumber) : input.value;
      if (typeof value === 'number' && !Number.isFinite(value)) return;
      if (key.startsWith('center.')) {
        const axis = key.endsWith('x') ? 'x' : 'y';
        if (value === undefined) delete state.settings.options.center;
        else state.settings.options.center = { ...(state.settings.options.center ?? { x: adaptedExtent(state.settings) / 2, y: adaptedExtent(state.settings) / 2 }), [axis]: value };
      } else if (key === 'seed') {
        // The root seed is 6 letters a-z; any typed text maps to one.
        const typed = String(value ?? '').trim();
        if (isSharedRecipe(typed)) {
          input.value = seedRoot(state.settings.options.seed);
          state.cityCodeSharing.openCode(typed);
          return;
        }
        const seed = rootSeedFromText(typed);
        state.settings.options.seed = input.value = seed;
        if (typed && typed.toLowerCase() !== seed) actions.toast(translate('A seed has six letters or digits: “{text}” always gives {seed}.').replace('{text}', typed).replace('{seed}', seed));
      } else (state.settings.options as unknown as Record<string, unknown>)[key] = value;
      actions.touchRecipe();
      if (key === 'sprawl' && value === undefined) input.value = '1';
      if (key === 'culture' || key === 'sprawl' || key === 'population') {
        state.urbanControls.sync();
        state.inspectorForms.forEach(form => form.sync());
      }
    }),
  );

  $('#random-seed').onclick = () => {
    migrateUrbanSeeds(state.settings);
    const options = state.settings.options,
      followed = options.culture === automaticCulture(state.settings);
    options.seed = nextRootSeed(seedRoot(options.seed));
    // A culture that followed the seed and the environment still does.
    if (followed) options.culture = automaticCulture(state.settings);
    state.mods = [];
    // The roads made before the places were those of the land left.
    if (state.settings.region?.roads) delete state.settings.region.roads.land;
    actions.touchRecipe();
    actions.syncControls();
  };

  $<HTMLInputElement>('#town-count').onchange = e => {
    state.settings.settlementCount = Number((e.target as HTMLInputElement).value);
    if (state.settings.region?.placement) {
      delete state.settings.region.placement.counts;
      state.settings.region.placement.mode = 'counts';
    }
    actions.touchRecipe();
    state.regionControls.sync();
  };

  // A blank sheet is no preference: the land asked for after it has its rivers, woods and towns.
  $('#generate-region').onclick = () => {
    if (state.chain.family() === 'region') revive(state.settings);
    return actions.runFamily(state.chain.family());
  };

  $('#run-chain').onclick = () => {
    revive(state.settings);
    void actions.runFullGeneration();
  };

  $('#terrain-only').onclick = () => void actions.generate('terrain');

  $('#region-only').onclick = () => void actions.generate('region');

  $('#towns-only').onclick = () => actions.runCities();

  $('#cancel-job').onclick = () => {
    state.cancelled = true;
    state.client.cancel();
    const local = state.settings.runtime?.backend === 'native' || state.settings.runtime?.source === 'neural-python' || state.settings.urban?.backend === 'native';
    const message = !state.world ? 'Computation cancelled.' : local ? 'Waiting cancelled. The previous map is retained; the local service may finish its computation in the background.' : 'Computation cancelled. The previous map is retained.';
    actions.log(message);
    actions.setBusy(false);
    actions.toast(message);
  };

  $('#zoom-in').onclick = () => state.client.viewer.zoomBy(1.5);

  $('#zoom-out').onclick = () => state.client.viewer.zoomBy(1 / 1.5);

  $('#fit-map').onclick = () => state.client.viewer.fit();

  $<HTMLSelectElement>('#map-style').onchange = e => actions.writeRecipe('preset', (e.target as HTMLSelectElement).value);

  $('#mobile-toggle').onclick = () => {
    const closed = $('#sidebar').classList.toggle('mobile-closed');
    $('#mobile-toggle').setAttribute('aria-expanded', String(!closed));
  };

  let pointerStart = { x: 0, y: 0 };

  $('#map').addEventListener('pointerdown', e => {
    pointerStart = { x: e.clientX, y: e.clientY };
  });

  $('#map').addEventListener('click', e => {
    if (!state.world || state.busy || (!state.pendingRegionPosition && !state.pendingSettlement && !state.labelEditor.active() && !$<HTMLInputElement>('#inspect-mode').checked) || Math.hypot(e.clientX - pointerStart.x, e.clientY - pointerStart.y) > 5) return;
    // The point the click means: under the pixel in the top view, what the camera sees there when tilted.
    const rect = $('#map').getBoundingClientRect(),
      sx = e.clientX - rect.left,
      sy = e.clientY - rect.top;
    if (state.pendingSettlement) {
      const point = state.client.groundAt(sx, sy, rect.width, rect.height);
      if (!point) return;
      const place = state.pendingSettlement;
      state.pendingSettlement = undefined;
      place(point);
      return;
    }
    const picked = pickOnMap(state, sx, sy, rect.width, rect.height);
    if (!picked) return;
    const p = picked.point,
      { x, y } = p;
    if (state.labelEditor.active()) {
      state.labelEditor.pick(p);
      return;
    }
    if (state.pendingRegionPosition) {
      const spec = state.settings.region?.placement?.list?.find(spec => spec.key === state.pendingRegionPosition);
      if (spec) {
        spec.position = { x: Math.max(0, Math.min(state.world.mapSize, x)), y: Math.max(0, Math.min(state.world.mapSize, y)) };
        actions.touchRecipe();
        state.regionControls.sync();
      }
      state.pendingRegionPosition = undefined;
      actions.toast('Position saved. Run placement to apply it.');
      return;
    }
    // A click on a volume means the place it stands on: its lot, block, quarter and town, wherever the ray met its box.
    const at = picked.site ?? p,
      owner = picked.building?.settlement;
    const target = $<HTMLSelectElement>('#inspect-target').value;
    // An open quarter, block or parcel (from a level, from Anything or from its entity sheet) takes the staging clicks:
    // Shift+click, or any click while its "Add to selection" is on (touch), adds or removes an area of its level.
    const open = state.selectedSubdivision,
      shown = document.querySelector<HTMLElement>('#building-inspector [data-subdivision-kind]'),
      staging = !!open && !!shown && !shown.closest('[hidden]') && shown.dataset.subdivisionKind === open.kind && (target === 'any' || target === open.kind);
    if (staging && state.parcelMerge) {
      state.parcelMerge.add(at);
      return;
    }
    if (staging && e.shiftKey) {
      if (!actions.inspectSubdivision(open!.kind, at, open!.key, undefined, true)) actions.toast('Pick an area of the same town and level.', true);
      return;
    }
    if (target === 'any') {
      actions.inspectEntity(at, picked.building, picked.metresPerPixel);
      return;
    }
    if (target === 'quarter' || target === 'block' || target === 'parcel') {
      // Shift+click adds the area to the selection of the same level (Merge joins them).
      if (!actions.inspectSubdivision(target, at, owner, undefined, e.shiftKey)) actions.toast('No geometry at this location. Build this stage first.');
      return;
    }
    if (target === 'settlement') {
      const key = owner ?? nearestSettlement(state.world, at)?.key;
      if (key) actions.showInspector(key);
      return;
    }
    const hit = picked.building ?? buildingAt(state.world, at);
    if (hit) {
      actions.showBuilding(hit);
      return;
    }
    const town = nearestSettlement(state.world, at);
    if (town) actions.showInspector(town.key);
    else actions.toast('Select a settlement or a house. Zoom in to reach the buildings.');
  });
}
