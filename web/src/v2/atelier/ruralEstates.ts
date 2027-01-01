import { bbox, dist } from '../../gen/core/geom';
import { Rng } from '../../gen/core/rng';
import { level, part } from './document';
import { area, has, polygon } from './geometry';
import { habitat } from './habitat';
import { coreThreshold, stackFlights } from './treeHabitat';
import type { Design, Level, Part, PlanStorey, Point, Roof } from './types';

const granaries = new Set(['silo', 'dovecote', 'pigeon-tower', 'rural.dovecote']);
const mills = new Set(['rural.windmill', 'wind_gristmill']);
const funerary = new Set(['funerary', 'marabout_tomb', 'mortuary_house', 'ossuary', 'rural.tomb']);
const shelters = new Set(['goat_shelter', 'llama_shelter', 'reindeer_shelter', 'veterinary_shelter', 'yak_shelter']);
const hearths = new Set(['roundhouse', 'ger', 'pit-house']);
type Cap = { roof: Roof; pitch: number; rise?: number };

/** Leave the original role and the principal working volume first on the
 * interior card. A lean-to is a real neighbouring bay with a shared wall,
 * never a second shaft or a detached store needing its own approach. */
export function ruralEstate(role: string, culture: string, width: number, depth: number, wealth: number, seed: number): { levels: Level[]; entrance: Point } | undefined {
  const baptistery = role === 'worship.baptistery';
  const tomb = funerary.has(role);
  const dwelling = hearths.has(role);
  const cistern = role === 'cistern_house';
  const dome = role === 'civic.habitat-dome.ward';
  const slab = role === 'housing.slab';
  const minaret = role === 'minaret';
  const housing = role === 'housing.tower';
  const reservoir = role === 'civic.water-tower';
  const mill = mills.has(role);
  const shaft = minaret || housing || reservoir || mill || granaries.has(role);
  const shed = shelters.has(role);
  if (!(baptistery || tomb || dwelling || cistern || dome || slab || shaft || shed || role === 'longhouse') || width < 8 || depth < 10) return;

  const rng = new Rng('estate/' + role + '/' + culture + '/' + seed);
  const { dry, court } = habitat(culture, wealth);
  const elven = culture === 'elven';
  // Cycle independently of the size and roof draws. Rotating the catalogue
  // by tradition changes which plans occur for the same public seed.
  const ticket = (Math.imul(seed ^ (seed >>> 8), 0x9e3779b1) >>> 0) / 4294967296;
  const phase = new Rng('estate/' + culture + '/' + role).float();
  const plan = Math.floor(((ticket + phase) % 1) * 6);
  const mirror = rng.pick([-1, 1]);
  const w = Math.min(width - 0.4, slab ? 32 : dome ? 26 : shaft ? 13 : 14) * rng.range(0.9, 1);
  const d = Math.min(depth - 0.4, slab ? 38 : dome ? 30 : 17) * rng.range(0.9, 1);
  const point = (x: number, y: number): Point => ({ x: mirror * x, y });
  const levels: Level[] = [];
  const terrace: Cap = { roof: 'flat', pitch: 0 };
  const lean: Cap = dry ? terrace : { roof: 'shed', pitch: 18 };
  const ridge: Cap = dry ? terrace : { roof: elven || court ? 'hip' : 'gable', pitch: elven ? 47 : 36 };
  const cupola: Cap = { roof: 'dome', pitch: dry ? 45 : 37 };
  const cone: Cap = { roof: 'cone', pitch: elven ? 52 : 35 };
  const floorHeight = dwelling ? 2.45 : shed ? 3 : tomb || baptistery ? 4.1 : 3.2;
  function bay(x0: number, y0: number, x1: number, y1: number, cap: Cap, floors = 1, bevel = 0, program?: Part['program']) {
    const b = Math.min(bevel, (x1 - x0) * 0.29, (y1 - y0) * 0.29);
    const shape = polygon(b ? [point(x0 + b, y0), point(x1 - b, y0), point(x1, y0 + b), point(x1, y1 - b), point(x1 - b, y1), point(x0 + b, y1), point(x0, y1 - b), point(x0, y0 + b)] : [point(x0, y0), point(x1, y0), point(x1, y1), point(x0, y1)]);
    for (let i = 0; i < floors; i++) {
      const current = (levels[i] ??= level([], i ? 3 : floorHeight));
      const p = part(structuredClone(shape));
      if (program) p.program = program;
      if (i === floors - 1) {
        p.roof = cap.roof;
        p.pitch = cap.pitch;
        if (cap.rise) p.extra = cap.rise;
        if (role === 'ger') p.coverMaterial = 'felt';
        if (role === 'pit-house') p.coverMaterial = 'turf';
      }
      current.parts.push(p);
    }
  }
  let front: number;
  if (shaft) {
    // The hoist, millstones or stair occupy an uninterrupted central stack.
    // At ground level the mill receives grain, the dovecote has a feed
    // room and the minaret can join a low vestibule at the mosque wall.
    const side = plan === 2 || plan === 5;
    const rear = plan === 3 || plan === 5;
    const porch = plan === 1 || plan === 4;
    const span = Math.min(w - (side ? 2.4 : 0), d - (rear || porch ? 2.5 : 0), housing ? 10 : 8.5);
    const cx = side ? -1.2 : 0;
    const a = cx - span / 2,
      b = cx + span / 2;
    const back = (rear ? 1.25 : porch ? -1.25 : 0) - span / 2;
    const end = back + span;
    const facets = !housing && (mill || role === 'silo' || elven || (!dry && plan !== 2) || plan === 4);
    const floors = housing || minaret ? 3 + Number(plan === 3 || (housing && wealth > 0.65 && plan !== 1)) : reservoir || mill ? 2 + Number(plan >= 3) : plan === 0 || plan === 2 ? 1 : 2;
    const cover = reservoir ? cupola : housing ? ridge : minaret && dry ? { ...cupola, pitch: 50 } : facets ? cone : ridge;
    const rise = minaret ? 6 : reservoir ? 4 : role === 'silo' ? 5 : mill ? 2 : 1.6;
    bay(a, back, b, end, { ...cover, rise }, floors, facets ? span * 0.28 : 0, minaret ? 'tower' : undefined);
    if (side) bay(b, back + span * 0.16, b + 2.4, end - span * 0.16, lean, 1, 0.55);
    if (rear) bay(a + 0.6, back - 2.5, b - 0.6, back, ridge);
    if (porch) bay(cx - 1.6, end, cx + 1.6, end + 2.5, lean, 1, plan === 4 ? 0.55 : 0, 'porch');
    return { levels, entrance: point(cx, porch ? end + 2.5 : end) };
  }
  if (tomb || baptistery || dwelling || cistern || dome) {
    // An axial portico, rear sanctuary, side bay and paired transepts give
    // each satellite direct access to the hall. Round dwellings retain a
    // single hearth under their tent or conical roof.
    const porch = plan === 1 || plan === 3 || plan === 5;
    const apse = plan === 2 || plan === 3 || plan === 5;
    const wings = plan === 4 || plan === 5;
    const extension = Math.min(d * 0.21, dome ? 5 : 3.2);
    const wing = wings ? Math.min(w * 0.215, dome ? 5 : 2.5) : 0;
    const r = Math.min((w - 2 * wing) / 2, (d - (Number(porch) + Number(apse)) * extension) / 2, dome ? 10 : 5);
    const cy = ((Number(apse) - Number(porch)) * extension) / 2;
    const round = role === 'ger' || role === 'roundhouse' || dome || baptistery || (tomb && plan % 2 === 0);
    const cap: Cap =
      role === 'ger'
        ? { roof: 'tent', pitch: 23 }
        : role === 'roundhouse'
          ? cone
          : role === 'pit-house'
            ? { roof: 'hip', pitch: 22 }
            : cistern || role === 'ossuary'
              ? { roof: 'barrel', pitch: 34 }
              : role === 'mortuary_house'
                ? ridge
                : { ...cupola, rise: dome ? 4 : baptistery ? 2.5 : 1.4 };
    bay(-r, cy - r, r, cy + r, cap, 1, round ? 0.57 * r : 0, baptistery ? 'nave' : undefined);
    const half = Math.max(1.25, r * 0.51);
    if (apse) bay(-half, cy - r - extension, half, cy - r, dwelling || cistern ? lean : ridge, 1, 0.45, baptistery ? 'choir' : undefined);
    if (wings) for (const x of [-r - wing, r]) bay(x, cy - half, x + wing, cy + half, dry && tomb ? cupola : lean, 1, 0, baptistery ? 'nave' : undefined);
    front = cy + r;
    if (porch) {
      bay(-half, front, half, front + extension, dwelling ? lean : ridge, 1, 0, 'porch');
      front += extension;
    }
  } else {
    // One long working aisle, with side stalls, a transverse byre or a
    // sheltered approach between two stores. Apartment slabs use the same
    // circulation with inhabited units above the principal block.
    const ends = plan === 1 || plan === 3 || plan === 5;
    const both = plan === 4 || plan === 5;
    const side = plan === 2 || plan === 3 || both;
    const wing = side ? w * (both ? 0.23 : 0.28) : 0;
    const main = (w - wing * (both ? 2 : 1)) / 2;
    const cx = side && !both ? -wing / 2 : 0;
    const projection = ends ? d * 0.24 : 0;
    const back = -d / 2 + projection;
    front = d / 2;
    const floors = slab ? 2 + Number(wealth >= 0.5) : 1;
    bay(cx - main, back, cx + main, front, { ...ridge, rise: shed ? 0.4 : 1.2 }, floors);
    if (ends) bay(-w / 2, -d / 2, w / 2, back, ridge);
    if (side) bay(cx + main, back + d * 0.14, w / 2, front - d * 0.1, lean, 1, both ? 0 : 0.55);
    if (both) bay(-w / 2, back + d * 0.09, cx - main, front - d * 0.28, lean);
    return { levels, entrance: point(cx, front) };
  }
  return { levels, entrance: point(0, front) };
}

