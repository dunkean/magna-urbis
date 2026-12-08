import { expect, it, vi } from 'vitest';
import { debugGridFixture, debugGridRow } from './fixtures/debugGrid';

const hang = () => new Promise<never>(() => {});

it.each([
  { at: 'initial framing', error: 'inland-far-2d capture exceeded', completed: 0 },
  { at: 'close view', error: 'inland-close-2d capture exceeded', completed: 1 },
  { at: 'context setup', error: 'V2 context capture exceeded', completed: 0 },
])('closes a browser stuck in $at, records skipped views and continues the grid', async ({ at, error, completed }) => {
  const fixture = await debugGridFixture();
  vi.useFakeTimers();
  try {
    const row = debugGridRow('stuck');
    const next = debugGridRow('next');
    fixture.decor(row);
    fixture.decor(next);
    const first = fixture.browser(row);
    const second = fixture.browser(next);
    if (at === 'initial framing') first.hook.view.mockImplementationOnce(hang);
    if (at === 'close view') first.hook.view.mockImplementationOnce(() => ({ cx: 1, cy: 2, scale: 0.5 })).mockImplementationOnce(hang);
    if (at === 'context setup') first.page.addStyleTag.mockImplementationOnce(hang);

    const finished = expect(fixture.capture([row, next])).rejects.toThrow('1 debug grid contexts failed');
    await vi.runAllTimersAsync();
    await finished;

    const report = fixture.report(row);
    expect(report.error).toContain(error);
    expect(report.shots.map((shot: { view: string }) => shot.view)).toEqual(row.shots.slice(0, completed).map(shot => shot.view));
    expect(report.skippedViews).toEqual(row.shots.slice(completed).map(shot => shot.view));
    expect(row.shots.map(shot => fixture.hasImage(shot.image))).toEqual(row.shots.map((_, i) => i < completed));
    expect(first.close).toHaveBeenCalledOnce();
    expect(second.close).toHaveBeenCalledOnce();
    expect(first.close.mock.invocationCallOrder[0]).toBeLessThan(second.hook.prepare.mock.invocationCallOrder[0]);
    expect(fixture.report(next).shots).toHaveLength(next.shots.length);
    expect(vi.getTimerCount()).toBe(0);
  } finally {
    vi.useRealTimers();
    fixture.dispose();
  }
});
