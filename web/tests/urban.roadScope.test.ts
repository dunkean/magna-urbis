import { expect, it } from 'vitest';
import type { Layout } from '../../rust/bridge/urban';
import type { RustTownSnapshot } from '../src/v2/rustUrban';
import { mergeEditTarget } from '../src/v2/urbanEditMerge';
import { roadBlockScope } from '../src/v2/urbanRoadBlocks';

const box = (x: number, y: number, w: number, h: number) => ({
  outer: [
    { x, y },
    { x: x + w, y },
    { x: x + w, y: y + h },
    { x, y: y + h },
  ],
  holes: [],
});
const street = (y: number, width: number) => ({
  role: 'street',
  rank: 2,
  path: [
    { x: 0, y },
    { x: 300, y },
  ],
  widths: [width, width],
});

it('leaves a castle whose edge alone meets a new street, and cuts the houses beside it', () => {
  const layout = {
    key: 'main',
    streets: [street(100, 6)],
    blocks: [
      { shape: box(0, 0, 100, 98), kind: 'reserve:precinct:defence.keep' },
      { shape: box(110, 0, 100, 98), kind: 'block' },
    ],
  } as unknown as Layout;
  const { affected, layout: cut } = roadBlockScope(layout, { old: [], next: [street(100, 6).path] });
  expect([...affected]).toEqual([1]);
  expect(cut.blocks[0]).toBe(layout.blocks[0]);
});

it('keeps the sources of the streets a quarter edit retains, so that the next street moves none of them', () => {
  const town = (width: number) => {
    const layouts = [{ key: 'main', streets: [street(50, width)], quarters: [], blocks: [], warnings: [] }];
    return { stage: 'layout', layouts, roadSources: [{ layout: 'main', streets: layouts[0].streets }] } as unknown as RustTownSnapshot;
  };
  const before = town(6),
    { snapshot } = mergeEditTarget(before, town(6.2), { blocks: new Map(), parcels: new Set(), reshaped: new Set() }, before.layouts);
  expect(snapshot.roadSources).toEqual([{ layout: 'main', streets: before.layouts[0].streets }]);
});
