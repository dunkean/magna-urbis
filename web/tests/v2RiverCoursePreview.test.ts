import { describe, expect, it } from 'vitest';
import type { VectorWater } from '../src/ui/vectorWater';
import { previewRiverCourse } from '../src/v2/riverCoursePreview';
import type { ManualWater } from '../src/v2/riverManualEdits';

function fixture() {
  const n = 5;
  const receiver = new Int32Array(n * n).fill(-1);
  receiver[6] = 12;
  receiver[12] = 17;
  receiver[17] = 18;
  const lake = new Uint8Array(n * n);
  lake[18] = 1;
  return { hydro: { n, width: 50, receiver, accumulation: new Float32Array(n * n).fill(1), sea: new Uint8Array(n * n) }, lake, editSource: { settings: { riverArea: 1 } }, rivers: { rivers: [] } } as unknown as VectorWater;
}

describe('Place a source', () => {
  const source = { x: 11, y: 19 };
  it('previews the cell-centred path and exactly the first standing water for replay', () => {
    const water = fixture();
    expect(previewRiverCourse(water, source)).toEqual({
      intent: { sourceCell: 6, terminalCell: 18 },
      receiver: 'lake',
      path: [
        { x: 15, y: 15 },
        { x: 25, y: 25 },
        { x: 25, y: 35 },
        { x: 35, y: 35 },
      ],
    });
    water.hydro.sea[17] = 1;
    expect(previewRiverCourse(water, source)).toMatchObject({ intent: { sourceCell: 6, terminalCell: 17 }, receiver: 'sea' });
  });
  it('leaves the map where the drainage does', () => {
    const water = fixture();
    water.hydro.receiver[12] = 17;
    water.hydro.receiver[17] = 22;
    expect(previewRiverCourse(water, source)).toEqual({
      intent: { sourceCell: 6, terminalCell: 22 },
      receiver: 'edge',
      path: [
        { x: 15, y: 15 },
        { x: 25, y: 25 },
        { x: 25, y: 35 },
        { x: 25, y: 45 },
        { x: 25, y: 50 },
      ],
    });
  });
  it('rejects disconnected receivers, cycles, and the valley of a deleted river', () => {
    const water = fixture();
    for (const next of [0, 6, 99]) {
      water.hydro.receiver[12] = next;
      expect(() => previewRiverCourse(water, source)).toThrow();
    }
    water.hydro.receiver[12] = 17;
    water.hydro.accumulation[12] = 1e6;
    expect(previewRiverCourse(water, source).receiver).toBe('lake');
    (water as ManualWater).manualRiverEdits = { deletedSources: [11], drawn: [] };
    expect(() => previewRiverCourse(water, source)).toThrow(/deleted river/);
  });
  it('snaps a tributary to its primary receiver and retains its physical identity', () => {
    const water = fixture();
    water.hydro.receiver[11] = 12;
    water.rivers!.rivers.push({ id: 9, joins: -1, reachCells: [11, 18], points: [15, 23, 27, 23, 27, 35, 35, 35], level: [], kind: [], area: [] });
    expect(previewRiverCourse(water, source)).toEqual({
      intent: { sourceCell: 6, terminalCell: 12, receiverSourceCell: 11 },
      receiver: 'river',
      path: [
        { x: 15, y: 15 },
        { x: 25, y: 23 },
      ],
    });
    expect(() => previewRiverCourse(water, { x: 25, y: 25 })).toThrow(/existing channel/);
    // A bed displaced from its valley cells is joined at its nearest point.
    expect(previewRiverCourse({ ...water, rivers: { rivers: [{ ...water.rivers!.rivers[0], points: [27, 12, 45, 12] }] } } as unknown as VectorWater, source).path.at(-1)).toEqual({ x: 27, y: 12 });
  });
  it('rejects a wet or outside source, an existing authored source, and unavailable replay data', () => {
    const water = fixture();
    for (const p of [
      { x: 35, y: 35 },
      { x: -1, y: 20 },
      { x: 50, y: 0 },
    ])
      expect(() => previewRiverCourse(water, p)).toThrow(/dry source/);
    water.editSource!.creations = [{ sourceCell: 6, terminalCell: 18 }];
    expect(() => previewRiverCourse(water, source)).toThrow(/already/);
    delete water.editSource;
    expect(() => previewRiverCourse(water, source)).toThrow(/editable/);
  });
});
