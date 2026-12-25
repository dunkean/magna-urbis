/**
 * What the prompt of a battlemap says of the place, read in the data of the map: a model that sees a pale band between
 * two gardens paints a road, unless it is told of a wall nine metres high. Pure, in English like the rest of the prompt.
 */
import type { Point } from '../../../../rust/bridge/urban';
import { furnitureLines } from './furniture';
import { along, centre, inside, lengthOf, spot, type Place, type PlacedHouse, type PlacedWay } from './place';
import type { Frame } from './scene';

const m = (metres: number): string => `${metres < 10 ? Math.round(metres * 2) / 2 : Math.round(metres)} m`;
const listed = (parts: readonly string[]): string => (parts.length < 2 ? (parts[0] ?? '') : `${parts.slice(0, -1).join(', ')} and ${parts[parts.length - 1]}`);
const plural = (name: string, n: number): string => (n < 2 ? name : /(s|x|ch|sh)$/.test(name) ? `${name}es` : /[^aeiou]y$/.test(name) ? `${name.slice(0, -1)}ies` : `${name}s`);
/** The side of the picture a direction points to. */
export const sideOf = ({ x, y }: Point): string => {
  const across = x < 0 ? 'left' : 'right',
    down = y < 0 ? 'top' : 'bottom',
    lean = Math.abs(x) / (Math.hypot(x, y) || 1);
  return lean > 0.85 ? across : lean < 0.5 ? down : `${down} ${across}`;
};
/** An end of a line: the edge of the picture it leaves by, or its place. */
function end(frame: Frame, p: Point): string {
  const [x, y] = [(p.x - frame.x0) / frame.width, (p.y - frame.y0) / frame.height],
    edge = x < 0.015 ? 'left' : x > 0.985 ? 'right' : y < 0.015 ? 'top' : y > 0.985 ? 'bottom' : undefined;
  return edge ? `the ${edge} edge ${spot(frame, p)}` : spot(frame, p);
}
/** The parts of a line inside the frame. */
function shown(frame: Frame, path: readonly Point[]): Point[][] {
  const parts: Point[][] = [];
  let part: Point[] | undefined;
  const steps = Math.max(1, Math.ceil(lengthOf(path) / Math.max(0.5, Math.min(frame.width, frame.height) / 120)));
  for (let i = 0; i <= steps; i++) {
    const p = along(path, i / steps);
    if (!inside(frame, p)) part = undefined;
    else if (part) part.push(p);
    else parts.push((part = [p]));
  }
  return parts.filter(line => line.length > 1).sort((a, b) => lengthOf(b) - lengthOf(a));
}
const way = (frame: Frame, path: readonly Point[]): string => {
  const by = [0.33, 0.67].map(share => spot(frame, along(path, share))).filter((text, i, all) => all.indexOf(text) === i);
  return `from ${end(frame, path[0])} through ${by.join(' and ')} to ${end(frame, path[path.length - 1])}`;
};

const WALL_NAMES: Record<string, string> = { timber: 'timber palisade of upright logs', 'timber-earth': 'timber palisade on an earth bank', thorn: 'thorn hedge', brick: 'brick rampart', 'rammed-earth': 'rampart of rammed earth', 'earth-stone': 'stone-faced earth rampart' };
const GATE_NAMES: Record<string, string> = {
  timber: 'a timber gate',
  tower: 'a gate tower',
  'twin-tower': 'a gatehouse between two towers',
  bab: 'a massive gatehouse with a bent passage',
  water: 'a water gate over the channel',
  postern: 'a small postern gate',
  ravelin: 'a gate behind its outwork',
};
const COVERS: Record<string, string> = {
  tile: 'clay tiles',
  thatch: 'thatch',
  slate: 'slate',
  shingle: 'wooden shingles',
  stone: 'stone slabs',
  lead: 'sheets of lead',
  earth: 'flat earth terraces',
  plaster: 'flat plastered terraces',
  wood: 'wooden boards',
  timber: 'wooden boards',
  turf: 'turf',
  reed: 'reed',
  bark: 'bark',
  felt: 'felt',
  palm: 'palm leaves',
  copper: 'copper',
};

