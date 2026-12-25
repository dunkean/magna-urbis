/**
 * The controls of the tilted map: a bar of the toolbar, shown while the map is tilted, with its navigation select
 * (orbit, walk, free flight: Viewer.setNavigation, render/world/navigation.ts) and the modelled trees (worldTrees.ts,
 * mounted after this), and the PNG read back from the compositor, which comes back to the Advanced panel's header in the
 * top view. Mounted by view3d.ts.
 */
import { isTilted } from '../../render/world/camera';
import { setNavigationSpeed, type Navigation } from '../../render/world/navigation';
import { canvasPng } from '../../ui/canvasExport';
import { insertHTML, registerMessages, translate } from '../i18n';
import type { PageActions, PageState } from './contract';
import { $ } from './dom';
import { handheldDevice } from '../../../../rust/bridge/deviceClass';

registerMessages({
  '3D view': { en: '3D view', fr: 'Vue 3D' },
  Navigation: { en: 'Navigation', fr: 'Navigation' },
  Orbit: { en: 'Orbit', fr: 'Orbite' },
  Walk: { en: 'Walk', fr: 'Marche' },
  'Free flight': { en: 'Free flight', fr: 'Vol libre' },
  'Walk and fly: W A S D or arrows, Shift faster, drag to look; flying: Space or E up, C down. Escape: orbit, Home: map.': {
    en: 'Walk and fly: W A S D or arrows, Shift faster, drag to look; flying: Space or E up, C down. Escape: orbit, Home: map.',
    fr: 'Marche et vol : Z Q S D ou flèches, Maj pour aller plus vite, glisser pour regarder ; en vol : Espace ou E pour monter, C pour descendre. Échap : orbite, Origine : carte.',
  },
  'Walk and fly: drag to look, slide two fingers to move (down goes forward).': { en: 'Walk and fly: drag to look, slide two fingers to move (down goes forward).', fr: 'Marche et vol : glisser pour regarder, glisser à deux doigts pour se déplacer (vers le bas pour avancer).' },
  Speed: { en: 'Speed', fr: 'Vitesse' },
  'Walking and flight speed': { en: 'Walking and flight speed', fr: 'Vitesse de marche et de vol' },
  'Fly up': { en: 'Fly up', fr: 'Monter' },
  'Fly down': { en: 'Fly down', fr: 'Descendre' },
  'Generated map: drag to pan, pinch to zoom': { en: 'Generated map: drag to pan, pinch to zoom', fr: 'Carte générée : glisser pour déplacer, pincer pour zoomer' },
  'Export the current view as PNG': { en: 'Export the current view as PNG', fr: 'Exporter la vue actuelle en PNG' },
  'The view is not ready for a capture yet.': { en: 'The view is not ready for a capture yet.', fr: 'La vue n’est pas encore prête pour une capture.' },
});

const SPEED_KEY = 'magna.navigationSpeed';
/** Metres: how far a walk looks for a street, and the ground shown top to bottom when it ends. */
const STREET_REACH = 1500;
const ORBIT_GROUND = 260;

export async function captureWorldPng({ client }: PageState): Promise<Blob> {
  const image = await client.captureView();
  if (!image) throw new Error('The view is not ready for a capture yet.');
  try {
    return await canvasPng(image);
  } finally {
    image.width = image.height = 0;
  }
}

