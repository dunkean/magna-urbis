import { disposition } from './sitePlots';
import { bbox } from '../../gen/core/geom';
import { Rng } from '../../gen/core/rng';
import { familyOf } from '../interiors/families';
import { level, part } from './document';
import { area, polygon, rectangle } from './geometry';
import { habitat } from './habitat';
import { clip } from './planFootprint';
import { stackFlights } from './treeHabitat';
import type { Design, Level, Part, PlanStorey, Point, Roof } from './types';

// Deliberately narrow: the other native workshops, markets, hostels and
// civic buildings keep their own equipment, massing and solver recipes.
const roles = new Set([
  'military_barracks',
  'civic.vertical-farm',
  'cultivation',
  'spore-farm',
  'civic.library',
  'library',
  'monastic_scriptorium',
  'monastery_guesthouse',
  'public_guesthouse',
  'waystation',
  'commerce.department-store',
  'commerce.office-block',
  'farm_steward',
  'elite.manor',
  'manor',
  'civic.power-plant.atomic',
  'civic.longhall',
  'commerce.bank',
  'porter_shelter',
  'civic.theatre',
  'theatre',
  'civic.vault',
  'tannery',
  'wool_washing_house',
  'craft.sawmill',
  'mechanical_sawmill',
  'rural.sawmill',
  'fish_smokehouse',
  'wine_press_house',
  'woodcarver_workshop',
]);

// Give single-bay services a choice of work courts without replacing
// their room generator. Keep specialised city buildings on their own path.
const courts = new Set([
  'cliff_monastery',
  'rural.cliff-monastery',
  'worship.monastery',
  'monastic_cloister',
  'monastic_main_sanctuary',
  'hermitage',
  'rural.hermitage',
  'worship.synagogue',
  'vault',
  'court_house',
  'public_latrine',
  'monastic_dormitory',
  'civic.townhall',
  'customs_house',
  'storage.qollqa',
  'net_loft',
  'arcane_reagent_store',
  'sea_port_warehouse',
  'fish_market_hall',
  'arcane_energy_house',
  'smith_toolshop',
  'craft.dyer',
  'dyehouse',
  'craft.fullonica',
  'fulling_workshop',
  'ore_washing_house',
  'public_washhouse',
  'craft.tannery',
  'bakehouse',
  'communal_oven_house',
  'cook-house',
  'kitchen',
  'monastic_refectory',
  'temple_kitchen',
  'bark_processing_shed',
  'brick_drying_shed',
  'candlemaker_shop',
  'dairy_house',
  'drow_silk_workshop',
  'eel_processing_house',
  'fish_salting_house',
  'glasshouse',
  'goblin_sorting_hall',
  'hop_drying_house',
  'mat_weaving_house',
  'mine_winch_house',
  'mint_workshop',
  'oil_press_house',
  'ore_crushing_house',
  'quarry_crane_house',
  'rafting_shed',
  'rural.bloomery',
  'rural.brickworks',
  'rural.minehead',
  'saddler_shop',
  'salt_boiling_house',
  'shipwright_workshop',
  'skin_curing_shed',
  'sugarcane_press',
  'tailor_shop',
  'tileworks',
  'town_maintenance_shed',
  'woodcutters_workshop',
]);

type Use = 'hall' | 'aisle' | 'end' | 'porch';
const round = (n: number) => Math.round(n * 1000) / 1000;

/** Floor ranges in plot metres. A common street hall serves every wing,
 * and is wide enough for a stair when a quieter upper floor is needed. */
