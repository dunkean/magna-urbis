/**
 * Retained solar house shadows of the live town: every wall of every house as one instance, swept on the GPU along the
 * sun (city/houseShadows.ts). The walls are uploaded once per town content; a new sun only changes a uniform. The same
 * instances draw the top view and the tilted map's drape tiles.
 */
import type { Enclosure } from '../../../../../rust/bridge/urban';
import { HOUSE_SHADOW_REACH, houseShadowEdges, houseShadowSourceBox, wallShadowEdges, type HouseShadowLight } from '../houseShadows';
import type { Box, CityBuildings } from '../model/contract';
import { EMPTY, overlaps } from '../model/geometry';
import type { CityGlSetOptions } from '../gl/contract';
import { CITY_EDIT_CELL, cellCandidates, cellsInRects, drawPageKey, pageOf } from '../gl/pages';
import { deletePending, finishProgram, programLinked, startProgram, type PendingProgram, type Program } from '../gl/programs';
import { InstanceRanges } from './instanceRanges';
import { GpuStageError } from '../../gpu/submission';
import { contextGeneration } from '../../gpu/context';

const VS = `#version 300 es
layout(location = 0) in vec4 aEdge;
layout(location = 1) in float aHeight;
uniform vec4 uRect;
uniform vec3 uLight;
void main() {
  vec2 p = (gl_VertexID & 1) == 0 ? aEdge.xy : aEdge.zw;
  if (gl_VertexID >= 2) p += uLight.xy * min(${HOUSE_SHADOW_REACH}.0, uLight.z * aHeight);
  vec2 t = (p - uRect.xy) / (uRect.zw - uRect.xy);
  gl_Position = vec4(2.0 * t.x - 1.0, 1.0 - 2.0 * t.y, 0.0, 1.0);
}`;
const FS = `#version 300 es
precision highp float;
uniform vec4 uTint;
out vec4 outColor;
void main() { outColor = vec4(uTint.rgb * uTint.a, uTint.a); }`;

interface Page {
  instances: InstanceRanges;
  cells: Map<number, Box>;
  bounds: Box;
}
/** The town walls hold one page of their own, beside the cells of the houses. */
const WALLS = -1;

export class LiveHouseShadows {
  private program?: Program;
  private pending?: PendingProgram;
  private readonly pages = new Map<number, Page>();
  private houses?: readonly CityBuildings[];
  private revision?: number;
  private job?: { houses: readonly CityBuildings[]; steps: Generator<void> };

  constructor(private readonly gl: WebGL2RenderingContext) {}

  get bytes(): number {
    let bytes = 0;
    for (const { instances } of this.pages.values()) bytes += instances.bytes;
    return bytes;
  }

  ready(houses: readonly CityBuildings[]): boolean {
    return this.houses === houses && !!this.program;
  }

  /** One slice of the link and of the wall upload; true once these houses are on the GPU. A local edit replaces only
   * the cells it touched, as the retained building plan does. */
  step(houses: readonly CityBuildings[], options: CityGlSetOptions | undefined, parallel: boolean, budgetMs: number, walls: readonly Enclosure[] = []): boolean {
    const gl = this.gl;
    if (!this.program) {
      this.pending ??= startProgram(gl, VS, FS);
      if (!programLinked(gl, this.pending, parallel)) return false;
      const pending = this.pending;
      this.pending = undefined;
      this.program = finishProgram(gl, pending);
    }
    if (this.houses === houses) return true;
    if (this.job?.houses !== houses) this.job = { houses, steps: this.build(houses, options, walls) };
    const deadline = performance.now() + budgetMs;
    do {
      if (this.job.steps.next().done) {
        this.job = undefined;
        return true;
      }
    } while (performance.now() < deadline);
    return false;
  }

