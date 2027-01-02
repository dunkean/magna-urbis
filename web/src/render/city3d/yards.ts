/**
 * Yard enclosure runs, gates and material batches. Called by the City 3D scene adapter and sibling mesh builders.
 * Reads the globally joined enclosure runs and gates, the palette and ground under each batch.
 */
import { runSteps } from '../runSteps';
import type { PlacedBuilding } from '../../../../rust/bridge/urbanArchitecture';
import type { MaterialPattern, Point, Surface, Vertex3 } from '../../../../rust/bridge/housesContract';
import { type YardLine, type YardMesh, type YardStation } from '../urbanBuildingGeometry';
import { type CityPalette } from '../city/model/contract';
import type { LotEnclosure } from '../../../../rust/bridge/urban';
import type { YardBoundary } from '../cityLotEnclosures';
import { hexOf, lookKey, TOP_LIGHT, wallOf, yardMeshTint, yardRuns, yardStyle, type YardRun, type YardGate } from '../yardStyle';
import { SeatedMeshes } from './seatedMeshes';
import { City3dHeight } from './types';
import { RoofBuilder } from './roofGeometry';
import { tinted, slots } from './materials';
import { buildingTint } from '../buildingPalette';
import { makeOf, type GateForm } from '../fences/fences';
import type { LegEnd } from '../fences/leg';
import { plainMake, raiseGate, raiseRun, type RaisedGate, type RaisedRun } from '../fences/raise';
import { copingRise, yardPier, yardWallRun } from './yardWalls';
import { wallChart } from '../boundaryWalls';
import { baseVolume } from './volume';

/** Low yard boundaries on exactly the 2D runs and gate gaps. Each run is one polyline with mitred joints; terrain is sampled
 * once per station (<= 6 m) and every vertex keeps the ground under it, so the display exaggeration lifts the fence with the
 * relief and never stretches it. Cost and triangles stay linear in fence length.
 * What a boundary is made of and how: fences/ (fences.json), the masonry of a wall: yardWalls.ts. Colours come from yardStyle,
 * shared with the plan. Everything starts below the ground: no z-fighting. `sheetFaces` are the plain makes, built again with
 * every pale and strand for the houses next to the camera (craftedBoundaries.ts).
 * Batched per 128 m cell, material and culture. The batch footprint is a zero-area diagonal of its box: it gives the
 * renderer its bounds but never constrains the terrain (no trench to the batch's lowest point), excludes trees or
 * draws an overview cap; beyond the near level the pass draws `yard.lines`, a plain ribbon (eachBuildingTriangle). */

const YARD_STATION_M = 6,
  YARD_MITER = 2.5;
/** Gates that are a piece of building. */
const BUILT = new Set<GateForm>(['arch', 'moon', 'roofed', 'torana', 'split', 'trilithon']);

/** Stations of a run, at most YARD_STATION_M apart, with the ground under each; `mx, my` is the left offset, mitred on the vertices. */
function yardStations(path: readonly Point[], closed: boolean, heightAt?: City3dHeight): YardStation[] {
  const last = path.length - 1,
    normals: Point[] = [],
    out: YardStation[] = [];
  for (let i = 0; i < last; i++) {
    const a = path[i],
      b = path[i + 1],
      l = Math.hypot(b.x - a.x, b.y - a.y);
    normals.push({ x: -(b.y - a.y) / l, y: (b.x - a.x) / l });
  }
  const miter = (i: number): Point => {
    const p = i > 0 ? normals[i - 1] : closed ? normals[last - 1] : normals[0],
      q = i < last ? normals[i] : closed ? normals[0] : normals[last - 1];
    const bx = p.x + q.x,
      by = p.y + q.y,
      bl = Math.hypot(bx, by);
    if (bl < 1e-6) return q;
    const k = Math.min(YARD_MITER, 1 / Math.max(0.4, (bx * q.x + by * q.y) / bl)) / bl;
    return { x: bx * k, y: by * k };
  };
  let s = 0;
  const push = (x: number, y: number, m: Point): void => {
    out.push({ x, y, mx: m.x, my: m.y, s, g: heightAt?.(x, y) || 0 });
  };
  for (let i = 0; i < last; i++) {
    const a = path[i],
      b = path[i + 1],
      l = Math.hypot(b.x - a.x, b.y - a.y),
      k = Math.max(1, Math.ceil(l / YARD_STATION_M));
    for (let j = 0; j < k; j++) {
      push(a.x + ((b.x - a.x) * j) / k, a.y + ((b.y - a.y) * j) / k, j ? normals[i] : miter(i));
      s += l / k;
    }
  }
  push(path[last].x, path[last].y, miter(last));
  return out;
}

interface YardBatch {
  details: RaisedRun[];
  gates: RaisedGate[];
  sheetFaces: [number, number][];
  culture: string;
  roof: RoofBuilder;
  ground: number[];
  lines: YardLine[];
  material: LotEnclosure['material'];
  bottom: number;
  top: number;
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
}

