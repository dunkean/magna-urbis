/** Do the plans stand on the ground of the drawn building? npx vite-node scripts/inside_outside_ground.ts <out.txt> [seeds] [culture,...|all] [role,...|all]
 * The drawn faces are cut at a man's height; what their walls enclose is laid on a grid against what the plan's rooms cover. Both follow
 * the building page to the letter, and neither reads the outline the engine declares. */
import { readFileSync, writeFileSync } from 'node:fs';
import { galleryFaces, shownBuilding } from '../src/gallery/produce';
import { insideOf } from '../src/gallery/inside';
import { CULTURE_ROWS } from '../src/gallery/rows';
import { FIRST_SEEDS, seedsOf } from '../src/gallery/seeds';
import type { InteriorPlan, Point } from '../src/v2/interiors/contract';
import { fitFront } from '../src/v2/interiors/fitFront';
import { funeraryPlan } from '../src/v2/interiors/funerary';
import { housePlan } from '../src/v2/interiors/housePlan';
import type { BuildingTriangle } from '../src/render/urbanBuildingGeometry';
import { cultureRoles } from '../src/v2/urbanEditOptions';
import { initSync, interior_plan_json } from '../../rust/pkg/interiors/magna_urbis_interiors_wasm.js';
import { engineOf } from './inside_outside_engine';

const [out, seeds = '1', cultures = 'all', roles = 'dwelling.house'] = process.argv.slice(2);
const CELL = 0.2;
/** Metres a wall may stand outside the line of the rooms. */
const WALL = 0.6;

