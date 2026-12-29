import { canPlace, inRoom } from './roomFurnish';
import { manualThreshold } from './pilotThreshold';
import { convexHull, distToSeg } from '../../gen/geo/poly';
import type { FittingKind, PlanDoor, PlanFitting, PlanRoom, PlanWindow } from '../interiors/contract';
import { alongWall, insideRing, wallsOf, type Wall } from '../interiors/walls';
import { delta, dot, fits, isDoor, items, jointOutline, nearestWall, normalOf, openingAt, openingDistance, overlaps, recalculate, roomAt, roomSides, span, splitOutline, step, withoutOpenings, type Opening } from './editGeometry';
import type { EditOptions, EditTool } from './tools';
import type { InteriorPlan, PlanStorey, Point } from './types';

type Refuse = (english: string, french: string) => never;
type Stair = PlanStorey['stairs'][number];
export type Picked = { kind: 'opening'; item: Opening } | { kind: 'furniture'; item: PlanFitting } | { kind: 'stairs'; item: Stair };

const DRAG = 0.1;
export const WALL_PICK = 0.85;
const CORNER = 0.055;
const STAIR_LENGTH = 3;
const STAIR_WIDTH = 1.05;
const CLEAR = 0.42;
const THIN = new Set<FittingKind>(['path', 'rug', 'sand']);
const SIZE: Partial<Record<FittingKind, readonly [number, number]>> = {
  bed: [2.05, 0.98],
  table: [1.65, 0.85],
  desk: [1.3, 0.65],
  shelf: [1.55, 0.36],
  bench: [1.65, 0.48],
  counter: [2, 0.62],
  stool: [0.45, 0.45],
  chest: [0.88, 0.5],
  barrel: [0.68, 0.68],
  workbench: [1.65, 0.72],
  stall: [2.42, 1.32],
  rug: [2.1, 1.48],
  altar: [1.6, 0.8],
  fire: [0.88, 0.76],
  tree: [1.85, 1.85],
};

function rect(p: Point, axis: Point, length: number, width: number): Point[] {
  const side = normalOf(axis);
  return [step(step(p, axis, -length / 2), side, -width / 2), step(step(p, axis, length / 2), side, -width / 2), step(step(p, axis, length / 2), side, width / 2), step(step(p, axis, -length / 2), side, width / 2)];
}

const movedStair = (item: Stair, by: Point): Stair => ({ outline: item.outline.map(p => step(p, by)), foot: step(item.foot, by), head: step(item.head, by) });
const sameFlight = (a: Stair, b: Stair): boolean => span(a.foot, b.foot) < 0.02 && span(a.head, b.head) < 0.02;

export function pickPlanItem(storey: PlanStorey, at: Point): Picked | undefined {
  const openings = items(storey),
    opening = openings.find(item => openingDistance(item, at) < 0.18);
  if (opening) return { kind: 'opening', item: opening };
  const furnishing = [...(storey.furniture ?? [])].reverse().find(item => insideRing(item.outline, at));
  if (furnishing) return { kind: 'furniture', item: furnishing };
  const stair = storey.stairs.find(item => insideRing(item.outline, at));
  if (stair) return { kind: 'stairs', item: stair };
  const near = openings
    .map(item => ({ item, distance: openingDistance(item, at) }))
    .filter(x => x.distance < 0.45)
    .sort((a, b) => a.distance - b.distance)[0];
  if (near) return { kind: 'opening', item: near.item };
}

const removeOpening = (storey: PlanStorey, item: Opening): PlanStorey => (isDoor(item) ? { ...storey, doors: storey.doors.filter(door => door !== item) } : { ...storey, windows: storey.windows.filter(window => window !== item) });

