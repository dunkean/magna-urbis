import { describe, expect, it } from 'vitest';
import { EditHistory, cloneRecipe, historyShortcut, ownsTextUndo, townChoices, withLook, withTownChoices } from '../../src/v2/editHistory';

type S = { id: string };
const s = (id: string): S => ({ id });

describe('edit history', () => {
  it('restores four successive operations by four undos and four redos', () => {
    const history = new EditHistory<S>(20);
    history.reset(s('0'));
    ['roof', 'street', 'name', 'merge'].forEach((label, i) => history.commit(s(String(i + 1)), label, undefined, i * 10_000));
    const undone: string[] = [];
    for (let i = 0; i < 4; i++) {
      const step = history.undo()!;
      undone.push(`${step.label}->${step.target.id}`);
    }
    expect(undone).toEqual(['merge->3', 'name->2', 'street->1', 'roof->0']);
    expect(history.undo()).toBeUndefined();
    const redone: string[] = [];
    for (let i = 0; i < 4; i++) {
      const step = history.redo()!;
      redone.push(`${step.label}->${step.target.id}`);
    }
    expect(redone).toEqual(['roof->1', 'street->2', 'name->3', 'merge->4']);
    expect(history.head?.id).toBe('4');
  });

  it('cuts the redo branch with a new operation', () => {
    const history = new EditHistory<S>();
    history.reset(s('a'));
    history.commit(s('b'), 'one', undefined, 0);
    history.commit(s('c'), 'two', undefined, 10_000);
    history.undo();
    expect(history.canRedo()).toBe(true);
    history.commit(s('d'), 'three', undefined, 20_000);
    expect(history.canRedo()).toBe(false);
    expect(history.undo()?.target.id).toBe('b');
  });

  it('merges coalesced operations only within the window and not across an undo', () => {
    const history = new EditHistory<S>(20, 1000);
    history.reset(s('0'));
    history.commit(s('1'), 'Names', 'names', 0);
    history.commit(s('2'), 'Names', 'names', 500);
    expect(history.depth.undo).toBe(1);
    history.commit(s('3'), 'Names', 'names', 5000);
    expect(history.depth.undo).toBe(2);
    history.undo();
    history.commit(s('4'), 'Names', 'names', 5100);
    expect(history.depth).toEqual({ undo: 2, redo: 0 });
    expect(history.undo()?.target.id).toBe('2');
  });

  it('bounds the stack and puts a failed step back', () => {
    const history = new EditHistory<S>(3);
    history.reset(s('0'));
    for (let i = 1; i <= 6; i++) history.commit(s(String(i)), `op${i}`, undefined, i * 10_000);
    expect(history.depth.undo).toBe(3);
    const step = history.undo()!;
    expect(history.head?.id).toBe('5');
    history.revert(step);
    expect(history.head?.id).toBe('6');
    expect(history.depth).toEqual({ undo: 3, redo: 0 });
    const redoStep = (history.undo(), history.redo()!);
    history.revert(redoStep);
    expect(history.head?.id).toBe('5');
    expect(history.depth).toEqual({ undo: 2, redo: 1 });
  });

  it('keeps the head when the committed state changes without an operation', () => {
    const history = new EditHistory<S>();
    history.reset(s('0'));
    history.commit(s('1'), 'op', undefined, 0);
    history.replaceHead(s('1b'));
    expect(history.depth.undo).toBe(1);
    expect(history.undo()?.target.id).toBe('0');
    expect(history.redo()?.target.id).toBe('1b');
  });
});

describe('recipe clone', () => {
  it('copies plain data and shares binary payloads', () => {
    const height = new Float32Array(4);
    const source = { options: { seed: 'a', importedHeight: { data: height } }, list: [1, { x: 2 }], set: new Set(['k']) };
    const copy = cloneRecipe(source);
    expect(copy).toEqual(source);
    expect(copy.options).not.toBe(source.options);
    expect(copy.list[1]).not.toBe(source.list[1]);
    expect(copy.options.importedHeight.data).toBe(height);
    source.options.seed = 'b';
    (source.list[1] as { x: number }).x = 9;
    expect(copy.options.seed).toBe('a');
    expect((copy.list[1] as { x: number }).x).toBe(2);
  });

  it('keeps shared references and cycles', () => {
    const shared = { v: 1 };
    const source: Record<string, unknown> = { a: shared, b: shared };
    source.self = source;
    const copy = cloneRecipe(source);
    expect(copy.a).toBe(copy.b);
    expect(copy.self).toBe(copy);
  });
});

describe('history keys', () => {
  const key = (k: string, mods: Partial<{ ctrlKey: boolean; metaKey: boolean; shiftKey: boolean; altKey: boolean }> = {}) => ({ key: k, ctrlKey: false, metaKey: false, shiftKey: false, altKey: false, ...mods });
  it('maps Ctrl/Cmd+Z, Shift+Z and Y', () => {
    expect(historyShortcut(key('z', { ctrlKey: true }))).toBe('undo');
    expect(historyShortcut(key('Z', { metaKey: true, shiftKey: true }))).toBe('redo');
    expect(historyShortcut(key('y', { ctrlKey: true }))).toBe('redo');
    expect(historyShortcut(key('z'))).toBeUndefined();
    expect(historyShortcut(key('z', { ctrlKey: true, altKey: true }))).toBeUndefined();
  });
  it('leaves text controls their own undo', () => {
    const control = (tagName: string, inside = false) => ({ tagName, isContentEditable: false, closest: () => (inside ? {} : null) });
    expect(ownsTextUndo(control('INPUT', true) as never)).toBe(true);
    expect(ownsTextUndo({ tagName: 'DIV', isContentEditable: true } as never)).toBe(true);
    expect(ownsTextUndo(control('CANVAS') as never)).toBe(false);
    expect(ownsTextUndo(null)).toBe(false);
    // A slider or a list has nothing to undo: the map does.
    expect(ownsTextUndo({ tagName: 'INPUT', closest: () => ({ type: 'range' }) } as never)).toBe(false);
    expect(ownsTextUndo({ tagName: 'INPUT', closest: () => ({ type: 'number' }) } as never)).toBe(true);
  });
});

describe('the look beside the steps', () => {
  it('keeps the style in use when a step gives its recipe back', () => {
    const step = { options: { seed: 'a' }, appearance: 'ink' } as never,
      now = { options: { seed: 'b' }, appearance: 'satellite', scene: 'night' } as never;
    expect(withLook(step, now)).toEqual({ options: { seed: 'a' }, appearance: 'satellite', scene: 'night', tracing: undefined });
  });
});

describe('town choices of a step', () => {
  it('gives back the lots and houses a map was drawn with, and nothing else', () => {
    const drawn = { urban: { backend: 'rust', local: { main: { population: 800 } } } } as never,
      pending = { appearance: 'ink', urban: { backend: 'rust', local: { main: { population: 600 } }, buildings: { 'main/a': { seed: '2' } } } } as never;
    expect(withTownChoices(pending, townChoices(drawn))).toEqual({ appearance: 'ink', urban: { backend: 'rust', local: { main: { population: 800 } } } });
    expect(townChoices({})).toEqual({});
  });
});