/** Ground enclosed by the faces at height `z`: walls on a grid, then everything one does not reach from under the open sky. The gallery of a court is no room. */
function enclosed(faces: readonly BuildingTriangle[], z: number, box: readonly number[], w: number, h: number, roof: Uint8Array, shut: readonly Point[][]): Uint8Array {
  const grid = new Uint8Array(w * h);
  // A door that stands open, the side of a hall on posts: nobody goes in by them here.
  const cuts: Point[][] = [...shut];
  for (const { points } of faces) {
    const cut: Point[] = [];
    for (let i = 0; i < 3; i++) {
      const a = points[i],
        b = points[(i + 1) % 3];
      if (a[2] > z !== b[2] > z) {
        const t = (z - a[2]) / (b[2] - a[2]);
        cut.push({ x: a[0] + (b[0] - a[0]) * t, y: a[1] + (b[1] - a[1]) * t });
      }
    }
    if (cut.length > 1) cuts.push(cut);
  }
  for (const cut of cuts) {
    const n = Math.ceil(Math.hypot(cut[1].x - cut[0].x, cut[1].y - cut[0].y) / (CELL / 2)) + 1;
    for (let i = 0; i <= n; i++) {
      const x = Math.floor((cut[0].x + ((cut[1].x - cut[0].x) * i) / n - box[0]) / CELL),
        y = Math.floor((cut[0].y + ((cut[1].y - cut[0].y) * i) / n - box[1]) / CELL);
      if (x >= 0 && y >= 0 && x < w && y < h) grid[y * w + x] = 1;
    }
  }
  const stack: number[] = [];
  // A smoke hole is no sky: the open air is a place of a metre and a half without a roof.
  const wide = (i: number): boolean => [-4, 0, 4].every(dy => [-4, 0, 4].every(dx => !roof[i + dy * w + dx]));
  roof.forEach((v, i) => {
    if (!v && !grid[i] && wide(i)) stack.push(((grid[i] = 2), i));
  });
  while (stack.length) {
    const i = stack.pop()!,
      x = i % w;
    for (const j of [x ? i - 1 : -1, x + 1 < w ? i + 1 : -1, i - w, i + w])
      if (j >= 0 && j < grid.length && !grid[j]) {
        grid[j] = 2;
        stack.push(j);
      }
  }
  return grid.map(v => Number(v !== 2));
}
/** Ground under a roof or a floor: a court is enclosed, but open to the sky, and the plan may leave it. */
function covered(faces: readonly BuildingTriangle[], z: number, box: readonly number[], w: number, h: number): Uint8Array {
  const grid = new Uint8Array(w * h);
  for (const {
    points: [a, b, c],
  } of faces) {
    if (Math.max(a[2], b[2], c[2]) < z) continue;
    const det = (b[1] - c[1]) * (a[0] - c[0]) + (c[0] - b[0]) * (a[1] - c[1]);
    if (Math.abs(det) < 1e-6) continue;
    const range = (k: 0 | 1, size: number): [number, number] => [Math.max(0, Math.floor((Math.min(a[k], b[k], c[k]) - box[k]) / CELL)), Math.min(size - 1, Math.ceil((Math.max(a[k], b[k], c[k]) - box[k]) / CELL))],
      [x0, x1] = range(0, w),
      [y0, y1] = range(1, h);
    for (let y = y0; y <= y1; y++)
      for (let x = x0; x <= x1; x++) {
        const px = box[0] + (x + 0.5) * CELL - c[0],
          py = box[1] + (y + 0.5) * CELL - c[1],
          u = ((b[1] - c[1]) * px + (c[0] - b[0]) * py) / det,
          v = ((c[1] - a[1]) * px + (a[0] - c[0]) * py) / det;
        if (u >= 0 && v >= 0 && u + v <= 1) grid[y * w + x] = 1;
      }
  }
  return grid;
}
const inRing = (ring: readonly Point[], x: number, y: number): boolean => {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) if (ring[i].y > y !== ring[j].y > y && x < ((ring[j].x - ring[i].x) * (y - ring[i].y)) / (ring[j].y - ring[i].y) + ring[i].x) inside = !inside;
  return inside;
};
const between = (a: Point, b: Point): Point => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });
const onLine = (p: Point, a: Point, b: Point): boolean => {
  const l = Math.hypot(b.x - a.x, b.y - a.y) || 1,
    t = ((p.x - a.x) * (b.x - a.x) + (p.y - a.y) * (b.y - a.y)) / l;
  return t > 0 && t < l && Math.abs((p.x - a.x) * (b.y - a.y) - (p.y - a.y) * (b.x - a.x)) / l < 0.3;
};
/** Without what is thinner than 1.6 m: the walls of a yard, a fence, a buttress. */
function thick(a: Uint8Array, w: number, h: number): Uint8Array {
  const out = new Uint8Array(a.length);
  for (let y = 4; y < h - 4; y++)
    for (let x = 4; x < w - 4; x++) {
      let full = true;
      for (let k = -4; k <= 4 && full; k++) for (let j = -4; j <= 4 && full; j++) full = !!a[(y + k) * w + x + j];
      if (full) for (let k = -4; k <= 4; k++) for (let j = -4; j <= 4; j++) out[(y + k) * w + x + j] = 1;
    }
  return out;
}
/** Cells of `a` farther than `r` cells from any of `b`. */
function beyond(a: Uint8Array, b: Uint8Array, w: number, h: number, r: number): number {
  const wide = new Uint8Array(b.length);
  for (let y = 0; y < h; y++) for (let x = 0, run = 0; x < w; x++) for (run = b[y * w + x] ? 2 * r + 1 : run - 1; run > 0; run = 0) for (let k = -r; k <= r; k++) if (x + k >= 0 && x + k < w) wide[y * w + x + k] = 1;
  let n = 0;
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      if (!a[y * w + x]) continue;
      let near = false;
      for (let k = -r; k <= r && !near; k++) near = y + k >= 0 && y + k < h && !!wide[(y + k) * w + x];
      if (!near) n++;
    }
  return n;
}

initSync({ module: readFileSync('../rust/pkg/interiors/magna_urbis_interiors_wasm_bg.wasm') });
const engine = engineOf(),
  rows: { off: number; line: string }[] = [],
  sums = new Map<string, [number, number]>();
