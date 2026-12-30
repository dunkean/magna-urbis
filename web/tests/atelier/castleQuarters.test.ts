import { beforeEach, afterEach, vi, expect, it } from 'vitest';
import { example } from '../../src/v2/atelier/document';
import { stronghold } from '../../src/v2/atelier/stronghold';
import { accessGraph, accessIssues } from '../../src/v2/atelier/accessGraph';
import { propose } from '../../src/v2/atelier/propose';
import { facadeDetails } from '../../src/v2/atelier/facadeDetails';
import { projectCity } from '../../src/v2/atelier/projection';
import { standaloneFarmstead } from '../../src/v2/standaloneBuildings';
import { sheetSeeds } from '../../src/v2/atelier/sheetReview';

beforeEach(() => vi.stubEnv('VITE_ATELIER_PILOT', '1'));
afterEach(() => vi.unstubAllEnvs());

const role = 'defence.castle.european',
  culture = 'european-organic';
for (const seed of sheetSeeds) {
  it(
    'serves independent castle wings, sleeping rooms and shared privies ' + seed,
    async () => {
      const d = { ...example(true, true), role, culture, seed, variant: 'auto', ...stronghold(role, culture, 52, 64, 0.55, seed)! };
      const { plan } = await propose(d, true, true);
      const rooms = plan.storeys.flatMap(s => s.rooms.map(r => r.purpose ?? r.kind));
      expect(rooms).toEqual(expect.arrayContaining(['chamber', 'privy', 'kitchen', 'dormitory']));
      expect(plan.storeys[0].rooms.some(r => r.kind === 'privy')).toBe(true);
      expect(plan.storeys.slice(1).some(s => s.rooms.some(r => r.kind === 'privy'))).toBe(false);
      const graph = accessGraph(plan.storeys);
      for (const [i, nodes] of graph.entries()) {
        const s = plan.storeys[i];
        expect(nodes.every(n => n.reachable)).toBe(true);
        expect(accessIssues(nodes).indirect).toHaveLength(0);
        expect(s.windows.length).toBeGreaterThan(0);
        expect(s.windows.every(w => d.levels[i].parts[s.rooms[w.room].body]?.program !== 'rampart')).toBe(true);
        for (const [j, r] of s.rooms.entries())
          if (r.kind === 'chamber') {
            expect(s.windows.filter(w => w.room === j).length).toBeLessThanOrEqual(1);
            expect(nodes[j].stairs).toBeFalsy();
          }
      }
      // In an unsaved preview the order of the pieces follows roof exposure,
      // not the old fixed ordering of the isolated castle model.
      const city = projectCity(d, { x: 0, y: 0 });
      const parts = standaloneFarmstead(city).parts!;
      for (const [i, piece] of city.pieces!.entries()) {
        const roof = parts[i].massing![0] as typeof piece.massing;
        expect(roof.roof).toBe(piece.massing.roof);
        expect(roof.eave_m).toBeCloseTo(piece.massing.eave_m);
        expect(roof.rise_m).toBeCloseTo(piece.massing.rise_m);
        expect(roof.volumes?.[0]?.pans?.length).toBe(piece.massing.volumes?.[0]?.pans?.length);
      }
      const before = facadeDetails(d, plan);
      expect(before.vertices.every(p => Number.isFinite(p.x + p.y + p.z))).toBe(true);
      const empty = structuredClone(plan);
      for (const s of empty.storeys) s.windows = [];
      expect(facadeDetails(d, empty).faces.length).toBeLessThan(before.faces.length);
    },
    20000,
  );
}
