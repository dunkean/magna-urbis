/** The same houses from outside and with the roof off, before and after the plans follow the walls: npx vite-node scripts/inside_outside_sheet.ts <folder> <out.png> <case> ...
 * The plans come from `inside_outside.ts cards` and the native `replay`. Green: an opening of the walls the plan has; red: one it lacks; orange: one of the plan that nobody sees outside. */
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { chromium } from 'playwright';
import { shownBuilding, galleryFaces } from '../src/gallery/produce';
import type { House } from '../src/v2/interiors/card';
import type { InteriorCard, InteriorPlan, Point } from '../src/v2/interiors/contract';
import { fitFront } from '../src/v2/interiors/fitFront';
import { houseModel, STRIDE } from '../src/v2/interiors/model';
import { isTent } from '../src/v2/interiors/plans';
import { camera, png, seen } from './building_checks/raster';
import { solidOf, type Solid, type V3 } from './building_checks/solidity';
import { engineOf } from './inside_outside_engine';

const [folder, out, ...cases] = process.argv.slice(2),
  W = 460,
  H = 360,
  TURN = Math.PI / 2 - 0.45;
const lines = <T>(name: string): T[] =>
  readFileSync(`${folder}/${name}`, 'utf8')
    .trim()
    .split('\n')
    .map(line => JSON.parse(line) as T);
type Mark = { at: V3; colour: readonly number[] };

function picture(solid: Solid, rise: number, marks: readonly Mark[]): string {
  const rgb = new Uint8Array(W * H * 3).fill(244),
    probe = camera(solid, TURN, rise, 1),
    size = Math.max((probe.w - 3) / (W - 16), (probe.h - 3) / (H - 16)),
    c = camera(solid, TURN, rise, size),
    view = seen(solid, c),
    light: V3 = [0.25, 0.62, 0.74],
    [dx, dy] = [Math.floor((W - view.w) / 2), Math.floor((H - view.h) / 2)];
  // The map has its y downwards: seen from the street, x runs to the right.
  const put = (x: number, y: number, colour: readonly number[]): void => {
    const [px, py] = [W - 1 - (x + dx), H - 1 - (y + dy)];
    if (px >= 0 && py >= 0 && px < W && py < H) rgb.set(colour, (py * W + px) * 3);
  };
  for (let y = 0; y < view.h; y++)
    for (let x = 0; x < view.w; x++) {
      const i = view.face[y * view.w + x];
      if (i < 0) continue;
      const n = [solid.normal[i * 3], solid.normal[i * 3 + 1], solid.normal[i * 3 + 2]],
        lit = 0.6 + 0.4 * Math.abs(n[0] * light[0] + n[1] * light[1] + n[2] * light[2]),
        hex = /@([0-9a-f]{6})/.exec(solid.material[i])?.[1] ?? 'b0a48c';
      put(
        x,
        y,
        [0, 2, 4].map(k => parseInt(hex.slice(k, k + 2), 16) * lit),
      );
    }
  for (const { at, colour } of marks) {
    const x = Math.round((c.right[0] * at[0] + c.right[1] * at[1] - c.x0) / size),
      y = Math.round((c.up[0] * at[0] + c.up[1] * at[1] + c.up[2] * at[2] - c.y0) / size);
    for (let j = -5; j <= 5; j++) for (let k = -5; k <= 5; k++) if (j * j + k * k <= 27) put(x + j, y + k, j * j + k * k > 16 ? [30, 30, 30] : colour);
  }
  return `data:image/png;base64,${png(W, H, rgb).toString('base64')}`;
}
const rebuilt = (card: InteriorCard & Pick<House, 'solids'>): House => ({ card, solids: card.solids, eaves: card.bodies.map(b => b.eave ?? 2.8 * b.floors), footprint: [] });
/** The storey of a plan as the page draws it with the roof off. */
function opened(house: House, plan: InteriorPlan): Solid {
  const model = houseModel(house, plan, 0, [0.72, 0.64, 0.5], true, false),
    faces = Array.from({ length: model.data.length / STRIDE / 3 }, (_, t) => {
      const at = (k: number): V3 => {
          const i = (t * 3 + k) * STRIDE;
          return [model.data[i] + model.centre.x, model.data[i + 2] + model.centre.y, model.data[i + 1]];
        },
        i = t * 3 * STRIDE,
        hex = [6, 7, 8].map(k =>
          Math.round(255 * Math.min(1, Math.max(0, model.data[i + k])) ** (1 / 2.2))
            .toString(16)
            .padStart(2, '0'),
        );
      return { points: [at(0), at(1), at(2)], normal: [model.data[i + 3], model.data[i + 5], model.data[i + 4]], material: `room@${hex.join('')}` };
    });
  return solidOf(faces as unknown as Parameters<typeof solidOf>[0]);
}
function marksOf(card: InteriorCard, plan: InteriorPlan): { marks: Mark[]; note: string } {
  const storey = plan.storeys[0],
    held = [...storey.windows, ...storey.doors.filter(d => d.rooms[1] === null || d.rooms.some(r => r !== null && storey.rooms[r]?.kind === 'porch'))].map(o => o.at),
    marks: Mark[] = [],
    own = card.outside!.openings.filter(o => !o.floor),
    point = (p: Point, colour: readonly number[]): void => void marks.push({ at: [p.x, p.y, 1.25], colour });
  let lacks = 0;
  for (const o of own) {
    const m = { x: (o.a.x + o.b.x) / 2, y: (o.a.y + o.b.y) / 2 },
      near = held.reduce((best, p, i) => (Math.hypot(p.x - m.x, p.y - m.y) < (best < 0 ? 0.6 : Math.hypot(held[best].x - m.x, held[best].y - m.y)) ? i : best), -1);
    if (near < 0) lacks++;
    else held.splice(near, 1);
    point(m, near < 0 ? [220, 40, 40] : [60, 180, 75]);
  }
  for (const p of held) point(p, [245, 150, 20]);
  return { marks, note: `${own.length} seen, ${lacks} missing, ${held.length} extra` };
}