export function serviceEstate(role: string, culture: string, width: number, depth: number, wealth: number, seed: number): { levels: Level[]; entrance: Point } | undefined {
  if ((!roles.has(role) && !courts.has(role)) || width < 9 || depth < 13) return;
  const family = familyOf(role),
    h = habitat(culture, wealth);
  const lodging = family === 'lodging' || family === 'barracks';
  const workshop = family === 'works' || family === 'wash';
  const theatre = family === 'theatre',
    growing = family === 'growing',
    plant = family === 'power';
  const treasury = family === 'vault' || role === 'commerce.bank';
  const abbey = family === 'monastery',
    cliff = role.includes('cliff');
  const library = family === 'library',
    manor = family === 'palace';
  const porter = role === 'porter_shelter',
    elf = culture === 'elven';
  const publicHall = theatre || role === 'civic.longhall' || family === 'market';
  const rng = new Rng('estate/' + role + '/' + culture + '/' + seed);
  const phase = new Rng('estate/' + role + '/' + culture).int(0, 6);
  // Rotate a complete repertoire through consecutive draws. Dimensions,
  // wealth and roof rolls do not consume the choice of disposition.
  const layout = courts.has(role) ? (phase + disposition(role, culture, seed)) % 7 : (phase + (seed % 7)) % 7;
  const scale = 0.81 + h.wealth * 0.12 + rng.range(0, 0.07);
  const w = Math.min(width, Math.max(9, Math.min(width, porter ? 13 : plant ? 53 : workshop ? 22 : 34) * scale));
  const yard = lodging && depth >= 19 ? 4.5 : 0;
  const d = Math.min(depth - yard, Math.max(13, Math.min(depth - yard, porter ? 16 : plant ? 62 : workshop ? 26 : 40) * scale));
  const facing = rng.chance(0.5) ? 1 : -1;
  const point = (x: number, y: number): Point => ({ x: round((x - w / 2) * facing) || 0, y: round(depth / 2 - y) });
  const upper = (abbey && role !== 'monastic_cloister') || role === 'court_house' || role === 'civic.townhall' || lodging || library || manor || family === 'office' || family === 'market' || role === 'civic.vertical-farm';
  const pitch = h.row || h.communal ? 44 : rng.int(27, 38);
  const parts: Part[] = [];
  let entrance = point(w / 2, 0);

  function bay(left: number, front: number, right: number, back: number, use: Use, apse = false) {
    // Chamfer the free end only. The full chord at the other end carries
    // the connecting doorway, even on a nine-metre workshop plot.
    const tip = Math.min((right - left) * 0.23, (back - front) * 0.28);
    const rear = apse ? [point(right, back - tip), point(right - tip, back), point(left + tip, back), point(left, back - tip)] : [point(right, back), point(left, back)];
    const p = part(polygon([point(left, front), point(right, front), ...rear]));
    const hall = use === 'hall',
      end = use === 'end',
      aisle = use === 'aisle';
    let roof: Roof = h.dry ? 'flat' : elf && (apse || hall) ? 'dome' : h.court || manor ? 'hip' : 'gable';
    let angle = pitch;
    if (abbey) {
      if (end) {
        roof = h.dry ? 'dome' : elf ? 'cone' : 'gable';
        p.extra = cliff ? 11 : role === 'monastic_cloister' ? 2 : 5;
        angle = 48;
      } else if (hall) {
        roof = h.dry ? 'flat' : 'hip';
        angle = 28;
      } else {
        roof = h.dry ? 'flat' : 'hip';
        angle = 25;
      }
    } else if (family === 'church' && end) {
      roof = h.dry || role === 'worship.synagogue' ? 'dome' : 'hip';
      p.extra = role === 'worship.synagogue' ? 4 : 1;
    } else if (role === 'public_latrine') {
      p.windows = 'none';
      roof = h.dry ? 'flat' : hall ? 'hip' : 'shed';
      angle = 18;
    } else if (role === 'civic.townhall') {
      roof = end ? (h.dry ? 'dome' : 'pyramid') : hall ? 'hip' : roof;
      if (end) {
        p.extra = 9 + wealth * 6;
        angle = 55;
      }
      if (hall) p.windows = 'more';
    } else if (family === 'kitchen' && end) {
      roof = h.dry ? 'dome' : 'hip';
      p.extra = 2;
    } else if (plant) {
      roof = end ? 'dome' : hall ? 'barrel' : 'flat';
      p.coverMaterial = end ? 'metal' : 'zinc';
      p.extra = end ? 11 : hall ? 5 : 1;
    } else if (growing) {
      roof = aisle ? 'shed' : 'barrel';
      angle = aisle ? 18 : 32;
      // Mushroom beds occupy shaded ranges, seedlings need light.
      if (role !== 'spore-farm') p.coverMaterial = 'glass';
      else p.windows = 'none';
    } else if (treasury && end) {
      roof = elf || h.dry ? 'dome' : 'barrel';
      p.windows = 'none';
      p.extra = 1.4;
    } else if (theatre && (hall || end)) {
      roof = hall ? (h.dry ? 'dome' : 'barrel') : h.dry ? 'flat' : 'hip';
      p.extra = hall ? 3.2 : 5;
    } else if (workshop) {
      if (aisle || use === 'porch') roof = h.dry ? 'flat' : 'shed';
      if (hall) p.extra = family === 'wash' ? 1 : 2;
      if (end && role === 'fish_smokehouse') {
        p.extra = 3.5;
        p.windows = 'none';
      }
      if (family === 'wash' || /sawmill/.test(role)) p.windows = 'more';
      if (roof === 'shed') angle = 17;
    } else if (use === 'porch') {
      roof = h.dry ? 'tent' : 'shed';
      angle = 20;
    } else if (end && (manor || library)) {
      roof = h.dry ? 'dome' : elf ? 'cone' : 'hip';
      p.extra = manor ? 1.8 : 1;
    } else if (hall && publicHall && !upper) p.extra = 2.5;
    else if (aisle && !h.dry && !lodging) {
      roof = 'shed';
      angle = 19;
    }
    if (library && !aisle) p.windows = 'more';
    if (roof === 'flat' && h.dry && !p.coverMaterial) p.coverMaterial = 'plaster';
    p.roof = roof;
    p.pitch = roof === 'flat' ? 0 : angle;
    parts.push(p);
  }

  // Theatres reserve most of the depth for the auditorium, workshops
  // leave a loading yard. A porter works in a small lodge on a large lot.
  const front = Math.min(d - 6, Math.max(6, d * (abbey ? 0.27 : theatre ? 0.57 : workshop ? 0.42 : lodging ? 0.45 : rng.range(0.4, 0.53))));
  const wing = Math.min((w - 2.7) / 2, Math.max(3, w * (abbey ? 0.205 : h.court ? 0.29 : 0.325)));
  const end = d - Math.min((d - front) * 0.49, Math.max(3.1, d * 0.25));
  const porch = Math.min(3.5, d * 0.18);
  const inset = Math.min(w * 0.22, 4);
  if (abbey) {
    // The chapter house faces the entrance. Both side galleries terminate
    // on it. The long back range can be reached from either gallery.
    const k = disposition(role, culture, seed);
    const gate = k === 1 || k === 4 ? porch : 0;
    const nave = k === 0 ? 0 : Math.min(d * 0.245, 8);
    const inner = d - nave;
    const edge = inner - Math.min((inner - front) * 0.46, 6);
    bay(0, gate, w, front, 'hall');
    bay(0, front, wing, edge, 'aisle');
    bay(w - wing, front, w, edge, 'aisle');
    if (k === 2 || k === 4) bay((w - wing * 0.6) / 2, front, (w + wing * 0.6) / 2, edge, 'aisle');
    bay(0, edge, w, inner, 'aisle');
    if (nave) {
      const offset = k === 1 ? 0 : k === 3 ? w * 0.44 : w * 0.22;
      bay(offset, inner, offset + w * 0.56, d, 'end', k !== 4);
      if (k === 3) bay(0, inner, wing, d, 'end');
    }
    if (gate) bay(inset, 0, w - inset, gate, 'porch');
  } else
    switch (layout) {
      case 0: // Cross hall and axial rear range.
        bay(0, 0, w, front, 'hall');
        bay(inset, front, w - inset, d, 'end');
        break;
      case 1: // Street porch, transverse hall, side service yard.
        bay(0, porch, w, front + porch, 'hall');
        bay(0, front + porch, w * 0.58, d, 'end');
        bay(inset, 0, w - inset, porch, 'porch');
        break;
      case 2: // Two wings enclosing an open rear court.
        bay(0, 0, w, front, 'hall');
        bay(0, front, wing, d, 'aisle', true);
        bay(w - wing, front, w, d, 'aisle', true);
        break;
      case 3: // Enclosed light court with a rear cross-range.
        bay(0, 0, w, front, 'hall');
        bay(0, front, wing, end, 'aisle');
        bay(w - wing, front, w, end, 'aisle');
        bay(0, end, w, d, 'end');
        break;
      case 4: // Two unequal working aisles extending the main hall.
        bay(0, 0, w, front, 'hall');
        bay(0, front, w * 0.59, d, 'end', true);
        bay(w * 0.59, front, w, d - (d - front) * 0.34, 'aisle');
        break;
      case 5: // Separate covered entrance and a pair of opposed rear ranges.
        bay(0, porch, w, front + porch, 'hall');
        bay(inset, 0, w - inset, porch, 'porch');
        bay(0, front + porch, wing, d, 'end', true);
        bay(w - wing, front + porch, w, d, 'aisle');
        break;
      default: // Recessed entrance court in front of a deep principal room.
        bay(0, d - front, w, d, 'hall', true);
        bay(0, 0, wing, d - front, 'aisle');
        entrance = point((w + wing) / 2, d - front);
    }

  const ground = level(parts, plant ? 6 : theatre || publicHall ? 4.4 : workshop ? 4 : porter ? 2.9 : 3.4);
  if (plant) ground.wallMaterial = 'concrete';
  if (treasury) ground.wallMaterial = 'stone';
  const levels = [ground];
  if (upper) {
    // Stack only on the broad street range. Its whole footprint is common
    // to both plans, leaving room for a flight and both clear landings.
    const floors = abbey ? (cliff ? 3 : 1) : role === 'civic.vertical-farm' ? rng.int(2, 4) : h.wealth > 0.75 && !manor && rng.chance(0.5) ? 2 : 1;
    for (let i = 0; i < floors; i++) {
      const room = part(structuredClone(parts[0]), parts[0]);
      const l = level([room], growing ? 3.9 : 3.1);
      levels.push(l);
    }
  }
  return { levels, entrance };
}

