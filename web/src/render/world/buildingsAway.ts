/** The levels of the house blocks made by the house workers (houseMeshers.ts), for the build queue (buildingsCache.ts). A block leaves
 * in groups of a few houses of one cell; once they are all back, their parts are put in order, as the page would have made them. */
import type { PlacedBuilding } from '../../../../rust/bridge/urbanArchitecture';
import { adoptHouseSurfaces, houseSurfacesFrom } from '../houseSurfaceTexture';
import { countWork } from '../workCount';
import { BLOCK_CELLS } from './buildingsBlocks';
import type { BuildingJob, BuildingSlot } from './buildingsCache';
import { placeBuildingPart } from './buildingsIndex';
import type { BuildingPaint, BuildingSeat } from './buildingsMesh';
import type { HouseMeshers } from './houseMeshers';
import { canLeave, receiveSlots, sendHouse, type HouseMesh, type HouseReply } from './houseTasks';

/** Blocks sent at once: the nearest of them first, and what the camera asks next does not wait for a long list. */
const SENDING = 2;
/** What a task should take its worker (ms). */
const TASK_MS = 25;
const MOST_HOUSES = 24;

interface Group {
  from: number;
  to: number;
  given?: Uint32Array;
  reply?: HouseReply;
  mesh?: HouseMesh;
}
interface AwayJob {
  job: BuildingJob;
  groups: Group[];
  /** Groups to send, again for some. */
  due: Group[];
  next: number;
  /** Groups in the workers or whose answer is not read. */
  out: Set<Group>;
}
const order = (slot: BuildingSlot): number => slot.priority ?? slot.depth;

