/** Hook of the browser checks (`?test=1`). */
import { accessGraph, accessIssues } from '../accessGraph';
import { validateDesign } from '../geometry';
import { propose } from '../propose';
import { generator, drawPanel } from './drawBar';
import { warning } from './page';
import { current, doc } from './session';
import { state } from './state';

if (new URLSearchParams(location.search).get('test') === '1') {
  Object.assign(window, {
    __v2Test: {
      async settled({ timeout = 30000 } = {}) {
        const start = performance.now();
        do {
          if (performance.now() - start > timeout) throw Error('Workshop did not settle');
          await new Promise(requestAnimationFrame);
        } while (state.busy || state.proposing || drawPanel.loading);
        await new Promise(requestAnimationFrame);
        if (!state.plan) throw Error(warning.textContent ?? 'No plan');
      },
      async atelierProbe(role: string, variant = 'auto', interiors = false, draw?: number) {
        const d = await generator.build(role, variant, draw);
        if (interiors) {
          const result = await propose(d);
          result.plan.storeys.forEach((s, i) => (d.levels[i].layout = s));
          validateDesign(d);
          return {
            recipe: result.plan.recipe,
            access: accessGraph(result.plan.storeys, d.basements).map(nodes => {
              const { disconnected, indirect, privateStairs } = accessIssues(nodes);
              return { disconnected: disconnected.length, indirect: indirect.length, privateStairs: privateStairs.length, passages: nodes.filter(n => n.room.kind === 'passage').length };
            }),
            rooms: result.plan.storeys.map(s => s.rooms.length),
            warnings: result.warnings,
            note: d.generationNote,
            uses: result.plan.storeys.flatMap(s => s.rooms.map(r => r.purpose ?? r.kind)),
            furniture: result.plan.storeys.flatMap(s => s.furniture?.map(f => f.kind) ?? []),
            parts: d.levels.map(l => l.parts.length),
          };
        }
        return { levels: d.levels.length, parts: d.levels[0]?.parts.length, note: d.generationNote };
      },
      atelier: () =>
        structuredClone({
          design: doc(),
          plan: state.plan,
          warning: warning.textContent,
          scene: !!state.scene,
          selected: current().selected,
          selectedRoom: state.selectedRoom,
          selectedItem: state.selectedItem,
          roofSelection: state.roofSelection,
          ghostAbove: state.ghostAbove,
          cut: state.cut,
          detail: state.detail,
          ultra: state.detail === 'ultra',
          active: current().level,
        }),
    },
  });
}