let failed = 0;
for (const { culture } of CULTURE_ROWS.filter(row => cultures === 'all' || cultures.split(',').includes(row.culture)))
  for (const role of roles === 'all' ? new Set(['dwelling.house', 'dwelling.townhouse', 'dwelling.courtyard', 'dwelling.mansion', 'dwelling.farm', 'dwelling.shop', ...cultureRoles(culture)]) : roles.split(','))
    for (const seed of seedsOf(FIRST_SEEDS).slice(0, Number(seeds)))
      try {
        const { batch, shown, facts } = shownBuilding(engine, { culture, role, seed }),
          inside = insideOf(shown, facts.floors, facts.height);
        if (!inside) continue;
        // What `planForDisplay` does with the answer of its worker.
        const { card } = inside.house,
          plan = await housePlan(inside.house, async () => {
            const made = JSON.parse(interior_plan_json(JSON.stringify(card), '0')) as InteriorPlan;
            return funeraryPlan({ ...(card.outside ? made : fitFront(made, card)), culture: card.culture } as InteriorPlan);
          }),
          ground = plan.storeys[plan.ground ?? 0];
        // A place without walls has no roof to take off (gallery/opened.ts).
        if (!ground || ground.wall === 0) continue;
        const rooms = ground.rooms,
          // A hall or a gallery on posts: its ground is what its roof covers.
          onPosts = card.bodies.map(({ outline }) => !!card.outside?.openings.some(o => o.kind === 'open' && !o.floor && outline.some((p, i) => onLine(between(o.a, o.b), p, outline[(i + 1) % outline.length])))),
          faces = galleryFaces(batch, 'v2' as Parameters<typeof galleryFaces>[1]),
          points = [...faces.flatMap(f => f.points.map(p => ({ x: p[0], y: p[1] }))), ...rooms.flatMap(r => r.outline)],
          box = points.reduce(([x0, y0, x1, y1], { x, y }) => [Math.min(x0, x - 1), Math.min(y0, y - 1), Math.max(x1, x + 1), Math.max(y1, y + 1)], [Infinity, Infinity, -Infinity, -Infinity]),
          w = Math.ceil((box[2] - box[0]) / CELL),
          h = Math.ceil((box[3] - box[1]) / CELL),
          planned = new Uint8Array(w * h),
          // A mass may be as low as a step: something is drawn over that ground.
          drawn = covered(faces, 0.3, box, w, h),
          open = new Uint8Array(w * h);
        for (let y = 0; y < h; y++)
          for (let x = 0; x < w; x++) {
            const at = [box[0] + (x + 0.5) * CELL, box[1] + (y + 0.5) * CELL] as const;
            for (const r of rooms) if (inRing(r.outline, ...at)) [planned[y * w + x], open[y * w + x]] = [1, Number(onPosts[r.body])];
            // The walls round a yard are drawn whole.
            if (inside.house.solids?.some(s => inRing(s.ring, ...at))) [planned[y * w + x], open[y * w + x]] = [1, drawn[y * w + x]];
          }
        const area = (g: Uint8Array): number => g.reduce((s, v) => s + v, 0) * CELL * CELL,
          r = Math.round(WALL / CELL),
          p = area(planned),
          shut = (card.outside?.openings ?? []).filter(o => !o.floor && o.kind !== 'window').map(({ a, b }) => [a, b]),
          // The first floor of a house on stilts, or up a tree, is not on the ground: the cut that agrees best is the right one.
          cuts = [1.3, 2.8, 4.3, 6, 8, 11].map(z => {
            const roof = covered(faces, z + 0.5, box, w, h),
              // The walls of a tent or a dome lean in: its ground is read near the floor too.
              skin = covered(faces, z - 0.7, box, w, h),
              low = enclosed(faces, z - 0.95, box, w, h, skin, shut).map((v, i) => v & skin[i]),
              built = enclosed(faces, z, box, w, h, roof, shut).map((v, i) => v & roof[i]),
              unplanned = beyond(thick(built, w, h), planned, w, h, r) * CELL * CELL,
              outside =
                beyond(
                  planned,
                  built.map((v, i) => v | low[i] | open[i]),
                  w,
                  h,
                  r,
                ) *
                CELL *
                CELL,
              b = area(built);
            return { z, b, unplanned, outside, off: (unplanned + outside) / Math.max(1, b, p) };
          }),
          { z, b, unplanned, outside, off } = cuts.slice(1).reduce((best, cut) => (cut.off < best.off - 0.1 && best.off > 0.1 ? cut : best), cuts[0]);
        for (const key of ['ALL', role]) {
          const s = sums.get(key) ?? [0, 0];
          s[0]++;
          s[1] += Number(off > 0.04);
          sums.set(key, s);
        }
        rows.push({
          off,
          line: `${(off * 100).toFixed(0).padStart(4)} %  ${culture}~${role}~${seed}  cut ${z}  built ${b.toFixed(0)} plan ${p.toFixed(0)}  walls without plan ${unplanned.toFixed(0)}  plan outside walls ${outside.toFixed(0)}  bodies ${card.bodies.length}${inside.house.atelier ? ' workshop' : card.outside ? '' : ' unread'}${plan.fallback === 2 ? ' no rooms found' : ''}`,
        });
      } catch (error) {
        failed++;
        rows.push({
          off: 9,
          line: `failed ${culture} ${role} ${seed} ${String((error as Error)?.stack ?? error)
            .slice(0, 400)
            .replace(/\n/g, ' ')}`,
        });
      }
rows.sort((a, b) => b.off - a.off);
writeFileSync(out, rows.map(r => r.line).join('\n'));
console.log(failed, 'failed;', [...sums].map(([k, [n, bad]]) => `${k} ${bad}/${n}`).join('  '));
