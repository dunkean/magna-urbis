/** Paint evidence is only collected for the style panel or the V2 test hook. */
const query = new URLSearchParams(globalThis.location?.search ?? '');
export const traceStyle = query.get('debug') === 'style' || query.get('test') === '1';
