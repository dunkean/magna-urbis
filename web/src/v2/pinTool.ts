/** Numbered map pins and optional messages, projected at their ground positions in both views. */
import type { World } from '../gen/types';
import type { LabelTypography } from '../render/labelStyles';
import type { View } from '../render/view';
import type { ScreenProjection } from '../render/world/camera';
import type { V2Settings } from './contracts';
import { insertHTML, registerMessages, setText, translate } from './i18n';
import { labelField, mountLabelTypography, styleTypographySample } from './labelStyleEditor';
import { inMap, mapBounds } from './mapDimensions';
import './pinTool.css';

registerMessages({
  'Drop pin': { en: 'Drop pin', fr: 'Poser une épingle' },
  Pins: { en: 'Pins', fr: 'Épingles' },
  'Pin text': { en: 'Pin text', fr: 'Texte de l’épingle' },
  'Remove pin': { en: 'Remove pin', fr: 'Supprimer l’épingle' },
  'Show on the map': { en: 'Show on the map', fr: 'Afficher sur la carte' },
  'Show text on the map': { en: 'Show text on the map', fr: 'Afficher le texte sur la carte' },
  'Pin typography': { en: 'Pin typography', fr: 'Typographie de l’épingle' },
  'Click on the map to drop a pin. The map code carries its place and title, never a secret.': {
    en: 'Click on the map to drop a pin. The map code carries its place and title, never a secret.',
    fr: 'Cliquez sur la carte pour poser une épingle. Le code de la carte porte sa place et son titre, jamais un secret.',
  },
});

export interface PinToolApi {
  map: HTMLElement;
  canvas: HTMLCanvasElement;
  slot: HTMLElement;
  getView(): View;
  setView(view: View): void;
  /** Where the ground is on screen, in the top view or tilted. */
  projection(): ScreenProjection;
  groundAt(sx: number, sy: number): { x: number; y: number } | undefined;
  getWorld(): Pick<World, 'mapSize' | 'options'> | undefined;
  getSettings(): V2Settings;
  /** The pins changed (recipe edit). */
  changed(): void;
}
const PIN_ICON = '<svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><path fill="none" stroke="currentColor" stroke-width="1.6" d="M12 21s-6-6.2-6-11a6 6 0 0 1 12 0c0 4.8-6 11-6 11z"/><circle cx="12" cy="10" r="2.2" fill="currentColor"/></svg>';
const CLICK_SLOP_PX = 5;