interface YardGroup {
  runs: YardRun[];
  gates: YardGate[];
  inputs: unknown[];
}

/** The join and gate solve is town-wide. Group its final output in encounter order, including jambs that
 * belong to a gate in a different batch. A change at either end of a run can then invalidate both batches. */
export function city3dLotEnclosures(enclosures: readonly LotEnclosure[], heightAt?: City3dHeight, palette: CityPalette = 'terrain', reuse?: SeatedMeshes): PlacedBuilding[] {
  return runSteps(city3dLotEnclosureSteps(enclosures, heightAt, palette, reuse));
}

export function* city3dLotEnclosureSteps(enclosures: readonly LotEnclosure[], heightAt?: City3dHeight, palette: CityPalette = 'terrain', reuse?: SeatedMeshes): Generator<void, PlacedBuilding[]> {
  const { runs, gates } = yardRuns(enclosures as readonly YardBoundary[]),
    groups = new Map<string, YardGroup>(),
    gatePosts = new Set<Point>();
  const groupAt = (e: YardBoundary, p: Point): YardGroup => {
    const key = `${Math.floor(p.x / 128)}/${Math.floor(p.y / 128)}/${e.material}/${e.culture ?? ''}`;
    let group = groups.get(key);
    if (!group) groups.set(key, (group = { runs: [], gates: [], inputs: [palette] }));
    return group;
  };
  for (const { a, b } of gates) {
    gatePosts.add(a);
    gatePosts.add(b);
  }
  for (const run of runs) {
    const e = run.source,
      path = run.path,
      group = groupAt(e, path[path.length >> 1]);
    group.runs.push(run);
    if (reuse) {
      group.inputs.push('run', lookKey(e), e.height, run.closed, gatePosts.has(path[0]), gatePosts.has(path[path.length - 1]), path.length);
      for (const p of path) group.inputs.push(p.x, p.y);
    }
  }
  for (const gate of gates) {
    const { a, b, source: e } = gate,
      group = groupAt(e, a);
    group.gates.push(gate);
    if (reuse) group.inputs.push('gate', lookKey(e), e.height, a.x, a.y, b.x, b.y);
  }
  return yield* SeatedMeshes.composeSteps(reuse, function* (batch) {
    const buildings: PlacedBuilding[] = [];
    for (const [key, group] of groups) {
      buildings.push(...batch(key, group.inputs, heightAt, at => yardBatch(key, group, gatePosts, palette, at)));
      yield;
    }
    return buildings;
  });
}

