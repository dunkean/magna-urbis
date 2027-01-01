import type { RoofMode } from '../../render/roofMode';
import { indoorSanitation } from './habitat';
import { ultraDetails } from './ultraDetails';
import { workingMill } from './millSites';
import { houseSurfaceLayer } from '../../render/houseSurfaceTexture';
import { featureBox, featureSails, shedFrame } from '../../render/city3d/features';
import { RoofBuilder } from '../../render/city3d/roofGeometry';
import { cityExterior, detailedExterior, exposure } from './cityExterior';
import { keptCity } from './citySource';
import { traditionOf } from './projection';
export { traditionOf } from './projection';
import { buildingTint, cultureIdentity } from '../../render/buildingPalette';
import { surfaceTriangles } from '../../render/urbanBuildingGeometry';
import { familyOf, isSite, mainUse } from '../interiors/families';
import { houseModel, rgb, stairRun, STRIDE, type HouseConstruction, type HouseModel } from '../interiors/model';
import { HouseView } from '../interiors/view';
import { roofSurfaces } from './roofLayer';
import { tintRoom } from './roomTint';
import { elvenTrees } from './elvenTrees';
import { isSpire } from './arcane';
import { basementDepth } from './basement';
import { pickVolume, type RoofRange, type Hit } from './pickVolume';
import { clip, floorLand } from './planFootprint';
import { has } from './geometry';
import { roofPatches, type RoofTradition } from './sceneRoof';
import type { Design, InteriorPlan, PlanStorey, Point, Shape, Level } from './types';

type Colour = ReturnType<typeof rgb>;
const linear = (c: readonly number[]): Colour => [c[0] ** 2.2, c[1] ** 2.2, c[2] ** 2.2];
const tint = (c: Colour, by: number): Colour => [c[0] * by, c[1] * by, c[2] * by];
const wallPattern: Readonly<Record<string, number>> = { timber: 9, wood: 10, brick: 14, stone: 2, coral: 2, concrete: 6, ashlar: 2, earth: 3, bamboo: 10, wattle: 3, glass: 6, steel: 12 };
const roofPattern: Readonly<Record<string, number>> = { tile: 11, slate: 13, shingle: 13, thatch: 1, reed: 1, palm: 1, bamboo: 1, turf: 3, bark: 1, earth: 3, zinc: 12, lead: 12, metal: 12, stone: 2, bitumen: 3 };

function finishOf(d: Design, culture: string, base: RoofTradition, level?: Level, extra = false) {
  const tradition = { ...base, wall: level?.wallMaterial ?? base.wall, cover: level?.coverMaterial ?? base.cover };
  const identity = cultureIdentity(culture);
  const tone = ((d.seed >>> 0) % 4096) / 4095;
  const { wall, roof } = buildingTint(culture, tradition.wall, tradition.cover, tone, d.role);
  // Explicit finishes use MU's material palette, bypassing cultural and role tints.
  const explicit = buildingTint('', tradition.wall, tradition.cover, tone);
  const trunk = culture === 'elven' && level?.parts[0]?.outer.length === 12 && !level.parts[0].holes.length && level.windows === 'auto';
  const facade = trunk && !level?.wallMaterial ? rgb('#725a42') : linear(level?.wallMaterial ? explicit.wall : wall),
    cover = linear(level?.coverMaterial ? explicit.roof : culture === 'elven' ? identity.roof : roof),
    stone = linear(identity.stone),
    accent = linear(identity.accent),
    wood = rgb('#5b4435'),
    glass = culture === 'japanese-jokamachi' ? rgb('#d0c3a9') : rgb('#8199a0'),
    frame = tradition.wall === 'ashlar' || culture === 'venetian-lagoon' ? tint(stone, 0.88) : culture === 'medina' ? tint(accent, 0.78) : wood;
  return {
    facade,
    cover,
    lining: level?.innerMaterial ? linear(buildingTint('', level.innerMaterial, tradition.cover, tone).wall) : undefined,
    liningPattern: level?.innerMaterial ? (wallPattern[level.innerMaterial] ?? 0) : undefined,
    frame,
    glass,
    front: culture === 'medina' ? accent : culture === 'elven' ? rgb('#ba925e') : tint(wood, 1.18),
    ground: rgb(['sand', 'ochre', 'whitewash', 'aegean'].includes(identity.family) ? '#ad9f82' : '#969582'),
    slab: tint(stone, 0.65),
    wallPattern: (extra && -houseSurfaceLayer('wall', culture, level?.wallMaterial ?? tradition.wall)) || wallPattern[level?.wallMaterial ?? tradition.wall] || 0,
    roofPattern: (extra && -houseSurfaceLayer('roof', culture, tradition.cover)) || roofPattern[tradition.cover] || 0,
  };
}

