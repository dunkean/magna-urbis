import { gunzipSync, strFromU8, unzipSync } from 'fflate';
import { describe, expect, it } from 'vitest';
import type { World } from '../../src/gen/types';
import { mapMesh, type MapMesh } from '../../src/v2/mapMesh';
import { encodeMapMesh, mapGlb, mapObj } from '../../src/v2/meshFormats';
import { uvttFrame, type TableScene } from '../../src/v2/uvtt';
import { encodeVttMap, foundryScene } from '../../src/v2/vttFormats';

const png = Uint8Array.from(Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVQIHWP4z8DwHwAFgAI/ScLttAAAAABJRU5ErkJggg==', 'base64'));
const world = { mapSize: 80, terrain: { height: { w: 2, h: 2, data: new Float32Array([4, 8, 4, 8]) } } } as World;

const model = (): Promise<MapMesh> => mapMesh(world, { x: 10, y: 20, width: 40, height: 20 }, 2, { city: false, roads: false }, false, false);

describe('3D map packages', () => {
  it('creates a metric terrain mesh and an aligned GLB with the texture embedded', async () => {
    const scene = await model();
    const [terrain] = scene.parts;
    expect(scene.origin).toEqual({ x: 10, y: 20 });
    expect(Array.from(terrain.positions.slice(0, 3))).toEqual([0, expect.any(Number), 0]);
    expect(Array.from(terrain.positions.slice(-3))).toEqual([40, expect.any(Number), 20]);
    expect(terrain.normals[1]).toBeGreaterThan(0);
    expect(Array.from(terrain.uvs!.slice(-2))).toEqual([1, 1]);
    const glb = mapGlb(scene, png);
    const header = new DataView(glb.buffer);
    const jsonLength = header.getUint32(12, true);
    const json = JSON.parse(strFromU8(glb.subarray(20, 20 + jsonLength)));
    expect(header.getUint32(0, true)).toBe(0x46546c67);
    expect(header.getUint32(8, true)).toBe(glb.length);
    expect(json.meshes[0].primitives[0]).toMatchObject({ indices: 3, attributes: { POSITION: 0, NORMAL: 1, TEXCOORD_0: 2 } });
    expect(json.accessors[0].max[0]).toBe(40);
    expect(json.accessors[0].max[2]).toBe(20);
    const image = json.bufferViews[json.images[0].bufferView];
    expect(glb.subarray(28 + jsonLength + image.byteOffset, 28 + jsonLength + image.byteOffset + image.byteLength)).toEqual(png);
  });

  it('binds the OBJ texture and produces a self-contained Godot project', async () => {
    const mesh = await model();
    const obj = mapObj(mesh, png);
    expect(strFromU8(obj['map.obj'])).toContain('f 1/1/1 4/4/4 2/2/2');
    expect(strFromU8(obj['map.obj'])).toContain('vt 1 0');
    expect(strFromU8(obj['map.mtl'])).toContain('map_Kd terrain.png');
    const godot = unzipSync((await encodeMapMesh(mesh, 'godot', 'town', png)).bytes);
    expect(strFromU8(godot['project.godot'])).toContain('run/main_scene="res://map.tscn"');
    expect(strFromU8(godot['map.tscn'])).toContain('path="res://map.glb"');
    expect(strFromU8(godot['map.tscn'])).toContain('rotation_degrees = Vector3(-40, 0, 0)');
    expect(strFromU8(godot['map.tscn'])).toContain('current = true');
    expect(godot['map.glb']).toEqual(mapGlb(mesh, png));
  });

  it('keeps Unity import IDs stable for assets at the same project path', async () => {
    const mesh = await model();
    const first = gunzipSync((await encodeMapMesh(mesh, 'unity', 'town', png)).bytes);
    const second = gunzipSync((await encodeMapMesh(mesh, 'unity', 'town', png)).bytes);
    expect(first).toEqual(second);
    const files: Record<string, string> = {};
    for (let at = 0; first[at];) {
      const name = strFromU8(first.slice(at, at + 100)).split('\0')[0];
      const size = Number.parseInt(strFromU8(first.slice(at + 124, at + 135)), 8);
      files[name] = strFromU8(first.slice(at + 512, at + 512 + size));
      at += 512 + Math.ceil(size / 512) * 512;
    }
    const ids = Object.fromEntries(
      Object.entries(files)
        .filter(([name]) => name.endsWith('/pathname'))
        .map(([name, path]) => [path.split('/').at(-1), name.split('/')[0]]),
    );
    expect(Object.keys(ids)).toEqual(['map.obj', 'map.mtl', 'terrain.png', 'Map.shader', 'Terrain.mat']);
    expect(files[`${ids['map.obj']}/asset.meta`]).toContain(`guid: ${ids['Terrain.mat']}, type: 2`);
    expect(files[`${ids['Terrain.mat']}/asset`]).toContain(`fileID: 2800000, guid: ${ids['terrain.png']}, type: 3`);
    expect(files[`${ids['terrain.png']}/asset.meta`]).toContain('textureShape: 1');
  });
});

describe('Foundry VTT scene archive', () => {
  it('puts walls and doors in pixels and pairs the scene with its background', async () => {
    const rect = { x: 0, y: 0, width: 100, height: 60 },
      frame = uvttFrame(rect, 1000, 5),
      a = { x: 7.5, y: 10 },
      b = { x: 10, y: 10 };
    const table: TableScene = { rect, objects: { doors: [], lights: [], outlines: [], low: [], high: [] }, town: { walls: [{ points: [{ x: 5, y: 10 }, a], closed: false }], gates: [[a, b]] } };
    const look = { light: 'day', unit: 'm' } as const,
      scene = foundryScene(table, frame, 'Old Town', 'town.png', look);
    expect(scene).toMatchObject({
      width: 1000,
      height: 600,
      grid: { size: 50, distance: 5, units: 'm' },
      walls: [
        { c: [50, 100, 75, 100], door: 0, move: 20, sight: 20 },
        { c: [75, 100, 100, 100], door: 1 },
      ],
    });
    const archive = await encodeVttMap('foundry', table, frame, new Blob([png]), 'town', look, undefined, 'Old Town');
    const files = unzipSync(new Uint8Array(await archive.blob.arrayBuffer()));
    expect(files['town.png']).toEqual(png);
    expect(JSON.parse(strFromU8(files['town.json']))).toEqual(scene);
    expect(strFromU8(files['README.txt'])).toContain('town.json');
  });
});

describe('separate buildings', () => {
  it('gives each building its name, its own origin and its own materials', () => {
    const triangle = (x: number) => [x, 5, 0, x + 2, 5, 0, x, 7, 4];
    const scene = {
      parts: [
        {
          name: 'Buildings',
          color: '#aa0000',
          positions: new Float32Array([...triangle(10), ...triangle(30)]),
          normals: new Float32Array(18),
          featureRanges: [
            { sourceId: 'a', firstTriangle: 0, triangleCount: 1 },
            { sourceId: 'b', firstTriangle: 1, triangleCount: 1 },
          ],
        },
        { name: 'Buildings', color: '#00aa00', positions: new Float32Array(triangle(30)), normals: new Float32Array(9), featureRanges: [{ sourceId: 'b', firstTriangle: 0, triangleCount: 1 }] },
      ],
      origin: { x: 0, y: 0 },
      width: 40,
      depth: 40,
      lowestPoint: 5,
      highestPoint: 7,
    } as MapMesh;
    const glb = mapGlb(scene, undefined, { separate: true, names: new Map([['b', 'Abbey']]) }),
      json = JSON.parse(strFromU8(glb.subarray(20, 20 + new DataView(glb.buffer).getUint32(12, true))));
    expect(json.nodes.map((n: { name: string }) => n.name)).toEqual(['Building 1', 'Abbey', 'Buildings']);
    expect(json.nodes[1].translation).toEqual([31, 5, 2]);
    expect(json.meshes[1].primitives).toHaveLength(2);
    expect(json.scenes[0].nodes).toEqual([2]);
    expect(json.accessors[0].min).toEqual([-1, 0, -2]);
    const obj = strFromU8(mapObj(scene, undefined, { separate: true, names: new Map([['b', 'Abbey']]) })['map.obj']);
    expect(obj.match(/^(o|usemtl|f) .*/gm)).toEqual(['o Building 1', 'usemtl Color_aa0000', 'f 1//1 2//2 3//3', 'o Abbey', 'usemtl Color_aa0000', 'f 4//4 5//5 6//6', 'usemtl Color_00aa00', 'f 7//7 8//8 9//9']);
  });
});
