import type { World } from '../../gen/types';
import type { V2Settings, V2UrbanControls } from '../contracts';
import { chooseAction } from '../actionDialog';
import { registerMessages, setText } from '../i18n';
import { mountProgrammeCounts } from '../programmeCounts';
import { mountUrbanControls } from '../urbanControls';
import type { PageState } from './contract';

const TITLE = 'New town settings';
const HELP = 'These settings apply when you build this town. Other towns keep their own settings.';
registerMessages({ [TITLE]: { en: TITLE, fr: 'Réglages de la nouvelle ville' }, [HELP]: { en: HELP, fr: 'Ces réglages s’appliqueront à la construction de cette ville. Les autres villes conserveront leurs réglages.' }, 'Advanced ✓': { en: 'Advanced ✓', fr: 'Avancé ✓' } });

// Keep edits through a tray rebuild, never carry them to the next map or town.
const pending = new WeakMap<World, V2UrbanControls>();
const KEY = 'new-town';

export function settlementOptions(state: PageState, choice: () => { population: number; culture: string }) {
  const current = () => state.world && pending.get(state.world);
  const button = () => {
    const open = document.createElement('button');
    open.type = 'button';
    open.className = 'quiet small';
    open.dataset.placementOptions = '';
    open.setAttribute('aria-haspopup', 'dialog');
    open.hidden = (state.settings.urban?.backend ?? state.settings.runtime?.backend) === 'typescript';
    const sync = () => setText(open, current() ? 'Advanced ✓' : 'Advanced');
    sync();
    open.onclick = async () => {
      const world = state.world;
      if (!world || state.busy) return;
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
        if (state.world !== world || answer.value === 'cancel') return;
        if (answer.value === 'reset') pending.delete(world);
        else if (answer.value === 'apply') pending.set(world, draft.urban!.local![KEY]);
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
