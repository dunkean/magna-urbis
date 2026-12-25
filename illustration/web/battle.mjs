/** What a person chooses once for all their battlemaps, in the window as in the collection and the viewer: the style, the
 * grid laid over the picture, and who paints. Kept in this browser. */
/** Styles of styles.json proposed first for a battlemap. */
export const BATTLEMAP_STYLES = ['realistic', 'rpg', 'fineart-photo', 'ink-watercolor', 'dark-fantasy'];
/** Sides of a square in metres: the 5 ft of the tables first. */
export const CELLS = [1.5, 1, 2, 3, 5, 10, 20, 50, 100];
const KEY = 'magna-battlemap', DEFAULTS = { style: 'realistic', grid: 'square', cellMetres: 1.5, gridColour: '#10140f', gridStrength: .55 };
export function battlemapChoices() {
  try { return { ...DEFAULTS, ...JSON.parse(localStorage.getItem(KEY) || '{}') }; } catch { return { ...DEFAULTS }; }
}
export function keepBattlemapChoices(changed) {
  try { localStorage.setItem(KEY, JSON.stringify({ ...battlemapChoices(), ...changed })); } catch { /* They serve this page only. */ }
}
/** Width of a grid line on a picture whose squares are `cell` pixels wide. */
export const gridLineWidth = cell => Math.max(1, Math.min(4, .035 * cell));
/** Share of its strength a grid keeps on a picture seen small, where its lines would cover the ground. */
export const gridFade = cell => Math.max(.25, Math.min(1, cell / 16));
