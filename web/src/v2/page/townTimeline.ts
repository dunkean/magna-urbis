import type { World } from '../../gen/types';
import type { PageActions, PageState } from './contract';
import { numberLocale, registerMessages, setText, translate } from '../i18n';
import { nativeCityRecords } from '../nativeProducts';
import { timelineStops } from '../townTimeline';
import { createTownPreview } from './townPreview';
import './townTimeline.css';

registerMessages({
  'Explore growth': { en: 'Explore growth', fr: 'Parcourir la croissance' },
  'Preview': { en: 'Preview', fr: 'Aperçu' },
  'On the map': { en: 'On the map', fr: 'Sur la carte' },
  'Choose population': { en: 'Choose population', fr: 'Population à afficher' },
  'Apply to town': { en: 'Apply to town', fr: 'Appliquer à la ville' },
  'The applied population stays in the project when you close this panel.': { en: 'The applied population stays in the project when you close this panel.', fr: 'La population appliquée reste dans le projet à la fermeture du panneau.' },
  'Fit town': { en: 'Fit town', fr: 'Cadrer la ville' },
});

function button(parent: HTMLElement, label: string, run: () => void) {
  const b = document.createElement('button');
  b.type = 'button';
  setText(b, label);
  b.onclick = run;
  parent.append(b);
  return b;
}

export function mountTimelineButton(parent: HTMLElement, state: PageState, actions: PageActions, world: World, key: string, name: string) {
  if (!nativeCityRecords(world)?.[key]?.growthSource || !state.settings.urban?.local?.[key]?.growth) return;
  const open = button(parent, 'Explore growth', () => openTimeline(state, actions, key, name));
  open.className = 'town-timeline-open';
  open.dataset.townTimeline = key;
}

/** One real map. Only this compact bar takes pointer events. Moving the
 * cursor stages a number, applying it installs an ordinary editable town. */
function openTimeline(state: PageState, actions: PageActions, key: string, name: string) {
  if (state.busy) return;
  state.historyDock?.close();
  const bar = document.createElement('section');
  bar.className = 'town-timeline glass';
  bar.setAttribute('aria-label', translate('Explore growth'));
  const header = document.createElement('header');
  const title = document.createElement('strong');
  title.textContent = name;
  const current = document.createElement('output');
  current.id = 'town-history-current';
  current.setAttribute('aria-live', 'polite');
  header.append(title, current);
  const preview = createTownPreview(key);
  function close() {
    preview.dispose();
    bar.remove();
    state.historyDock = undefined;
  }
  function fit() {
    const layout = nativeCityRecords(state.world)?.[key]?.layouts[0];
    if (!layout) return;
    expand(false);
    const { x: cx, y: cy } = layout.center;
    const extent = layout.blocks.reduce((r, b) => b.shape.outer.reduce((r, p) => Math.max(r, Math.hypot(p.x - cx, p.y - cy)), r), 1);
    const viewer = state.client.viewer;
    viewer.setView({ ...viewer.getView(), cx, cy, scale: (0.38 * Math.min(state.canvas.clientWidth, state.canvas.clientHeight)) / extent });
  }
  button(header, 'Fit town', fit);
  button(header, '×', close).ariaLabel = translate('Close');
  const row = document.createElement('div');
  const slider = document.createElement('input'),
    amount = document.createElement('input');
  slider.type = 'range';
  amount.type = 'number';
  slider.id = 'town-history-slider';
  amount.id = 'town-history-value';
  amount.inputMode = 'numeric';
  slider.ariaLabel = amount.ariaLabel = translate('Choose population');
  const tools = document.createElement('div');
  tools.className = 'growth-preview-tools';
  const toggle = button(tools, 'Preview', () => expand(preview.canvas.hidden));
  toggle.setAttribute('aria-controls', preview.canvas.id);
  tools.append(preview.status);
  button(tools, '−', () => preview.scaleBy(0.7)).ariaLabel = translate('Zoom out');
  button(tools, '+', () => preview.scaleBy(1.4)).ariaLabel = translate('Zoom in');
  button(tools, 'Fit preview', preview.fit);
  function expand(open: boolean) {
    toggle.setAttribute('aria-expanded', String(open));
    preview.canvas.hidden = !open;
    if (open) preview.show(slider.valueAsNumber);
  }
  row.append(slider, amount);
  const stops = document.createElement('nav');
  const format = new Intl.NumberFormat(numberLocale());
  let active = 0,
    pending = false;
  const apply = button(row, 'Apply to town', async () => {
    if (pending || state.busy || !amount.reportValidity() || active === amount.valueAsNumber) return;
    pending = true;
    update();
    try {
      if (await actions.selectHistoryStage(key, amount.valueAsNumber)) expand(false);
    } finally {
      pending = false;
      if (bar.isConnected) sync();
    }
  });
  apply.id = 'town-history-apply';
  apply.title = translate('The applied population stays in the project when you close this panel.');
  function update() {
    const n = amount.valueAsNumber;
    slider.setAttribute('aria-valuetext', format.format(slider.valueAsNumber));
    apply.disabled = pending || !amount.validity.valid || active === n;
    slider.disabled = amount.disabled = pending;
    preview.show(slider.valueAsNumber);
    stops.querySelectorAll('button').forEach(b => {
      b.disabled = pending;
      b.setAttribute('aria-pressed', String(Number(b.dataset.population) === n));
    });
  }
  function select(n: number) {
    slider.value = amount.value = String(n);
    update();
  }
  slider.oninput = () => select(slider.valueAsNumber);
  amount.oninput = () => {
    if (amount.validity.valid) slider.value = amount.value;
    update();
  };
  bar.onkeydown = e => {
    e.stopPropagation();
    if (e.key === 'Escape') close();
    if (e.key === 'Enter' && (e.target === amount || e.target === slider)) apply.click();
  };
  function sync() {
    const world = state.world;
    const source = nativeCityRecords(world)?.[key]?.growthSource;
    const growth = state.settings.urban?.local?.[key]?.growth;
    const place = world?.settlements?.find(place => place.key === key);
    if (!world || !source || !growth || !place || source.from !== growth.from) return close();
    // Background updates to other settlements must not discard a number
    // the user is still typing.
    if (!pending && active === place.population && Number(slider.max) === growth.target) {
      // The map can finish syncing before the apply handler releases the controls.
      update();
      return;
    }
    active = place.population;
    preview.load(world, active, growth.target);
    current.textContent = translate('On the map') + ' · ' + format.format(active);
    const values = timelineStops(source, growth.target);
    stops.replaceChildren();
    for (const n of values) {
      const b = button(stops, format.format(n), () => select(n));
      b.dataset.population = String(n);
    }
    for (const input of [slider, amount]) {
      input.min = String(Math.min(active, values[0]));
      input.max = String(growth.target);
      input.step = '1';
      input.required = true;
    }
    select(active);
  }
  bar.append(header, tools, preview.canvas, row, stops);
  state.historyDock = { close, sync };
  document.querySelector('.map-area')!.append(bar);
  sync();
  expand(true);
  slider.focus();
}