export function mountPinTool(api: PinToolApi): void {
  const { map, canvas } = api;
  const ns = 'http://www.w3.org/2000/svg';
  const button = document.createElement('button');
  button.type = 'button';
  button.id = 'pin-tool';
  button.className = 'measure-tool-button';
  button.setAttribute('aria-pressed', 'false');
  button.innerHTML = `${PIN_ICON}<span style="position:absolute;width:1px;height:1px;overflow:hidden;clip:rect(0 0 0 0);white-space:nowrap"></span>`;
  setText(button.querySelector('span')!, 'Drop pin');
  button.title = 'Click on the map to drop a pin. The map code carries its place and title, never a secret.';
  button.setAttribute('data-i18n-title', button.title);
  api.slot.append(button);
  insertHTML(button, 'afterend', '<button id="pins-open" type="button" aria-haspopup="dialog" aria-controls="pins-dialog" hidden>Pins</button>');
  insertHTML(
    map,
    'afterend',
    `<dialog id="pins-dialog" aria-labelledby="pins-title">
      <div class="dialog-head"><h2 id="pins-title">Pins</h2><button type="button" aria-label="Close">×</button></div>
      <ol></ol>
    </dialog>`,
  );
  const openPins = document.querySelector<HTMLButtonElement>('#pins-open')!;
  const pinDialog = document.querySelector<HTMLDialogElement>('#pins-dialog')!;
  const pinList = pinDialog.querySelector('ol')!;
  pinDialog.querySelector('button')!.onclick = () => pinDialog.close();
  const svg = document.createElementNS(ns, 'svg');
  svg.classList.add('pin-overlay');
  svg.setAttribute('aria-hidden', 'true');
  map.append(svg);

  let active = false,
    frame = 0,
    press: { id: number; x: number; y: number } | undefined;
  const pins = () => api.getSettings().pins ?? [];
  const at: [number, number] = [0, 0];
  const editors: ReturnType<typeof mountLabelTypography>[] = [];
  let editedList: V2Settings['pins'];
  function clearEditors(): void {
    for (const editor of editors) editor.dispose();
    editors.length = 0;
    editedList = undefined;
    pinList.replaceChildren();
  }
  pinDialog.addEventListener('close', clearEditors);
  function renderPins(): void {
    clearEditors();
    editedList = api.getSettings().pins;
    editedList?.forEach((pin, index) => {
      const item = document.createElement('li');
      const row = document.createElement('div'),
        locate = document.createElement('button'),
        label = document.createElement('input'),
        remove = document.createElement('button');
      row.className = 'pin-form-row';
      locate.type = remove.type = 'button';
      locate.className = 'quiet';
      locate.textContent = `#${index + 1} x=${Math.round(pin.x)} y=${Math.round(pin.y)}`;
      locate.setAttribute('aria-label', translate('Show on the map'));
      locate.onclick = () => {
        pinDialog.close();
        api.setView({ ...api.getView(), cx: pin.x, cy: pin.y });
        schedule();
      };
      label.value = pin.text ?? '';
      label.maxLength = 80;
      label.setAttribute('aria-label', translate('Pin text'));
      label.placeholder = translate('Pin text');
      label.onchange = () => {
        if (label.value.trim()) pin.text = label.value.trim();
        else delete pin.text;
        api.changed();
        schedule();
      };
      const shown = document.createElement('input');
      shown.type = 'checkbox';
      shown.checked = pin.showText === true;
      shown.onchange = () => {
        if (shown.checked) pin.showText = true;
        else delete pin.showText;
        api.changed();
        schedule();
      };
      const details = document.createElement('details'),
        summary = document.createElement('summary');
      setText(summary, 'Pin typography');
      details.append(summary);
      const typography = mountLabelTypography(details, updated => {
        if (updated) pin.typography = updated;
        else delete pin.typography;
        api.changed();
        schedule();
      });
      editors.push(typography);
      typography.sync(pin.typography, label.value);
      label.oninput = () => typography.sync(pin.typography, label.value);
      remove.textContent = '×';
      remove.setAttribute('aria-label', translate('Remove pin'));
      remove.onclick = () => {
        pins().splice(index, 1);
        if (!pins().length) {
          delete api.getSettings().pins;
          pinDialog.close();
        }
        api.changed();
        if (pinDialog.open) renderPins();
        schedule();
      };
      row.append(locate, label, remove);
      item.append(row, labelField('Show text on the map', shown), details);
      pinList.append(item);
    });
  }
  openPins.onclick = () => {
    renderPins();
    pinDialog.showModal();
  };
  const previousTypography = new WeakMap<HTMLDivElement, LabelTypography | undefined>();
  function styleMessage(message: HTMLDivElement, style?: LabelTypography): void {
    if (previousTypography.has(message) && previousTypography.get(message) === style) return;
    previousTypography.set(message, style);
    styleTypographySample(message, style);
  }
  function draw(): void {
    frame = 0;
    const projection = api.projection(),
      list = pins(),
      width = map.clientWidth,
      height = map.clientHeight;
    while (svg.childElementCount > list.length) svg.lastElementChild!.remove();
    while (svg.childElementCount < list.length) {
      const group = document.createElementNS(ns, 'g'),
        marker = document.createElementNS(ns, 'path'),
        label = document.createElementNS(ns, 'text'),
        box = document.createElementNS(ns, 'foreignObject'),
        layout = document.createElement('div'),
        message = document.createElement('div');
      group.classList.add('pin-marker');
      marker.setAttribute('d', 'M0 0c-5-7-9-11-9-16a9 9 0 0 1 18 0c0 5-4 9-9 16z');
      label.setAttribute('y', '-13');
      label.setAttribute('text-anchor', 'middle');
      box.classList.add('pin-message-box');
      layout.className = 'pin-message-layout';
      message.className = 'pin-message';
      layout.append(message);
      box.append(layout);
      group.append(marker, label, box, document.createElementNS(ns, 'title'));
      svg.append(group);
    }
    list.forEach((pin, i) => {
      const group = svg.children[i] as SVGGElement;
      const visible = projection.project(pin.x, pin.y, at) && at[0] >= 0 && at[0] <= width && at[1] >= 0 && at[1] <= height;
      group.style.display = visible ? '' : 'none';
      if (!visible) return;
      group.setAttribute('transform', `translate(${at[0].toFixed(1)} ${at[1].toFixed(1)})`);
      const number = group.children[1],
        box = group.children[2] as SVGForeignObjectElement,
        tip = group.children[3];
      if (number.textContent !== String(i + 1)) number.textContent = String(i + 1);
      const title = pin.text ? `#${i + 1} ${pin.text}` : `#${i + 1}`;
      if (tip.textContent !== title) tip.textContent = title;
      const text = pin.showText ? pin.text?.trim() : undefined;
      box.style.display = text ? '' : 'none';
      if (!text) return;
      const layout = box.firstElementChild as HTMLDivElement,
        message = layout.firstElementChild as HTMLDivElement,
        left = at[0] > width / 2,
        above = at[1] > height / 2,
        boxWidth = Math.max(0, Math.min(350, (left ? at[0] : width - at[0]) - 20));
      // Flex anchors the message at the near end of the available space without measuring the text.
      const boxTop = above ? 4 : Math.max(at[1] - 25, 4),
        boxBottom = above ? at[1] - 8 : height - 4;
      box.setAttribute('x', String(left ? -boxWidth - 14 : 14));
      box.setAttribute('y', String(boxTop - at[1]));
      box.setAttribute('width', String(boxWidth));
      box.setAttribute('height', String(Math.max(0, boxBottom - boxTop)));
      layout.style.alignItems = left ? 'flex-end' : 'flex-start';
      layout.style.justifyContent = above ? 'flex-end' : 'flex-start';
      if (message.textContent !== text) message.textContent = text;
      styleMessage(message, pin.typography);
    });
  }
  const schedule = () => {
    if (!frame) frame = requestAnimationFrame(draw);
  };
  map.addEventListener('v2-map-view', () => {
    if (api.getSettings().pins?.length) schedule();
  });
  const setActive = (on: boolean) => {
    active = on;
    button.setAttribute('aria-pressed', String(on));
    map.querySelector('.canvas-wrap')?.classList.toggle('pinning', on);
  };
  button.onclick = () => {
    // One map tool at a time.
    if (!active) window.dispatchEvent(new CustomEvent('v2-edit-mode', { detail: 'navigate' }));
    setActive(!active);
  };
  // Another editing tool puts the pin tool away; tilting the map keeps it (pins drop in both views).
  window.addEventListener('v2-edit-mode', event => {
    const mode = (event as CustomEvent<string>).detail;
    if (mode !== 'navigate' && mode !== '3d') setActive(false);
  });
  window.addEventListener('keydown', event => {
    if (active && event.key === 'Escape') setActive(false);
  });
  canvas.addEventListener('pointerdown', e => {
    if (active && e.button === 0) press = { id: e.pointerId, x: e.clientX, y: e.clientY };
  });
  canvas.addEventListener('pointerup', e => {
    if (!active || !press || press.id !== e.pointerId) return;
    const moved = Math.hypot(e.clientX - press.x, e.clientY - press.y) > CLICK_SLOP_PX;
    press = undefined;
    if (moved) return; // A drag pans the map.
    const r = map.getBoundingClientRect(),
      point = api.groundAt(e.clientX - r.left, e.clientY - r.top),
      world = api.getWorld();
    if (!point || !world || !inMap(world, point)) return;
    const { minX, minY, maxX, maxY } = mapBounds(world),
      x = Math.max(Math.ceil(minX), Math.min(Math.floor(maxX), Math.round(point.x))),
      y = Math.max(Math.ceil(minY), Math.min(Math.floor(maxY), Math.round(point.y)));
    const settings = api.getSettings();
    (settings.pins ??= []).push({ x, y });
    api.changed();
    schedule();
  });
  canvas.addEventListener('pointercancel', () => (press = undefined));
  const syncPins = () => {
    openPins.hidden = pins().length === 0;
    if (pinDialog.open && editedList !== api.getSettings().pins) renderPins();
    schedule();
  };
  window.addEventListener('v2-recipe-change', syncPins);
  syncPins();
}
