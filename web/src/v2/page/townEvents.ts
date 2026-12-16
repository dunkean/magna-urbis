import type { TownEvent, TownGrowth } from '../contracts';
import type { RustTownSnapshot } from '../rustUrban';
import { numberLocale, registerMessages, translate } from '../i18n';
import { appendLeg, endpoints, historyAt, removeTownEvent, withEvent } from '../townTimeline';
import { TOWN_POPULATION_LIMIT, validTownGrowth } from '../townGrowth';
import { urbanCultureChoices } from '../urbanControlSchema';
import type { PageState } from './contract';
import { drawHistoricalWall } from './townWallSketch';

registerMessages(
  Object.fromEntries(
    Object.entries({
      'History and events': 'Chronologie et événements',
      'Next population': 'Population suivante',
      'Append stage': 'Ajouter une étape',
      'Add after': 'Ajouter après',
      'At current stage': 'À l’étape actuelle',
      'Change culture': 'Changer de culture',
      'Build a wall': 'Construire une enceinte',
      'Draw a wall': 'Tracer une enceinte',
      'Edit outline': 'Modifier le tracé',
      'Suggest outline': 'Proposer un tracé',
      'Use this outline': 'Utiliser ce tracé',
      'Click to add corners. Drag a corner to move it. Enclose all blocks and leave space for gates.': 'Cliquez pour ajouter des sommets. Faites-les glisser pour les déplacer. Entourez tous les îlots et laissez de la place aux portes.',
      'Keep the outline outside all blocks and walls.': 'Gardez le tracé à l’extérieur des îlots et des enceintes.',
      'Separate the corners and avoid crossing the wall.': 'Espacez les sommets et évitez les croisements.',
      'No safe wall circuit around the retained blocks and their access roads.': 'Aucune enceinte ne peut entourer les îlots conservés et leurs accès avec ce tracé.',
      'Draw the wall closer to the town so a street can reach a gate.': 'Rapprochez le tracé de la ville pour qu’une rue puisse rejoindre une porte.',
      'Leave more space between the drawn wall and existing blocks or walls.': 'Laissez plus de place entre le tracé et les îlots ou enceintes existants.',
      'Enclose the town centre, all existing blocks and earlier walls.': 'Entourez le centre, tous les îlots et les enceintes existantes.',
      'Draw a simple closed wall inside the map, with at least one metre between corners.': 'Tracez une enceinte fermée sur la carte, sans croisement et avec au moins un mètre entre les sommets.',
      'Convert to boulevard': 'Transformer en boulevard',
      Wall: 'Enceinte',
      Weathering: 'Dégradation',
      'Age vacant buildings': 'Vieillir les bâtiments vides',
      'Remove event': 'Retirer cet événement',
      'From this stage onward': 'À partir de cette étape',
      'Apply the selected stage before adding an event.': 'Appliquez l’étape choisie avant d’ajouter un événement.',
      'Choose a different population.': 'Choisissez une population différente.',
      vacant: 'vides',
      ruined: 'en ruine',
      cleared: 'disparus',
    }).map(([en, fr]) => [en, { en, fr }]),
  ),
);

