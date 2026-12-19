import type { World } from '../../gen/types';
import { inscribed } from '../../gen/geo/poly';
import { uiRoleLocale } from '../../render/cityRoles';
import { buildingPlaces, filterBuildingPlaces, type BuildingPlace } from '../buildingPlaceSearch';
import { registerMessages, setText, translate } from '../i18n';
import { settlementDisplayName } from '../mapPresentation';
import type { PageActions, PageState } from './contract';
import { $ } from './dom';

const PAGE_SIZE = 30;
const SVG = 'http://www.w3.org/2000/svg';

registerMessages({
  'Find buildings': { en: 'Find buildings', fr: 'Rechercher des bâtiments' },
  'Name or type': { en: 'Name or type', fr: 'Nom ou type' },
  'Inn, temple, palace…': { en: 'Inn, temple, palace…', fr: 'Auberge, temple, palais…' },
  'No building matches this search.': { en: 'No building matches this search.', fr: 'Aucun bâtiment ne correspond à cette recherche.' },
  'Build a settlement to find its buildings.': { en: 'Build a settlement to find its buildings.', fr: 'Construisez une localité pour rechercher ses bâtiments.' },
  'Previous results': { en: 'Previous results', fr: 'Résultats précédents' },
  'Next results': { en: 'Next results', fr: 'Résultats suivants' },
  'Open building sheet': { en: 'Open building sheet', fr: 'Ouvrir la fiche du bâtiment' },
});

