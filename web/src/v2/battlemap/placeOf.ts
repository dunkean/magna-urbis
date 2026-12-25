/** Reads what stands in a frame of the map on screen (place.ts). */
import type { World } from '../../gen/types';
import type { Point, Shape } from '../../../../rust/bridge/urban';
import { polygonContains } from '../../gen/core/geom';
import { readMassing } from '../../render/cityMassing';
import { roleFamily, roleLabel } from '../../render/cityRoles';
import { ROUND_ROOFED } from '../../render/city3d/walls';
import { moatFill, moatForm, moatState } from '../../render/moatModel';
import type { OpenHouse } from '../interiors/battle';
import { roleOf } from '../interiors/card';
import { isPlanned } from '../interiors/walls';
import { nativeCitiesOf, nativeCityRecords } from '../nativeProducts';
import { editedNativeCities } from '../nativeSceneEdits';
import { battleObjects, pathsInFrame, rect4 } from '../vttScene';
import { along, centre, lengthOf, type Place, type PlacedWay } from './place';
import { type BattlemapScene, type Domain } from './scene';

const WET: ReadonlySet<string> = new Set(['marsh', 'stagnant', 'low', 'full', 'tidal', 'ice']);
/** What is rooted this far out (m) still leans into the picture. */
const AROUND = 40;
const shapeOf = (domain: Domain): Shape => {
  const [outer, ...holes] = domain.map(ring => Array.from({ length: ring.length / 2 }, (_, i): Point => ({ x: ring[2 * i], y: ring[2 * i + 1] })));
  return { outer, holes };
};

/** `houses`: those the picture shows without their roof. `culture`: of the town, or of the settings of the map.
 * `plainTowers`: the style of the map draws stone towers with an open platform only. */
