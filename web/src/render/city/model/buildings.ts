/**
 * Builds the buildings of a town (`CityBuildings`) from its placed buildings: plan links (parcel, role, family),
 * material culture, roof pans with their light, snow share and grain family, cast shadows, mill marks. Called once per
 * town by the pages, or per chunk by the parallel build (cityBuildingsParallel.ts).
 */
import type { Point, Shape } from '../../../../../rust/bridge/urban';
import type { PlacementBatch, PlacedBuilding } from '../../../../../rust/bridge/urbanArchitecture';
import { buildingHeat, roofSnowPatches, roofSnowRidgeMelt, roofSnowShare, snowLine } from '../../roofSnow';
import { splitRoofOutline } from '../../roofOutline';
import { COVER_GRAINS, roofCourseDirection, roofGrain as roofGrainFamily } from '../../buildingMaterials';
// enclosures hook (cityLotEnclosures.ts)
// walls hook (cityWalls.ts)
import { loftRidges, massingFootprint, massingTerraces, planRoof, pieceShadows, pieceVolumes, readMassing, stiltDeck, stiltSupports, planFaceLight, pieceShadow, type PlanRoofFace, type ResolvedVolume } from '../../cityMassing';
import { newellNormal } from '../../faceNormal';
import { fungalPlan, isMyconidCulture } from '../../fungalForm';
import { differenceS, unionS } from '../../../gen/geo/bool';
import { polygonArea } from '../../../gen/core/geom';
import { clipHalfPlaneConvex } from '../../../gen/geo/split';
import { buildingRoofRidges } from '../../urbanBuildingLod';
import { ruinFootprint } from '../../cityRuins';
import { roleFamily } from '../look';
import { CityAllocation, CityScene, CityBuilding, CityBuildings, CityRoofShape } from './contract';
import { surfaceBox, SpatialBins } from './geometry';
import { AllocationContract } from './scene';

/** Split a pan side at the ends of each visible stretch so both renderers can use the same outline. */
function roofShape(face: PlanRoofFace): CityRoofShape {
  const outer = face.points.map(({ x, y }) => ({ x, y })),
    holes = face.holes ?? [],
    pan = { normal: face.normal, light: face.light };
  if (!face.lines) return { outer, holes, pan, ...(face.hiddenEdge === undefined ? {} : { hiddenEdge: face.hiddenEdge }) };
  const { points, omitOutline } = splitRoofOutline(outer, face.lines, (a, b, t) => ({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t }));
  return { outer: points, holes, pan, omitOutline };
}

function clipSnowPatch(points: Point[], ring: readonly Point[]): Point[] {
  const winding = polygonArea(ring) < 0 ? -1 : 1;
  for (let i = 0; i < ring.length && points.length; i++) {
    const a = ring[i],
      b = ring[(i + 1) % ring.length];
    points = clipHalfPlaneConvex(points, a, { x: (a.y - b.y) * winding, y: (b.x - a.x) * winding });
  }
  return points;
}