const engine = engineOf();
const all = lines<InteriorCard & { case: string }>('cards.jsonl'),
  // Without the plans drawn blind, the sheet shows the present ones alone.
  blind = existsSync(`${folder}/plans_blind.jsonl`),
  old = lines<InteriorCard>('blind.jsonl'),
  plans = lines<InteriorPlan>('plans.jsonl'),
  before = lines<InteriorPlan>(blind ? 'plans_blind.jsonl' : 'plans.jsonl');
let rows = '';
for (const name of cases) {
  const i = all.findIndex(card => card.case.startsWith(name + '~'));
  if (i < 0) throw new Error(`No card for ${name}`);
  const [culture, type, seed, role] = all[i].case.split('~'),
    { batch } = await shownBuilding(engine, { culture, role, seed }),
    solid = solidOf(galleryFaces(batch, 'ultra' as Parameters<typeof galleryFaces>[1])),
    was = fitFront(before[i], old[i]),
    tent = isTent(old[i]) ? { ...was, storeys: was.storeys.map(storey => ({ ...storey, windows: [] })) } : was,
    views = [...(blind ? [[old[i], { ...tent, culture }]] : []), [all[i], { ...plans[i], culture }]].map(([card, plan]) => ({ ...marksOf(all[i], plan as InteriorPlan), solid: opened(rebuilt(card as InteriorCard), plan as InteriorPlan) }));
  const cell = (src: string, note = ''): string => `<td><img src="${src}"><p>${note}</p></td>`;
  rows += `<tr><th>${culture}<small>${type.replace('dwelling.', '')}, seed ${seed}</small></th>${cell(picture(solid, 0.5, []))}${views.map(v => cell(picture(v.solid, 0.95, v.marks), v.note)).join('')}</tr>`;
}
const html = `<!doctype html><meta charset="utf8"><style>body{margin:18px;font:16px sans-serif;background:#fff;width:max-content}table{border-collapse:collapse}td,th{border:1px solid #bbb;padding:4px;text-align:center}th small{display:block;font-weight:400}p{margin:2px;font-size:14px}img{display:block}</style>
<h2>Inside and outside of the same house, ground floor</h2><p style="text-align:left">Green: opening of the outer wall found in the plan. Red: missing in the plan. Orange: in the plan only.</p>
<table><tr><th>Culture</th><th>Outside</th>${blind ? '<th>Roof off, before</th><th>Roof off, after</th>' : '<th>Roof off</th>'}</tr>${rows}</table>`;
if (out.endsWith('.html')) {
  writeFileSync(out, html);
  process.exit(0);
}
const browser = await chromium.launch({ args: ['--disable-gpu'] });
try {
  const page = await browser.newPage();
  await page.setContent(html);
  await page.locator('body').screenshot({ path: out });
} finally {
  await browser.close();
}
