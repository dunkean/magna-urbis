import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { holdRebuild } from '../../src/v2/atelier/holdRebuild';
import { shortcut } from '../../src/v2/atelier/shortcuts';

describe('panel rebuild', () => {
  beforeEach(() => void vi.useFakeTimers());
  afterEach(() => void vi.useRealTimers());

  it('waits for the click of a pressed button and for the end of typing', () => {
    const root = new EventTarget();
    const rebuild = vi.fn();
    const ask = holdRebuild(root, rebuild);
    ask();
    expect(rebuild).toHaveBeenCalledTimes(1);

    root.dispatchEvent(new Event('pointerdown'));
    // The pressed button takes the focus: the field commits its value.
    root.dispatchEvent(new Event('change'));
    root.dispatchEvent(new Event('focusout'));
    vi.runAllTimers();
    root.dispatchEvent(new Event('pointerdown'));
    ask();
    vi.runAllTimers();
    expect(rebuild).toHaveBeenCalledTimes(1);
    root.dispatchEvent(new Event('pointerup'));
    expect(rebuild).toHaveBeenCalledTimes(1);
    vi.runAllTimers();
    expect(rebuild).toHaveBeenCalledTimes(2);
    vi.runAllTimers();
    expect(rebuild).toHaveBeenCalledTimes(2);
  });
});

describe('shortcuts', () => {
  const press = (key: string, focus: Parameters<typeof shortcut>[1], keys = {}) => shortcut({ key, ctrlKey: true, metaKey: false, shiftKey: false, ...keys }, focus);
  it('undoes from a list, saves from a field and leaves text undo to the field', () => {
    expect(press('z', 'choice')).toBe('undo');
    expect(press('Z', 'choice', { shiftKey: true })).toBe('redo');
    expect(press('s', 'text')).toBe('save');
    expect(press('z', 'text')).toBeUndefined();
    expect(press('Delete', 'choice', { ctrlKey: false })).toBeUndefined();
    expect(press('Delete', 'page', { ctrlKey: false })).toBe('remove');
  });
});