function placeOpening(storey: PlanStorey, item: Opening, wallAt: Point, requireOuter: boolean | undefined, refuse: Refuse): PlanStorey {
  const width = item.width;
  if (!Number.isFinite(width) || width < 0.25) refuse('Set an opening width of at least 0.25 m.', 'Indiquez une largeur d’ouverture d’au moins 0,25 m.');
  const guided = import.meta.env.VITE_ATELIER_PILOT === '1' && storey.pilotAccess && isDoor(item);
  const walls = guided ? wallsOf(storey) : withoutOpenings(storey);
  const hint = guided ? manualThreshold(storey, walls, wallAt, width, WALL_PICK, requireOuter === false) : undefined;
  if (guided && !hint) refuse('Choose a wall between rooms or on the facade.', 'Visez un mur entre pièces ou une façade.');
  if (hint && !hint.candidate) refuse('No clear threshold at this width. Move along the wall or clear the doorway.',
    'Seuil encombré ou trop étroit. Décalez la porte sur ce mur ou dégagez le passage.');
  const found = hint?.candidate
    ? { wall: hint.wall, along: dot(delta(hint.candidate.at, hint.wall.a), hint.wall.along) }
    : nearestWall(walls, wallAt, wall => wall.length >= width + 2 * CORNER && (requireOuter === undefined || wall.outer === requireOuter), WALL_PICK);
  if (!found) refuse('Choose a wall with enough space for this opening.', 'Choisissez un mur assez long pour cette ouverture.');
  const { wall, along } = found,
    offset = Math.max(width / 2 + CORNER, Math.min(wall.length - width / 2 - CORNER, along)),
    at = alongWall(wall, offset);
  const collides = items(storey).some(other => {
    const distance = Math.abs(dot(delta(other.at, wall.a), wall.inward)),
      position = Math.abs(dot(delta(other.at, at), wall.along));
    return distance < 0.09 && Math.abs(dot(other.along, wall.along)) > 0.9 && position < (other.width + width) / 2 + CORNER;
  });
  if (collides) refuse('This opening overlaps another opening.', 'Cette ouverture chevauche une autre ouverture.');
  const placed = openingAt(item, storey.rooms, wall, offset);
  if (!placed) refuse('The adjacent rooms could not be found.', 'Les pièces adjacentes sont introuvables.');
  if (isDoor(placed)) {
    if (import.meta.env.VITE_ATELIER_PILOT === '1' && storey.pilotAccess && wall.outer
      && (placed.pilotCourt || storey.doors.some(d => d.pilotCourt) || storey.doors.some(d=>d.front))) {
      // Re-evaluate the *new* face of a moved door. A backyard service
      // exit is not a public route just because it used to face the court.
      const envelope = convexHull(storey.rooms.flatMap(r => r.outline));
      const owner = placed.rooms[0];
      const separate = storey.rooms.length > 1 && !walls.some(w => !w.outer && !w.loose && roomSides(storey.rooms,w).includes(owner));
      if (separate || ((placed.pilotCourt || storey.doors.some(d => d.pilotCourt)) && insideRing(envelope, alongWall(wall, offset, -0.36)))) placed.pilotCourt = true;
      else delete placed.pilotCourt;
    }
    return { ...storey, doors: [...storey.doors, placed] };
  }
  return { ...storey, windows: [...storey.windows, placed] };
}

interface WallMove {
  wall: Wall;
  by: Point;
}

