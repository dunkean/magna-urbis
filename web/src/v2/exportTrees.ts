import { GROUND_STYLES } from '../render/style';
import type { ExportRect } from '../ui/exportCropGeometry';
import { farmTreeIndex } from '../render/farmTrees';
import { TREE_STRIDE, seasonedTree, treeSeasonUniforms, type TreeInputs } from '../render/terrain3dTrees';
import { TREE_MESHES, PAINTED_TRUNK, SATELLITE_TREES } from '../render/world/treesShader';
import { treeBuildings } from '../render/world/treesBuildings';
import { TreeContent } from '../render/world/treesContent';
import { PaintedTreePlacement, SNOW_TOP, type PaintedTreePalette } from '../render/world/paintedTrees3d';
import { VEGETATION_FAMILIES } from '../render/ground/modules/vegetationAtlas';
import { treeRoots } from '../render/vegetation/rootCache';
import type { Building3dScene, BuildingVector } from '../render/urbanBuildingGeometry';
import { bareMiddleMesh } from '../../../rust/bridge/bareTree';
import { renderV2ZoneUniform } from '../../../rust/bridge/terrainRenderV2Zones';
import { TREE_VOLUME_BLOCK } from '../../../rust/bridge/treeOwnership';
import { forestHash } from '../../../rust/bridge/terrainForest';
import { v2BuildingOccupation, v2DisplayForest, v2VegetationWater } from './displayForest';
import { displayTerrainSettings } from './displayBiome';
import { resolveSettingsAppearance } from './appearance';
import { nativeCitiesOf } from './nativeProducts';
import { renderScene } from './renderScene';
import { materialConfiguration } from './display/materialInputs';
import { v2Terrain3dGround } from './urban3d';
import { paintedTreeLook, volumeGround, woodsLook } from './treeLook';
import type { MeshPart } from './mapMesh';
import type { World } from '../gen/types';
import type { V2Settings } from './contracts';

const MAX_TREES = 8000;
/** Root blocks (TREE_VOLUME_BLOCK) an export reads at most: a larger area samples one block per square of blocks. */
const MAX_BLOCKS = 256;
const clamp = (x: number, low: number, high: number): number => Math.min(high, Math.max(low, x));
const profiles = [
  { height: [0.0, 0.1, 0.3, 0.55, 0.8, 1], radius: [0, 0.72, 0.98, 0.9, 0.68, 0] },
  { height: [0, 0.3, 0.33, 0.62, 0.65, 1], radius: [1, 0.69, 0.86, 0.51, 0.61, 0] },
  { height: [0, 0.3, 0.62, 0.86, 0.96, 1], radius: [0, 0.55, 0.88, 1, 0.92, 0] },
];

/** The trees of the export's look, as the 3D view places them (v2/treeLook.ts): the Satellite stand for the physical looks
 * and for the styles that draw their woods as tints or signs, the Painted map's woods and the Parchment's wood marks for those
 * two. The same root blocks serve the 3D view and the export (render/vegetation/rootCache.ts). */
export async function exportTreeInputs(world: World, settings: V2Settings): Promise<Omit<TreeInputs, 'height'> | undefined> {
  const selected = resolveSettingsAppearance(settings, world, 'export');
  if (selected.underdark) return;
  const ground = v2Terrain3dGround(world, settings, volumeGround(selected));
  if (!ground) return;
  const [field, occupation] = await Promise.all([v2DisplayForest(world, settings, woodsLook(selected)), v2BuildingOccupation(world).read()]);
  if (!field) return;
  const effective = displayTerrainSettings(settings, world.mapSize);
  const terrain = renderScene(world, settings).terrain;
  const towns = nativeCitiesOf(world);
  const visibleWater = selected.ground.layers.water && selected.composition.networks.water.visible;
  const rivers = materialConfiguration(terrain, effective, selected, world, towns, visibleWater, '')?.rivers;
  const look = paintedTreeLook(world, selected, ground),
    climate = { temperature: ground.climate.temperature, rainfall: ground.climate.precipitation };
  return {
    field,
    occupation,
    seed: ground.seed >>> 0,
    climate: ground.climate,
    climateZone: ground.climateZone,
    zone: renderV2ZoneUniform(ground.climateZone),
    season: ground.v2Season ?? 0.5,
    crownSnow: ground.v2Calendar?.crownSnow,
    calendar: ground.v2Calendar,
    renderV2: look ? 0 : 1,
    // Only cartographic trees use the paper ramp. A physical paper wash belongs to the ground.
    paperMap: !look && GROUND_STYLES[selected.styleId].physical?.kind !== 'paperWash' && (selected.traits.paperMap || !!GROUND_STYLES[selected.styleId].paperCanopy),
    water: v2VegetationWater(world, rivers),
    painted: look && new PaintedTreePlacement({ ...look, seed: ground.seed >>> 0, climate, zone: ground.climateZone }),
    farms: farmTreeIndex(world.landuse?.farmsteads),
  };
}