function flatEdges({ outer }: Part) {
  return outer.flatMap((p, i) => {
    const q = outer[(i + 1) % outer.length];
    return p.y === q.y ? [{ y: p.y, lo: Math.min(p.x, q.x), hi: Math.max(p.x, q.x) }] : [];
  });
}

function opening(parts: Part[], index: number) {
  // Always prefer the common hall. Only the far side of the enclosed
  // courtyard needs a gallery down one of the two lateral ranges.
  for (let i = 0; i < index; i++) {
    for (const a of flatEdges(parts[i]))
      for (const b of flatEdges(parts[index])) {
        const lo = Math.max(a.lo, b.lo),
          hi = Math.min(a.hi, b.hi);
        if (a.y === b.y && hi - lo >= 1.8) return { i, at: { x: (lo + hi) / 2, y: a.y }, span: hi - lo };
      }
  }
}

function blankFloor(): PlanStorey {
  return { checkedAccess: true, rooms: [], doors: [], windows: [], stairs: [], hearths: [] };
}

/** Route through the common hall, keeping private and working rooms as
 * destinations. Hand edits and other building types retain the MU solver. */
export function serviceFloors(d: Design): PlanStorey[] | undefined {
  const family = familyOf(d.role),
    entry = d.entrance;
  const dedicated = roles.has(d.role) && ['works', 'theatre', 'palace', 'barracks'].includes(family);
  const extended = d.variant === 'auto' && courts.has(d.role) && ['works', 'latrine', 'monastery', 'church', 'vault', 'store'].includes(family);
  if (!(dedicated || extended) || d.basements || !entry) return;
  const parts = d.levels[0]?.parts;
  if (!parts || parts.length < 2 || parts.length > (family === 'monastery' ? 8 : 4) || d.levels.some(l => l.fixed || l.layout || l.extend || l.looseWalls?.length || l.parts.some(p => p.holes.length || ![4, 6].includes(p.outer.length)))) return;
  const front = parts.findIndex(p => bbox(p.outer).maxY === entry.y && flatEdges(p).some(e => e.y === entry.y && entry.x >= e.lo + 0.8 && entry.x <= e.hi - 0.8));
  if (front < 0) return;
  const ground = blankFloor();
  ground.doors.push({ at: { ...entry }, along: { x: 1, y: 0 }, width: 1.3, rooms: [front, null], front: true });
  for (const [body, p] of parts.entries()) {
    ground.rooms.push({ body, kind: !body ? 'hall' : body === front ? 'porch' : 'store', outline: structuredClone(p.outer), area: area(p) });
    if (!body) continue;
    const seam = opening(parts, body);
    if (!seam) return;
    if (seam.i) ground.rooms[seam.i].kind = 'gallery';
    ground.doors.push({ at: seam.at, along: { x: 1, y: 0 }, width: 1.35, rooms: [seam.i, body], front: false });
  }
  const wings = ground.rooms.filter(r => r.kind === 'store').sort((a, b) => b.area - a.area);
  if (family === 'monastery') {
    // Close the loop along the rear gallery, preserving both routes.
    const rear = parts.findIndex((p, i) => i > 1 && bbox(p.outer).maxX === bbox(parts[0].outer).maxX && bbox(p.outer).minX === bbox(parts[0].outer).minX);
    if (rear < 3) return;
    for (let i = 1; i < rear; i++) {
      ground.rooms[i].kind = 'gallery';
      if (ground.doors[rear].rooms[0] === i) continue;
      const seam = opening([parts[i], parts[rear]], 1);
      if (!seam) return;
      ground.doors.push({ at: seam.at, along: { x: 1, y: 0 }, width: 1.35, rooms: [i, rear], front: false });
    }
    ground.rooms[rear].kind = 'gallery';
    if (ground.rooms[rear + 1] && rear + 1 !== front) ground.rooms[rear + 1].kind = 'choir';
    if (ground.rooms[rear + 2] && rear + 2 !== front) ground.rooms[rear + 2].kind = 'cell';
  } else if (!wings.length) return;
  else if (family === 'latrine') {
    for (const wing of wings) wing.kind = 'privy';
  } else if (family === 'church') {
    wings[0].kind = d.role === 'worship.synagogue' ? 'parlour' : 'cell';
  } else if (family === 'store') {
    ground.rooms[0].kind = 'gallery';
  } else if (family === 'vault') {
    ground.rooms[0].purpose = 'guardroom';
  } else if (family === 'theatre') {
    // The proscenium must face the audience, even with a backstage range
    // across the light court which can be larger than either side wing.
    const stage = wings.find(r => ground.doors[r.body].rooms[0] === 0);
    if (!stage) return;
    stage.kind = 'stage';
    ground.doors[stage.body].width = opening(parts, stage.body)!.span - 0.8;
  } else if (family === 'works') wings[0].kind = 'workshop';
  else if (family === 'palace') {
    ground.rooms[0].purpose = 'reception';
    wings[0].kind = 'kitchen';
    if (wings[1]) wings[1].kind = 'parlour';
  } else {
    ground.rooms[0].purpose = 'guardroom';
    wings[0].purpose = 'armoury';
    if (wings[1]) wings[1].kind = 'kitchen';
  }

  const floors = [ground];
  const { minX, minY, maxX, maxY } = bbox(parts[0].outer);
  const x = (minX + maxX) / 2,
    y = (minY + maxY) / 2;
  for (const level of d.levels.slice(1)) {
    if (level.parts.length !== 1 || JSON.stringify(level.parts[0].outer) !== JSON.stringify(parts[0].outer)) return;
    const upper = blankFloor();
    const strips = [
      [x - 2.2, x + 2.2],
      [minX, x - 2.2],
      [x + 2.2, maxX],
    ];
    for (const [index, [left, right]] of strips.entries()) {
      if (right - left < 2.2) return;
      const strip = rectangle({ x: left, y: minY - 1 }, { x: right, y: maxY + 1 });
      const [piece] = clip(level.parts, [strip], 'intersection');
      if (!piece) return;
      const kind = !index ? 'landing' : family === 'monastery' ? (index === 1 ? 'dormitory' : 'cell') : family === 'barracks' ? 'dormitory' : index === 1 ? 'host' : 'chamber';
      upper.rooms.push({ body: 0, kind, outline: piece.outer, area: area(piece) });
      if (index) upper.doors.push({ at: { x: index === 1 ? right : left, y }, along: { x: 0, y: 1 }, width: 1.15, rooms: [0, index], front: false });
    }
    floors.push(upper);
  }
  return stackFlights(d.levels, floors, (maxY - minY) / 2, { x, y });
}
