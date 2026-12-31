import './pilotPanel.css';
import { t } from './catalogue';
import { button, el, field } from './controls';
import { acceptsRoomDraw, checkPreservedRoutes, DrawConflict, keepBuildingEdits, keepRoomDraw, roomDrawInput } from './drawEdits';
import { pilotCases, pilotBuilding, pilotDesign, UnsuitableDraw } from './pilot';
import type { Design } from './types';

export interface PilotSelection {
  id: string;
  draw: number;
  engine: 'mu' | 'pilot';
  core?: number;
}
export interface PilotPanel {
  readonly loading: boolean;
  start(): void;
  sync(): void;
  redrawFloor(index: number): void;
}
interface Options {
  root: HTMLElement;
  drawBar?: HTMLElement;
  revision(): number;
  floor?(): number;
  active(): { selection?: PilotSelection; edited?: boolean; design: Design };
  open(design: Design, selection: PilotSelection, initial: boolean): void;
  build(draw: number): Promise<Design>;
  leave(): void;
}

const reference: PilotSelection = { id: 'khan', draw: 2, engine: 'pilot' };
const largestSeed = 0xffffffff;
const nextSeed = (draw: number) => (draw === largestSeed ? 0 : draw + 1);

export function createPilotPanel(options: Options): PilotPanel {
  const panel = el('div', 'plans-pilot');
  const label = t('Comparaison des plans', 'Plan comparison');
  panel.setAttribute('role', 'region');
  panel.setAttribute('aria-label', label);
  const title = el('strong', 'plans-pilot-title', label);
  const controls = el('div', 'plans-pilot-controls');
  const comparison = el('div', 'plans-pilot-engines');
  comparison.setAttribute('role', 'group');
  comparison.setAttribute('aria-label', t('Plan affiché', 'Displayed plan'));
  const cases = el('select');
  for (const [id, name] of Object.entries(pilotCases)) cases.add(new Option(name, id));
  const custom = new Option(t('Mon bâtiment', 'My building'), 'catalogue');
  custom.disabled = true;
  cases.add(custom);
  const seed = el('input');
  Object.assign(seed, { type: 'number', min: 0, max: largestSeed, step: 1, required: true });
  const status = el('div', 'plans-pilot-status');
  status.setAttribute('role', 'status');
  status.setAttribute('aria-atomic', 'true');
  let pending: { selection: PilotSelection; revision: number } | undefined;
  let lastRequest = 0;
  let rejected: { draw: number; revision: number; only?: number } | undefined;

  const desired = () => pending?.selection ?? options.active().selection ?? reference;
  const witness = button(t('Témoin MU nu', 'Bare MU baseline'), () => void generate({ ...desired(), engine: 'mu' }));
  const candidate = button(t('Nouveau plan nu', 'New bare plan'), () => void generate({ ...desired(), engine: 'pilot' }));
  const apply = button(t('Appliquer la graine', 'Apply seed'), () => {
    if (seed.reportValidity()) void generate({ ...desired(), draw: seed.valueAsNumber });
  });
  const redraw = (only?: number) => {
    if (pending) return;
    const current = desired();
    const floor = only === undefined ? undefined : options.active().design.levels[only];
    const last = rejected?.revision === options.revision() && rejected.only === only ? rejected.draw : floor?.seed || current.draw;
    void generate({ ...current, ...(options.drawBar && { engine: 'pilot' as const }), draw: nextSeed(last) }, false, false, 5, false, only);
  };
  const reroll = button(t('Relancer le tirage', 'Reroll'), () => redraw());
  const building = button(
    t('Autre bâtiment', 'New building'),
    () => {
      const current = desired();
      void generate({ ...current, engine: 'pilot', draw: nextSeed(current.draw) }, false, false, 7, true);
    },
    false,
    t('Remplace les volumes et les plans. Ctrl+Z pour revenir au bâtiment précédent.', 'Replace volumes and plans. Undo to return to the previous building.'),
  );
  const reset = button(t('Rétablir la graine', 'Reset seed'), () => void generate({ ...desired(), draw: reference.draw }));
  const back = button(t('Retour à l’atelier', 'Return to workshop'), options.leave);
  back.className = 'plans-pilot-return';
  comparison.append(witness, candidate);
  controls.append(title, field(t('Cas', 'Case'), cases), comparison, field(t('Graine', 'Seed'), seed), apply, reroll, building, reset, back);
  if (options.drawBar) {
    options.root.classList.add('unified-draw');
    reroll.className = 'draw-rooms';
    reroll.textContent = t('Refaire les pièces', 'Redraw rooms');
    reroll.title = t('Redistribuer tous les niveaux libres en conservant les volumes, les toits et les niveaux protégés.', 'Redraw all unlocked floors while keeping volumes, roofs and locked floors.');
    options.drawBar.append(reroll);
    const details = el('details', 'layout-seed');
    const summary = el('summary', '', t('Graine du plan', 'Layout seed'));
    const pop = el('div', 'layout-seed-fields');
    pop.append(field(t('Graine des pièces', 'Room seed'), seed), apply);
    details.append(summary, pop);
    options.root.querySelector('.view-tabs')!.before(details);
    apply.addEventListener('click', () => {
      if (seed.checkValidity()) details.open = false;
    });
    document.addEventListener('pointerdown', e => {
      if (!details.contains(e.target as Node)) details.open = false;
    });
    panel.setAttribute('aria-label', t('Résultat du tirage', 'Draw result'));
    panel.append(status);
  } else panel.append(controls, status);
  options.root.classList.add('with-plans-pilot');
  options.root.querySelector('.tools')!.before(panel);
  cases.onchange = () => void generate({ ...desired(), id: cases.value }, false, true);
  seed.onkeydown = event => {
    if (event.key !== 'Enter') return;
    event.preventDefault();
    if (seed.checkValidity()) apply.focus();
    apply.click();
  };

  function show(selection = desired()) {
    const active = options.active().selection;
    custom.hidden = selection.id !== 'catalogue';
    cases.value = selection.id;
    seed.value = String(selection.draw);
    witness.setAttribute('aria-pressed', String(active?.engine === 'mu'));
    candidate.setAttribute('aria-pressed', String(active?.engine === 'pilot'));
  }
  function sync() {
    const interrupted = pending && pending.revision !== options.revision();
    if (interrupted) pending = undefined;
    show();
    if (interrupted) {
      status.textContent = t('Calcul écarté après une modification du plan.', 'Calculation discarded after a change to the plan.');
    } else {
      const { selection, edited, design } = options.active();
      const locked = design.levels.filter(l => l.fixed).length;
      if (locked) status.textContent = t(`Niveaux protégés : ${locked}. Seuls les plans libres seront relancés. Déverrouillage dans Intérieur.`, `Locked floors: ${locked}. Only unlocked layouts will change. Unlock in Interior.`);
      else if (options.drawBar) status.textContent = '';
      else if (edited) status.textContent = t('Les volumes et leurs réglages seront conservés.', 'Building volumes and settings will be kept.');
      else status.textContent = selection ? '' : t('Choisissez un moteur pour générer un plan.', 'Choose an engine to generate a plan.');
    }
  }
  async function generate(selection: PilotSelection, initial = false, changeCase = false, retries = 0, replaceBuilding = false, only?: number): Promise<void> {
    rejected = undefined;
    const { selection: active, edited, design } = options.active();
    const reuse = !replaceBuilding && !initial && (active ? active.id === selection.id : !changeCase);
    if (reuse && !design.levels.some((_, i) => acceptsRoomDraw(design, i, only))) {
      status.textContent = t('Aucun plan libre dans cette portée. Déverrouillez un niveau pour le relancer.', 'There is no unlocked layout in this scope. Unlock a floor to redraw it.');
      return;
    }
    const core = reuse && (only !== undefined || design.levels.some(l => l.fixed)) ? (active?.core ?? active?.draw ?? design.seed) : selection.draw;
    selection = { ...selection, core };
    if (only === undefined && !replaceBuilding && !pending && !edited && active?.id === selection.id && active.draw === selection.draw && active.engine === selection.engine) {
      show(selection);
      return;
    }
    const requestId = ++lastRequest;
    const request = { selection, revision: options.revision() };
    pending = request;
    show(selection);
    status.textContent = t('Calcul du tirage…', 'Generating layout…');
    let drawn: Design | undefined;
    try {
      drawn = replaceBuilding ? (selection.id === 'catalogue' ? await options.build(selection.draw) : await pilotBuilding(selection.id, selection.draw)) : await pilotDesign(selection.id, selection.draw, selection.engine, reuse ? roomDrawInput(design, only) : undefined, core);
      if (pending !== request || request.revision !== options.revision()) return;
      const result = reuse ? keepRoomDraw(design, drawn, only) : initial ? drawn : keepBuildingEdits(design, drawn);
      if (!reuse && !initial) checkPreservedRoutes(design, result);
      // Prefer a change on the floor the user is looking at. The seed
      // field is exact and never uses this bounded search.
      if (reuse && retries > 0 && options.drawBar && selection.engine === 'pilot') {
        const index = only ?? options.floor?.() ?? design.basements ?? 0;
        const old = design.levels[index];
        const fresh = result.levels[index];
        if (old?.layout && !old.fixed && fresh?.layout && JSON.stringify([old.layout.rooms, old.layout.doors]) === JSON.stringify([fresh.layout.rooms, fresh.layout.doors])) {
          pending = undefined;
          return generate({ ...selection, draw: nextSeed(selection.draw) }, false, false, retries - 1, false, only);
        }
      }
      pending = undefined;
      options.open(result, only === undefined ? selection : (active ?? { ...selection, draw: design.seed }), initial);
      if (replaceBuilding) status.textContent = t(`Nouveaux volumes et plans · Graine ${selection.draw}. Ctrl+Z pour revenir au bâtiment précédent.`, `New volumes and plans · Seed ${selection.draw}. Undo to restore the previous building.`);
      else if (reuse && active?.draw !== selection.draw && selection.engine === 'pilot') {
        const changed = result.levels.flatMap((l, i) => {
          if (!l.layout || l.fixed) return [];
          const old = design.levels[i]?.layout;
          if (JSON.stringify([old?.rooms, old?.doors]) === JSON.stringify([l.layout.rooms, l.layout.doors])) return [];
          const n = i - (result.basements ?? 0);
          return [n === 0 ? t('RDC', 'Ground') : n > 0 ? t('Étage ', 'Floor ') + n : t('Cave ', 'Cellar ') + -n];
        });
        const message = changed.length
          ? t(`Graine ${selection.draw} · Plans modifiés — ${changed.join(', ')}.`, `Seed ${selection.draw} · Changed layouts — ${changed.join(', ')}.`)
          : t(`Graine ${selection.draw} · Même disposition. Les niveaux verrouillés sont conservés.`, `Seed ${selection.draw} · Same layout. Locked floors are preserved.`);
        status.textContent = message + (result.levels.some(l => l.fixed) ? ' ' + status.textContent : '');
      }
    } catch (error) {
      if (requestId !== lastRequest || request.revision !== options.revision()) return;
      pending = undefined;
      show();
      if (!reuse && error instanceof DrawConflict && drawn) {
        const candidate = drawn;
        const abandon = button(t('Remplacer par ce candidat', 'Replace with this candidate'), () => {
          if (requestId !== lastRequest || request.revision !== options.revision()) return;
          options.open(candidate, selection, initial);
        });
        status.replaceChildren(el('span', '', error.message), abandon);
        return;
      }
      if (replaceBuilding) {
        if (retries > 0) return generate({ ...selection, draw: nextSeed(selection.draw) }, false, false, retries - 1, true);
        status.textContent = t('Aucune implantation praticable. Bâtiment conservé.', 'No accessible arrangement. Building unchanged.') + ' ' + String(error);
        return;
      }
      if (reuse && (error instanceof UnsuitableDraw || error instanceof DrawConflict)) {
        const draw = selection.draw;
        // Only the reroll button may advance over incompatible seeds.
        // An explicitly requested seed is always exact.
        if (retries > 0) return generate({ ...selection, draw: nextSeed(draw) }, false, false, retries - 1, false, only);
        rejected = { draw, revision: request.revision, only };
        status.textContent = t(`Graine ${draw} refusée. ${error.message} Plan conservé. Relancez pour essayer la graine ${nextSeed(draw)}.`, `Seed ${draw} rejected. ${error.message} Layout unchanged. Reroll to try seed ${nextSeed(draw)}.`);
        return;
      }
      status.textContent = t('Échec du tirage. ', 'Generation failed. ') + (error instanceof Error ? error.message : String(error));
    }
  }

  sync();
  return {
    get loading() {
      return !!pending;
    },
    start: () => void generate(reference, true),
    sync,
    redrawFloor: redraw,
  };
}