function treeColor(rgb: readonly number[], snow: number): string {
  const white = [0.84, 0.88, 0.9];
  return '#' + rgb.map((x, i) => (Math.round(clamp(x + (white[i] - x) * snow, 0, 1) * 15) * 17).toString(16).padStart(2, '0')).join('');
}

/** The roots of the export area, from the shared root blocks; a large area samples one block per square of blocks. */
export function* exportRoots(inputs: TreeInputs, area: ExportRect, buildings?: Building3dScene): Generator<void, { data: Float32Array; at: number }[]> {
  const block = TREE_VOLUME_BLOCK,
    bx0 = Math.floor(area.x / block),
    bx1 = Math.ceil((area.x + area.width) / block),
    by0 = Math.floor(area.y / block),
    by1 = Math.ceil((area.y + area.height) / block),
    step = Math.ceil(Math.sqrt(((bx1 - bx0) * (by1 - by0)) / MAX_BLOCKS));
  const content = new TreeContent(inputs),
    occupied = treeBuildings(buildings),
    kept: { data: Float32Array; at: number }[] = [];
  for (let sy = by0; sy < by1; sy += step)
    for (let sx = bx0; sx < bx1; sx += step) {
      const bx = sx + (step === 1 ? 0 : forestHash(sx, sy, 118, inputs.seed) % Math.min(step, bx1 - sx)),
        by = sy + (step === 1 ? 0 : forestHash(sx, sy, 119, inputs.seed) % Math.min(step, by1 - sy));
      const { data, count } = yield* treeRoots.blockSteps(inputs, content, bx, by);
      for (let i = 0; i < count; i++) {
        const at = i * TREE_STRIDE,
          x = data[at],
          y = data[at + 1];
        // A negative range jitter marks the Parchment's grass tufts: no tree.
        if (inputs.painted && data[at + 7] < 0) continue;
        if (x >= area.x && y >= area.y && x < area.x + area.width && y < area.y + area.height && (!occupied || occupied.keeps(x, y, data[at + 3]))) kept.push({ data, at });
      }
      yield;
    }
  return kept;
}

const CONIFERS = VEGETATION_FAMILIES.conifer;
/** A brushed tree (Painted map, Parchment) as the export's model: the billboard's crown radius, its side view's height, its
 * brush's habit (needle or broadleaf), the palette's leaf colour of its pigment, bare when its leaves fell, the crown snow. */
function brushedTree(palette: PaintedTreePalette & { atlas: string }, tree: Float32Array): { r: number; h: number; depth: number; form: number; phase: number; rgb: number[]; bare: boolean; snow: number } {
  const [, , z, r, side, brush, turn, , red, green, blue, flags] = tree;
  const bits = Math.round(flags),
    pigment = bits & 3,
    sheds = (bits & 4) !== 0,
    draw = (bits >> 3) & 255,
    specimen = Math.abs(brush) - 1,
    needle = specimen >= CONIFERS.first && specimen < CONIFERS.first + CONIFERS.count,
    bare = sheds && draw / 256 >= palette.season[0],
    tint = palette.atlas === 'paper' ? [palette.tints[0], palette.tints[1], palette.tints[2]] : [red * palette.tints[pigment * 3], green * palette.tints[pigment * 3 + 1], blue * palette.tints[pigment * 3 + 2]],
    snow = palette.snow[Math.min(15, Math.max(0, Math.round((z / SNOW_TOP) * 15)))];
  return { r, h: side, depth: 0.8 * side, form: needle ? 1 : 0, phase: (turn % 1) * 2 * Math.PI, rgb: tint.map((c, i) => c + (palette.snowColor[i] - c) * snow), bare, snow };
}