/** Preserve existing openings through topology changes, then recover their room indexes from the wall the plan actually draws. */
export function redraw(storey: PlanStorey, rooms: PlanRoom[], refuse: Refuse, joined?: [number, number], moved?: WallMove): PlanStorey {
  const changed: PlanStorey = { ...storey, rooms, doors: [], windows: [] },
    walls = withoutOpenings(changed),
    before = withoutOpenings(storey);
  for (const item of items(storey)) {
    if (joined && isDoor(item) && item.rooms[1] !== null && joined.includes(item.rooms[0]) && joined.includes(item.rooms[1])) continue;
    const wasOuter = !isDoor(item) || item.rooms[1] === null;
    const canHang = (wall: Wall) => wall.outer === wasOuter && Math.abs(dot(item.along, wall.along)) > 0.98;
    const old = nearestWall(before, item.at, canHang, 0.35),
      follows = moved && old && !wasOuter && distToSeg(item.at, moved.wall.a, moved.wall.b) < 0.08 && Math.abs(dot(item.along, moved.wall.along)) > 0.98,
      at = follows && moved ? step(item.at, moved.by) : item.at,
      max = old ? Math.max(0.08, span(item.at, alongWall(old.wall, old.along)) + 0.005) : 0.08,
      found = nearestWall(walls, at, canHang, max);
    if (!found) refuse('The change would remove the wall of an opening. Move or erase it first.', 'Cette modification supprimerait le mur d’une ouverture. Déplacez ou effacez-la d’abord.');
    const clearance = Math.min(found.along, found.wall.length - found.along);
    const previous = old ? Math.min(old.along, old.wall.length - old.along) : item.width / 2;
    if (clearance + 0.015 < Math.min(item.width / 2, previous)) refuse('The new partition meets an opening. Move the opening first.', 'La nouvelle cloison rejoint une ouverture. Déplacez d’abord l’ouverture.');
    const placed = openingAt(item, rooms, found.wall, found.along);
    if (!placed) refuse('The new wall leaves an opening without a room.', 'Une ouverture n’est plus rattachée à une pièce.');
    if (isDoor(placed)) changed.doors.push(placed);
    else changed.windows.push(placed);
  }
  for (const { outline } of [...(storey.furniture ?? []), ...storey.hearths, ...storey.stairs]) {
    if (!fits(changed, outline) && fits(storey, outline)) refuse('The partition crosses a stair or fitting. Move it first.', 'La cloison traverse un escalier ou du mobilier. Déplacez-le d’abord.');
  }
  return { ...changed, rooms: recalculate(changed, walls) };
}

function checkFurnishing(storey: PlanStorey, item: PlanFitting, refuse: Refuse, original?: PlanFitting): void {
  if (!fits(storey, item.outline)) refuse('The fitting must fit inside the room.', 'Le mobilier doit tenir dans la pièce.');
  if (!THIN.has(item.kind) && [...storey.stairs, ...storey.hearths].some(other => overlaps(item.outline, other.outline))) refuse('The fitting overlaps a stair or hearth.', 'Le mobilier chevauche un escalier ou un foyer.');
  const room = storey.rooms.findIndex((_, i) => inRoom(storey, i, item));
  if (room >= 0 && !canPlace(storey, room, item, original)) refuse('Keep furniture clear of walls, openings and other objects.', 'Dégagez les murs, les ouvertures et les autres objets.');
}

function checkStair(storey: PlanStorey, item: Stair, refuse: Refuse): void {
  if (!fits(storey, item.outline) || roomAt(storey.rooms, item.foot) < 0 || roomAt(storey.rooms, item.head) < 0) refuse('The stair and its landings must fit on both storeys.', 'L’escalier et ses accès doivent tenir sur les deux niveaux.');
  const furniture = (storey.furniture ?? []).filter(x => !THIN.has(x.kind));
  if ([...storey.stairs, ...storey.hearths, ...furniture].some(other => overlaps(item.outline, other.outline))) refuse('The stair needs a clear space on each storey.', 'L’escalier a besoin d’un espace libre sur chaque niveau.');
}

