import { insertHTML, registerMessages } from '../i18n';
import type { PageState } from './contract';
import { $ } from './dom';
import { setCloudsEnabled } from '../../render/world/cloudPreference';

registerMessages({
  'Volumetric clouds': { en: 'Volumetric clouds', fr: 'Nuages volumétriques' },
  'Slow drifting clouds in the sky and over the landscape when zoomed out in Satellite and Painted satellite': {
    en: 'Slow drifting clouds in the sky and over the landscape when zoomed out in Satellite and Painted satellite',
    fr: 'Nuages en mouvement lent dans le ciel et au-dessus du paysage en dézoomant, en Satellite et Satellite peint',
  },
});

const KEY = 'magna-urbis-v2-volumetric-clouds';

/** One browser preference, shared by every interface that borrows the 3D camera bar. */
export function mountWorldCloudControl(state: PageState): void {
  const bar = $('#world-bar');
  insertHTML(bar, 'beforeend', '<label title="Slow drifting clouds in the sky and over the landscape when zoomed out in Satellite and Painted satellite"><input type="checkbox" id="view-volumetric-clouds">Volumetric clouds</label>');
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

/** The camera bar is folded away in the overhead view. Mirror its control in the style options. */
export function mountCloudViewOption(card: HTMLElement): void {
  const source = $<HTMLInputElement>('#view-volumetric-clouds');
  if (!source) return;
  insertHTML(
    card,
    'beforeend',
    '<label class="parameter-field" title="Slow drifting clouds in the sky and over the landscape when zoomed out in Satellite and Painted satellite"><span class="parameter-caption">Volumetric clouds</span><input type="checkbox" id="style-volumetric-clouds"></label>',
  );
  const field = card.querySelector<HTMLInputElement>('#style-volumetric-clouds')!;
  field.checked = source.checked;
  source.addEventListener('change', () => {
    field.checked = source.checked;
  });
  field.onchange = () => {
    source.checked = field.checked;
    source.dispatchEvent(new Event('change'));
  };
}