export function mountWorldNavigation(state: PageState, actions: PageActions): void {
  // The gestures of ui/viewerInput.ts on a handheld, the keys elsewhere.
  const hint = handheldDevice() ? 'Walk and fly: drag to look, slide two fingers to move (down goes forward).' : 'Walk and fly: W A S D or arrows, Shift faster, drag to look; flying: Space or E up, C down. Escape: orbit, Home: map.';
  if (handheldDevice()) {
    const map = $('#map-canvas');
    map.setAttribute('data-i18n-aria-label', 'Generated map: drag to pan, pinch to zoom');
    map.setAttribute('aria-label', translate('Generated map: drag to pan, pinch to zoom'));
  }
  insertHTML(
    $('#view3d'),
    'afterend',
    `<div id="world-bar" class="city3d-bar" role="group" aria-label="3D view" hidden><label data-navigation-label title="${hint}"><span data-navigation-caption>Navigation</span><select data-navigation aria-label="Navigation"><option value="orbit">Orbit</option><option value="walk">Walk</option><option value="fly">Free flight</option></select></label><label data-navigation-speed title="Walking and flight speed" hidden><span>Speed</span><input type="range" min="-2" max="2" step="0.25" value="0" aria-label="Walking and flight speed"><output></output></label></div>`,
  );
  const bar = $('#world-bar'),
    select = bar.querySelector<HTMLSelectElement>('[data-navigation]')!,
    speedLabel = bar.querySelector<HTMLElement>('[data-navigation-speed]')!,
    speed = speedLabel.querySelector<HTMLInputElement>('input')!,
    capture = $<HTMLButtonElement>('#capture-view'),
    viewer = state.client.viewer;
  capture.dataset.l10nKeep = '';
  capture.setAttribute('data-i18n-title', 'Export the current view as PNG');
  capture.title = translate('Export the current view as PNG');
  // A handheld has no Space or C: two buttons over the map, held down, climb and descend in a free flight.
  let flight: HTMLElement | undefined;
  if (handheldDevice()) {
    flight = document.createElement('div');
    flight.className = 'glass world-flight';
    flight.hidden = true;
    for (const [code, label, glyph] of [
      ['Space', 'Fly up', '▲'],
      ['KeyC', 'Fly down', '▼'],
    ] as const) {
      const button = document.createElement('button');
      button.type = 'button';
      button.textContent = glyph;
      button.setAttribute('data-i18n-aria-label', label);
      button.setAttribute('aria-label', translate(label));
      button.addEventListener('pointerdown', event => {
        event.preventDefault();
        button.setPointerCapture(event.pointerId);
        viewer.holdMove(code, true);
      });
      for (const type of ['pointerup', 'pointercancel', 'lostpointercapture'] as const) button.addEventListener(type, () => viewer.holdMove(code, false));
      flight.append(button);
    }
    $('.map-area').append(flight);
  }
  let tilted = false,
    captureHome: { parent: HTMLElement; next: ChildNode | null } | undefined;
  /** A walk starts in the nearest street, facing along it, not in the wood or the wall under the middle of the page. */
  function toStreet(): void {
    const { world } = state,
      view = viewer.getView();
    if (!world || view.eye !== undefined) return;
    const paths = [...(world.urban?.streets ?? []), ...(world.settlements ?? []).flatMap(place => place.urban?.streets ?? []), ...(world.roads ?? [])];
    let best = STREET_REACH,
      start: { x: number; y: number; dx: number; dy: number } | undefined;
    for (const { path } of paths)
      for (let i = 1; i < path.length; i++) {
        const [a, b] = [path[i - 1], path[i]],
          dx = b.x - a.x,
          dy = b.y - a.y,
          along = Math.max(0, Math.min(1, ((view.cx - a.x) * dx + (view.cy - a.y) * dy) / (dx * dx + dy * dy || 1))),
          x = a.x + along * dx,
          y = a.y + along * dy,
          far = Math.hypot(x - view.cx, y - view.cy);
        if (far < best) {
          best = far;
          start = { x, y, dx, dy };
        }
      }
    if (!start) return;
    const facing = Math.sin(view.yaw ?? 0) * start.dx - Math.cos(view.yaw ?? 0) * start.dy < 0 ? -1 : 1;
    viewer.setView({ ...view, cx: start.x, cy: start.y, yaw: Math.atan2(facing * start.dx, -facing * start.dy) });
  }
  let walked = false;
  viewer.onCamera(view => {
    // Back from a walk: over the roofs and the trees, not among them.
    const orbit = viewer.navigation() === 'orbit';
    if (walked && orbit && isTilted(view) && !viewer.flattening()) viewer.setView({ ...viewer.getView(), pitch: Math.min(view.pitch ?? 1, 1.05), scale: Math.min(view.scale, state.canvas.clientHeight / ORBIT_GROUND) });
    walked = !orbit;
    select.value = viewer.navigation();
    if (flight) flight.hidden = viewer.navigation() !== 'fly';
    speedLabel.hidden = viewer.navigation() === 'orbit';
    if (tilted === isTilted(view)) return;
    tilted = !tilted;
    // At the end of the toolbar row, before "Advanced". The row is laid out after this
    // mount (workbenchLayout.ts), so the bar joins it at the first tilt. The PNG button goes at its end while tilted: the
    // layout put it in the Advanced panel's header, which the tilted row hides, and it goes back there in the top view.
    const row = document.querySelector('.toolbar-row');
    if (row && bar.parentElement !== row) row.insertBefore(bar, row.querySelector(':scope > .advanced-open'));
    if (tilted) {
      if (capture.parentElement !== bar) {
        captureHome = capture.parentElement ? { parent: capture.parentElement, next: capture.nextSibling } : undefined;
        bar.append(capture);
      }
    } else if (captureHome && capture.parentElement === bar) captureHome.parent.insertBefore(capture, captureHome.next);
    bar.hidden = !tilted;
  });
  // The speed slider is a power of two of the base speeds, kept across sessions.
  try {
    speed.value = localStorage.getItem(SPEED_KEY) ?? '0';
  } catch {
    /* storage blocked */
  }
  const setSpeed = (): void => {
    const factor = 2 ** Number(speed.value);
    setNavigationSpeed(factor);
    speedLabel.querySelector('output')!.textContent = `×${Number(factor.toPrecision(2))}`;
  };
  setSpeed();
  // + and - change it on the way: the pointer is busy looking around.
  window.addEventListener(
    'keydown',
    event => {
      const step = event.key === '+' || event.key === '=' ? 1 : event.key === '-' ? -1 : 0;
      if (!step || event.ctrlKey || event.metaKey || event.altKey || viewer.navigation() === 'orbit' || (event.target as Element).closest?.('input:not([type="range"]), select, textarea, [contenteditable]')) return;
      event.preventDefault();
      event.stopPropagation();
      if (step > 0) speed.stepUp(2);
      else speed.stepDown(2);
      speed.dispatchEvent(new Event('input'));
    },
    true,
  );
  speed.oninput = () => {
    setSpeed();
    try {
      localStorage.setItem(SPEED_KEY, speed.value);
    } catch {
      /* storage blocked */
    }
  };
  speed.onchange = () => speed.blur();
  select.onchange = () => {
    if (select.value === 'walk') toStreet();
    if (select.value !== 'orbit') actions.toast(`${translate(hint)}${handheldDevice() ? '' : ` + −: ${translate('Speed')}.`}`);
    viewer.setNavigation(select.value as Navigation);
    select.value = viewer.navigation();
    speedLabel.hidden = select.value === 'orbit';
    // The keys go to the map, not to the select.
    select.blur();
  };
  capture.onclick = async () => {
    try {
      actions.download(await captureWorldPng(state), `magna-urbis-${state.settings.options.seed}.view.png`);
    } catch (error) {
      actions.toast(error instanceof Error ? error.message : String(error), true);
    }
  };
}