/** Meshes at the roots the 3D view stands, with their species and season colours, independent of camera distance. */
export function* exportTreeParts(inputs: TreeInputs, area: ExportRect, buildings?: Building3dScene): Generator<void, MeshPart[]> {
  const kept = yield* exportRoots(inputs, area, buildings);
  const parts = new Map<string, { positions: number[]; normals: number[] }>();
  const count = Math.min(MAX_TREES, kept.length);
  const painted = inputs.painted,
    brushed = painted && { ...painted.palette, atlas: painted.atlas },
    bark = painted ? (painted.atlas === 'paper' ? Array.from(painted.palette.wood) : PAINTED_TRUNK) : inputs.paperMap ? PAINTED_TRUNK : SATELLITE_TREES.trunk,
    season = treeSeasonUniforms(inputs);
  for (let j = 0; j < count; j++) {
    const { data, at } = kept[Math.floor((j * kept.length) / count)];
    const tree = data.subarray(at, at + TREE_STRIDE),
      x = tree[0],
      y = tree[1],
      z = tree[2];
    let r: number, h: number, depth: number, form: number, phase: number, rgb: readonly number[], bare: boolean, snow: number;
    if (brushed) ({ r, h, depth, form, phase, rgb, bare, snow } = brushedTree(brushed, tree));
    else {
      const seasoned = seasonedTree(season, [tree[8], tree[9], tree[10]], tree[11], tree[7] / (2 * Math.PI), z);
      [r, h, depth, form, phase] = [tree[3], tree[4], tree[5], tree[6], tree[7]];
      rgb = seasoned.rgb;
      bare = seasoned.bare;
      snow = clamp(seasoned.snow / 0.45, 0, 0.95);
    }
    const conifer = form === 1 || form === 3,
      parasol = form >= 2;
    const bottom = clamp(h - depth, 0.02 * h, 0.75 * h);
    const stem = Math.max(conifer ? h / 90 : h / 64, r / (conifer ? 8 : 12), 0.17);
    const trunk = treeColor(bark, bare ? snow * 0.25 : 0),
      crown = treeColor(rgb, brushed ? 0 : snow);
    const source = bare ? bareMiddleMesh : TREE_MESHES[1];
    const profile = profiles[parasol ? 2 : conifer ? 1 : 0];
    const points: BuildingVector[] = [];
    const cos = Math.cos(phase),
      sin = Math.sin(phase);
    for (let v = 0; v < source.vertices.length; v += 4) {
      const [ring, shape, u, vAxis] = source.vertices.slice(v, v + 4);
      let altitude: number, a: number, b: number;
      if (bare) {
        a = ring * r;
        b = u * r;
        altitude = shape * h;
      } else {
        const k = form === 1 && ring === 2 ? 0 : ring;
        const width = ring < 0 ? (ring === -2 ? stem * 1.3 : stem * 0.78) : r * profile.radius[k];
        a = u * width + (parasol && ring >= 0 ? 0.14 * r * profile.height[k] : 0);
        b = vAxis * width;
        altitude = ring === -2 ? -0.25 : ring === -3 ? bottom + 0.25 * (h - bottom) : bottom + profile.height[k] * (h - bottom);
      }
      points.push([x - area.x + a * cos - b * sin, z + altitude, y - area.y + a * sin + b * cos]);
    }
    for (let k = 0; k < source.indices.length; k += 3) {
      const a = points[source.indices[k]],
        b = points[source.indices[k + 2]],
        c = points[source.indices[k + 1]];
      const ux = b[0] - a[0],
        uy = b[1] - a[1],
        uz = b[2] - a[2],
        vx = c[0] - a[0],
        vy = c[1] - a[1],
        vz = c[2] - a[2];
      const normal = [uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx];
      const length = Math.hypot(...normal);
      if (!length) continue;
      const tint = bare || k < 12 ? trunk : crown;
      let batch = parts.get(tint);
      if (!batch) parts.set(tint, (batch = { positions: [], normals: [] }));
      const n = normal.map(v => v / length);
      batch.positions.push(...a, ...b, ...c);
      batch.normals.push(...n, ...n, ...n);
    }
    if (j % 128 === 0) yield;
  }
  return [...parts].map(([color, part]) => ({ name: 'Trees', color, positions: Float32Array.from(part.positions), normals: Float32Array.from(part.normals) }));
}