/** Sails and water wheels of a building's volumes (massing features), with their height above the building ground. */
function millMarks(volumes: readonly ResolvedVolume[] | undefined): CityBuilding['marks'] {
  const marks: NonNullable<CityBuilding['marks']> = [];
  for (const v of volumes ?? [])
    for (const f of v.detail?.features ?? []) {
      if (f.kind === 'sails') marks.push({ kind: 'sails', x: f.x, y: f.y, w: f.w, d: f.d, z: v.eave_m + f.h, angle: f.angle, turn: f.turn ?? 0 });
      else if (f.kind === 'wheel') marks.push({ kind: 'wheel', x: f.x, y: f.y, w: f.w, d: f.d, z: (v.base_m ?? 0) + f.h, angle: f.angle, turn: f.turn ?? 0 });
    }
  return marks.length ? marks : undefined;
}
function nativePlanRoof(building: PlacedBuilding, surface: CityBuilding['surface']): PlanRoofFace[] {
  const mesh = (building.volumes ?? []).flatMap((volume, vol) => {
    const roof = volume.roof_mesh;
    return (roof?.faces ?? []).flatMap(face => {
      if (face.normal[2] < 0.08 || face.vertices.length < 3) return [];
      const points = face.vertices.map(index => roof.vertices[index]);
      if (points.some(p => !p || !Number.isFinite(p.x) || !Number.isFinite(p.y) || !Number.isFinite(p.z))) return [];
      return [{ points, normal: face.normal, flat: face.normal[2] > 0.999, piece: 0, vol, cover: face.material || volume.materials.cladding, wall: volume.materials.coating, tone: 0.5 }];
    });
  });
  if (mesh.length) return mesh;
  const ridges = building.cartographic?.ridges;
  const height = building.cartographic?.height_m;
  if (!ridges?.length || !height || surface.length !== 1 || surface[0].holes?.length) return [];
  return (loftRidges(surface[0].outer, ridges, height * 0.72, height) ?? []).flatMap(face => {
    const normal = newellNormal(face.points);
    return normal ? [{ ...face, normal, piece: 0, vol: 0, cover: building.volumes?.[0]?.materials.cladding ?? '', wall: building.volumes?.[0]?.materials.coating ?? '', tone: 0.5 }] : [];
  });
}
/** Stable 0..1 value of a building id (one independent stream per salt). */
function idUnit(id: string, salt: number): number {
  let h = 2166136261 ^ salt;
  for (let i = 0; i < id.length; i++) h = Math.imul(h ^ id.charCodeAt(i), 16777619);
  return ((h >>> 8) & 0xffff) / 0xffff;
}
/** Buildings of a scene, linked to their parcel allocation for roles. `roofs: false` keeps the items (footprints, roles,
 * materials) without the roof pans, snow patches and cast shadows: the far view of a very large town, whose detail is
 * built later for the visible area only (v2/nativeCityMap.ts). */
/** Plan links of a building item (parcel, role, family, landmark): shared by `buildCityBuildings` and the parallel
 * build (cityBuildingsParallel.ts), whose workers have no plan. */
export function cityBuildingLink(building: PlacedBuilding, plan?: CityScene): Pick<CityBuilding, 'parcel' | 'role' | 'family' | 'landmark'> & { allocation?: CityAllocation } {
  const programme = (building as PlacedBuilding & { programme?: AllocationContract }).programme;
  const parcel = plan?.parcelById.get(building.parcel_id),
    allocation = parcel === undefined ? undefined : plan!.parcels[parcel].allocation;
  return { parcel, allocation, role: programme?.role ?? allocation?.role, family: roleFamily(programme?.role ?? allocation?.role, building.function), landmark: programme?.landmark === true || allocation?.landmark === true };
}
/** Material culture of a building: its own, else its parcel's allocation, else its town's. */
export function cityBuildingCulture(building: PlacedBuilding, plan?: CityScene): string {
  const { parcel, allocation } = cityBuildingLink(building, plan);
  return building.culture?.culture || allocation?.culture || (parcel === undefined ? '' : plan?.layouts[plan.parcels[parcel].layout]?.culture) || '';
}
/** Snow uses the mean altitude of each layout. A changed mean also invalidates roof paint outside a local edit. */
export const snowLevelsOf = new WeakMap<readonly CityBuilding[], string>();
/** Snow line of each item: the mean ground of its town. An item kept from an earlier build (buildingsReuse.ts) is copied
 * when its town's line moved: the picture on screen still draws the old one. */
export function citySnowAltitudes(items: CityBuilding[], plan?: CityScene): void {
  const altitudes = new Map<number, { sum: number; count: number }>();
  for (const b of items) {
    const town = b.parcel === undefined ? -1 : (plan?.parcels[b.parcel]?.layout ?? -1);
    const a = altitudes.get(town) ?? { sum: 0, count: 0 };
    a.sum += b.building.ground_z_m || 0;
    a.count++;
    altitudes.set(town, a);
  }
  const lines = new Map([...altitudes].sort((a, b) => a[0] - b[0]).map(([key, v]) => [key, snowLine(v.sum / v.count)]));
  snowLevelsOf.set(items, JSON.stringify([...lines]));
  items.forEach((b, i) => {
    const line = lines.get(b.parcel === undefined ? -1 : (plan?.parcels[b.parcel]?.layout ?? -1))!;
    if (b.snowAltitude === undefined) b.snowAltitude = line;
    else if (b.snowAltitude !== line) items[i] = { ...b, snowAltitude: line };
  });
}
/** Spatial bins of the items (same boxes as `buildCityBuildings`). */
export const cityBuildingBins = (items: readonly CityBuilding[]): SpatialBins =>
  new SpatialBins(
    items.map(b => surfaceBox([...b.surface, ...(b.footprint ?? [])])),
    64,
  );
