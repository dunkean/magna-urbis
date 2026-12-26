/**
 * The pools of the street lamps, camp fires and lit doors, windows and courtyards. The Illustration plan and
 * the tilted map drape share the placement used by the Canvas town (cityNight.ts).
 *
 * Owns its program and its buffer; built and driven by townLayer.ts (link and upload from `work`, one instanced draw
 * per plan or drape tile, one buffer per plan and buildings).
 */
import { InstanceRanges } from './instanceRanges';
import { cellsInRects, cellCandidates, CITY_EDIT_CELL, pageOf } from '../gl/pages';
import type { CityGlSetOptions } from '../gl/contract';
import { blockLamps, buildingGlow, electricTones, electricTown, nightHouseLights, parcelLamps, streetLamps, townLight } from '../../cityNight';
import type { CityBuildings, CityScene } from '../model/contract';
import type { DrapeCanvas } from '../../world/contract';
import { deletePending, finishProgram, programLinked, startProgram, type PendingProgram, type Program } from '../gl/programs';

/** The tone of a building's glow (cityNight.ts buildingGlow): the top view alone draws it. */
const GLOW_TONE = 6;
// One instance (x, y, reach m, strength + 4 x tone) per lamp. A reach under uFloor is widened to it, the light of the lamp spread
// over the wider disc, so the far tiers keep a faint warm town instead of sparkling or burning out.
const LAMP_VS = `#version 300 es
layout(location = 0) in vec4 aLamp;
uniform vec4 uRect;
uniform float uFloor;
uniform float uGlow;
out vec2 vLocal;
flat out float vStrength;
flat out int vTone;
void main() {
  float reach = max(aLamp.z, uFloor), spread = aLamp.z / reach;
  vLocal = vec2(float(gl_VertexID & 1), float(gl_VertexID >> 1)) * 2.0 - 1.0;
  // Electric light carries: a modern street keeps its brightness from afar, where lanterns sink into a faint warmth.
  vTone = int(aLamp.w * 0.25);
  vStrength = (aLamp.w - 4.0 * float(vTone)) * (vTone == ${GLOW_TONE} ? uGlow * spread * spread : min(1.0, vTone > 0 ? 2.4 * spread : 1.6 * spread * spread));
  vec2 at = (aLamp.xy + vLocal * reach - uRect.xy) / (uRect.zw - uRect.xy);
  gl_Position = vec4(at.x * 2.0 - 1.0, 1.0 - at.y * 2.0, 0.0, 1.0);
}`;
// The falloff of the top view's lamps. No alpha: the light adds to the ground under the drape.
const LAMP_FS = `#version 300 es
precision highp float;
in vec2 vLocal;
flat in float vStrength;
flat in int vTone;
out vec4 outColor;
// Flame, warm white, cool white, magenta, cyan, green (cityNight.ts electricTones), then the buildings' glow.
const vec3 LAMP_TONES[7] = vec3[7](vec3(1.0, 0.66, 0.27), vec3(1.0, 0.7, 0.34), vec3(0.8, 0.9, 1.0), vec3(1.0, 0.3, 0.8), vec3(0.25, 0.85, 1.0), vec3(0.45, 1.0, 0.6), vec3(1.0, 0.82, 0.6));
void main() {
  float away = max(0.0, 1.0 - length(vLocal));
  // A lamp burns at its heart; a building's glow lies even over it and fades at the foot of its walls.
  float light = vStrength * (vTone == ${GLOW_TONE} ? smoothstep(0.0, 0.6, away) : pow(away, 1.6));
  outColor = vec4(LAMP_TONES[vTone] * light, 0.0);
}`;

/** Gives the lamps of an electric town their colours: a draw from their place, the same at every rebuild. */
function tint(lamps: number[], tones: readonly number[], from = 0): void {
  for (let i = from; i < lamps.length; i += 4) lamps[i + 3] += 4 * tones[Math.abs(Math.floor(lamps[i] * 7.3 + lamps[i + 1] * 3.1)) % tones.length];
}

