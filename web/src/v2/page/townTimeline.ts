import type { World } from '../../gen/types';
import type { PageActions, PageState } from './contract';
import { numberLocale, registerMessages, setText, translate } from '../i18n';
import { nativeCityRecords } from '../nativeProducts';
import { setTownGrowth } from '../townGrowth';
import { historicalPreviewSketch, type TownSketch } from '../townPreview';
import type { TownGrowth } from '../contracts';
import { historyEditor } from './townEvents';
import { endpoints, selectLeg, timelineStops } from '../townTimeline';
import { createTownPreview } from './townPreview';
import './townTimeline.css';

registerMessages({
  'Explore growth': { en: 'Explore growth', fr: 'Parcourir la croissance' },
  Preview: { en: 'Preview', fr: 'Aperçu' },
  'Current population': { en: 'Current population', fr: 'Population actuelle' },
  'Preparing the final plan…': { en: 'Preparing the final plan…', fr: 'Préparation du plan final…' },
  'The final plan is unavailable. You can still apply a population.': { en: 'The final plan is unavailable. You can still apply a population.', fr: 'Plan final indisponible. Vous pouvez toujours appliquer une population.' },
  'Applying population…': { en: 'Applying population…', fr: 'Application de la population…' },
  'The map is busy. Try again when it is ready.': { en: 'The map is busy. Try again when it is ready.', fr: 'Calcul en cours. Réessayez quand la carte sera prête.' },
  'The population change was not applied.': { en: 'The population change was not applied.', fr: 'Le changement de population n’a pas été appliqué.' },
  'Choose population': { en: 'Choose population', fr: 'Population à afficher' },
  'Apply to town': { en: 'Apply to town', fr: 'Appliquer à la ville' },
  'The applied population stays in the project when you close this panel.': { en: 'The applied population stays in the project when you close this panel.', fr: 'La population appliquée reste dans le projet à la fermeture du panneau.' },
  'Fit town': { en: 'Fit town', fr: 'Cadrer la ville' },
});

