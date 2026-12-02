import { describe, expect, it } from 'vitest';
import { newPath } from '../src/render/gpu/path';
import { RecordingCanvas, type RecordingContext } from '../src/render/gpu/recorder';
import { CRISP_MARK } from '../src/render/gpu/contract';
import { markIndex, splitList } from '../src/render/gpu/listTools';

const record = (w: number, h: number): { canvas: RecordingCanvas; ctx: CanvasRenderingContext2D } => {
  const canvas = new RecordingCanvas(w, h);
  return { canvas, ctx: canvas.getContext('2d')! };
};

describe('display list marks and split', () => {
  it('marks a section boundary, stops merging across it and splits there', () => {
    const { canvas, ctx } = record(100, 100);
    const a = newPath(),
      b = newPath();
    a.rect(0, 0, 10, 10);
    b.rect(20, 0, 10, 10);
    ctx.fillStyle = '#ff0000';
    ctx.fill(a);
    (ctx as unknown as RecordingContext).mark(CRISP_MARK);
    ctx.fill(b); // same state: it would have joined the first op without the mark
    const list = canvas.finish();
    expect(list.ops.length).toBe(2);
    expect(list.marks).toEqual([{ name: CRISP_MARK, at: 1 }]);
    expect(markIndex(list, CRISP_MARK)).toBe(1);
    expect(markIndex(list, 'other')).toBe(-1);
    const [prefix, suffix] = splitList(list, markIndex(list, CRISP_MARK));
    expect(prefix.ops.length).toBe(1);
    expect(prefix.ops[0]).toBe(list.ops[0]);
    expect(suffix.ops.length).toBe(1);
    expect(suffix.ops[0]).toBe(list.ops[1]);
    expect([prefix.width, prefix.height, suffix.width, suffix.height]).toEqual([100, 100, 100, 100]);
    expect(prefix.stats.ops + suffix.stats.ops).toBe(2);
  });

  it('records no mark unless asked: an unmarked list is as before', () => {
    const { canvas, ctx } = record(100, 100);
    const a = newPath(),
      b = newPath();
    a.rect(0, 0, 10, 10);
    b.rect(20, 0, 10, 10);
    ctx.fill(a);
    ctx.fill(b);
    const list = canvas.finish();
    expect(list.ops.length).toBe(1);
    expect(list.marks).toBeUndefined();
    expect(markIndex(list, CRISP_MARK)).toBe(-1);
    // A mark belongs to the list it was set in.
    (ctx as unknown as RecordingContext).mark(CRISP_MARK);
    ctx.fill(a);
    expect(canvas.finish().marks).toEqual([{ name: CRISP_MARK, at: 0 }]);
    ctx.fill(a);
    expect(canvas.finish().marks).toBeUndefined();
  });
});