/** The plan of each fruiting body of a myconid building (fungalForm.ts fungalPlan): its faces as pans of its volume,
 * and its outline as the building's surface. The volumes and seeds are those city3d/silhouette.ts stands in 3D: a
 * mushroom form is a fruiting body, a fungal or domed volume a side cell's shell. */
function fungalPlans(id: string, byPiece: readonly (readonly ResolvedVolume[])[]): Map<ResolvedVolume, { faces: PlanRoofFace[]; outline: Shape[] }> | undefined {
  let out: Map<ResolvedVolume, { faces: PlanRoofFace[]; outline: Shape[] }> | undefined;
  byPiece.forEach((volumes, i) =>
    volumes.forEach((v, j) => {
      const ring = v.shape.outer,
        fruiting = v.detail?.form === 'mushroom';
      if (!fruiting && (v.tree || !(v.cover === 'fungal' || v.roof === 'dome') || ring.length < 5 || v.shape.holes.length)) return;
      const raised = v.base_m ?? 0,
        plan = fungalPlan(`${id}:city3d:${i}:${j}`, ring, v.eave_m - raised, Math.max(0, v.rise_m), fruiting, (v.detail?.stilts_m ?? 0) + raised);
      const faces = plan.faces.flatMap(({ points, lines }) => {
        const normal = newellNormal(points);
        return normal ? [{ points, lines, normal, piece: i, vol: j, cover: v.cover, wall: v.wall, tone: v.tone, ...(v.tint ? { tint: v.tint } : {}) }] : [];
      });
      const shapes = plan.outlines.map(r => ({ outer: r.map(({ x, y }) => ({ x, y })), holes: [] as Point[][] }));
      (out ??= new Map()).set(v, { faces, outline: shapes.length > 1 ? unionS(shapes[0], ...shapes.slice(1)) : shapes });
    }),
  );
  return out;
}
/** `cultures`: the material culture of each building of the batch, given by the caller (a worker chunk has no plan);
 * `rawRoofs`: the roof arrays are returned even when they hold no pan (a chunk's shadows stay aligned with its items). */
