/** The prompt that turns a captured view into a battlemap picture, for any image tool that edits a supplied image. Pure. */
import type { BattlemapScene } from './scene';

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
  return `Edit the supplied top-down map itself. Repaint this exact place as a finished, richly detailed hand-painted tabletop battlemap, seen strictly from above (orthographic, no horizon, no perspective). It shows ${listed(seen.length ? seen : ['open country'])}. ${context ? `${context} ` : ''}The frame is ${Math.round(frame.width)} m wide and ${Math.round(frame.height)} m high.
GEOMETRY IS LOCKED: the result must overlay the source pixel for pixel, at the same width to height ratio. Every building keeps its exact outline, position, orientation and roof ridge; every street, wall, parcel, bank, quay, boat and every single tree crown keeps its exact position and size. Do not crop, zoom, shift, rotate, add or remove anything large.
Within that fixed plan add beautiful detail: ${listed(details)}. Daylight from the upper left with short soft shadows, crisp readable ground.
No text (remove any label), no grid, no people, no creatures, no smoke, no birds, no user interface, no border.`;
}