type Stair = PlanStorey['stairs'][number];
const near = (a: Point, b: Point): boolean => Math.hypot(a.x - b.x, a.y - b.y) < 0.02;
const sameFlight = (a: Stair, b: Stair): boolean => near(a.foot, b.foot) && near(a.head, b.head);

function storeyAt(d: Design, plan: InteriorPlan, index: number, shapes: Shape[]): PlanStorey {
  const stored = plan.storeys[index];
  if (shapes.length && stored?.rooms.length) return stored;
  const recipe = familyOf(d.role),
    empty: PlanStorey = { rooms: [], doors: [], windows: [], stairs: [], hearths: [] };
  if (!shapes.length) return empty;
  if (stored?.wall === 0 || (!stored && isSite(recipe))) return { ...empty, ...stored, wall: 0 };
  // There can be a new footprint while a layout is still pending. Its shell
  // follows the design, even if the rooms are empty or have no floor plan yet.
  const rooms = shapes.flatMap((shape, body) => {
    const outlines = shape.holes.length ? surfaceTriangles([shape]).map(triangle => [...triangle]) : [shape.outer];
    return outlines.map(outline => ({ kind: mainUse(recipe), body, outline, area: 0, zone: body }));
  });
  return { ...empty, ...stored, rooms };
}

function construction(d: Design, plan: InteriorPlan, footprints: Shape[][], finish: ReturnType<typeof finishOf>): HouseConstruction {
  const ground = plan.storeys[d.basements ?? 0],
    front = ground?.doors.find(door => door.front)?.at ?? d.entrance,
    points = footprints.flatMap(foot => foot.flatMap(shape => shape.outer)),
    centre = points.length ? { x: (Math.min(...points.map(p => p.x)) + Math.max(...points.map(p => p.x))) / 2, y: (Math.min(...points.map(p => p.y)) + Math.max(...points.map(p => p.y))) / 2 } : { x: 0, y: 0 },
    facing = front ? Math.atan2(front.x - centre.x, front.y - centre.y) : 0.4;
  const climbs = plan.storeys.map(({ stairs }, s) => new Set(stairs.filter(stair => plan.storeys[s + 1]?.stairs.some(next => sameFlight(stair, next)) && footprints[s + 1].some(shape => has(shape, stair.head)))));
  const storeys = d.levels.map(({ height }, s) => {
    const below = Array.from(climbs[s - 1] ?? []).flatMap(stair => {
      const run = stairRun(stair);
      return run ? [{ outer: run.ring(run.from, run.to), holes: [] }] : [];
    });
    const slab = below.length ? clip(footprints[s], below, 'difference') : footprints[s];
    const floors = plan.storeys[s].rooms.map(({ outline }) => {
      const room = [{ outer: outline, holes: [] }];
      return below.length || footprints[s].some(shape => shape.holes.length) ? clip(room, slab, 'intersection') : room;
    });
    return { height, slab, floors, climbs: climbs[s] };
  });
  return { ...finish, storeys, facing };
}

