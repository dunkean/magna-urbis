/** Draws of a new building and of its rooms. */
import { t } from '../catalogue';
import { createGenerator } from '../generator';
import { validateDesign } from '../geometry';
import { createDrawPanel } from '../drawPanel';
import { libraryList } from './library';
import { deck, panel, root, tell } from './page';
import { changed, suggest, update } from './planning';
import { boundary, current, doc, journal, plotOf, requireFit } from './session';
import { state } from './state';

export const generator = createGenerator(
  doc,
  {
    load: build => suggest(build),
    copies: () => libraryList(),
    apply(role, culture, wealth) {
      if (role !== doc().role && doc().levels.some(l => l.fixed)) {
        tell(t('Le changement de fonction exige de déverrouiller les plans ou de générer un nouveau bâtiment.', 'Unlock all layouts or generate a new building to change its use.'));
        return;
      }
      state.selectedRoom = undefined;
      if (
        update(d => {
          if (d.lot) d.lot.wealth = wealth;
          else {
            const points = d.levels.flatMap(l => l.parts.flatMap(p => p.outer));
            const span = (v: number[]) => Math.max(4, Math.min(200, Math.ceil(Math.max(...v) - Math.min(...v))));
            d.lot = { width: span(points.map(p => p.x)), depth: span(points.map(p => p.y)), wealth };
          }
          for (const l of d.levels) if (!l.fixed) l.seed = (l.seed + 1) >>> 0;
          if (d.role !== role) {
            delete d.variant;
            for (const l of d.levels) for (const p of l.parts) delete p.program;
          }
          d.role = role;
          d.culture = culture;
          delete d.generationNote;
        })
      )
        generator.sync();
    },
  },
  boundary,
);
root.insertBefore(generator.bar, deck);
root.append(generator.models, generator.picker);
export const drawPanel = createDrawPanel({
  root,
  drawBar: generator.bar,
  revision: () => state.revision,
  floor: () => current().level,
  design: doc,
  open(design) {
    const next = { ...current(), design: validateDesign(design) };
    requireFit(next.design, plotOf(next));
    journal.commit(next);
    state.layout = state.cut = true;
    state.roofMode = false;
    state.roofSelection = [];
    state.selectedRoom = state.selectedItem = undefined;
    state.tool = 'pickRoom';
    state.annexTool = false;
    state.operation = 'add';
    generator.sync();
    panel.scrollTop = 0;
    changed();
  },
});
