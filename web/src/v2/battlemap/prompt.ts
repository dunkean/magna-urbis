/** The prompt that turns a captured view into a battlemap picture, for any image tool that edits a supplied image. Pure. */
import { STYLES } from '../../../../illustration/web/prompt.mjs';
import type { BattlemapScene } from './scene';

export interface PromptFacts {
  /** One of the styles of the Illustrate window. */
  style?: string;
  /** Plain description of the town's culture ("Medieval Europe..."). */
  culture?: string;
  /** Its buildings, then its objects and daily life (illustration/web/cultures.json). Never its light. */
  look?: string;
  life?: string;
  /** False where people live in the machine age, a future or a fantasy: no medieval detail then. True by default. */
  old?: boolean;
  /** Season and hour of the map (sceneMoment.ts). */
  moment?: string;
  underground?: boolean;
  climate?: string;
  /** What stands in the frame, read in the data of the map (facts.ts). */
  place?: readonly string[];
  /** What the colours of its key mean. */
  colours?: string;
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
  const context = [
    facts.culture && `The town is: ${facts.culture}.`,
    facts.look && `Its architecture: ${facts.look}.`,
    facts.life && `Its objects and daily life, where they suit the season and the hour: ${facts.life}.`,
    facts.climate && `Climate: ${facts.climate}.`,
    facts.moment,
  ]
    .filter(Boolean)
    .join(' ');
  const details = [
    scene.buildings.length &&
      (facts.old === false
        ? 'individual roofs with what this culture puts on them, its own paving, street furniture, signs without writing, vehicles or tools'
        : 'individual roof coverings, stone chimneys on the larger houses, paving and wheel ruts, gardens, wells, barrels, carts and fences'),
    scene.crowns.length && 'leafy crowns with light and depth',
    (scene.rivers.length || scene.waters.length) && 'clear water with a visible bed and soft banks',
    'varied ground cover',
  ].filter((part): part is string => !!part);
  return `Edit the supplied top-down map itself. Repaint this exact place as a finished, richly detailed tabletop battlemap, seen strictly from above (orthographic, no horizon, no perspective). It shows ${listed(seen.length ? seen : ['open country'])}. ${context ? `${context} ` : ''}The frame is ${Math.round(frame.width)} m wide and ${Math.round(frame.height)} m high.
STYLE: ${STYLES[facts.style ?? 'realistic'] ?? STYLES.realistic}.
GEOMETRY IS LOCKED: the result must overlay the source pixel for pixel, at the same width to height ratio. Every building keeps its exact outline, position, orientation and roof ridge; every street, wall, parcel, bank, quay, boat and every single tree crown keeps its exact position and size. Do not crop, zoom, shift, rotate, add or remove anything large.
${scene.opened ? 'HOUSES WITHOUT A ROOF: the source shows some houses cut open, their floors, inner walls, doors and windows drawn. Keep every one of them open: never put a roof back, never move, add or remove an inner wall or a door. Give their floors the material of the place and furnish each room as listed below, leaving the doorways clear.\n' : ''}Within that fixed plan add beautiful detail: ${listed(details)}. ${facts.underground ? 'There is no sky and no sun: a cavern under the ground, lit only by its own lamps, fires and glowing growths.' : facts.moment ? 'The season, the hour and the direction of the light are those of the source, whatever the culture or the style suggests; add no sunset, fog, rain or snow of your own.' : 'Daylight from the upper left with short soft shadows.'} Crisp readable ground everywhere.
No text (remove any label), no grid, no people, no creatures, no smoke, no birds, no user interface, no border.${[
    ...(facts.place ?? []),
    facts.colours &&
      `A SECOND IMAGE, when it is supplied, is a colour-coded key of the first, aligned with it pixel for pixel. It only says WHAT each area is: never paint its flat colours, and give every floor the natural colour of its own material whatever its colour in the key. ${facts.colours}.`,
  ]
    .filter(Boolean)
    .map(block => `\n\n${block}`)
    .join('')}`;
}
