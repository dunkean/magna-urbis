/** The first group of the Look settings: styles as pictures, season and light, the level of detail, the colours of the houses, the layers, and "My style". */
import { button, enter, legend, make, press, query, setPlain, setTitle } from './dom';
import { getBuildingDetailPreference, getDisplayQuality, onDisplayQualityChange, setBuildingDetailPreference, setDisplayQualityPreference } from '../../render/displayQuality';
import { ROOF_MODES } from '../../render/roofMode';
import { DETAIL_LABELS } from '../page/qualityControl';
import type { Loan } from './loan';
import { lookGroups, onSlotsChange } from './slots';
import minimal from '../simple/assets/style-minimal.webp';
import atlas from '../simple/assets/style-atlas.webp';
import cadastre from '../simple/assets/style-cadastre.webp';
import topographic from '../simple/assets/style-topographic.webp';
import satellite from '../simple/assets/style-satellite.webp';
import satellitePainted from '../simple/assets/style-satellite-2.webp';
import paintedMap from '../simple/assets/style-painted-map.webp';
import blueprint from '../simple/assets/style-blueprint.webp';
import engraving from '../simple/assets/style-engraving.webp';
import parchment from '../simple/assets/style-parchment.webp';

/** One view of the same town in each style (scale 0.55, summer, day). */
const PICTURES: Record<string, string> = { minimal, atlas, cadastre, topographic, satellite, 'satellite-2': satellitePainted, 'painted-map': paintedMap, parchment, engraving, blueprint };

export function mountLook(loan: Loan, host: HTMLElement) {
  const styles = make('div', 'bt-styles'),
    detail = make('div', 'bt-segments bt-detail'),
    towns = make('div'),
    slots: Record<'scene' | 'quality' | 'towns' | 'layers' | 'more', HTMLElement> = { scene: make('div', 'bt-scene'), quality: make('div', 'bt-quality'), towns: make('div'), layers: make('div', 'bt-layers'), more: make('div') };
  towns.append(legend('House colours'), slots.towns);
  host.append(legend('Style'), styles, legend('Level of detail'), detail, slots.quality, towns, legend('Season and light'), slots.scene, legend('Layers'), slots.layers, slots.more);
  // How much of a building is drawn, in 2D and 3D. The light display draws the lowest: another level asks for the full one.
  detail.setAttribute('role', 'group');
  setTitle(detail, 'Level of detail');
  for (const mode of ROOF_MODES) {
    const choice = button(DETAIL_LABELS[mode], () => {
      if (mode !== 'minimal' && getDisplayQuality() === 'light') setDisplayQualityPreference('full');
      setBuildingDetailPreference(mode);
      syncDetail();
    });
    choice.dataset.detail = mode;
    detail.append(choice);
  }
  function syncDetail(): void {
    const drawn = getDisplayQuality() === 'light' ? 'minimal' : getBuildingDetailPreference();
    for (const choice of Array.from(detail.children) as HTMLElement[]) choice.setAttribute('aria-pressed', String(choice.dataset.detail === drawn));
  }
  onDisplayQualityChange(syncDetail);

  const foot = make('div', 'bt-chips');
  foot.append(
    button('Save as my style', () => mine(), 'bt-main-button'),
    button('Layer order and 2D/3D rules', () => press('#style-definition-open')),
    button('Show PNG of this view', () => press('#capture-view')),
  );
  /** "My style" is the page's own card: saving, reset, saved styles, files. */
  const mine = (): void => {
    const index = Array.from(document.querySelectorAll<HTMLButtonElement>('.bt-index button'));
    const at = Array.from(query('.render-themes')?.children ?? []).findIndex(card => card.matches('.style-studio-mine'));
    if (at >= 0) index[at + 1]?.click();
  };

  let undo: (() => void)[] = [];
  function fillGroups(): void {
    undo.forEach(run => run());
    undo = [];
    slots.more.replaceChildren();
    for (const [name, mount] of lookGroups()) {
      const box = make('div');
      box.dataset.lookGroup = name;
      slots.more.append(legend(name), box);
      const clean = mount(box);
      if (clean) undo.push(clean);
    }
  }
  onSlotsChange(fillGroups);
  fillGroups();

  let drawn = '';
  function sync(): void {
    syncDetail();
    towns.hidden = !!slots.towns.querySelector<HTMLElement>('.city-display-options')?.hidden;
    const source = query<HTMLSelectElement>('#map-style');
    if (!source) return;
    const entries = Array.from(source.options).map(option => [option.value, option.textContent ?? ''] as const),
      key = JSON.stringify(entries);
    if (key !== drawn) {
      drawn = key;
      styles.replaceChildren(
        ...entries.map(([id, label]) => {
          const card = make('button', 'bt-pic'),
            picture = make('span', 'bt-style-picture'),
            name = make('span');
          card.dataset.style = id;
          const image = PICTURES[id];
          if (image) picture.style.backgroundImage = `url("${image}")`;
          else picture.dataset.initial = label.slice(0, 1);
          setPlain(name, label);
          card.append(picture, name);
          card.onclick = () => {
            enter(source, id);
            sync();
          };
          return card;
        }),
      );
    }
    styles.querySelectorAll<HTMLElement>('[data-style]').forEach(card => card.setAttribute('aria-pressed', String(card.dataset.style === source.value)));
  }
  return {
    foot,
    sync,
    /** Settings drawn here as pictures instead of form rows: style, season, day, light direction, height, shadows, look, colouring. */
    fields: () => 8,
    lend(): void {
      loan.take(query('#scene-controls'), slots.scene);
      loan.take(query('.city-display-options'), slots.towns);
      loan.take(query('.town-layers'), slots.layers);
      loan.take(query('.quality-control'), slots.quality);
      loan.take(query('.style-view-options'), slots.layers);
    },
  };
}
