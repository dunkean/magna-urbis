/** Loads the new interface when it is chosen, and leaves the page to the two others when it is not. */
import type { PageActions, PageState } from '../page/contract';
import { INTERFACE_EVENT, wantedInterface, type Interface } from './choice';

export async function mountBetaInterface(state: PageState, actions: PageActions): Promise<void> {
  let shell: Promise<{ show(on: boolean): void }> | undefined;
  const show = async (on: boolean): Promise<void> => {
    if (!on && !shell) return;
    shell ??= import('./shell').then(module => module.mountShell(state, actions));
    (await shell).show(on);
  };
  window.addEventListener(INTERFACE_EVENT, event => void show((event as CustomEvent<Interface>).detail === 'beta'));
  await show(wantedInterface() === 'beta');
}