export class NightLamps {
  private program: Program | undefined;
  private pending: PendingProgram | undefined;
  private lamps?: InstanceRanges;
  private revision?: number;
  private houseCells = new Set<number>();
  private records = { streets: new Map<object, string>(), blocks: new Map<object, string>(), parcels: new Map<object, string>() };
  private source: CityScene | undefined;
  private houses: readonly CityBuildings[] | undefined;
  constructor(private readonly gl: WebGL2RenderingContext) {}
  /** The lights of this plan and these towns' buildings are ready to draw. */
  ready(plan: CityScene | undefined, houses: readonly CityBuildings[]): boolean {
    return !!plan && this.source === plan && this.houses === houses;
  }
  /** One step of the link and the upload for a plan and its towns' buildings; true once their lights are ready. */
  step(plan: CityScene, houses: readonly CityBuildings[], parallel: boolean, options?: CityGlSetOptions): boolean {
    const gl = this.gl;
    if (!this.program) {
      this.pending ??= startProgram(gl, LAMP_VS, LAMP_FS);
      if (!programLinked(gl, this.pending, parallel)) return false;
      const pending = this.pending;
      this.pending = undefined;
      this.program = finishProgram(gl, pending);
    }
    const lamps = (this.lamps ??= new InstanceRanges(gl, 4));
    // The way a town is lit, with its culture where that gives the colours.
    const lightOf = (p: CityScene, i: number): string => {
      const culture = p.layouts[i]?.culture;
      return electricTown(culture) ? culture! : townLight(culture);
    };
    const before = this.source;
    const sameCulture = before && before.layouts.length === plan.layouts.length && plan.layouts.every((_, i) => lightOf(plan, i) === lightOf(before, i));
    const visit = <T extends { layout: number }>(column: keyof typeof this.records, list: readonly T[], emit: (v: T, camp: boolean, out: number[], electric?: boolean) => void) => {
      if (sameCulture && Object.is(before[column], list)) return;
      const prior = this.records[column],
        kept = new Map<object, string>();
      for (const v of list) {
        const mode = lightOf(plan, v.layout);
        kept.set(v, mode);
        if (prior.get(v) === mode) continue;
        const data: number[] = [];
        const electric = mode !== 'hearth' && mode !== 'lantern';
        emit(v, mode === 'hearth', data, electric);
        if (electric) tint(data, electricTones(mode));
        lamps.replace(v, data);
      }
      for (const v of prior.keys()) if (!kept.has(v)) lamps.replace(v, []);
      this.records[column] = kept;
    };
    visit('streets', plan.streets, streetLamps);
    visit('blocks', plan.blocks, blockLamps);
    visit('parcels', plan.parcels, parcelLamps);
    if (this.houses !== houses) {
      const edit = options?.edit,
        dirty = edit && this.revision === edit.previous ? cellsInRects(edit.rects) : undefined;
      const groups = new Map<number, number[]>();
      for (const town of houses)
        for (const i of cellCandidates(town.bins, town.items.length, dirty, CITY_EDIT_CELL)) {
          const b = town.items[i].building,
            key = pageOf(b.footprint, CITY_EDIT_CELL);
          if (dirty && !dirty.has(key)) continue;
          let data = groups.get(key);
          if (!data) groups.set(key, (data = []));
          const culture = town.items[i].material?.culture,
            tones = electricTown(culture) ? electricTones(culture) : undefined,
            from = data.length;
          nightHouseLights(b, (x, y, reach, strength) => data.push(x, y, reach, strength));
          if (tones) {
            tint(data, tones, from);
            buildingGlow(b, (x, y, reach, strength) => data.push(x, y, reach, strength + 4 * GLOW_TONE));
          }
        }
      for (const k of dirty ?? this.houseCells)
        if (!groups.has(k)) {
          lamps.replace(String(k), []);
          this.houseCells.delete(k);
        }
      for (const [k, data] of groups) {
        lamps.replace(String(k), data);
        this.houseCells.add(k);
      }
    }
    lamps.flush();
    this.source = plan;
    this.houses = houses;
    this.revision = options?.revision;
    return true;
  }
  /** The light of the lamps over a drape tile. */
  paint(tile: DrapeCanvas): void {
    if (!this.lamps?.count || !tile.group()) return;
    this.draw(tile.rect, tile.scale, 0);
    tile.putGroup(1);
  }
  /** `glow`: the share of the buildings' glow drawn (none in the drape). */
  draw(rect: DrapeCanvas['rect'], scale: number, glow = 1): void {
    const gl = this.gl,
      d = this.program,
      lamps = this.lamps;
    if (!d || !lamps?.count) return;
    gl.useProgram(d.program);
    gl.uniform4f(d.u.uRect, rect.minX, rect.minY, rect.maxX, rect.maxY);
    gl.uniform1f(d.u.uFloor, 5 / scale);
    gl.uniform1f(d.u.uGlow, glow);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE);
    gl.bindVertexArray(lamps.vao);
    gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, lamps.count);
    gl.bindVertexArray(null);
  }
  private deleteLamps(): void {
    this.lamps?.dispose();
    this.lamps = this.source = this.houses = undefined;
  }
  /** Forgets everything; `deleteHandles` false when the context is lost (the handles are dead). */
  drop(deleteHandles: boolean): void {
    if (deleteHandles) {
      this.deleteLamps();
      if (this.program) this.gl.deleteProgram(this.program.program);
      if (this.pending) deletePending(this.gl, this.pending);
    }
    for (const map of Object.values(this.records)) map.clear();
    this.houseCells.clear();
    this.revision = undefined;
    this.lamps = this.source = this.houses = this.program = this.pending = undefined;
  }
}