/** Reserve the working floor and both landings together. A central flight
 * leaves an unobstructed walk around the shaft to the loading bays. Decline
 * edited, split or offset upper floors for the ordinary room solver. */
export function ruralFloors(d: Design): PlanStorey[] | undefined {
  const { role, entrance, levels } = d;
  const cistern = role === 'cistern_house';
  const water = cistern || role === 'civic.water-tower';
  const watch = role === 'minaret';
  const mill = mills.has(role);
  if (!(water || watch || mill || granaries.has(role))) return;
  if (!entrance || d.basements || (d.variant && d.variant !== 'auto') || (cistern && levels.length !== 1)) return;
  const core = levels[0]?.parts[0];
  if (!core || ![4, 8].includes(core.outer.length)) return;
  const { minX, minY, maxX, maxY } = bbox(core.outer);
  const centre = { x: (minX + maxX) / 2, y: (minY + maxY) / 2 };
  const radius = Math.min(maxX - minX, maxY - minY) / 2;
  if (!has(core, centre) || Math.abs(maxX - minX - (maxY - minY)) > 0.002) return;
  const floors: PlanStorey[] = [];
  for (const [i, l] of levels.entries()) {
    if (l.layout || l.fixed || l.extend || l.looseWalls?.length || l.parts.some(p => p.holes.length || p.annexUse)) return;
    if (i && (l.parts.length !== 1 || l.parts[0].outer.length !== core.outer.length || l.parts[0].outer.some((p, j) => dist(core.outer[j], p) > 0.001))) return;
    const s: PlanStorey = { checkedAccess: true, rooms: [], doors: [], windows: [], stairs: [], hearths: [] };
    const top = i === levels.length - 1;
    const destination = water || mill ? 'workshop' : watch ? 'tower' : role === 'silo' ? 'store' : 'loft';
    const through = !i && !cistern && l.parts.some((p, j) => j > 0 && p.program !== 'porch');
    let entry = 0;
    for (const [j, p] of l.parts.entries()) {
      if (j) {
        const gate = coreThreshold(core, p);
        if (!gate) return;
        s.doors.push({ ...gate, rooms: [0, j], front: false });
        if (p.program === 'porch') entry = j;
      }
      // Pump rooms serve only their own store. Through traffic in taller
      // shafts stays in the gallery, never in a workshop or a private bay.
      const kind = j ? (p.program === 'porch' ? 'porch' : 'store') : through ? 'gallery' : top ? destination : i ? 'landing' : 'hall';
      s.rooms.push({ kind, outline: structuredClone(p.outer), area: area(p), body: j });
    }
    if (!i) {
      const edge = l.parts[entry].outer;
      const front = bbox(edge).maxY;
      const face = edge.filter(p => p.y === front);
      if (face.length !== 2 || dist(face[0], face[1]) < 1.55) return;
      const at = { x: (face[0].x + face[1].x) / 2, y: front };
      if (dist(at, entrance) > 0.002) return;
      s.doors.push({ at, along: { x: 1, y: 0 }, width: 1.2, rooms: [entry, null], front: true });
    }
    floors.push(s);
  }
  return floors.length === 1 ? floors : stackFlights(levels, floors, radius, centre);
}