export function mountBuildingPlaceSearch(state: PageState, actions: PageActions): void {
  const host = $('#building-place-search'),
    map = $('#map');
  const panel = document.createElement('details'),
    summary = document.createElement('summary');
  setText(summary, 'Find buildings');
  panel.append(summary);
  const townName = document.createElement('p');
  townName.className = 'hint';
  townName.setAttribute('data-l10n-keep', '');
  const label = document.createElement('label'),
    input = document.createElement('input');
  setText(label, 'Name or type');
  label.htmlFor = input.id = 'building-place-query';
  input.type = 'search';
  input.autocomplete = 'off';
  input.setAttribute('data-i18n-placeholder', 'Inn, temple, palace…');
  const status = document.createElement('p'),
    list = document.createElement('ul');
  status.className = 'hint';
  status.setAttribute('role', 'status');
  const pager = document.createElement('div'),
    previous = document.createElement('button'),
    next = document.createElement('button');
  pager.className = 'building-place-pager';
  previous.type = next.type = 'button';
  setText(previous, 'Previous results');
  setText(next, 'Next results');
  pager.append(previous, next);
  panel.append(townName, label, input, status, list, pager);
  host.append(panel);

  const overlay = document.createElementNS(SVG, 'svg');
  overlay.classList.add('v2-edit-overlay', 'building-place-overlay');
  overlay.setAttribute('aria-hidden', 'true');
  overlay.setAttribute('hidden', '');
  map.append(overlay);

  let world: World | undefined,
    town = '',
    locale = '',
    page = 0,
    selected: BuildingPlace | undefined,
    frame = 0,
    lastView = '';
  let catalog: readonly BuildingPlace[] = [],
    results: readonly BuildingPlace[] = [],
    visible: readonly BuildingPlace[] = [];

  function choose(place: BuildingPlace, inspect: boolean): void {
    if (state.busy || state.previewBase || state.world !== world) return;
    selected = place;
    list.querySelectorAll<HTMLButtonElement>('button[data-building-index]').forEach(row => row.setAttribute('aria-pressed', String(row.dataset.buildingIndex === String(place.index))));
    const viewer = state.client.viewer;
    const center = inscribed(place.building.poly, place.building.courtyards).c;
    const view = viewer.getView();
    viewer.setView({ ...view, cx: center.x, cy: center.y, scale: Math.max(view.scale, 2) });
    if (inspect) actions.showBuilding({ settlement: town, index: place.index, building: place.building });
    lastView = '';
  }

  function showPage(): void {
    const start = page * PAGE_SIZE;
    visible = results.slice(start, start + PAGE_SIZE);
    pager.hidden = results.length <= PAGE_SIZE;
    previous.disabled = page === 0;
    next.disabled = start + PAGE_SIZE >= results.length;
    list.replaceChildren();
    if (results.length) setText(status, `${start + 1}–${start + visible.length} / ${results.length}`);
    else setText(status, catalog.length ? 'No building matches this search.' : 'Build a settlement to find its buildings.');
    for (const place of visible) {
      const row = document.createElement('li'),
        center = document.createElement('button'),
        sheet = document.createElement('button');
      center.type = sheet.type = 'button';
      center.setAttribute('data-l10n-keep', '');
      center.setAttribute('aria-pressed', String(place === selected));
      center.dataset.buildingIndex = String(place.index);
      center.textContent = place.title;
      center.title = place.type;
      const sheetLabel = translate('Open building sheet');
      sheet.setAttribute('aria-label', `${sheetLabel} · ${place.title}`);
      sheet.title = sheetLabel;
      sheet.textContent = '↗';
      center.onclick = () => choose(place, false);
      sheet.onclick = () => choose(place, true);
      row.append(center, sheet);
      list.append(row);
    }
    lastView = '';
  }

  function filter(): void {
    selected = undefined;
    page = 0;
    results = filterBuildingPlaces(catalog, input.value);
    showPage();
  }

  function draw(): void {
    const viewer = state.client.viewer,
      view = viewer.getView();
    const width = map.clientWidth,
      height = map.clientHeight;
    const key = `${view.cx}/${view.cy}/${view.scale}/${view.pitch}/${view.yaw}/${view.eye}/${width}/${height}`;
    if (key === lastView) return;
    lastView = key;
    overlay.replaceChildren();
    overlay.setAttribute('viewBox', `0 0 ${width} ${height}`);
    if (!input.value.trim() && !selected) return;
    const projection = viewer.projection(),
      screen: [number, number] = [0, 0];
    for (const place of visible) {
      const active = place === selected;
      if ((!input.value.trim() && !active) || !projection.project(place.center.x, place.center.y, screen)) continue;
      const [x, y] = screen;
      if (x < 0 || y < 0 || x > width || y > height) continue;
      const marker = document.createElementNS(SVG, 'circle');
      marker.setAttribute('cx', String(x));
      marker.setAttribute('cy', String(y));
      marker.setAttribute('r', active ? '8' : '5');
      marker.classList.toggle('active', active);
      overlay.append(marker);
      if (!active && results.length > 10) continue;
      const text = document.createElementNS(SVG, 'text');
      text.setAttribute('x', String(x + 11));
      text.setAttribute('y', String(y - 8));
      text.setAttribute('data-l10n-keep', '');
      text.textContent = place.title;
      overlay.append(text);
    }
  }

  function update(): void {
    frame = 0;
    if (!panel.open || !host.getClientRects().length || state.previewBase) {
      close();
      return;
    }
    const currentWorld = state.world;
    const currentTown = currentWorld?.settlements?.find(place => place.key === state.selectedTown)?.key ?? currentWorld?.settlements?.find(place => place.main)?.key ?? 'main';
    const currentLocale = uiRoleLocale();
    if (currentWorld !== world || currentTown !== town || currentLocale !== locale) {
      world = currentWorld;
      town = currentTown;
      locale = currentLocale;
      input.placeholder = translate('Inn, temple, palace…');
      townName.textContent = world ? (settlementDisplayName(world, town, state.settings) ?? '') : '';
      catalog = world ? buildingPlaces(world, town, state.settings, currentLocale) : [];
      filter();
    }
    overlay.removeAttribute('hidden');
    draw();
    frame = requestAnimationFrame(update);
  }

  function close(): void {
    panel.open = false;
    cancelAnimationFrame(frame);
    frame = 0;
    selected = world = undefined;
    town = '';
    input.value = '';
    overlay.setAttribute('hidden', '');
    overlay.replaceChildren();
  }

  panel.ontoggle = () => {
    if (panel.open && !frame) {
      update();
      input.focus();
    } else if (!panel.open) close();
  };
  input.oninput = filter;
  panel.addEventListener('keydown', event => {
    if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      close();
      summary.focus();
    } else if (event.target === input && event.key === 'ArrowDown') {
      event.preventDefault();
      list.querySelector('button')?.focus();
    }
  });
  previous.onclick = () => {
    page--;
    selected = undefined;
    showPage();
  };
  next.onclick = () => {
    page++;
    selected = undefined;
    showPage();
  };
}