  private *build(houses: readonly CityBuildings[], options: CityGlSetOptions | undefined, walls: readonly Enclosure[]): Generator<void> {
    const edit = options?.edit,
      dirty = edit && this.revision === edit.previous ? cellsInRects(edit.rects) : undefined,
      cells = new Map<number, { edges: number[]; bounds: Box }>();
    let count = 0;
    for (const town of houses)
      for (const i of cellCandidates(town.bins, town.items.length, dirty, CITY_EDIT_CELL)) {
        if (++count % 256 === 0) yield;
        const house = town.items[i].building,
          key = pageOf(house.footprint, CITY_EDIT_CELL);
        if (dirty && !dirty.has(key)) continue;
        const edges = houseShadowEdges(house);
        if (!edges.length) continue;
        let cell = cells.get(key);
        if (!cell) cells.set(key, (cell = { edges: [], bounds: { ...EMPTY } }));
        for (let j = 0; j < edges.length; j += 5) {
          const x0 = edges[j],
            y0 = edges[j + 1],
            x1 = edges[j + 2],
            y1 = edges[j + 3];
          cell.edges.push(x0, y0, x1, y1, edges[j + 4]);
          cell.bounds.minX = Math.min(cell.bounds.minX, x0, x1);
          cell.bounds.minY = Math.min(cell.bounds.minY, y0, y1);
          cell.bounds.maxX = Math.max(cell.bounds.maxX, x0, x1);
          cell.bounds.maxY = Math.max(cell.bounds.maxY, y0, y1);
        }
      }
    if (!dirty) this.clearPages(true);
    const changed = new Set<number>(),
      ramparts: number[] = [],
      around: Box = { ...EMPTY };
    for (const wall of walls) for (const v of wallShadowEdges(wall)) ramparts.push(v);
    for (let j = 0; j < ramparts.length; j += 5) {
      around.minX = Math.min(around.minX, ramparts[j], ramparts[j + 2]);
      around.minY = Math.min(around.minY, ramparts[j + 1], ramparts[j + 3]);
      around.maxX = Math.max(around.maxX, ramparts[j], ramparts[j + 2]);
      around.maxY = Math.max(around.maxY, ramparts[j + 1], ramparts[j + 3]);
    }
    let rampart = this.pages.get(WALLS);
    if (rampart || ramparts.length) {
      if (!rampart) this.pages.set(WALLS, (rampart = { instances: new InstanceRanges(this.gl, 5, 'town:shadows', 'required'), cells: new Map(), bounds: { ...EMPTY } }));
      rampart.instances.replace('walls', ramparts);
      if (ramparts.length) rampart.cells.set(WALLS, around);
      else rampart.cells.clear();
      changed.add(WALLS);
    }
    for (const key of dirty ?? cells.keys()) {
      const pageKey = drawPageKey(key),
        cell = cells.get(key);
      let page = this.pages.get(pageKey);
      if (!page && !cell) continue;
      // Required: a few hundred kB for a whole map, while the ground pages fill the ledger to its limit. As optional
      // they were refused after a second generation and the town lost its shadows for good (shadowFailure).
      if (!page) this.pages.set(pageKey, (page = { instances: new InstanceRanges(this.gl, 5, 'town:shadows', 'required'), cells: new Map(), bounds: { ...EMPTY } }));
      page.instances.replace(String(key), cell?.edges ?? []);
      if (cell) page.cells.set(key, cell.bounds);
      else page.cells.delete(key);
      changed.add(pageKey);
    }
    for (const key of changed) {
      // One page uploaded per slice: a big town never holds the main thread for all of its walls at once.
      yield;
      const page = this.pages.get(key)!;
      if (page.cells.size) {
        page.bounds = { ...EMPTY };
        for (const b of page.cells.values()) {
          page.bounds.minX = Math.min(page.bounds.minX, b.minX);
          page.bounds.minY = Math.min(page.bounds.minY, b.minY);
          page.bounds.maxX = Math.max(page.bounds.maxX, b.maxX);
          page.bounds.maxY = Math.max(page.bounds.maxY, b.maxY);
        }
        // Storage the ledger or the driver refuses ends the pass for these houses (the town draws without it).
        if (!page.instances.flush()) throw new GpuStageError('allocate', 'town:shadows', 'House shadow storage was refused', contextGeneration(this.gl));
      } else {
        page.instances.dispose();
        this.pages.delete(key);
      }
    }
    this.houses = houses;
    this.revision = options?.revision;
  }

  /** The shadows cast into `viewport`, mapped onto the bound target (whose viewport covers `viewport`). Each sample
   * is shaded once where walls or neighbouring houses overlap (stencil union); the stencil is left cleared. */
  draw(viewport: Box, light: HouseShadowLight): { drawCalls: number; instances: number } {
    const gl = this.gl,
      program = this.program,
      stats = { drawCalls: 0, instances: 0 };
    if (!program || !this.pages.size) return stats;
    const source = houseShadowSourceBox(viewport, light);
    gl.useProgram(program.program);
    gl.uniform4f(program.u.uRect, viewport.minX, viewport.minY, viewport.maxX, viewport.maxY);
    gl.uniform3f(program.u.uLight, light.direction[0], light.direction[1], light.lengthPerMetre);
    gl.uniform4f(program.u.uTint, light.tint[0], light.tint[1], light.tint[2], light.tint[3]);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    // Every later stencil user of the town and the drape clears before its own use: one clear here.
    gl.enable(gl.STENCIL_TEST);
    gl.stencilMask(0xff);
    gl.clearStencil(0);
    gl.clear(gl.STENCIL_BUFFER_BIT);
    gl.stencilFunc(gl.EQUAL, 0, 0xff);
    gl.stencilOp(gl.KEEP, gl.KEEP, gl.INCR);
    try {
      for (const page of this.pages.values()) {
        if (!overlaps(page.bounds, source)) continue;
        gl.bindVertexArray(page.instances.vao);
        gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, page.instances.count);
        stats.drawCalls++;
        stats.instances += page.instances.count;
      }
    } finally {
      gl.bindVertexArray(null);
      gl.disable(gl.STENCIL_TEST);
    }
    return stats;
  }

  private clearPages(deleteHandles: boolean): void {
    if (deleteHandles) for (const page of this.pages.values()) page.instances.dispose();
    this.pages.clear();
  }

  /** Forgets everything; `deleteHandles` false when the context is lost (the handles are dead). */
  drop(deleteHandles: boolean): void {
    this.clearPages(deleteHandles);
    if (deleteHandles) {
      if (this.program) this.gl.deleteProgram(this.program.program);
      if (this.pending) deletePending(this.gl, this.pending);
    }
    this.houses = this.revision = this.program = this.pending = this.job = undefined;
  }
}
