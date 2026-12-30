import type { PageActions, PageState } from './contract';
import { rollTownWorld, townDraw } from '../atelier/townPilot';
import { getLanguage } from '../i18n';

let selected: string | undefined;
// The URL describes the initial camera, not an instruction to abandon a
// street or parcel edit every time the map acquires a new scene.
let visitOpened = false;
let lastDraw: ReturnType<typeof townDraw>;
export function mountUltraTour(state: PageState, actions: PageActions) {
  const draw = townDraw(state.world);
  if (lastDraw === draw) return;
  lastDraw = draw;
  document.getElementById('ultra-tour')?.remove();
  if (!draw || !draw.stops.length) {
    selected = undefined;
    return;
  }
  const { stops, roll } = draw;
  const french = getLanguage() === 'fr';
  const panel = document.createElement('div');
  panel.id = 'ultra-tour';
  panel.style.cssText =
    'position:fixed;right:18px;top:134px;z-index:25;max-width:calc(100vw - 42px);display:flex;flex-wrap:wrap;align-items:center;gap:6px;white-space:nowrap;padding:7px;background:#22221df2;color:#edca85;box-shadow:0 3px 16px #0004;border:1px solid #736140;border-radius:8px;font-size:12px';
  const title = document.createElement('strong');
  title.style.padding = '0 6px';
  const menu = document.createElement('select');
  menu.setAttribute('aria-label', french ? 'Bâtiments de l’atelier' : 'Workshop buildings');
  menu.style.cssText = 'width:min(36vw,188px);font-size:13px';
  const button = (label: string, hint: string, action: () => void) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.title = hint;
    b.setAttribute('aria-label', hint);
    b.textContent = label;
    b.onclick = action;
    panel.append(b);
    return b;
  };

  const focus = (index: number) => {
    if (!stops.length) return;
    menu.selectedIndex = (index + stops.length) % stops.length;
    const stop = stops[menu.selectedIndex];
    selected = stop.id;
    const viewer = state.client.viewer;
    viewer.setNavigation('orbit');
    const scale = Math.min(48, Math.max(3, Math.min(state.canvas.clientHeight * 0.43, state.canvas.clientWidth * 0.57) / Math.max(stop.size, 8)));
    const yaw = 0.37 + (stop.angle * Math.PI) / 180;
    const offset = 0.48 * stop.height;
    viewer.setView({ cx: stop.center.x + offset * Math.sin(yaw), cy: stop.center.y - offset * Math.cos(yaw), scale, pitch: 0.94, yaw });
  };
  panel.append(title);
  button('‹', french ? 'Bâtiment précédent' : 'Previous building', () => focus(menu.selectedIndex - 1));
  panel.append(menu);
  menu.onchange = () => focus(menu.selectedIndex);
  button('›', french ? 'Bâtiment suivant' : 'Next building', () => focus(menu.selectedIndex + 1));
  button('◎', french ? 'Recentrer' : 'Recenter', () => focus(menu.selectedIndex));
  button(french ? 'Fiche' : 'Inspect', french ? 'Modifier ce bâtiment' : 'Edit this building', () => {
    const place = state.world?.settlements?.find(p => p.main || p.key === 'main');
    const entry = stops[menu.selectedIndex];
    if (!place?.urban || state.busy || !entry) return;
    const index = place.urban.buildings.findIndex(b => (b as { nativeId?: string }).nativeId === entry.id);
    if (index >= 0) actions.showBuilding({ settlement: place.key, index, building: place.urban.buildings[index] });
  });
  const reroll = async (target: number) => {
    const before = state.world;
    if (!before || state.busy || townDraw(before) !== draw) return;
    if (state.mods.length || state.pristine !== before || state.previewBase) {
      actions.toast(french ? 'Relancez la visite sur une carte sans retouches.' : 'Restart the tour on an unedited map.');
      return;
    }
    const current = () => before === state.world && !state.mods.length;
    const controls = panel.querySelectorAll<HTMLButtonElement | HTMLSelectElement>('button,select');
    controls.forEach(c => (c.disabled = true));
    title.textContent = french ? 'Tirage…' : 'Drawing…';
    actions.setBusy(true);
    try {
      const next = await rollTownWorld(before, target, current, state.settings);
      if (!current() || next === before) return;
      await state.client.show(next, true);
      state.world = state.pristine = next;
      actions.updateWorld(true);
      if (state.selectedBuilding) {
        const place = next.settlements?.find(p => p.key === state.selectedBuilding?.settlement);
        const id = (state.selectedBuilding.building as { nativeId?: string }).nativeId;
        const index = place?.urban?.buildings.findIndex(b => (b as { nativeId?: string }).nativeId === id) ?? -1;
        if (place?.urban && index >= 0) actions.showBuilding({ settlement: place.key, index, building: place.urban.buildings[index] });
      }
      const url = new URL(location.href);
      url.searchParams.set('tirage', String(target));
      url.searchParams.set('visite', stops[menu.selectedIndex].role);
      history.replaceState(history.state, '', url);
    } catch (error) {
      actions.toast(String(error), true);
      if (current()) await state.client.show(before, true);
    } finally {
      actions.setBusy(false);
      controls.forEach(c => (c.disabled = false));
      back.disabled = roll === 0;
      title.textContent = label;
    }
  };
  const back = button('↶', french ? 'Tirage précédent' : 'Previous draw', () => void reroll(roll - 1));
  back.disabled = roll === 0;
  button((french ? 'Relancer la ville' : 'Reroll town') + ' · ' + (roll + 1), french ? 'Relancer les bâtiments sur les mêmes parcelles' : 'Reroll buildings on the same plots', () => void reroll((roll + 1) % 1000000));
  button('×', french ? 'Réduire la visite' : 'Collapse tour', () => {
    const folded = menu.hidden;
    for (const node of Array.from(panel.children) as HTMLElement[]) if (node !== panel.lastChild) node.hidden = !folded;
    const toggle = panel.lastElementChild as HTMLButtonElement;
    toggle.textContent = folded ? '×' : french ? 'Visite' : 'Tour';
    toggle.title = folded ? (french ? 'Réduire la visite' : 'Collapse tour') : french ? 'Ouvrir la visite' : 'Open tour';
    toggle.setAttribute('aria-label', toggle.title);
  });

  const counts = new Map<string, number>();
  const label = (french ? 'Atelier · ' : 'Workshop · ') + stops.length;
  title.textContent = label;
  menu.replaceChildren(
    ...stops.map(stop => {
      const n = (counts.get(stop.label) ?? 0) + 1;
      counts.set(stop.label, n);
      const option = new Option(stop.label + (n > 1 ? ' · ' + n : ''), stop.id);
      option.dataset.role = stop.role;
      option.title = stop.role + ' · ' + stop.seed;
      return option;
    }),
  );
  document.body.append(panel);
  const wanted = new URLSearchParams(location.search).get('visite');
  const edited = (state.selectedBuilding?.building as { nativeId?: string } | undefined)?.nativeId;
  const same = stops.findIndex(s => s.id === (edited ?? selected));
  const index =
    same >= 0
      ? same
      : Math.max(
          0,
          stops.findIndex(s => s.role === wanted),
        );
  menu.selectedIndex = index;
  if (!edited && !visitOpened && wanted && stops.length)
    requestAnimationFrame(() => {
      if (!panel.isConnected || visitOpened) return;
      visitOpened = true;
      focus(index);
    });
}
