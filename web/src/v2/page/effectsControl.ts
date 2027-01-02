import { effectNames, studioEffects, visualEffects, updateEffects, type Effect, type StudioEffect } from '../../render/visualEffects';
import { studioLevel } from '../../render/studioLight';
import type { RoofMode } from '../../render/roofMode';
import { registerMessages, translate } from '../i18n';
import { handheldDevice } from '../../../../rust/bridge/deviceClass';
import { STUDIO_HEADING, STUDIO_PHONE, studioTexts } from './studioTexts';

const isStudio = (name: Effect): name is StudioEffect => (studioEffects as readonly Effect[]).includes(name);
const messages: Record<string, { en: string; fr: string }> = {};
const copy = (en: string, fr: string): string => {
  messages[en] = { en, fr };
  return en;
};
const labels: Record<Exclude<Effect, StudioEffect>, string> = {
  light: copy('Material lighting', 'Éclairage des matériaux'),
  shadows: copy('Sun shadows', 'Ombres du soleil'),
  ao: copy('Ambient occlusion', 'Occlusion ambiante'),
  bump: copy('Bump mapping', 'Relief des textures'),
  patina: copy('Weathering', 'Patine'),
  culture: copy('Cultural finishes', 'Finitions culturelles'),
  lamps: copy('Lamps and torches', 'Lanternes et torches'),
  flowers: copy('Window boxes', 'Jardinières'),
  ivy: copy('Ivy', 'Lierre'),
  roofTrim: copy('Roof trim', 'Détails des toitures'),
  courts: copy('Paved courts', 'Cours pavées'),
  sample: copy('Supersampling ×1.5', 'Suréchantillonnage ×1,5'),
};
const T = {
  effects: copy('Effects', 'Effets'),
  light: copy('Light and materials', 'Lumière et matières'),
  plots: copy('Buildings and plots', 'Bâtiments et parcelles'),
  map: copy('Whole map', 'Toute la carte'),
  reset: copy('Restore level defaults', 'Rétablir les réglages du niveau'),
};
registerMessages(messages);
export function effectsControl(host: HTMLElement) {
  const trigger = document.createElement('button'),
    panel = document.createElement('div');
  trigger.type = 'button';
  trigger.className = 'small quiet';
  trigger.dataset.visualEffects = '';
  panel.popover = 'auto';
  panel.className = 'mu-effects-panel';
  trigger.popoverTargetElement = panel;
  host.append(trigger, panel);
  let level: RoofMode = 'minimal',
    /** The level and the language the rows were written for: the same rows only take their ticks again, and the keyboard keeps its place. */
    written = '';
  const boxes = new Map<Effect, HTMLInputElement>();
  const tick = (): void => boxes.forEach((box, name) => (box.checked = visualEffects(level)[name]));
  panel.addEventListener('beforetoggle', () => {
    // An option may have switched itself off since (refuseStudio).
    tick();
    const r = trigger.getBoundingClientRect();
    panel.style.top = Math.min(r.bottom + 6, innerHeight * 0.35) + 'px';
    panel.style.right = Math.max(8, Math.min(innerWidth - 288, innerWidth - r.right)) + 'px';
  });
  return (mode: RoofMode, light: boolean) => {
    const full = mode === 'ultra' || mode === 'crafted',
      key = `${mode}|${translate(T.effects)}|${translate(T.reset)}`;
    level = mode;
    trigger.textContent = translate(T.effects);
    trigger.disabled = light;
    if (light) panel.hidePopover?.();
    if (written === key) return tick();
    written = key;
    boxes.clear();
    panel.replaceChildren();
    const say = (tag: 'strong' | 'small', text: string): void => {
      const line = document.createElement(tag);
      line.textContent = translate(text);
      panel.append(line);
    };
    for (const name of effectNames) {
      if (isStudio(name) ? !studioLevel(mode) : !full && name !== 'sample') continue;
      if (name === 'light') say('strong', T.light);
      if (name === 'lamps') say('strong', T.plots);
      if (name === studioEffects[0]) {
        say('strong', STUDIO_HEADING);
        if (handheldDevice()) say('small', STUDIO_PHONE);
      }
      if (name === 'sample') say('strong', T.map);
      const row = document.createElement('label'),
        box = document.createElement('input');
      box.type = 'checkbox';
      box.dataset.effect = name;
      box.onchange = () => updateEffects(mode, { [name]: box.checked });
      boxes.set(name, box);
      row.append(box, translate(isStudio(name) ? studioTexts[name].label : labels[name]));
      panel.append(row);
      if (isStudio(name)) say('small', studioTexts[name].help);
    }
    const reset = document.createElement('button');
    reset.type = 'button';
    reset.className = 'small quiet';
    reset.textContent = translate(T.reset);
    reset.onclick = () => {
      updateEffects(mode);
      tick();
    };
    panel.append(reset);
    tick();
  };
}