// Draw a missing destination only once, outside the slider input path.
// The weak key lets closed projects release their plans.
const destinations = new WeakMap<object, { date: string; drawing: Promise<TownSketch> }>();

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
  if (state.busy) return actions.toast(translate('The map is busy. Try again when it is ready.'));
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
    editor.panel.open = false;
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
    autoFolded = false;
    toggle.setAttribute('aria-expanded', String(open));
    preview.canvas.hidden = !open;
    if (open) preview.show(slider.valueAsNumber);
  }
  const track = document.createElement('span');
  track.className = 'growth-track';
  track.append(slider);
  row.append(track, amount);
  const notice = document.createElement('small');
  notice.setAttribute('role', 'status');
  const message = (text: string) => {
    notice.hidden = !text;
    setText(notice, text);
  };
  notice.hidden = true;
  let autoFolded = false;
  let destination: { source: object; date: string; drawing: Promise<TownSketch> } | undefined;
  const stops = document.createElement('nav');
  const format = new Intl.NumberFormat(numberLocale());
  let active = 0,
    pending = false;
  const phases = document.createElement('select');
  phases.id = 'town-history-leg';
  phases.ariaLabel = translate('Explore growth');
  let applied: TownGrowth;
  let revision = '';
  let selectedLeg = 0;
  const editor = historyEditor(recipe => void commit(recipe), state);
  const apply = button(row, 'Apply to town', () => {
    if (!amount.reportValidity() || (active === amount.valueAsNumber && selectedLeg === (applied.leg ?? 0))) return;
    void commit(selectLeg(applied, selectedLeg, amount.valueAsNumber));
  });
  async function commit(recipe: TownGrowth) {
    if (pending) return;
    if (state.busy) return message('The map is busy. Try again when it is ready.');
    const requested = recipe.at ?? endpoints(recipe)[(recipe.leg ?? 0) + 1];
    pending = true;
    message('Applying population…');
    update();
    try {
      const success = await actions.selectHistoryStage(key, requested, recipe);
      const actual = state.world?.settlements?.find(place => place.key === key)?.population;
      if (success && actual === requested) {
        message('');
        expand(false);
        autoFolded = true;
      } else {
        message('The population change was not applied.');
      }
    } catch (error) {
      message('The population change was not applied.');
      actions.toast(error instanceof Error ? error.message : String(error), true);
    } finally {
      pending = false;
      if (bar.isConnected) sync();
    }
  }
  apply.id = 'town-history-apply';
  apply.title = translate('The applied population stays in the project when you close this panel.');
  function update() {
    const n = amount.valueAsNumber;
    slider.setAttribute('aria-valuetext', format.format(slider.valueAsNumber));
    const changed = active !== n || selectedLeg !== (applied.leg ?? 0);
    apply.disabled = pending || !amount.validity.valid || !changed;
    phases.disabled = pending;
    editor.disable(pending, changed);
    slider.disabled = amount.disabled = pending;
    preview.show(slider.valueAsNumber);
    stops.querySelectorAll('button').forEach(b => {
      b.disabled = pending;
      b.setAttribute('aria-pressed', String(Number(b.dataset.population) === n));
    });
  }
  function select(n: number) {
    if (autoFolded && !pending && n !== active) expand(true);
    slider.value = amount.value = String(n);
    update();
  }
  slider.oninput = () => select(slider.valueAsNumber);
  amount.oninput = () => {
    if (amount.validity.valid) {
      slider.value = amount.value;
      if (autoFolded && amount.valueAsNumber !== active) expand(true);
    }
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
    if ((!pending || editor.panel.querySelector('.wall-sketch')) && active === place.population && revision === JSON.stringify(growth)) {
      // The map can finish syncing before the apply handler releases the controls.
      update();
      return;
    }
    active = place.population;
    if (JSON.stringify(applied?.events) !== JSON.stringify(growth.events)) {
      destination = undefined;
      destinations.delete(source);
    }
    applied = growth;
    revision = JSON.stringify(growth);
    selectedLeg = growth.leg ?? 0;
    const points = endpoints(growth);
    phases.replaceChildren(...points.slice(1).map((n, i) => new Option(i + 1 + '  \u00b7  ' + format.format(points[i]) + ' \u2192 ' + format.format(n), String(i))));
    phases.hidden = points.length === 2;
    phases.value = String(selectedLeg);
    editor.load(growth, nativeCityRecords(world)![key]);
    phases.onchange = () => {
      selectedLeg = Number(phases.value);
      showLeg();
      expand(true);
    };
    showLeg();
  }
  function showLeg() {
    const world = state.world!;
    const source = nativeCityRecords(world)![key].growthSource!;
    const growth = applied;
    const points = endpoints(growth);
    const start = points[selectedLeg],
      end = points[selectedLeg + 1];
    const currentLeg = selectedLeg === (growth.leg ?? 0);
    const descending = start > end;
    const upper = Math.max(start, end);
    const low = selectedLeg || descending ? Math.min(start, end) : Math.min(currentLeg ? active : start, timelineStops(source, end)[0]);
    const stamp = selectedLeg;
    const peak = Math.max(...points.slice(0, selectedLeg + 1));
    const retainedPeak = selectedLeg || descending ? peak : undefined;
    const target = Math.max(peak, upper);
    preview.load(world, active, target, undefined, retainedPeak, currentLeg);
    current.textContent = translate('Current population') + ' · ' + format.format(active);
    if (!currentLeg && !pending) message('');
    if (!currentLeg || (active < target && target > peak && source.destination?.population !== target)) {
      const cached = destinations.get(source);
      const date = JSON.stringify([stamp, upper, target, points.slice(0, stamp + 2), growth.events]);
      if (!destination || destination.source !== source || destination.date !== date) {
        const settings = structuredClone(state.settings);
        setTownGrowth(settings, key, selectLeg(growth, selectedLeg, upper));
        const drawing = cached?.date === date ? cached.drawing : state.client.previewTown(state.pristine ?? world, settings, key).then(plan => historicalPreviewSketch(plan, upper, target));
        destination = { date, source, drawing };
      }
      const { drawing } = destination;
      destinations.set(source, { date, drawing });
      if (!pending) message('Preparing the final plan…');
      const relevant = () => bar.isConnected && stamp === selectedLeg && destination?.drawing === drawing && nativeCityRecords(state.world)?.[key]?.growthSource === source;
      void drawing
        .then(plan => {
          if (!relevant()) return;
          preview.load(world, active, target, plan, retainedPeak, currentLeg);
          if (!pending) message('');
        })
        .catch(() => {
          if (destinations.get(source)?.drawing === drawing) destinations.delete(source);
          if (!relevant()) return;
          destination = undefined;
          if (!pending) message('The final plan is unavailable. You can still apply a population.');
        });
    }
    const values = selectedLeg || descending ? [start, end] : timelineStops(source, end);
    for (const e of growth.events ?? []) if (e.leg === selectedLeg && !values.includes(e.population)) values.push(e.population);
    if (currentLeg && !values.includes(active)) values.push(active);
    values.sort((a, b) => (descending ? b - a : a - b));
    stops.replaceChildren();
    for (const n of values) {
      const b = button(stops, format.format(n), () => select(n));
      b.dataset.population = String(n);
      if (currentLeg && n === active) {
        b.setAttribute('aria-current', 'step');
        b.title = translate('Current population');
      }
    }
    for (const input of [slider, amount]) {
      input.min = String(low);
      input.max = String(upper);
      input.step = '1';
      input.required = true;
    }
    slider.dir = descending ? 'rtl' : 'ltr';
    track.classList.toggle('other-leg', !currentLeg);
    const fraction = (descending ? start - active : active - low) / Math.max(1, upper - low);
    track.style.setProperty('--current-x', 'calc(' + fraction * 100 + '% + ' + (0.5 - fraction) * 16 + 'px)');
    select(currentLeg ? active : end);
  }
  bar.append(header, phases, tools, preview.canvas, row, stops, editor.panel, notice);
  state.historyDock = { close, sync };
  document.querySelector('.map-area')!.append(bar);
  sync();
  expand(true);
  slider.focus();
}
