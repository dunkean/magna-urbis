/** The prompts that turn a captured view into a picture, for any image tool that edits a supplied image. Pure. */
import type { BattlemapScene } from './scene';
import { T } from './messages';

export type PaintStyle = 'battlemap' | 'watercolour' | 'engraving' | 'pencil' | 'oil' | 'photo';
/** `words` completes "Repaint this exact place as…". */
export const PAINT_STYLES: readonly { id: PaintStyle; label: string; words: string }[] = [
  { id: 'battlemap', label: T.styleBattlemap, words: 'a finished, richly detailed hand-painted tabletop battlemap' },
  { id: 'watercolour', label: T.styleWatercolour, words: 'a finished watercolour, with transparent washes, visible paper grain and fine ink contours' },
  { id: 'engraving', label: T.styleEngraving, words: 'a finished antique engraving, in fine ink hatching on warm paper' },
  { id: 'pencil', label: T.stylePencil, words: 'a finished graphite pencil drawing, with soft shading on white paper' },
  { id: 'oil', label: T.styleOil, words: 'a finished oil painting, with rich colour and visible brushwork' },
  { id: 'photo', label: T.stylePhoto, words: 'a photorealistic aerial photograph' },
];
const HAND_PAINTED = PAINT_STYLES[0].words;
/** The same prompt in another style, followed by the user's own wishes. */
export function styledPrompt(prompt: string, style: PaintStyle, wishes = ''): string {
  const { words } = PAINT_STYLES.find(entry => entry.id === style) ?? PAINT_STYLES[0];
  return `${prompt.replace(HAND_PAINTED, words)}${wishes ? `\nThe user also asks, within these rules: ${wishes}` : ''}`;
}
/** A view that is not a battlemap: tilted, or wider than one. It gives a picture without animation. */
export const viewPrompt = (facts: PromptFacts): string =>
  `Edit the supplied image itself. Repaint this exact view as ${HAND_PAINTED}. ${facts.culture ? `The architecture is: ${facts.culture}. ` : ''}${facts.climate ? `Climate: ${facts.climate}. ` : ''}
COMPOSITION IS LOCKED: keep the same camera, framing and width to height ratio. Every building, street, wall, river, shore, wood and relief keeps its place, outline and size. Do not crop, zoom, shift, rotate, add or remove anything large.
Within that fixed composition replace plain volumes and flat colours with believable materials, architecture, vegetation, water and light.
No text (remove any label), no grid, no user interface, no border.`;

export interface PromptFacts {
  /** Plain description of the town's culture ("Medieval Europe..."). */
  culture?: string;
  climate?: string;
  /** Depth of the season, when the map has one. */
  season?: string;
}
const listed = (parts: readonly string[]): string => (parts.length < 2 ? (parts[0] ?? '') : `${parts.slice(0, -1).join(', ')} and ${parts[parts.length - 1]}`);

export function battlemapPrompt(scene: BattlemapScene, facts: PromptFacts): string {
  const [frame] = scene.frames,
    seen: string[] = [];
  if (scene.buildings.length) seen.push(scene.buildings.length > 30 ? 'a dense group of buildings' : scene.buildings.length > 4 ? 'a few buildings' : 'an isolated building or two');
  if (scene.rivers.length) seen.push('a watercourse');
  if (scene.waters.length) seen.push('open or still water');
  if (scene.boats.length) seen.push(scene.boats.length === 1 ? 'a moored boat' : `${scene.boats.length} moored boats`);
  if (scene.crowns.length > 40) seen.push('woodland');
  else if (scene.crowns.length) seen.push('scattered trees');
  const context = [facts.culture && `The architecture is: ${facts.culture}.`, facts.climate && `Climate: ${facts.climate}.`, facts.season && `Season: ${facts.season}.`].filter(Boolean).join(' ');
  const details = [
    scene.buildings.length && 'individual roof coverings, stone chimneys on the larger houses, paving and wheel ruts, gardens, wells, barrels, carts and fences',
    scene.crowns.length && 'leafy crowns with light and depth',
    (scene.rivers.length || scene.waters.length) && 'clear water with a visible bed and soft banks',
    'varied ground cover',
  ].filter((part): part is string => !!part);
  return `Edit the supplied top-down map itself. Repaint this exact place as ${HAND_PAINTED}, seen strictly from above (orthographic, no horizon, no perspective). It shows ${listed(seen.length ? seen : ['open country'])}. ${context ? `${context} ` : ''}The frame is ${Math.round(frame.width)} m wide and ${Math.round(frame.height)} m high.
GEOMETRY IS LOCKED: the result must overlay the source pixel for pixel, at the same width to height ratio. Every building keeps its exact outline, position, orientation and roof ridge; every street, wall, parcel, bank, quay, boat and every single tree crown keeps its exact position and size. Do not crop, zoom, shift, rotate, add or remove anything large.
Within that fixed plan add beautiful detail: ${listed(details)}. Daylight from the upper left with short soft shadows, crisp readable ground.
No text (remove any label), no grid, no people, no creatures, no smoke, no birds, no user interface, no border.`;
}
