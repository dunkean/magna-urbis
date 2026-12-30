import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { auditRoutes } from '../../src/v2/atelier/accessGraph';
import { catalogueCellar } from '../../src/v2/atelier/catalogueCellar';
import { prepareCatalogue } from '../../src/v2/atelier/catalogueDraw';
import { example, level, part, readDesign } from '../../src/v2/atelier/document';
import { rectangle, validateDesign } from '../../src/v2/atelier/geometry';
import * as pilot from '../../src/v2/atelier/pilot';
import type { Design, PlanStorey } from '../../src/v2/atelier/types';
import { interiorPlan } from '../../src/v2/interiors/plans';

vi.mock('../../src/v2/interiors/plans', () => ({ interiorPlan: vi.fn() }));
const box = (x: number, y: number, right: number, bottom: number) => rectangle({ x, y }, { x: right, y: bottom });
const base = box(0, 0, 6, 6);
const entrance = { x: 4, y: 0 };
const flight = { foot: { x: 2, y: 1 }, head: { x: 2, y: 5 }, outline: box(1.5, 1.5, 2.5, 4.5).outer };
const hall = (front: boolean): PlanStorey => ({
  rooms: [{ kind: 'hall', body: 0, area: 36, outline: base.outer }],
  doors: front ? [{ at: entrance, along: { x: 1, y: 0 }, width: 1, rooms: [0, null], front: true }] : [],
  windows: [], hearths: [], stairs: [flight], pilotAccess: true,
});
function building(): Design {
  const levels = [true, false].map(front => ({ ...level([part(base)]), layout: hall(front) }));
  return validateDesign({ ...example(true), culture: 'dwarven', variant: 'auto', entrance, seed: 631, massingSeed: 631, levels });
}
function envelope(d: Design) {
  return { ...d, levels: d.levels.map(({ layout, ...l }) => l) };
}
beforeEach(() => {
  vi.stubEnv('VITE_ATELIER_PILOT', '1');
  vi.mocked(interiorPlan).mockImplementation(async () => ({
    recipe: 'store', storeys: [{ ...hall(false), stairs: [] }], attic: false, fallback: 0, faults: [],
  }));
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
});

it('extends the accepted shaft into a functional cellar and keeps both inhabited floors on reopen', async () => {
  const surface = building();
  const snapshot = structuredClone(surface);
  const draw = vi.spyOn(pilot, 'pilotDesign').mockResolvedValue(surface);
  const walk = vi.spyOn(pilot, 'checkPilotWalk').mockResolvedValue([]);
  const result = await prepareCatalogue(envelope(surface));
  expect(result.basements).toBe(1);
  expect(result.levels.slice(1)).toEqual(snapshot.levels);
  expect(result.levels[0].layout).toMatchObject({
    rooms: [{ kind: 'store', purpose: 'wineCellar' }], windows: [], doors: [], stairs: [flight],
  });
  expect(auditRoutes(walk.mock.calls[0][0], 1).review.size).toBe(0);
  expect(surface).toEqual(snapshot);
  expect(await prepareCatalogue(readDesign(JSON.stringify(result)))).toEqual(result);
  expect(draw).toHaveBeenCalledTimes(1);
});

it('keeps the original building if the native walk fails and never descends from a bedroom', async () => {
  const surface = building();
  vi.spyOn(pilot, 'pilotDesign').mockResolvedValue(surface);
  const walk = vi.spyOn(pilot, 'checkPilotWalk').mockResolvedValue([[0, 0]]);
  expect(await prepareCatalogue(envelope(surface))).toEqual(surface);
  expect(walk).toHaveBeenCalledOnce();
  surface.levels[0].layout!.rooms[0].kind = 'chamber';
  expect(catalogueCellar(surface)).toBeUndefined();
});

it('uses the original house solver on a new interior seed and retains the excavation and level identities', async () => {
  const surface = building();
  const cellar = catalogueCellar(surface)!;
  const previous = validateDesign({ ...surface, role: 'dwelling.house', basements: 1,
    levels: [{ ...cellar, layout: hall(false) }, ...surface.levels] });
  const wasm = {
    default: async () => {},
    pilot_plan_json: vi.fn(() => JSON.stringify({ storeys: [hall(true), hall(false)] })),
    pilot_extension_json: vi.fn(), pilot_reroll_json: vi.fn(),
    pilot_walk_json: vi.fn(() => '[]'),
  };
  const next = await pilot.pilotDesign('catalogue', 22, 'pilot', previous, 22, async () => wasm);
  expect(next).toMatchObject({ basements: 1, massingSeed: 631, seed: 22 });
  expect(next.levels.map(l => [l.id, l.parts])).toEqual(previous.levels.map(l => [l.id, l.parts]));
  expect(next.levels.every(l => l.layout?.stairs.length === 1)).toBe(true);
  expect(wasm.pilot_plan_json).toHaveBeenCalledOnce();
  expect(wasm.pilot_walk_json).toHaveBeenCalledOnce();
});

it('uses the main range only and respects ground conditions, manual decisions and protected plans', () => {
  const d = building();
  d.levels[0].parts.push({ ...part(box(10, 0, 22, 12)), annexUse: 'store' });
  expect(catalogueCellar(d)?.parts.map(p => p.outer)).toEqual([base.outer]);
  expect(catalogueCellar({ ...d, culture: 'venetian-lagoon' })).toBeUndefined();
  expect(catalogueCellar({ ...d, role: 'open.garden' })).toBeUndefined();
  expect(catalogueCellar({ ...d, authored: { levels: true } })).toBeUndefined();
  expect(catalogueCellar({ ...d, variant: 'collection' })).toBeUndefined();
  expect(catalogueCellar({ ...d, basements: 0 })).toBeUndefined();
  d.levels[0].parts[0] = part(box(0, 0, 2, 15));
  expect(catalogueCellar(d)).toBeUndefined();
  d.levels[0].parts[0] = part(base);
  d.levels[0].fixed = hall(true);
  expect(catalogueCellar(d)).toBeUndefined();
});
