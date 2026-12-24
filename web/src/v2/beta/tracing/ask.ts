/** How the trays ask for the tracing paper without holding it. */
export type TracingWish = 'pick' | 'blank' | 'choices';
const EVENT = 'bt-tracing';
export const askTracing = (wish: TracingWish): void => void window.dispatchEvent(new CustomEvent(EVENT, { detail: wish }));
export const onTracingAsked = (run: (wish: TracingWish) => void): void => window.addEventListener(EVENT, event => run((event as CustomEvent<TracingWish>).detail));