export function historyEditor(commit: (growth: TownGrowth) => void, state: PageState) {
  const panel = document.createElement('details');
  panel.className = 'history-editor';
  const title = document.createElement('summary');
  title.textContent = translate('History and events');
  const body = document.createElement('fieldset');
  panel.append(title, body);
  const number = new Intl.NumberFormat(numberLocale());
  function row(...children: (string | HTMLElement)[]) {
    const line = document.createElement('div');
    line.append(...children);
    body.append(line);
  }
  function button(label: string, run: () => void) {
    const b = document.createElement('button');
    b.type = 'button';
    b.textContent = translate(label);
    b.onclick = run;
    return b;
  }
  function load(g: TownGrowth, snapshot: RustTownSnapshot) {
    body.replaceChildren();
    const points = endpoints(g);
    const { leg, population, peak, culture } = historyAt(g);
    const next = document.createElement('input');
    next.type = 'number';
    next.id = 'town-history-next';
    next.ariaLabel = translate('Next population');
    next.min = '1';
    next.max = String(TOWN_POPULATION_LIMIT);
    next.required = true;
    next.oninput = () => next.setCustomValidity('');
    const append = button('Append stage', () => {
      const recipe = appendLeg(g, next.valueAsNumber);
      if (!validTownGrowth(recipe)) next.setCustomValidity(translate('Choose a different population.'));
      if (next.reportValidity()) commit(recipe);
    });
    append.id = 'town-history-append';
    row(translate('Add after') + ' ' + number.format(points[points.length - 1]), next, append);
    const counts = snapshot.declineCounts;
    if (counts) row([counts.vacant + ' ' + translate('vacant'), counts.ruined + counts['partial-ruin'] + ' ' + translate('ruined'), counts.open + ' ' + translate('cleared')].join(' · '));
    if (leg || population >= Math.min(g.from, g.target)) {
      row(translate('At current stage') + ' · ' + (leg + 1) + ' · ' + number.format(population));
      const date = { leg, population };
      const add = (event: TownEvent) => commit(withEvent(g, event));
      const cultures = document.createElement('select');
      cultures.id = 'town-history-culture';
      cultures.ariaLabel = translate('Change culture');
      const layout = snapshot.layouts[0];
      for (const { label, value } of urbanCultureChoices()) cultures.add(new Option(translate(label), value));
      cultures.value = culture ?? layout.culture;
      row(
        cultures,
        button('Change culture', () => {
          if (cultures.value && cultures.value !== (culture ?? layout.culture)) add({ ...date, kind: 'culture', culture: cultures.value });
        }),
      );
      const walls = layout.enclosures?.filter(w => !w.purpose && w.edit_key) ?? [];
      const currentTrace = g.events?.find(e => e.kind === 'wall' && e.path && e.leg === leg && e.population === population);
      const outline = currentTrace?.kind === 'wall' ? currentTrace.path : undefined;
      const sketch = button(outline ? 'Edit outline' : 'Draw a wall', () => {
        if (!state.world || body.querySelector('.wall-sketch')) return;
        const draft = drawHistoricalWall(state.world, layout, population, outline, path => add({ ...date, kind: 'wall', path }));
        body.append(draft);
        draft.scrollIntoView({ block: 'nearest' });
      });
      sketch.id = 'town-history-draw-wall';
      if (!walls.length)
        row(
          button('Build a wall', () => add({ ...date, kind: 'wall' })),
          sketch,
        );
      else row(sketch);
      walls.forEach((w, i) =>
        row(
          translate('Wall') + ' ' + (i + 1),
          button('Convert to boulevard', () => add({ ...date, kind: 'wall', remove: w.edit_key })),
        ),
      );
      if (population < peak) {
        const age = document.createElement('input');
        age.type = 'range';
        age.ariaLabel = translate('Weathering');
        age.id = 'town-history-weather';
        const weather = g.events?.find(e => e.kind === 'weather' && e.leg === leg && e.population === population);
        age.value = String(weather?.kind === 'weather' ? Math.round(weather.exposure * 100) : 75);
        const value = document.createElement('output');
        value.htmlFor.add(age.id);
        age.oninput = () => {
          value.textContent = age.value + '%';
        };
        value.textContent = age.value + '%';
        row(
          age,
          value,
          button('Age vacant buildings', () => add({ ...date, kind: 'weather', exposure: age.valueAsNumber / 100 })),
        );
      }
    }
    const events = [...(g.events ?? [])].sort((a, b) => a.leg - b.leg || Math.sign(points[a.leg + 1] - points[a.leg]) * (a.population - b.population));
    for (const e of events) {
      const label = e.kind === 'culture' ? e.culture : e.kind === 'use' ? e.role : e.kind === 'wall' ? translate(e.remove ? 'Convert to boulevard' : e.path ? 'Draw a wall' : 'Build a wall') : translate('Weathering') + ' ' + Math.round(e.exposure * 100) + '%';
      const remove = button('×', () => commit(removeTownEvent(g, e)));
      remove.ariaLabel = translate('Remove event');
      row(e.leg + 1 + ' · ' + number.format(e.population) + ' · ' + label, remove);
    }
  }
  function disable(busy: boolean, changed: boolean) {
    body.disabled = busy || changed;
    title.title = changed ? translate('Apply the selected stage before adding an event.') : '';
  }
  return { panel, load, disable };
}