export function placeOf(world: World, scene: BattlemapScene, houses: readonly OpenHouse[], culture: string | undefined, plainTowers = false): Place {
  const [frame] = scene.frames,
    rect = { x: frame.x0, y: frame.y0, width: frame.width, height: frame.height },
    bounds = rect4(rect),
    wide = { minX: bounds.minX - AROUND, minY: bounds.minY - AROUND, maxX: bounds.maxX + AROUND, maxY: bounds.maxY + AROUND },
    near = (ring: readonly Point[]): boolean => ring.some(p => p.x > wide.minX && p.x < wide.maxX && p.y > wide.minY && p.y < wide.maxY) || pathsInFrame({ points: [...ring], closed: true }, bounds).length > 0,
    objects = battleObjects(world, rect),
    plans = new Map(houses.map(({ house, plan }) => [house.card.id, plan])),
    place: Place = { frame, family: roleFamily(culture) ?? 'european', culture, walls: [], towers: [], gates: [], ditches: [], bridges: [], streets: [], rivers: [], waters: [], houses: [], crowns: scene.crowns, fences: [...objects.low, ...objects.high] };

  const cities = editedNativeCities(world, nativeCitiesOf(world), nativeCityRecords(world));
  for (const { layouts, scene: built } of cities) {
    for (const layout of layouts) {
      for (const street of layout.streets) {
        const parts = pathsInFrame({ points: street.path, closed: false }, wide),
          width = street.widths.reduce((s, w) => s + w, 0) / Math.max(1, street.widths.length);
        for (const path of parts) place.streets.push({ path, width, rank: street.rank });
      }
      for (const wall of layout.enclosures ?? []) {
        const outward = (a: Point, b: Point): Point => {
            const l = Math.hypot(b.x - a.x, b.y - a.y) || 1,
              n = { x: -(b.y - a.y) / l, y: (b.x - a.x) / l },
              m = { x: (a.x + b.x) / 2 + n.x * 3, y: (a.y + b.y) / 2 + n.y * 3 };
            return polygonContains(wall.path, m) ? { x: -n.x, y: -n.y } : n;
          },
          masonry = wall.kind === 'wall',
          style = wall.style || (masonry ? 'flanked' : 'palisade'),
          material = wall.material ?? (masonry ? 'stone' : 'timber');
        let side: Point | undefined;
        for (const path of pathsInFrame({ points: wall.path, closed: true }, wide)) {
          const shown = pathsInFrame({ points: path, closed: false }, bounds).sort((a, b) => lengthOf(b) - lengthOf(a))[0] ?? path,
            outside = outward(along(shown, 0.45), along(shown, 0.55));
          side ??= outside;
          place.walls.push({ path, outside, material, style, toothed: masonry && style !== 'bastioned', height: wall.height_m || (style === 'hedge' ? 1.8 : masonry ? 9 : 3.5), width: wall.curtain_width_m || (masonry ? 3 : 1.5) });
        }
        for (const tower of wall.towers_detail ?? [])
          if (near(tower.footprint.outer))
            place.towers.push({ shape: tower.footprint, at: tower.center, round: tower.shape === 'round' || tower.shape === 'd', roofed: masonry ? !plainTowers && tower.shape === 'round' && ROUND_ROOFED.has(style) && tower.kind !== 'flank' : true, height: tower.height_m });
        for (const gate of wall.gatehouses ?? [])
          if (gate.kind !== 'shore' && near(gate.shape.outer))
            place.gates.push({ shape: gate.shape, at: centre(gate.shape.outer), kind: gate.kind, height: gate.height_m, passage: gate.passage_width_m, ...(gate.kind === 'timber' ? { roof: 'wooden' as const } : style === 'wengcheng' ? { roof: 'tiled' as const } : {}) });
        for (const wet of [false, true]) {
          const shapes = (wall.ditch ?? []).filter(ditch => near(ditch.shape.outer) && WET.has(moatFill(ditch.kind, 0, moatForm(wall), undefined, moatState(wall))) === wet).map(ditch => ditch.shape);
          if (shapes.length) place.ditches.push({ shapes, wet, width: wall.moat?.width_m, depth: wall.moat?.depth_m, outside: side ?? { x: 0, y: 0 } });
        }
        for (const crossing of wall.moat?.crossings ?? []) if (near(crossing.path)) place.bridges.push({ path: crossing.path, width: 2 * crossing.half_width_m, rank: 0 });
      }
      for (const water of layout.structure?.waterways ?? []) {
        if (near(water.shape.outer)) place.waters.push(water.shape);
        for (const crossing of water.crossings) if (near(crossing.outer)) place.bridges.push(deck(crossing.outer));
      }
    }
    for (const building of built?.buildings ?? []) {
      if (building.function === 'open_space' || !building.footprint.some(shape => near(shape.outer))) continue;
      const role = roleOf(building),
        pieces = readMassing((building as { programme?: unknown }).programme, building.footprint, building.id) ?? [],
        plan = plans.get(building.id),
        eaves = pieces.map(piece => piece.eave_m),
        volumes = pieces.flatMap(piece => piece.volumes ?? []);
      place.houses.push({
        id: building.id,
        shapes: plan ? building.footprint.filter(shape => !isPlanned(shape.outer, plan)) : building.footprint,
        name: roleLabel(role || 'dwelling.house', 'en', culture),
        role: role || 'dwelling.house',
        floors: Math.max(1, ...pieces.map(piece => Math.round(piece.floors ?? 1))),
        eave: eaves.length ? Math.max(...eaves) : 5,
        ridge: pieces.length ? Math.max(...pieces.map(piece => piece.eave_m + (piece.rise_m ?? 0))) : 7,
        cover: pieces.find(piece => piece.cover)?.cover ?? volumes.find(volume => volume.cover)?.cover,
        plan,
      });
    }
  }
  // The roads of the country, and the bridges that carry them.
  for (const road of world.roads ?? []) for (const path of pathsInFrame({ points: road.path, closed: false }, wide)) if (!road.urban) place.streets.push({ path, width: road.width, rank: 1 });
  for (const { a, b, width } of world.bridges ?? []) if (near([a, b])) place.bridges.push({ path: [a, b], width, rank: 0 });
  for (const [x0, y0, x1, y1, w0, w1] of scene.rivers)
    place.rivers.push({
      path: [
        { x: x0, y: y0 },
        { x: x1, y: y1 },
      ],
      width: (w0 + w1) / 2,
      rank: 0,
    });
  place.waters.push(...seas(world, scene));
  return place;
}
/** Still waters of the scene that are not the moats, which have their own colour. */
function seas(world: World, scene: BattlemapScene): Shape[] {
  const { coastline, lakes } = world.terrain;
  return scene.waters.slice(0, (coastline.length ? 1 : 0) + lakes.length).map(shapeOf);
}
/** A deck known by its outline: a line through its two short sides. */
function deck(ring: readonly Point[]): PlacedWay {
  const edges = ring.map((a, i) => ({ a, b: ring[(i + 1) % ring.length] })).sort((p, q) => Math.hypot(q.b.x - q.a.x, q.b.y - q.a.y) - Math.hypot(p.b.x - p.a.x, p.b.y - p.a.y)),
    [{ a, b }] = edges,
    m = centre(ring),
    half = { x: (b.x - a.x) / 2, y: (b.y - a.y) / 2 },
    l = Math.hypot(half.x, half.y) || 1,
    width = 2 * Math.abs((m.x - a.x) * (half.y / l) - (m.y - a.y) * (half.x / l));
  return {
    path: [
      { x: m.x - half.x, y: m.y - half.y },
      { x: m.x + half.x, y: m.y + half.y },
    ],
    width,
    rank: 0,
  };
}
