import { insertHTML, registerMessages } from '../i18n';
import type { PageState } from './contract';
import { $ } from './dom';
import { setCloudsEnabled } from '../../render/world/cloudPreference';

registerMessages({
  'Volumetric clouds': { en: 'Volumetric clouds', fr: 'Nuages volumétriques' },
  'Slow drifting clouds above the horizon in Satellite and Painted satellite': {
    en: 'Slow drifting clouds above the horizon in Satellite and Painted satellite',
    fr: 'Nuages en mouvement lent au-dessus de l’horizon en Satellite et Satellite peint',
  },
});

const KEY = 'magna-urbis-v2-volumetric-clouds';

/** One browser preference, shared by every interface that borrows the 3D camera bar. */
export function mountWorldCloudControl(state: PageState): void {
  const bar = $('#world-bar');
  insertHTML(bar, 'beforeend', '<label title="Slow drifting clouds above the horizon in Satellite and Painted satellite"><input type="checkbox" id="view-volumetric-clouds">Volumetric clouds</label>');
  const input = bar.querySelector<HTMLInputElement>('#view-volumetric-clouds')!;
  try {
    input.checked = globalThis.localStorage?.getItem(KEY) === '1';
  } catch {
    input.checked = false;
  }
  setCloudsEnabled(input.checked);
  input.onchange = () => {
    setCloudsEnabled(input.checked);
    try {
      globalThis.localStorage?.setItem(KEY, input.checked ? '1' : '0');
    } catch {
      // Private browsing: retain the choice for this page.
    }
    state.client.viewer.invalidate();
  };
}
