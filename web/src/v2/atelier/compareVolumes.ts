import type { Design } from './types';
import { button, el, row } from './controls';
import { t } from './catalogue';
import { painter } from './sheetPreview';
import { sheetSeeds } from './sheetReview';
import { prepareCatalogue, inspectEnvelope } from './catalogueDraw';

type Selection = { title: string; build: (seed: number) => Promise<Design>; choose: (design: Design) => Promise<boolean> };

// Leave the journal untouched until a fully checked design is chosen.
// A single retained renderer paints every candidate, including site works.
export function volumePicker() {
  const dialog = el('dialog', 'models volume-picker');
  const title = el('h2'),
    list = el('div', 'candidates'),
    message = el('div', 'warning');
  const scratch = el('canvas', 'volume-scratch'),
    paint = painter(scratch);
  const retry = button(t('5 autres', '5 more'), () => void show(batch + 1));
  const first = button(t('Graines des planches', 'Sheet seeds'), () => void show(0));
  const close = button(t('Fermer', 'Close'), () => dialog.close());
  dialog.append(row(title, first, retry, close), list, message, scratch);
  let current: Selection,
    revision = 0,
    batch = 0,
    choosing = false;
  dialog.onclose = () => {
    revision++;
  };
  dialog.oncancel = e => {
    if (choosing) e.preventDefault();
  };
  async function show(index: number) {
    const ticket = ++revision;
    batch = index;
    first.disabled = !index;
    title.textContent = current.title;
    list.replaceChildren();
    message.textContent = '';
    for (const original of sheetSeeds) {
      if (ticket !== revision || !dialog.open) return;
      const seed = ((original - 1 + index * 7919) % 0xffffffff) + 1;
      const card = button('', () => {});
      card.disabled = true;
      const canvas = el('canvas'),
        info = el('small', '', t('Calcul du plan…', 'Planning…'));
      card.append(canvas, el('strong', '', t('Graine ', 'Seed ') + seed), info);
      card.dataset.seed = String(seed);
      list.append(card);
      try {
        const design = await current.build(seed);
        if (ticket !== revision || !dialog.open) return;
        // Keep the envelope visible when the exact interior seed fails.
        // Only the explicit draft button can open an unvalidated layout.
        if (design.levels.some(l => l.parts.some(p => p.roof !== 'none'))) paint(design, canvas);
        let draft = false;
        const planned = await prepareCatalogue(design).catch(error => {
          draft = true;
          return inspectEnvelope(design, error);
        });
        if (ticket !== revision || !dialog.open) return;
        paint(planned, canvas);
        const rooms = planned.levels.reduce((n, l) => n + ((l.fixed ?? l.layout)?.rooms.length ?? 0), 0);
        info.textContent = planned.levels.length + t(' niv. · ', ' fl. · ') + rooms + t(' pièces', ' rooms');
        card.title = planned.generationNote || t('Charger cette proposition', 'Load this design');
        if (draft) {
          info.textContent = t('Ouvrir en brouillon · accès à corriger', 'Open draft · fix access');
          card.classList.add('draft-choice');
        }
        card.disabled = false;
        card.onclick = async () => {
          if (choosing) return;
          choosing = true;
          first.disabled = retry.disabled = close.disabled = true;
          list.inert = true;
          try {
            if (await current.choose(planned)) dialog.close();
          } finally {
            choosing = retry.disabled = close.disabled = list.inert = false;
            first.disabled = !batch;
          }
        };
      } catch (error) {
        if (ticket !== revision) return;
        card.title = String(error);
        info.textContent = t('Plan indisponible', 'Plan unavailable');
      }
      await new Promise(requestAnimationFrame);
    }
    if (ticket === revision && !list.querySelector('button:enabled')) message.textContent = t('Aucun plan accessible. Essayez cinq autres graines ou agrandissez la parcelle.', 'No accessible plan. Try five more seeds or a larger lot.');
  }
  return {
    dialog,
    message,
    open(selection: Selection) {
      current = selection;
      dialog.showModal();
      void show(0);
    },
  };
}
