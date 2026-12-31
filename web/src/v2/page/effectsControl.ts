import { effectNames, visualEffects, updateEffects, type Effect } from '../../render/visualEffects';
import type { RoofMode } from '../../render/roofMode';
import { getLanguage } from '../i18n';

const labels: Record<Effect, [string, string]> = {
  light: ['Éclairage des matériaux', 'Material lighting'],
  shadows: ['Ombres du soleil', 'Sun shadows'],
  ao: ['Occlusion ambiante', 'Ambient occlusion'],
  bump: ['Relief des textures', 'Bump mapping'],
  patina: ['Patine', 'Weathering'],
  culture: ['Finitions culturelles', 'Cultural finishes'],
  lamps: ['Lanternes et torches', 'Lamps and torches'],
  flowers: ['Jardinières', 'Window boxes'],
  ivy: ['Lierre', 'Ivy'],
  roofTrim: ['Détails des toitures', 'Roof trim'],
  courts: ['Cours pavées', 'Paved courts'],
  sample: ['Suréchantillonnage ×1,5', 'Supersampling ×1.5'],
};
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
  panel.addEventListener('beforetoggle', () => {
    const r = trigger.getBoundingClientRect();
    panel.style.top = Math.min(r.bottom + 6, innerHeight * 0.35) + 'px';
    panel.style.right = Math.max(8, Math.min(innerWidth - 288, innerWidth - r.right)) + 'px';
  });
  return (mode: RoofMode, light: boolean) => {
    const fr = getLanguage() === 'fr',
      full = mode === 'ultra' || mode === 'crafted';
    trigger.textContent = fr ? 'Effets' : 'Effects';
    trigger.disabled = light;
    if (light) panel.hidePopover?.();
    const draw = () => {
      panel.replaceChildren();
      const heading = (s: string) => {
        const h = document.createElement('strong');
        h.textContent = s;
        panel.append(h);
      };
      for (const name of effectNames) {
        if (!full && name !== 'sample') continue;
        if (name === 'light') heading(fr ? 'Lumière et matières' : 'Light and materials');
        if (name === 'lamps') heading(fr ? 'Bâtiments et parcelles' : 'Buildings and plots');
        if (name === 'sample') heading(fr ? 'Toute la carte' : 'Whole map');
        const row = document.createElement('label'),
          box = document.createElement('input');
        box.type = 'checkbox';
        box.dataset.effect = name;
        box.checked = visualEffects(mode)[name];
        box.onchange = () => updateEffects(mode, { [name]: box.checked });
        row.append(box, labels[name][fr ? 0 : 1]);
        panel.append(row);
      }
      const reset = document.createElement('button');
      reset.type = 'button';
      reset.className = 'small quiet';
      reset.textContent = fr ? 'Rétablir les réglages du niveau' : 'Restore level defaults';
      reset.onclick = () => {
        updateEffects(mode);
        draw();
      };
      panel.append(reset);
    };
    draw();
  };
}