export function editPlan(plan: InteriorPlan, level: number, tool: EditTool, from: Point, to: Point, opts: EditOptions): InteriorPlan {
  const refuse: Refuse = (english, french) => {
    throw new Error(opts.french ? french : english);
  };
  if (![from.x, from.y, to.x, to.y].every(Number.isFinite)) refuse('Use a point on the plan.', 'Choisissez un point du plan.');
  const storey = plan.storeys[level];
  if (!storey) refuse('Generate a plan for this storey first.', 'Générez d’abord le plan de ce niveau.');
  const storeys = [...plan.storeys],
    rooms = [...storey.rooms],
    a = roomAt(rooms, from),
    b = roomAt(rooms, to),
    write = (current: PlanStorey): InteriorPlan => {
      storeys[level] = current;
      return { ...plan, storeys };
    };
  const travel = span(from, to);

  if (tool === 'room') {
    if (a < 0) refuse('Select a room inside the level.', 'Sélectionnez une pièce dans ce niveau.');
    rooms[a] = { ...rooms[a], kind: opts.room, purpose: opts.purpose };
    return write({ ...storey, rooms });
  }

  if (tool === 'split') {
    if (travel < DRAG) refuse('Drag across a room to draw the partition.', 'Tracez une ligne en travers de la pièce pour placer la cloison.');
    const axis = step({ x: 0, y: 0 }, delta(to, from), 1 / travel),
      mid = step(from, axis, travel / 2),
      target = a >= 0 ? a : roomAt(rooms, mid) >= 0 ? roomAt(rooms, mid) : b;
    if (target < 0) refuse('Drag across a room to draw the partition.', 'Tracez une ligne en travers de la pièce pour placer la cloison.');
    const old = rooms[target],
      outlines = splitOutline(old.outline, from, axis, mid);
    if (!outlines) refuse('The partition must divide the room into two usable spaces.', 'La cloison doit diviser la pièce en deux espaces utilisables.');
    rooms[target] = { ...old, outline: outlines[0] };
    rooms.push({ ...old, outline: outlines[1], zone: undefined });
    return write(redraw(storey, rooms, refuse));
  }

  if (tool === 'merge') {
    if (a < 0 || b < 0 || a === b) refuse('Drag from one room into a neighboring room.', 'Glissez d’une pièce vers une pièce voisine.');
    const adjacent = withoutOpenings(storey).some(wall => {
      const pair = roomSides(rooms, wall);
      return !wall.outer && pair.includes(a) && pair.includes(b);
    });
    if (!adjacent) refuse('The rooms need a shared partition.', 'Les deux pièces doivent partager une cloison.');
    const outline = jointOutline(rooms[a], rooms[b]);
    if (!outline) refuse('The merged room must form one outline without a hole.', 'La pièce fusionnée doit former un seul contour sans trou.');
    rooms[a] = { ...rooms[a], outline };
    rooms.splice(b, 1);
    return write(redraw(storey, rooms, refuse, [a, b]));
  }

  if (tool === 'wall') {
    const walls = withoutOpenings(storey);
    const found = nearestWall(walls, from, wall => !wall.outer, WALL_PICK);
    if (!found) refuse('Drag an interior partition to move it.', 'Glissez une cloison intérieure pour la déplacer.');
    const { wall } = found,
      [inside, outside] = roomSides(rooms, wall),
      distance = dot(delta(to, from), wall.inward);
    if (inside < 0 || outside < 0 || inside === outside || Math.abs(distance) < DRAG) refuse('Drag the partition across one of its rooms.', 'Glissez la cloison vers l’une des pièces.');
    const bent = walls.some(other => {
      if (other.outer || other === wall) return false;
      const pair = roomSides(rooms, other);
      return pair.includes(inside) && pair.includes(outside) && Math.abs(dot(delta(other.a, wall.a), wall.inward)) + Math.abs(dot(delta(other.b, wall.a), wall.inward)) > 0.025;
    });
    if (bent) refuse('Only a straight shared partition can be moved in one gesture.', 'Seule une cloison commune rectiligne peut être déplacée en un geste.');
    const joined = jointOutline(rooms[inside], rooms[outside]);
    if (!joined) refuse('This partition cannot move within a single outline.', 'Cette cloison ne peut pas se déplacer dans un contour unique.');
    const by = step({ x: 0, y: 0 }, wall.inward, distance),
      origin = step(wall.a, by),
      outlines = splitOutline(joined, origin, wall.along, step(alongWall(wall, found.along), by));
    if (!outlines) refuse('Keep the partition within the two rooms.', 'Gardez la cloison à l’intérieur des deux pièces.');
    const positive = outlines[0].some(p => dot(delta(p, origin), wall.inward) > 1e-6);
    rooms[inside] = { ...rooms[inside], outline: outlines[positive ? 0 : 1] };
    rooms[outside] = { ...rooms[outside], outline: outlines[positive ? 1 : 0] };
    return write(redraw(storey, rooms, refuse, undefined, { wall, by }));
  }

  if (tool === 'door' || tool === 'window') {
    const fields = { at: from, along: { x: 0, y: 0 }, width: opts.width };
    const item: PlanDoor | PlanWindow = tool === 'door' ? { ...fields, rooms: [-1, null], front: level === (plan.ground ?? 0) && !storey.doors.some(door => door.front) } : { ...fields, room: -1 };
    const cellar = level < (plan.ground ?? 0);
    if (cellar && tool === 'window') refuse('Cellars have no exterior windows.', 'Pas de fenêtre extérieure en sous-sol.');
    return write(placeOpening(storey, item, from, cellar ? false : tool === 'window' ? true : undefined, refuse));
  }

  if (tool === 'furniture' || tool === 'stairs') {
    if (!Number.isFinite(opts.angle)) refuse('Use an angle in degrees.', 'Indiquez un angle en degrés.');
    const angle = ((opts.angle % 360) * Math.PI) / 180,
      axis = { x: Math.cos(angle), y: Math.sin(angle) };
    if (tool === 'furniture') {
      const [length, width] = SIZE[opts.furniture] ?? [0.85, 0.85],
        item = { kind: opts.furniture, pinned: true, outline: rect(from, axis, length, width) };
      checkFurnishing(storey, item, refuse);
      return write({ ...storey, furniture: [...(storey.furniture ?? []), item] });
    }
    const next = storeys[level + 1];
    if (!next) refuse('Choose a storey below the one the stair reaches.', 'Choisissez un niveau situé sous celui que dessert l’escalier.');
    const stair = { outline: rect(from, axis, STAIR_LENGTH, STAIR_WIDTH), foot: step(from, axis, -STAIR_LENGTH / 2 - CLEAR), head: step(from, axis, STAIR_LENGTH / 2 + CLEAR) };
    checkStair(storey, stair, refuse);
    checkStair(next, stair, refuse);
    storeys[level + 1] = { ...next, stairs: [...next.stairs, stair] };
    return write({ ...storey, stairs: [...storey.stairs, stair] });
  }

  const picked = pickPlanItem(storey, from);
  if (!picked) refuse('Select an opening, a stair, or a fitting.', 'Sélectionnez une ouverture, un escalier ou du mobilier.');
  if (tool === 'move' && travel < DRAG) refuse('Drag the selected item to its new position.', 'Glissez l’élément sélectionné vers sa nouvelle position.');
  const by = delta(to, from);
  if (picked.kind === 'opening') {
    const rest = removeOpening(storey, picked.item);
    return write(tool === 'erase' ? rest : placeOpening(rest, picked.item, step(picked.item.at, by), isDoor(picked.item) ? undefined : true, refuse));
  }
  if (picked.kind === 'furniture') {
    const item = picked.item,
      furniture = (storey.furniture ?? []).filter(x => x !== item);
    if (tool === 'move') {
      const moved = { ...item, pinned: true, outline: item.outline.map(p => step(p, by)) };
      checkFurnishing(storey, moved, refuse, item);
      const slot = storey.furniture?.indexOf(item) ?? 0;
      furniture.splice(slot, 0, moved);
    }
    return write({ ...storey, furniture });
  }

  const stair = picked.item,
    moved = tool === 'move' ? movedStair(stair, by) : undefined;
  let low = level,
    high = level;
  while (low > 0 && storeys[low - 1].stairs.some(item => sameFlight(stair, item))) low--;
  while (storeys[high + 1]?.stairs.some(item => sameFlight(stair, item))) high++;
  for (let s = low; s <= high; s++) {
    const here = storeys[s],
      rest = { ...here, stairs: here.stairs.filter(item => !sameFlight(stair, item)) };
    if (moved) checkStair(rest, moved, refuse);
    storeys[s] = moved ? { ...rest, stairs: [...rest.stairs, moved] } : rest;
  }
  return { ...plan, storeys };
}
