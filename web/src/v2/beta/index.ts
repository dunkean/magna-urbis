/** Loads the new interface when it is chosen; the two others get its free-standing tools instead (guest/index.ts). */
import type { PageActions, PageState } from '../page/contract';
import { INTERFACE_EVENT, wantedInterface, type Interface } from './choice';

interface Shown {
  show(on: boolean): void;
}
export async function mountBetaInterface(state: PageState, actions: PageActions): Promise<void> {
  let shell: Promise<Shown> | undefined,
    guest: Promise<Shown> | undefined,
    beta: boolean | undefined,
    turn: Promise<unknown> = Promise.resolve();
  const show = (next: boolean): Promise<void> => {
    const run = turn.then(async () => {
      if (beta === next) return;
      // The one that leaves gives back what it borrowed before the other takes it.
      if (beta !== undefined) (await (beta ? shell : guest))?.show(false);
      beta = next;
      if (next) (await (shell ??= import('./shell').then(module => module.mountShell(state, actions)))).show(true);
      else (await (guest ??= import('./guest').then(module => module.mountGuest(state, actions)))).show(true);
    });
    turn = run.catch(() => {});
    return run;
  };
  window.addEventListener(INTERFACE_EVENT, event => void show((event as CustomEvent<Interface>).detail === 'beta'));
  const first = show(wantedInterface() === 'beta');
  // The two others stand without it: the page does not wait.
  if (wantedInterface() === 'beta') await first;
}