/** Mesh creation is independent of the canvas so its architectural geometry can be checked directly. */
export function atelierModel(d: Design, plan: InteriorPlan, cut: number, selectedRoom?: number, ranges?: RoofRange[], mapView?: boolean, ultra = false, quality: RoofMode = 'crafted', live?: { bare: boolean }): HouseModel {
  // The closed model must not acquire a deeper plinth, stairwell or wider
  // camera framing when a cellar is added. Keep picking in document indices.
  const ground = d.basements ?? 0;
  const ruined = d.condition === 'ruin';
  if (ground && (cut < 0 || ruined)) {
    const visible: RoofRange[] = [];
    const cellar = cut >= 0 && cut < ground;
    const first = cellar ? cut : ground,
      end = cellar ? cut + 1 : undefined;
    const model = atelierModel({ ...d, basements: 0, levels: d.levels.slice(first, end) }, { ...plan, ground: 0, storeys: plan.storeys.slice(first, end) }, cut < 0 ? cut : cut - first, selectedRoom, visible, mapView, ultra, quality);
    for (const range of visible) ranges?.push(range.level < 0 ? range : { ...range, level: range.level + first });
    return model;
  }
  const culture = d.culture === 'maghreb' ? 'medina' : d.culture === 'medieval-england' ? 'european-organic' : d.culture,
    tradition = traditionOf(culture),
    extra = cut < 0 && (mapView ?? !!keptCity(d)),
    finishes = d.levels.map(l => finishOf(d, culture, tradition, l, extra || ultra)),
    finish = finishes[ground],
    showCity = !live && (ruined || (extra && (quality !== 'crafted' || d.condition === 'neglected' || detailedExterior(d)))),
    footprints = d.levels.map(level => (showCity ? level.parts : floorLand(level.parts))),
    storeys = d.levels.map((_, s) => storeyAt(d, plan, s, footprints[s])),
    slice = cut < 0 ? -1 : Math.min(Math.max(0, d.levels.length - 1), cut),
    built = construction(d, { ...plan, storeys }, footprints, finish),
    streetLevel = Math.min(ground, slice),
    street = streetLevel > 0 ? { level: streetLevel, outside: (disc: Point[]) => clip([{ outer: disc, holes: [] }], footprints[streetLevel], 'difference') } : undefined,
    house = { card: { id: 'atelier', role: d.role, culture, entrance: d.entrance ?? { x: 0, y: 0 }, neighbours: [], bodies: footprints.flatMap(foot => foot.map(({ outer }) => ({ outline: outer, floors: 1 }))) }, footprint: footprints[0] ?? [], eaves: [] },
    constructionLevels = built.storeys.map((level, i) => {
      const { facade, wallPattern, lining, liningPattern } = finishes[i];
      return { ...level, facade, wallPattern, lining, liningPattern, selectedRoom: i === slice ? selectedRoom : undefined };
    }),
    walls = houseModel(house, { ...plan, culture, storeys }, showCity ? -1 : slice, finish.facade, !!live, !!live?.bare, { ...built, street, detailedFloor: ultra && !showCity && slice >= 0 ? slice : undefined, storeys: showCity ? [] : constructionLevels });
  if (live) return walls;
  if (showCity) return cityExterior(d, walls, ranges, plan, ultra, slice, ruined && !extra && !ultra && slice < 0 && quality === 'crafted' ? 'minimal' : quality);
  const roof: number[] = [];
  ranges?.push({ level: -1, id: '', end: walls.data.length });
  function appendFeatures(mesh: RoofBuilder) {
    for (const {
      vertices,
      normal: [nx, ny, nz],
      material,
    } of mesh.faces) {
      const color = rgb('#' + material.slice(-6));
      for (let i = 2; i < vertices.length; i++)
        for (const k of [0, i - 1, i]) {
          const v = mesh.vertices[vertices[k]];
          roof.push(v.x - walls.centre.x, v.z, v.y - walls.centre.y, nx, nz, ny, ...color, 0, 0, 0);
        }
    }
  }
  let eave = 0.15;
  for (const [s, defaultFinish] of finishes.entries()) {
    if (slice >= 0 && s >= slice) break;
    eave += built.storeys[s].height;
    const shipyard = s === ground && familyOf(d.role) === 'shipyard' && storeys[s].wall === 0;
    if (s < ground || (storeys[s].wall === 0 && !shipyard)) continue;
    for (const part of roofSurfaces(d, s)) {
      if (shipyard && part.roof !== 'none') {
        const mesh = new RoofBuilder();
        shedFrame(mesh, part.outer, eave - built.storeys[s].height, eave + (part.extra ?? 0));
        appendFeatures(mesh);
      }
      const finish = part.coverMaterial ? finishOf(d, culture, tradition, { ...d.levels[s], coverMaterial: part.coverMaterial }, extra || ultra) : defaultFinish;
      for (const { points, normal, kind } of roofPatches(part, eave, tradition)) {
        const [nx, ny, nz] = normal,
          colour = kind === 'gable' ? finish.facade : kind === 'edge' ? tint(finish.cover, 0.55) : finish.cover,
          pattern = kind === 'gable' ? finish.wallPattern : kind === 'cover' ? finish.roofPattern : 0,
          across = Math.hypot(nx, ny) > 1e-8 ? { x: -ny / Math.hypot(nx, ny), y: nx / Math.hypot(nx, ny) } : { x: 1, y: 0 };
        for (let i = 2; i < points.length; i++)
          for (const k of [0, i - 1, i]) {
            const { x, y, z } = points[k],
              u = x * across.x + y * across.y,
              v = kind === 'gable' ? eave - z : (x * across.y - y * across.x) * nz - Math.hypot(nx, ny) * (z - eave);
            roof.push(x - walls.centre.x, z, y - walls.centre.y, nx, nz, ny, ...colour, u, v, pattern);
          }
      }
      ranges?.push({ level: s, id: part.id, end: walls.data.length + roof.length });
    }
  }
  if (ultra && extra) appendFeatures(ultraDetails(d, plan));
  const machinery = slice < 0 ? workingMill(d) : undefined;
  if (machinery) appendFeatures(machinery);
  // Use the city's actual mill machinery, attached to the highest shaft.
  // Leave the cutaway and the roof picking ranges unobstructed.
  const mill = d.role === 'rural.windmill' || d.role === 'wind_gristmill';
  const shaft = d.levels.at(-1)?.parts[0];
  if (mill && slice < 0 && shaft && shaft.outer.length >= 4) {
    const xs = shaft.outer.map(p => p.x),
      ys = shaft.outer.map(p => p.y);
    const x = (Math.min(...xs) + Math.max(...xs)) / 2,
      y = Math.max(...ys);
    const z = eave + (shaft.extra ?? 0) - 0.6;
    const length = Math.min(z * 0.7, (Math.max(...xs) - Math.min(...xs)) * 0.93, 8);
    if (length > 1) {
      const millwork = new RoofBuilder();
      featureBox(millwork, x, y, 0.34, 1.65, 0.34, 0, z - 0.17, 'city3d:wall:wood@393126');
      featureSails(millwork, x, y + 0.8, length, length * 0.18, z, Math.PI / 2, 0.22 + ((d.massingSeed ?? d.seed) % 17) / 17);
      appendFeatures(millwork);
    }
  }
  // Keep the supporting wood and canopy after all pickable roofs. The same closed
  // model is used with a full plan and with just the catalogue envelope.
  const trees = culture === 'elven' && d.variant !== 'mu.city' && slice < 0 ? elvenTrees(roof, walls, d, footprints, storeys[ground], eave) : undefined;
  const data = new Float32Array(walls.data.length + roof.length);
  data.set(walls.data);
  data.set(roof, walls.data.length);
  // MU stacks from the first slab. Sink the cutaway so the street floor
  // remains at 0.15 m, even when the entire selected level is underground.
  const depth = basementDepth(d);
  const grade = street ? d.levels.slice(0, streetLevel).reduce((h, l) => h + l.height, 0) : 0;
  const low = -0.4 + grade - depth;
  let high = low;
  for (let i = 1; i < data.length; i += STRIDE) {
    // HouseView fades the ground disc at model.radius + 7. Extend its rim
    // with the framing radius so the edge still fades all the way to zero.
    if (trees && i < walls.data.length && data[i] <= 0 && Math.hypot(data[i - 1], data[i + 1]) > walls.radius + 6.99) {
      const factor = (trees.radius + 7) / (walls.radius + 7);
      data[i - 1] *= factor;
      data[i + 1] *= factor;
    }
    data[i] -= depth;
    high = Math.max(high, data[i]);
  }
  const tall = mill || d.variant === 'mu.city' || culture === 'myconid-colony' || familyOf(d.role) === 'fort' || isSpire(d.role);
  const pitch = slice >= 0 ? 1.06 : d.role === 'commerce.skyscraper' ? 0.35 : tall ? 0.58 : trees ? 0.51 : undefined;
  return { ...walls, ...trees, ...(extra && { exposure: exposure(d) }), pitch, data, count: data.length / STRIDE, floor: (high + low) / 2 - 0.6, bounds: [low, high] };
}

