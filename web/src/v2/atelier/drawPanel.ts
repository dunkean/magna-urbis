/** Room draws of the open building: the redraw button, the layout seed and the result line. */
import { t } from './catalogue';
import { button, el, field } from './controls';
import { acceptsRoomDraw } from './drawEdits';
import { drawRooms, largestSeed, nextSeed, RejectedDraw } from './roomDraw';
import type { Design } from './types';

interface Options {
  root: HTMLElement;
  drawBar: HTMLElement;
  /** Changes with the document: a draw started on an older one is dropped. */
  revision(): number;
  floor(): number;
  design(): Design;
  open(design: Design): void;
}

const changedFloors = (before: Design, after: Design) =>
  after.levels.flatMap((l, i) => {
    if (!l.layout || l.fixed) return [];
    const old = before.levels[i]?.layout;
    if (JSON.stringify([old?.rooms, old?.doors]) === JSON.stringify([l.layout.rooms, l.layout.doors])) return [];
    const n = i - (after.basements ?? 0);
    return [n === 0 ? t('RDC', 'Ground') : n > 0 ? t('Étage ', 'Floor ') + n : t('Cave ', 'Cellar ') + -n];
  });

export function createDrawPanel({ root, drawBar, revision, floor, design, open }: Options) {
  const seed = el('input');
  Object.assign(seed, { type: 'number', min: 0, max: largestSeed, step: 1, required: true });
  const status = el('div', 'plans-draw-status');
  status.setAttribute('role', 'status');
  status.setAttribute('aria-atomic', 'true');
  let pending: { revision: number } | undefined;
  let rejected: { draw: number; revision: number; only?: number } | undefined;

  const apply = button(t('Appliquer la graine', 'Apply seed'), () => {
    if (!seed.reportValidity()) return;
    details.open = false;
    void generate(seed.valueAsNumber, 0);
  });
  const reroll = button(t('Refaire les pièces', 'Redraw rooms'), () => redraw(), false, t('Redistribuer tous les niveaux libres en conservant les volumes, les toits et les niveaux protégés.', 'Redraw all unlocked floors while keeping volumes, roofs and locked floors.'));
  reroll.className = 'draw-rooms';
  drawBar.append(reroll);
  const details = el('details', 'layout-seed');
  const fields = el('div', 'layout-seed-fields');
  fields.append(field(t('Graine des pièces', 'Room seed'), seed), apply);
  details.append(el('summary', '', t('Graine du plan', 'Layout seed')), fields);
  root.querySelector('.view-tabs')!.before(details);
  document.addEventListener('pointerdown', e => {
    if (!details.contains(e.target as Node)) details.open = false;
  });
  seed.onkeydown = event => {
    if (event.key !== 'Enter') return;
    event.preventDefault();
    if (seed.checkValidity()) apply.focus();
    apply.click();
  };
  const panel = el('div', 'plans-draw');
  panel.setAttribute('role', 'region');
  panel.setAttribute('aria-label', t('Résultat du tirage', 'Draw result'));
  panel.append(status);
  root.querySelector('.tools')!.before(panel);

  function redraw(only?: number) {
    if (pending) return;
    const last = rejected?.revision === revision() && rejected.only === only ? rejected.draw : (only !== undefined && design().levels[only].seed) || design().seed;
    void generate(nextSeed(last), 5, only);
  }
  function sync() {
    const interrupted = pending && pending.revision !== revision();
    if (interrupted) pending = undefined;
    seed.value = String(design().seed);
    const locked = design().levels.filter(l => l.fixed).length;
    if (interrupted) status.textContent = t('Calcul écarté après une modification du plan.', 'Calculation discarded after a change to the plan.');
    else if (locked) status.textContent = t(`Niveaux protégés : ${locked}. Seuls les plans libres seront relancés. Déverrouillage dans Intérieur.`, `Locked floors: ${locked}. Only unlocked layouts will change. Unlock in Interior.`);
    else status.textContent = '';
  }
  async function generate(draw: number, skips: number, only?: number) {
    rejected = undefined;
    const before = design();
    if (!before.levels.some((_, i) => acceptsRoomDraw(before, i, only))) {
      status.textContent = t('Aucun plan libre dans cette portée. Déverrouillez un niveau pour le relancer.', 'There is no unlocked layout in this scope. Unlock a floor to redraw it.');
      return;
    }
    const request = (pending = { revision: revision() });
    const stale = () => pending !== request || request.revision !== revision();
    seed.value = String(draw);
    status.textContent = t('Calcul du tirage…', 'Generating layout…');
    try {
      const result = await drawRooms({ design: before, draw, only, visible: floor(), skips, stale });
      if (!result) return;
      pending = undefined;
      open(result.design);
      const changed = changedFloors(before, result.design);
      const message = changed.length
        ? t(`Graine ${result.draw} · Plans modifiés — ${changed.join(', ')}.`, `Seed ${result.draw} · Changed layouts — ${changed.join(', ')}.`)
        : t(`Graine ${result.draw} · Même disposition. Les niveaux verrouillés sont conservés.`, `Seed ${result.draw} · Same layout. Locked floors are preserved.`);
      status.textContent = [message, status.textContent].filter(Boolean).join(' ');
    } catch (error) {
      if (pending === request) pending = undefined;
      sync();
      if (error instanceof RejectedDraw) {
        rejected = { draw: error.draw, revision: request.revision, only };
        status.textContent = t(`Graine ${error.draw} refusée. ${error.message} Plan conservé. Relancez pour essayer la graine ${nextSeed(error.draw)}.`, `Seed ${error.draw} rejected. ${error.message} Layout unchanged. Reroll to try seed ${nextSeed(error.draw)}.`);
      } else status.textContent = t('Échec du tirage. ', 'Generation failed. ') + (error instanceof Error ? error.message : String(error));
    }
  }

  sync();
  return {
    get loading() {
      return !!pending;
    },
    sync,
    redraw,
  };
}
