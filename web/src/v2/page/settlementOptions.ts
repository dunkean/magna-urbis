import type { World } from '../../gen/types';
import type { V2Settings, V2UrbanControls } from '../contracts';
import { chooseAction } from '../actionDialog';
import { registerMessages, translate } from '../i18n';
import { mountProgrammeCounts } from '../programmeCounts';
import { mountUrbanControls } from '../urbanControls';
import type { PageState } from './contract';

const OPTIONS = 'Options of this town';
const CHANGED = 'Options of this town: changed';
const TITLE = 'New town settings';
const HELP = 'These settings apply when you build this town. Other towns keep their own settings.';
registerMessages({
  [TITLE]: { en: TITLE, fr: 'Réglages de la nouvelle ville' },
  [HELP]: { en: HELP, fr: 'Ces réglages s’appliqueront à la construction de cette ville. Les autres villes conserveront leurs réglages.' },
  [OPTIONS]: { en: OPTIONS, fr: 'Options de cette ville' },
  [CHANGED]: { en: CHANGED, fr: 'Options de cette ville : modifiées' },
});

/** The choices waiting for the next town. A name, a road or a village built behind replaces the map object, not its relief
 * nor its towns: the choices last until a town is added, or another map. */
let pending: { map: string; controls: V2UrbanControls } | undefined;
const mapOf = (world: World): string => [world.seed, world.mapSize, ...(world.settlements ?? []).map(place => place.key)].join('|');
const KEY = 'new-town';

export function settlementOptions(state: PageState, choice: () => { population: number; culture: string }) {
  const current = () => (state.world && pending?.map === mapOf(state.world) ? pending.controls : undefined);
  const button = () => {
    const open = document.createElement('button');
    open.type = 'button';
    open.className = 'quiet small';
    open.dataset.placementOptions = '';
    open.setAttribute('aria-haspopup', 'dialog');
    open.hidden = (state.settings.urban?.backend ?? state.settings.runtime?.backend) === 'typescript';
    open.dataset.i18n = OPTIONS;
    open.textContent = translate(OPTIONS);
    // A dot says that some are chosen (beta.css, simple/shell.css).
    const sync = () => {
      const changed = !!current();
      open.toggleAttribute('data-changed', changed);
      if (changed) open.dataset.i18nTitle = CHANGED;
      else delete open.dataset.i18nTitle;
      open.title = changed ? translate(CHANGED) : '';
    };
    sync();
    open.onclick = async () => {
      if (!state.world || state.busy) return;
      const map = mapOf(state.world);
      const place = choice();
      // Only the local product is writable. Avoid copying terrain, other towns and authored buildings.
      const controls: V2UrbanControls = structuredClone(current() ?? {});
      const draft: V2Settings = { ...state.settings, options: { ...state.settings.options, ...place }, local: { [KEY]: place }, urban: { ...state.settings.urban, buildings: undefined, local: { [KEY]: { ...controls, layout: { ...controls.layout, culture: place.culture } } } } };
      const root = document.createElement('div'),
        counts = document.createElement('div');
      root.className = 'placement-options';
      const form = mountUrbanControls(
        root,
        () => draft,
        () => {},
        { kind: 'settlement', key: KEY, placing: true },
        { extras: ['phases', 'mixtures'], hideReset: true },
      );
      root.querySelector('.urban-primary')!.after(counts);
      const buildings = mountProgrammeCounts(counts, { key: KEY, getSettings: () => draft, culture: () => place.culture, rows: () => [], changed: form.sync });
      try {
        const answer = await chooseAction({
          id: 'placement-options-dialog',
          title: TITLE,
          message: HELP,
          content: root,
          choices: [
            { value: 'reset', label: 'Restore default settings' },
            { value: 'cancel', label: 'Cancel' },
            { value: 'apply', label: 'Apply', primary: true },
          ],
          cancelValue: 'cancel',
          accept: value => {
            const invalid = root.querySelector<HTMLInputElement>('[aria-invalid="true"], .programme-count input:invalid');
            if (value !== 'apply' || !invalid) return true;
            invalid.closest('details')?.setAttribute('open', '');
            invalid.focus();
            invalid.reportValidity();
            return false;
          },
        });
        if (!state.world || mapOf(state.world) !== map || answer.value === 'cancel') return;
        pending = answer.value === 'apply' ? { map, controls: draft.urban!.local![KEY] } : undefined;
        sync();
      } finally {
        buildings.dispose();
        form.dispose();
      }
    };
    return open;
  };
  return { button, current };
}