function yardBatch(key: string, { runs, gates }: YardGroup, gatePosts: Set<Point>, palette: CityPalette, heightAt?: City3dHeight): PlacedBuilding[] {
  const first = runs[0]?.source ?? gates[0].source;
  const batch: YardBatch = { details: [], gates: [], sheetFaces: [], culture: first.culture ?? '', roof: new RoofBuilder(), ground: [], lines: [], material: first.material, bottom: Infinity, top: -Infinity, minX: Infinity, minY: Infinity, maxX: -Infinity, maxY: -Infinity };
  const memo = new Map<string, ReturnType<typeof lookOf>>();
  const lookOf = (e: YardBoundary) => {
    const style = yardStyle(e, palette),
      own = wallOf(e),
      make = makeOf(e.make ?? plainMake(e.material, e.fenceStyle === 'wattle'))!,
      matter = own.material,
      cover = e.house?.cover ?? 'tile',
      roof = e.house?.roof ?? hexOf(buildingTint(batch.culture, matter, 'tile', 0.5).roof),
      id = e.material === 'hedge' ? 'city3d:yard:hedge' : e.material === 'wall' ? `city3d:wall:${make.form === 'slabs' ? 'stone' : matter}` : 'city3d:detail:weathered-wood',
      body = tinted(id, yardMeshTint(style.color)),
      cap = tinted(e.material === 'wall' && own.coping === 'tile' ? 'city3d:cover:tile' : id, yardMeshTint(style.accent, TOP_LIGHT)),
      stone = tinted('city3d:wall:stone', yardMeshTint(hexOf(buildingTint(batch.culture, 'stone', 'tile', 0.5).wall)));
    return {
      make,
      own,
      paint: { body, cap, post: tinted('city3d:detail:weathered-wood', yardMeshTint(style.jamb)), stone },
      wall: e.material === 'wall' ? body : stone,
      cover: tinted(`city3d:cover:${cover}`, yardMeshTint(roof)),
      height: Math.max(0.5, e.height ?? make.height ?? 1.3),
      chart: wallChart(batch.culture, own),
    };
  };
  const look = (e: YardBoundary) => {
    const key = `${lookKey(e)}/${e.height ?? ''}`;
    let held = memo.get(key);
    if (!held) memo.set(key, (held = lookOf(e)));
    return held;
  };
  const face = (pts: Vertex3[], grounds: number[], m: string, chart?: number[]): void => {
    const before = batch.roof.vertices.length;
    if (chart) batch.roof.charted(pts, m, chart);
    else batch.roof.face(pts, m);
    if (batch.roof.vertices.length === before) return;
    batch.ground.push(...grounds);
    for (const p of pts) {
      batch.bottom = Math.min(batch.bottom, p.z);
      batch.top = Math.max(batch.top, p.z);
    }
  };
  const extend = (p: Point, h: number): void => {
    batch.minX = Math.min(batch.minX, p.x - h);
    batch.minY = Math.min(batch.minY, p.y - h);
    batch.maxX = Math.max(batch.maxX, p.x + h);
    batch.maxY = Math.max(batch.maxY, p.y + h);
  };
  /** Faces that the crafted levels build again. */
  const plain = (build: () => void): void => {
    const start = batch.roof.faces.length;
    build();
    if (batch.roof.faces.length > start) batch.sheetFaces.push([start, batch.roof.faces.length]);
  };
  for (const run of runs) {
    const e = run.source,
      points = yardStations(run.path, run.closed, heightAt),
      { make, own, paint, height, chart } = look(e),
      coping = copingRise(own),
      masonry = make.form === 'wall';
    const raised: RaisedRun = { make, points, closed: run.closed, gated: [gatePosts.has(run.path[0]), gatePosts.has(run.path[run.path.length - 1])], height, paint, coping };
    if (masonry) {
      raised.wall = own;
      raised.tops = yardWallRun(points, run.closed, height, own, chart, { body: paint.body, coping: paint.cap }, face).map(({ line, top }) => line.map((st, i) => ({ ...st, z: top[i] })));
    }
    plain(() => raiseRun(raised, false, face));
    batch.details.push(raised);
    const half = masonry ? own.half : make.base === 'hedge' ? 0.24 : make.form === 'slabs' ? 0.12 : 0.035;
    batch.lines.push({ stations: points, closed: run.closed, height: masonry ? height + coping : height, half, side: paint.body, top: make.base === 'fence' ? paint.body : paint.cap });
    for (const p of run.path) extend(p, half + 0.9);
  }
  for (const { a, b, source: e } of gates) {
    const { make, own, paint, height, chart, wall, cover } = look(e),
      l = Math.hypot(b.x - a.x, b.y - a.y),
      ux = (b.x - a.x) / l,
      uy = (b.y - a.y) / l,
      // A built gate has its own piers; any other stands between two of the wall's.
      piers = make.form === 'wall' && !BUILT.has(make.gate),
      ground = (p: Point): LegEnd => ({ x: p.x, y: p.y, g: heightAt?.(p.x, p.y) || 0 });
    for (const p of [a, b]) {
      extend(p, 1.1);
      if (!piers) continue;
      const into = (p === a ? -1 : 1) * Math.max(0.2, own.half + 0.05);
      yardPier({ x: p.x + ux * into, y: p.y + uy * into, mx: -uy, my: ux, s: 0, g: ground(p).g }, height + 0.24, own, chart, { body: paint.body, coping: paint.cap }, face);
    }
    const raised: RaisedGate = { make, a: ground(a), b: ground(b), height, paint, wall, cover, piers };
    plain(() => raiseGate(raised, false, face));
    batch.gates.push(raised);
  }
  if (!batch.roof.faces.length) return [];
  const lo = { x: batch.minX, y: batch.minY },
    hi = { x: batch.maxX, y: batch.maxY },
    footprint: Surface = [{ outer: [lo, hi, hi, lo], holes: [] }];
  const pattern: MaterialPattern = batch.material === 'wall' ? 'stone' : 'wood',
    origin = { x: (lo.x + hi.x) / 2, y: (lo.y + hi.y) / 2 };
  const volume = baseVolume(`yard:${key}:v`, footprint, batch.bottom, batch.top - batch.bottom, 0, slots(pattern, pattern), batch.roof.mesh(), 'RF-FLAT', { footprint: [], z_min_m: batch.bottom, z_max_m: batch.bottom }, []);
  volume.envelope = 'open';
  const building: import('../craftedBoundaries').BoundaryBuilding & { yard: YardMesh } = {
    id: `yard:${key}`,
    parcel_id: '',
    function: 'collective',
    culture: { culture: batch.culture, pack: '', mode: 'inspired', borrowing: null } as unknown as PlacedBuilding['culture'],
    recipe_id: 'city3d-yard',
    variant_id: `yard:${batch.material}`,
    transform: { origin, orientation_deg: 0 },
    ground_z_m: batch.bottom,
    footprint,
    roof_footprint: footprint,
    courtyards: [],
    circulation: [],
    entrance: origin,
    access_id: '',
    volumes: [volume],
    useful_area_m2: 0,
    domestic_units: 0,
    structural_features: [],
    simplification: 'recipe_volumes',
    diagnostics: ['city3d yard enclosure'],
    resolved: null,
    boundary: { lines: [], runs: batch.details, gates: batch.gates },
    yard: { ground: batch.ground, lines: batch.lines, sheetFaces: batch.sheetFaces },
  };
  return [building];
}
