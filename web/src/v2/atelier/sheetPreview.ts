import { detailedExterior } from './cityExterior';
import type { HouseModel } from '../interiors/model';
import { familyOf, isSite, mainUse } from '../interiors/families';
import { HouseView } from '../interiors/view';
import { prepareCatalogue } from './catalogueDraw';
import { catalogueExterior } from './catalogueExterior';
import { example } from './document';
import { footprint } from './planFootprint';
import { entrance, finishWindows } from './planOpenings';
import { atelierModel } from './scene';
import { recommendedLot } from './variants';
import type { Design, InteriorPlan, PlanStorey } from './types';
import { fr, uses, workshopLabels } from './catalogue';

export async function sheetDesign(role: string, culture: string, percent: number, seed: number, comparison?: { variant: string; width: number; depth: number }) {
  const variant = comparison?.variant ?? 'auto';
  const [width, depth] = comparison ? [comparison.width, comparison.depth] : recommendedLot(role, culture, variant);
  const input = { ...example(fr, true), culture, role, variant, seed: seed - 1, lot: { width, depth, wealth: percent / 100 } };
  const d = await catalogueExterior(input, variant, true, id => workshopLabels[id] ?? uses[id] ?? id);
  // Courtyards, wells, gardens, etc. have no envelope; MU draws their
  // architectural elements in the floor recipe itself.
  return isSite(familyOf(role)) ? prepareCatalogue(d) : d;
}

// Preview openings without allocating an interior. These temporary rooms
// never enter the editor or participate in access validation.
function previewPlan(d: Design): InteriorPlan {
  const recipe = familyOf(d.role);
  const storeys = d.levels.map((l, i) => {
    if (l.fixed || l.layout) return (l.fixed ?? l.layout)!;
    const map = footprint(l);
    const s: PlanStorey = { rooms: map.bodies.map((outline, body) => ({ outline, kind: mainUse(recipe), body, area: 0 })), stairs: [], windows: [], doors: [], hearths: [] };
    if (!i && s.rooms.length) entrance(s, d.entrance ?? map.entrance ?? { x: 0, y: 0 }, !!d.entrance);
    if (s.rooms.length) finishWindows(s, l, i, true);
    return s;
  });
  return { recipe, culture: d.culture, storeys, attic: false, fallback: 0, faults: [] };
}
export function painter(scratch: HTMLCanvasElement) {
  let scene: HouseView | undefined;
  const release = () => {
    scene?.dispose();
    scene = undefined;
  };
  let lost = false;
  const onLost = (event?: Event) => {
    event?.preventDefault();
    lost = true;
    release();
  };
  const restored = () => {
    lost = false;
  };
  scratch.addEventListener('webglcontextrestored', restored);
  const dispose = () => {
    scratch.removeEventListener('webglcontextrestored', restored);
    release();
  };
  const paint = (d: Design | HouseModel, canvas: HTMLCanvasElement, cut = false) => {
    if (lost) throw Error('WebGL context lost');
    scene ??= new HouseView(scratch, () => {}, onLost);
    const render = (design: Design) => {
      const plan = previewPlan(design);
      if (!cut && detailedExterior(design)) {
        try {
          return atelierModel(design, plan, -1, undefined, undefined, true);
        } catch {
          /* The map has a stricter volume budget than the workshop. */
        }
      }
      return atelierModel(design, plan, cut ? (design.basements ?? 0) : -1, undefined, undefined, false);
    };
    const model = 'data' in d ? d : render(d);
    if (!scratch.clientWidth || !scratch.clientHeight || !model.count) throw Error('Empty frame');
    scene.drawStill(model);
    canvas.width = scratch.width;
    canvas.height = scratch.height;
    canvas.getContext('2d')!.drawImage(scratch, 0, 0);
  };
  return Object.assign(paint, { dispose });
}