export function buildCityBuildings(batch: Pick<PlacementBatch, 'buildings'> | undefined, plan?: CityScene, options: { roofs?: boolean; cultures?: readonly string[]; rawRoofs?: boolean; native?: boolean } = {}): CityBuildings {
  const withRoofs = options.roofs !== false;
  const items: CityBuilding[] = [],
    byId = new Map<string, number>();
  const roofShapes: CityRoofShape[] = [],
    roofOwner: number[] = [],
    roofLight: number[] = [],
    roofCover: string[] = [],
    roofWall: string[] = [],
    roofTone: number[] = [],
    roofDir: number[] = [],
    roofFlat: number[] = [],
    roofSnow: number[] = [],
    roofPatch: number[] = [],
    roofGrainOf: number[] = [],
    roofRim: number[] = [],
    roofTint: (string | undefined)[] = [],
    shadows: Shape[][] = [];
  let bi = -1;
  for (const building of batch?.buildings ?? []) {
    bi++;
    let surface = building.roof_footprint.length ? building.roof_footprint : building.footprint;
    if (!surface.length) continue;
    const programme = (building as PlacedBuilding & { programme?: AllocationContract }).programme;
    const link = cityBuildingLink(building, plan),
      parcel = link.parcel;
    const massing = readMassing(programme, building.footprint, building.id);
    const byPiece = massing && building.footprint.map((shape, i) => pieceVolumes(shape, massing[i])),
      volumes = byPiece?.flat(),
      first = volumes?.[0];
    const culture = options.cultures ? options.cultures[bi] : cityBuildingCulture(building, plan);
    // Myconid dwellings: the plan of the fruiting bodies their volumes stand in 3D (fungalForm.ts), outlined by their rims.
    const fungal = byPiece && isMyconidCulture(culture) ? fungalPlans(building.id, byPiece) : undefined;
    if (volumes) {
      if (fungal || volumes.some(v => v.detail?.stilts_m || ['tree', 'mushroom', 'yurt', 'igloo', 'tower'].includes(v.detail?.form ?? '')))
        surface = volumes.flatMap(
          v =>
            fungal?.get(v)?.outline ??
            (v.detail?.stilts_m
              ? [
                  { ...v.shape, outer: stiltDeck(v.shape.outer) },
                  ...stiltSupports(v.shape.outer).map(p => ({
                    outer: [
                      { x: p.x - 0.16, y: p.y - 0.16 },
                      { x: p.x + 0.16, y: p.y - 0.16 },
                      { x: p.x + 0.16, y: p.y + 0.16 },
                      { x: p.x - 0.16, y: p.y + 0.16 },
                    ],
                    holes: [],
                  })),
                ]
              : [v.shape]),
        );
    }
    byId.set(building.id, items.length);
    items.push({
      id: building.id,
      surface,
      footprint: massingFootprint(building.footprint, massing),
      fn: building.function,
      role: link.role,
      family: link.family,
      landmark: link.landmark,
      parcel,
      building,
      ruins: ruinFootprint(building.footprint, programme, massing),
      stilts: volumes?.some(v => (v.detail?.stilts_m ?? 0) > 0),
      age: idUnit(building.id, 0x51ed),
      marks: millMarks(volumes),
      material: { culture, wall: first?.wall ?? '', cover: first?.cover ?? '', tone: first?.tone ?? 0.5, tint: first?.tint },
    });
    const terraces = massingTerraces(massing);
    if (terraces) items[items.length - 1].terraces = terraces;
    if (!withRoofs || (!massing && !options.native)) {
      shadows.push([]);
      continue;
    }
    const owner = items.length - 1,
      heat = buildingHeat(building.function, building.historicalCondition);
    let terraced = false;
    // Explicit pans come out of `planRoof` unchanged (no polygon boolean). A face of a small decorative volume is one
    // polygon carrying its own snow share (no inset snow patch, no ink edge): a third of the draws of a full face.
    // Every face keeps its own share of the mantle (pitch, cover, exposure, the heat of the building's use: one rule
    // for every roof). Its snow is one inset patch: eaves, hips and ridges stay free of snow, and a heated roof
    // leaves a wider bare strip below the ridge. Only the faces that reach the top of their volume open there: the
    // lower courses of a dome, a cone or a tent keep an even patch (no bare rings), the crown opens like a smoke hole.
    // The corners of each patch move a little (a hash of the building and the face, the same amplitude everywhere),
    // so the bare rim is not ruler-drawn; the patch never reaches the edge of its face.
    let planned = massing ? planRoof(building.footprint, massing) : nativePlanRoof(building, surface);
    if (fungal)
      planned = [
        ...planned.filter(face => {
          const v = byPiece![face.piece]?.[face.vol];
          return !v || !fungal.has(v);
        }),
        ...[...fungal.values()].flatMap(f => f.faces),
      ];
    const tops = new Map<number, number>();
    if (!massing && !planned.length) items[owner].roofRidges = buildingRoofRidges(building);
    for (const face of planned) {
      const key = face.piece * 4096 + face.vol;
      let top = tops.get(key) ?? -Infinity;
      for (const p of face.points) if (p.z > top) top = p.z;
      tops.set(key, top);
    }
    const snowSeed = Math.round(idUnit(building.id, 0x2b7) * 0xffff);
    let mantles: Map<NonNullable<PlanRoofFace['snowSource']>, ReturnType<typeof roofSnowPatches>> | undefined;
    for (const face of planned.flatMap((face, fi) => {
      const light = planFaceLight(face),
        share = roofSnowShare(face.normal, light, heat, face.cover);
      if (face.minor && share) return [{ ...face, snow: share }];
      if (face.snow === 0 || !share) return [{ ...face, snow: 0 }];
      const source = face.snowSource ?? face.points;
      let mantle = mantles?.get(source);
      if (!mantle) {
        const top = tops.get(face.piece * 4096 + face.vol)!,
          ridge = source.some(p => p.z > top - 0.05) ? roofSnowRidgeMelt(heat, light) : 0.055;
        mantle = roofSnowPatches(source, face.normal, 0.055, ridge, snowSeed + fi * 131, 0.09);
        // All fragments of a clipped pan use the same mantle before clipping it to each piece.
        if (face.snowSource) (mantles ??= new Map()).set(source, mantle);
      }
      const patches = mantle.flatMap(p => {
        const points = face.snowSource ? clipSnowPatch(p.points, face.points).map(q => ({ ...q, z: source[0].z - ((q.x - source[0].x) * face.normal[0] + (q.y - source[0].y) * face.normal[1]) / face.normal[2] })) : p.points;
        return points.length < 3 ? [] : [{ ...face, points, snow: share, patch: 1 }];
      });
      return [{ ...face, snow: 0 }, ...patches];
    })) {
      if (face.normal[2] < 0.08 || face.points.length < 3) continue; // gable ends and walls are edge-on from above
      if (face.flat) items[owner].flat = true;
      terraced ||= !!face.terrace;
      // Grain family of the pan: by cover, flatness and culture; none on living crowns (tree dwellings) and on small
      // decorative volumes (chimneys, dormers: a few pixels).
      const grain = face.minor || byPiece?.[face.piece]?.[face.vol]?.tree ? undefined : roofGrainFamily(face.cover, !!face.flat || face.normal[2] > 0.995, culture);
      roofGrainOf.push(grain ? COVER_GRAINS.indexOf(grain) + 1 : 0);
      roofFlat.push(face.terrace ? 2 : face.flat ? 1 : 0);
      roofSnow.push(face.snow ?? 0);
      roofPatch.push('patch' in face ? face.patch : 0);
      roofRim.push(face.rim ? 1 : 0);
      roofTint.push(face.tint);
      roofShapes.push(roofShape('patch' in face ? { ...face, lines: undefined, hiddenEdge: undefined } : face));
      roofOwner.push(owner);
      roofLight.push(planFaceLight(face));
      roofCover.push(face.cover);
      roofWall.push(face.wall);
      roofTone.push(face.tone);
      roofDir.push(roofCourseDirection(face.normal, byPiece?.[face.piece]?.[face.vol]?.shape.outer ?? building.footprint[face.piece]?.outer ?? face.points));
    }
    const casts = building.footprint.flatMap((shape, i) => {
      if (massing?.[i]) return pieceShadows(shape, massing[i]);
      const height = building.cartographic?.height_m ?? 0;
      const shadow = pieceShadow(shape, height);
      return shadow ? [shadow] : [];
    });
    // Terrace receivers already have their own opaque shade. The ground pass must
    // contain only the exterior SE cast, with no overlapping hulls or courtyard wash.
    shadows.push(
      terraced && casts.length
        ? differenceS(
            unionS(casts[0], ...casts.slice(1)),
            [...building.footprint, ...surface].map(s => ({ outer: s.outer, holes: [] })),
          )
        : casts,
    );
  }
  citySnowAltitudes(items, plan);
  const roofs =
    roofShapes.length || options.rawRoofs
      ? {
          shapes: roofShapes,
          owner: Uint32Array.from(roofOwner),
          light: Float32Array.from(roofLight),
          cover: roofCover,
          wall: roofWall,
          tone: Float32Array.from(roofTone),
          dir: Float32Array.from(roofDir),
          flat: Uint8Array.from(roofFlat),
          snow: Float32Array.from(roofSnow),
          patch: Uint8Array.from(roofPatch),
          grain: Uint8Array.from(roofGrainOf),
          rim: Uint8Array.from(roofRim),
          tint: roofTint,
          shadows,
        }
      : undefined;
  return { items, byId, bins: cityBuildingBins(items), ...(roofs ? { roofs } : {}) };
}