/** The streets that go through the picture, the widest first; pieces of one street in one line are told once. */
function waysOf(frame: Frame, ways: readonly PlacedWay[]): { path: Point[]; width: number }[] {
  return ways
    .flatMap(({ path, width }) => shown(frame, path).map(part => ({ path: part, width })))
    .filter(({ path, width }) => lengthOf(path) > Math.max(6, 1.5 * width))
    .sort((a, b) => b.width * lengthOf(b.path) - a.width * lengthOf(a.path))
    .filter(({ path }, i, all) => !all.slice(0, i).some(other => same(path, other.path)));
}
/** The same street may come as two records. */
const same = (a: readonly Point[], b: readonly Point[]): boolean => [b, [...b].reverse()].some(other => [0, 0.5, 1].every(share => Math.hypot(along(a, share).x - along(other, share).x, along(a, share).y - along(other, share).y) < 2));
const housesIn = ({ frame, houses }: Place): PlacedHouse[] => houses.filter(({ shapes, plan }) => [...shapes.map(shape => shape.outer), ...(plan ? plan.storeys[0].rooms.map(room => room.outline) : [])].some(ring => inside(frame, centre(ring))));

/** One line per kind of thing that stands in the picture. */
export function placeLines(place: Place): string[] {
  const { frame } = place,
    lines: string[] = [];
  for (const wall of place.walls)
    for (const part of shown(frame, wall.path).slice(0, 2)) {
      const name = wall.style === 'hedge' ? 'thorn hedge' : (WALL_NAMES[wall.material] ?? `${wall.material} rampart`),
        top = wall.toothed ? `show its crenellated parapet along the outer edge, a wall-walk behind it, and the shadow that a ${m(wall.height)} wall casts` : `show its height and the shadow it casts`;
      lines.push(`TOWN WALL: a ${name} ${m(wall.height)} high and ${m(wall.width)} thick. It runs ${way(frame, part)}. The country is on its ${sideOf(wall.outside)} side, the town on the other. It is NOT a road: ${top}. Nobody can walk through it except at a gate.`);
    }
  for (const gate of place.gates.filter(({ at }) => inside(frame, at)))
    lines.push(
      `GATE at ${spot(frame, gate.at)}: ${GATE_NAMES[gate.kind] ?? 'a gatehouse'} ${m(gate.height)} high, built ${gate.kind === 'water' ? 'over the water' : 'over the street, which passes under it'}; its passage is ${m(gate.passage)} wide. Seen from above it shows ${gate.roof ? `a pitched ${gate.roof} roof` : 'a flat, open stone-paved platform behind battlements, WITHOUT any roof'}, not the passage.`,
    );
  for (const [round, roofed] of [
    [true, true],
    [true, false],
    [false, true],
    [false, false],
  ]) {
    const towers = place.towers.filter(tower => tower.round === round && tower.roofed === roofed && inside(frame, tower.at));
    if (!towers.length) continue;
    const high = towers.map(tower => tower.height);
    lines.push(
      `${towers.length > 1 ? `${towers.length} ` : ''}${round ? 'ROUND' : 'SQUARE'} WALL TOWER${towers.length > 1 ? 'S' : ''} at ${listed(towers.slice(0, 8).map(tower => spot(frame, tower.at)))}: ${m(Math.max(...high))} high, part of the wall, ${roofed ? `under a ${round ? 'conical' : 'pointed'} roof` : 'with an open flat platform behind a parapet and no roof'}.`,
    );
  }
  for (const ditch of place.ditches) {
    if (!ditch.shapes.some(shape => shown(frame, [...shape.outer, shape.outer[0]]).length)) continue;
    const size = [ditch.width && `${m(ditch.width)} wide`, ditch.depth && `${m(ditch.depth)} deep`].filter(Boolean).join(' and ');
    lines.push(
      `${ditch.wet ? 'WET MOAT: a channel filled with water' : 'DRY MOAT: a sunken ditch without water'}${size && `, ${size}`}, outside the wall, on its ${sideOf(ditch.outside)} side. It lies lower than the ground: no path runs in it and it is crossed only by a bridge.`,
    );
  }
  const bridges = place.bridges.map(bridge => ({ ...bridge, at: along(bridge.path, 0.5) })).filter(({ at }) => inside(frame, at));
  if (bridges.length)
    lines.push(
      `BRIDGE${bridges.length > 1 ? 'S' : ''} at ${listed(bridges.slice(0, 6).map(({ at, width }) => `${spot(frame, at)}, ${m(width)} wide`))}: the way crosses ${place.ditches.length && !place.rivers.length ? 'the moat' : 'the water or the ditch'} there and nowhere else.`,
    );
  const [river] = waysOf(frame, joined(place.rivers));
  if (river) lines.push(`RIVER about ${m(river.width)} wide: it runs ${way(frame, river.path)}.`);
  const streets = waysOf(frame, place.streets),
    main = streets.filter(({ width }) => width >= (streets[0]?.width ?? 0) * 0.7).slice(0, 3);
  for (const { path, width } of main) lines.push(`STREET ${m(width)} wide, open ground to walk on: it runs ${way(frame, path)}.`);
  const lanes = streets.length - main.length;
  if (lanes > 0) lines.push(`${lanes} narrower ${plural('lane', lanes)} besides.`);
  const houses = housesIn(place);
  if (houses.length) {
    const kinds = new Map<string, number>();
    for (const { name } of houses) kinds.set(name, (kinds.get(name) ?? 0) + 1);
    const named = [...kinds].sort((a, b) => b[1] - a[1]).slice(0, 10),
      floors = houses.map(house => house.floors),
      ridges = houses.map(house => house.ridge),
      covers = [...new Set(houses.filter(house => !house.plan && house.cover).map(house => COVERS[house.cover!] ?? house.cover!))],
      between = (low: number, high: number, unit: string): string => (low === high ? `${low}${unit}` : `${low} to ${high}${unit}`);
    lines.push(
      `${houses.length} ${plural('BUILDING', houses.length).toUpperCase()}: ${listed(named.map(([name, n]) => `${n} ${plural(name.toLowerCase(), n)}`))}; ${between(Math.min(...floors), Math.max(...floors), '')} ${plural('storey', Math.max(...floors))}, tops ${between(Math.round(Math.min(...ridges)), Math.round(Math.max(...ridges)), ' m')} above the ground${covers.length ? `, roofs of ${listed(covers.slice(0, 3))}` : ''}.`,
    );
  }
  const trees = place.crowns.filter(([x, y]) => inside(frame, { x, y })).length;
  if (trees) lines.push(`${trees} ${plural('tree', trees)}.`);
  if (place.fences.some(({ points }) => points.some(p => inside(frame, p)))) lines.push('The thin lines between the yards are low fences and garden walls.');
  return lines;
}
/** The stretches of a river drawn one after the other, as lines. */
function joined(ways: readonly PlacedWay[]): PlacedWay[] {
  const out: PlacedWay[] = [];
  for (const { path, width, rank } of ways) {
    const last = out[out.length - 1],
      tail = last?.path[last.path.length - 1];
    if (tail && Math.hypot(tail.x - path[0].x, tail.y - path[0].y) < 0.5) last.path.push(...path.slice(1));
    else out.push({ path: [...path], width, rank });
  }
  return out;
}

/** The blocks of the prompt of a battlemap: what stands there, then what is inside the open houses. */
export function placeFacts(place: Place): string[] {
  const lines = placeLines(place),
    blocks = lines.length ? [`WHAT STANDS IN THE PICTURE, measured in the map data (positions are % of the width from the left, % of the height from the top):\n${lines.map(line => `- ${line}`).join('\n')}`.slice(0, 2990)] : [];
  return [
    ...blocks,
    ...furnitureLines(
      place,
      housesIn(place).filter(house => house.plan),
    ),
  ];
}