export class BuildingsAway {
  private readonly jobs: AwayJob[] = [];
  /** Per level: the slots and the milliseconds a house takes, as they come back. */
  private readonly slotsPerHouse = [600, 300, 50];
  private readonly msPerHouse = [8, 8, 3];
  constructor(
    private readonly meshers: HouseMeshers,
    private readonly release: (job: BuildingJob) => void,
    private readonly slotsRead?: () => void,
  ) {}
  get busy(): boolean {
    return this.jobs.length > 0;
  }
  private ended = false;
  /** True once, when the workers stopped: their levels are the page's again. */
  over(): boolean {
    return !this.ended && this.meshers.failed && (this.ended = true);
  }
  /** Whether this level can be made in the workers. */
  takes(slot: BuildingSlot, level: number): boolean {
    const { block } = slot;
    return block.nearest > 0 && level <= block.nearest && !this.meshers.failed && !(slot.stays ??= !block.buildings.every(canLeave));
  }
  /** Of the blocks a frame saw, the first levels it lacks that the workers make: the nearest blocks first, a few at a time. True when
   * some wait for their turn. */
  feed(seen: readonly BuildingSlot[], tick: number, start: (slot: BuildingSlot, level: number) => BuildingJob): boolean {
    for (;;) {
      let next: BuildingSlot | undefined,
        finest = 0;
      for (const slot of seen) {
        if (slot.seen !== tick || (next && order(slot) >= order(next))) continue;
        for (let level = 0; level <= slot.block.nearest; level++)
          if (slot.need & (1 << level) && !slot.levels[level] && !((slot.away ?? 0) & (1 << level)) && this.takes(slot, level)) {
            next = slot;
            finest = level;
            break;
          }
      }
      if (!next || this.full) return !!next;
      next.away = (next.away ?? 0) | (1 << finest);
      this.jobs.push({ job: start(next, finest), groups: [], due: [], next: 0, out: new Set() });
    }
  }
  private sends({ next, due, job }: AwayJob): boolean {
    return due.length > 0 || next < job.slot.block.buildings.length;
  }
  get full(): boolean {
    let sending = 0;
    for (const away of this.jobs) if (this.sends(away)) sending++;
    return sending >= SENDING;
  }
  /** Reads what came back and sends more, until `deadline`. `ready` takes the levels whose groups are all there, in order; `stopped` the
   * blocks the page must make. */
  step(deadline: number, tick: number, paint: BuildingPaint, seat: BuildingSeat, ready: (job: BuildingJob) => void, stopped: (slot: BuildingSlot) => void): void {
    for (const away of [...this.jobs]) {
      const { job, out } = away,
        { slot, level } = job;
      let stays = this.meshers.failed;
      for (const group of out) {
        if (!group.reply) continue;
        if (performance.now() >= deadline) break;
        out.delete(group);
        stays ||= !this.read(away, group, paint);
      }
      const sending = this.sends(away);
      if (stays || (sending && !(slot.seen === tick && slot.need & (1 << level)))) {
        this.drop(away);
        if (!stays) continue;
        slot.stays = true;
        stopped(slot);
      } else if (!sending && !out.size) {
        this.jobs.splice(this.jobs.indexOf(away), 1);
        ready(this.assembled(away));
      }
    }
    while (this.meshers.room) {
      let first: AwayJob | undefined;
      for (const away of this.jobs) if (this.sends(away) && (!first || order(away.job.slot) < order(first.job.slot))) first = away;
      if (!first) break;
      this.send(first, paint, seat);
      if (performance.now() >= deadline) break;
    }
  }
  private group(away: AwayJob): Group {
    const again = away.due.pop();
    if (again) return again;
    const { block } = away.job.slot,
      from = away.next;
    let end = block.buildings.length;
    for (let cell = 1; cell <= BLOCK_CELLS * BLOCK_CELLS; cell++)
      if (block.cells[cell] > from) {
        end = block.cells[cell];
        break;
      }
    const size = Math.max(1, Math.min(MOST_HOUSES, Math.round(TASK_MS / this.msPerHouse[away.job.level]))),
      group: Group = { from, to: Math.min(end, from + size) };
    away.next = group.to;
    away.groups.push(group);
    return group;
  }
  private send(away: AwayJob, paint: BuildingPaint, seat: BuildingSeat): void {
    const { slot, level, slots } = away.job,
      { block } = slot,
      group = this.group(away),
      houses = block.buildings.slice(group.from, group.to) as PlacedBuilding[];
    this.meshers.wear(paint, seat.own!);
    group.reply = undefined;
    group.given = slots!.reserve(Math.ceil(houses.length * this.slotsPerHouse[level] * 2) + 400);
    away.out.add(group);
    const { origin, nearest, levels } = block,
      task = { level, origin, nearest, levels, houses: houses.map(house => sendHouse(house, paint)), slots: group.given, surfaces: houseSurfacesFrom(0) };
    if (!this.meshers.send(task, reply => void (group.reply = reply))) group.reply = { id: 0, error: 'not sent' };
  }
  /** False when the page must make this block itself. */
  private read(away: AwayJob, group: Group, paint: BuildingPaint): boolean {
    const { job } = away,
      { mesh, error } = group.reply!,
      given = group.given!,
      houses = job.slot.block.buildings.slice(group.from, group.to);
    group.reply = group.given = undefined;
    // Its drawings bear the numbers of its worker: two workers may have given one number to different drawings.
    if (!mesh || !adoptHouseSurfaces(mesh.surfacesFrom, mesh.surfaces)) {
      job.slots!.give(given);
      // Twice what this one had: several may come back short of the same mean.
      if (error === 'slots') this.slotsPerHouse[job.level] = Math.max(this.slotsPerHouse[job.level], (2 * given.length) / houses.length);
      else if (error) {
        console.warn('A block of houses is made by the page:', error);
        return false;
      }
      away.due.push(group);
      return true;
    }
    receiveSlots(job.slots!, given, houses, job.level, mesh.slots, paint);
    this.slotsRead?.();
    const follow = (mean: number[], value: number): void => void (mean[job.level] = mean[job.level] * 0.8 + (value / houses.length) * 0.2);
    follow(this.slotsPerHouse, mesh.slots.house.length);
    follow(this.msPerHouse, mesh.ms);
    countWork('volumes.meshBuildingVisits', houses.length);
    group.mesh = mesh;
    return true;
  }
  private assembled({ job, groups }: AwayJob): BuildingJob {
    const { block } = job.slot,
      panels = job.panels!;
    for (const { from, mesh } of groups) {
      const { part, panels: sent, drawings } = mesh!;
      while (job.cell < block.cells.length - 1 && from >= block.cells[job.cell + 1]) {
        job.cellFirst[++job.cell] = job.vertices;
        panels.cellFirst[job.cell] = panels.count;
      }
      placeBuildingPart(part, job.unique);
      panels.append(sent);
      job.low = Math.min(job.low, part.low, sent.low);
      job.high = Math.max(job.high, part.high, sent.high);
      drawings.forEach((bits, i) => void (job.drawings[i] |= bits));
      job.parts.push(part);
      job.partBytes += part.data.byteLength + part.indices.byteLength;
      job.unique += part.unique;
      job.vertices += part.indices.length;
    }
    block.low = Math.min(block.low, job.low);
    block.high = Math.max(block.high, job.high);
    job.next = block.buildings.length;
    return job;
  }
  private drop(away: AwayJob): void {
    const { job, out } = away;
    this.jobs.splice(this.jobs.indexOf(away), 1);
    for (const { given } of out) if (given) job.slots?.give(given);
    this.release(job);
  }
  clear(): void {
    while (this.jobs.length) this.drop(this.jobs[this.jobs.length - 1]);
  }
}
