/** How the simple interface asks for the search without holding it. */
const EVENT = 'bt-find';
export const askFind = (): void => void window.dispatchEvent(new Event(EVENT));
export const onFindAsked = (run: () => void): void => window.addEventListener(EVENT, run);