/** `available`: false while the graphics context is lost, true once the view is back. */
export function createScene(
  canvas: HTMLCanvasElement,
  drawn: (project: (p: Point, height: number) => [number, number]) => void = () => {},
  available: (ready: boolean) => void = () => {},
): { update(d: Design, plan: InteriorPlan, cut: number, selectedRoom?: number, mapView?: boolean, ultra?: boolean, quality?: RoofMode): void; destroy(): void; reset(): void; pick(at: Point, roofOnly: boolean): Hit | undefined } {
  let matrix: Float32Array | undefined, design: Design, model: HouseModel | undefined, ranges: RoofRange[];
  let view: HouseView | undefined, lastUltra: boolean | undefined, orbit: HouseView['orbit'] | undefined;
  const open = () =>
    new HouseView(
      canvas,
      (project, camera) => {
        matrix = camera;
        const depth = basementDepth(design);
        drawn((point, height) => project(point, height - depth));
      },
      lost,
    );
  // Accept the restoration, and keep the model and the camera for the new view.
  function lost(event?: Event) {
    event?.preventDefault();
    orbit = view && { ...view.orbit };
    view?.dispose();
    view = matrix = undefined;
    available(false);
  }
  const restored = () => {
    view = open();
    if (model) view.show(model, true, lastUltra);
    Object.assign(view.orbit, orbit);
    available(true);
  };
  view = open();
  canvas.addEventListener('webglcontextrestored', restored);
  if (!canvas.hasAttribute('tabindex')) canvas.tabIndex = 0;
  let fresh = true,
    lastCut = -1,
    built: unknown[] | undefined,
    litRoom: number | undefined,
    unlight: (() => void) | undefined;
  /** Returns whether the displayed vertices changed. */
  function light(d: Design, plan: InteriorPlan, cut: number, room?: number) {
    if (room === litRoom) return false;
    unlight?.();
    litRoom = room;
    const outline = room === undefined || cut < 0 || d.condition === 'ruin' ? undefined : plan.storeys[cut]?.rooms[room]?.outline;
    unlight = outline && model && tintRoom(model, outline, d.levels.slice(0, cut).reduce((sum, l) => sum + l.height, 0.15) - basementDepth(d));
    return true;
  }
  return {
    update(d, plan, cut, selectedRoom, mapView, ultra, quality) {
      // Building the mesh takes up to a quarter of a second. A selection only tints a floor.
      const inputs = [d, plan, cut, mapView, ultra, quality];
      if (model && built?.every((value, i) => value === inputs[i])) {
        if (light(d, plan, cut, selectedRoom)) view?.show(model, false, ultra);
        return;
      }
      const next: RoofRange[] = [];
      model = atelierModel(d, plan, cut, undefined, next, mapView, ultra, quality);
      if (indoorSanitation(d.culture)) model.studio = 'modern';
      else if (d.culture === 'medina' || d.culture === 'maghreb') model.studio = 'medina';
      ranges = next;
      const reframe = fresh || cut < 0 !== lastCut < 0 || design?.role !== d.role || design?.culture !== d.culture || design?.massingSeed !== d.massingSeed;
      lastCut = cut;
      design = d;
      matrix = undefined;
      litRoom = unlight = undefined;
      light(d, plan, cut, selectedRoom);
      lastUltra = ultra;
      if (reframe) orbit = undefined;
      view?.show(model, reframe, ultra);
      built = inputs;
      fresh = false;
    },
    pick(at, roofOnly) {
      if (!matrix || !model || !canvas.clientWidth || !canvas.clientHeight) return;
      // Picking must reach the roof or wall behind any overhanging leaves.
      const end = ranges.at(-1)?.end;
      const solid = end && end < model.data.length ? { ...model, data: model.data.subarray(0, end), count: end / STRIDE } : model;
      return pickVolume(design, solid, ranges, matrix, (2 * at.x) / canvas.clientWidth - 1, 1 - (2 * at.y) / canvas.clientHeight, roofOnly);
    },
    destroy() {
      canvas.removeEventListener('webglcontextrestored', restored);
      view?.dispose();
    },
    reset() {
      orbit = undefined;
      view?.reset();
    },
  };
}
