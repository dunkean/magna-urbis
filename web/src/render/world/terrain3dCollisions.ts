import type { Point, Polygon, Surface, Vertex3 } from '../../../../rust/bridge/housesContract';
import type { BoundaryBuilding } from '../craftedBoundaries';
import { MOAT_DECK_THICKNESS } from '../city3dMoat';
import type { Building3dScene, Building3dVisual } from '../urbanBuildingGeometry';
import { prepareRing, ringContains } from '../ringRows';
import { WALK_EYE_HEIGHT } from './camera';
import type { WorldRelief } from './contract';

export const WALK_RADIUS = 0.3;
const CELL = 32,
  SKIN = 1e-5;
const flatHeight = (): number => 0;
interface Entry {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
  building: Building3dVisual;
  shape: Polygon;
  rings: Point[][];
  ground: number;
  low: number;
  high: number;
  scaled: boolean;
  deck?: Vertex3[];
  cells: Entry[][];
  seen: number;
}
/** A body other than a walker's: its lowest point and height (a flyer, navigation.ts). */
export interface CollisionBody {
  feet: number;
  tall: number;
}
export interface Hit {
  t: number;
  nx: number;
  ny: number;
}
function inside(shape: Polygon, x: number, y: number): boolean {
  if (!ringContains(shape.outer, x, y)) return false;
  for (let i = 0; i < shape.holes.length; i++) if (ringContains(shape.holes[i], x, y)) return false;
  return true;
}

function accept(hit: Hit, dx: number, dy: number, t: number, nx: number, ny: number): void {
  if (t >= -1e-9 && t <= 1 && dx * nx + dy * ny < -1e-9 && t < hit.t) {
    hit.t = Math.max(0, t);
    hit.nx = nx;
    hit.ny = ny;
  }
}
/** Earliest contact with a segment's capsule, including its round ends. Continuous
 * sweeps prevent even fast wheel/touch steps from crossing a thin palisade. */
export function sweep(x: number, y: number, dx: number, dy: number, a: Point, b: Point, hit: Hit, radius = WALK_RADIUS): void {
  hit.t = Infinity;
  const ex = b.x - a.x,
    ey = b.y - a.y,
    length = Math.hypot(ex, ey);
  if (length > 1e-9) {
    const nx = -ey / length,
      ny = ex / length,
      d = (x - a.x) * nx + (y - a.y) * ny,
      v = dx * nx + dy * ny;
    if (Math.abs(v) > 1e-12)
      for (let sign = -1; sign <= 1; sign += 2) {
        const t = (sign * radius - d) / v;
        const along = ((x + dx * t - a.x) * ex + (y + dy * t - a.y) * ey) / length;
        if (along >= 0 && along <= length) accept(hit, dx, dy, t, nx * sign, ny * sign);
      }
  }
  const speed2 = dx * dx + dy * dy;
  if (speed2 > 1e-16)
    for (let end = 0; end < 2; end++) {
      const p = end ? b : a;
      const px = x - p.x,
        py = y - p.y,
        dot = px * dx + py * dy;
      const disc = dot * dot - speed2 * (px * px + py * py - radius ** 2);
      if (disc < 0) continue;
      const t = (-dot - Math.sqrt(disc)) / speed2;
      accept(hit, dx, dy, t, (px + dx * t) / radius, (py + dy * t) / radius);
    }
}

/** Shared by both cameras and the WebGL/WebGPU views. Index visible geometry,
 * never parcel bounds or roof overhangs; retain courtyards and gate passages.
 * Optional terrain selects the single camera's worldSeat height rules. */
export class Terrain3dCollisions {
  interiors?: import('./navigation').WalkInteriors;
  /** Last solid touched by the sweep. Only a contact can ask for a door. */
  touched?: Building3dVisual;
  private cells = new Map<number, Map<number, Entry[]>>();
  private buildings = new Map<string, Entry[]>();
  /** Capacity is reserved on insertion; movement reuses this list and contact. */
  private candidates: (Entry | undefined)[] = [];
  private candidateCount = 0;
  private entryCount = 0;
  private serial = 0;
  private readonly contact: Hit = { t: Infinity, nx: 0, ny: 0 };

  constructor(
    scene?: Building3dScene,
    private readonly terrain?: WorldRelief,
    private readonly terrainExaggeration = 1,
  ) {
    for (const building of scene?.buildings ?? []) this.replace(building);
  }

  replace(building: Building3dVisual): void {
    this.clearCandidates();
    const previous = this.buildings.get(building.id);
    for (const entry of previous ?? []) for (const cell of entry.cells) cell.splice(cell.indexOf(entry), 1);
    this.entryCount -= previous?.length ?? 0;
    const entries: Entry[] = [];
    this.buildings.set(building.id, entries);
    const insert = (footprint: Surface, low: number, high: number, scaled = false, deck?: Vertex3[]): void => {
      if (!Number.isFinite(low) || !Number.isFinite(high) || (!deck && high - low < 0.01)) return;
      for (const shape of footprint) {
        if (shape.outer.length < 3) continue;
        let x0 = Infinity,
          y0 = Infinity,
          x1 = -Infinity,
          y1 = -Infinity;
        for (const p of shape.outer) {
          x0 = Math.min(x0, p.x);
          y0 = Math.min(y0, p.y);
          x1 = Math.max(x1, p.x);
          y1 = Math.max(y1, p.y);
        }
        if (![x0, y0, x1, y1].every(Number.isFinite)) continue;
        const rings = [shape.outer, ...shape.holes];
        // ringContains lazily buckets long rings: prepare that cache with the index.
        for (const ring of rings) prepareRing(ring);
        const entry: Entry = { x0, y0, x1, y1, building, shape, rings, ground: building.ground_z_m, low, high, scaled, deck, cells: [], seen: 0 };
        entries.push(entry);
        if (++this.entryCount > this.candidates.length) this.candidates.push(undefined);
        for (let cy = Math.floor(y0 / CELL); cy <= Math.floor(y1 / CELL); cy++) {
          let row = this.cells.get(cy);
          if (!row) this.cells.set(cy, (row = new Map()));
          for (let cx = Math.floor(x0 / CELL); cx <= Math.floor(x1 / CELL); cx++) {
            let cell = row.get(cx);
            if (!cell) row.set(cx, (cell = []));
            entry.cells.push(cell);
            cell.push(entry);
          }
        }
      }
    };
    const moat = building.recipe_id === 'city3d-wall' && building.id.endsWith(':moat-bridge');
    if ((building.recipe_id === 'city3d-bridge' || moat) && !('projection' in building)) {
      // Bridge and wet causeway caps follow the actual road camber. WallMesh
      // winds the underside in reverse, but normalises both normals upwards.
      for (const volume of building.volumes) {
        if (!moat && !volume.id.endsWith(':deck')) continue;
        const mesh = volume.roof_mesh;
        for (const face of mesh.faces) {
          if (face.vertices.length !== 3) continue;
          const vertices = face.vertices.map(i => mesh.vertices[i]);
          const [a, b, c] = vertices;
          const area = (b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x);
          // A moat bridge batches its rails into the same mesh. Only the
          // deck has an underside, directly below its walking surface.
          if (moat ? area >= 0 : area <= 0) continue;
          const deck = moat ? vertices.map(p => ({ ...p, z: p.z + MOAT_DECK_THICKNESS })) : vertices;
          insert([{ outer: deck, holes: [] }], 0, 0, false, deck);
        }
      }
    } else if (building.walkSolids) {
      for (const solid of building.walkSolids) insert(solid.footprint, solid.z_min_m, solid.z_max_m, true);
    } else if ('yard' in building) {
      // Fences, hedges and low walls: one thin quad per segment of each run, seated on the ground under its stations. Runs
      // stop at gates, and jambs and leaves are not solids, so a gate stays a passage.
      for (const line of (building as BoundaryBuilding).boundary?.lines ?? []) {
        const points = line.points,
          half = Math.max(line.half, 0.05);
        for (let i = 0; i + 1 < points.length + (line.closed ? 1 : 0); i++) {
          const a = points[i],
            b = points[(i + 1) % points.length],
            length = Math.hypot(b.x - a.x, b.y - a.y);
          if (length < 1e-6) continue;
          const ox = (-(b.y - a.y) / length) * half,
            oy = ((b.x - a.x) / length) * half;
          const outer = [
            { x: a.x + ox, y: a.y + oy },
            { x: b.x + ox, y: b.y + oy },
            { x: b.x - ox, y: b.y - oy },
            { x: a.x - ox, y: a.y - oy },
          ];
          insert([{ outer, holes: [] }], Math.min(a.g, b.g), Math.max(a.g, b.g) + line.height, true);
        }
      }
    } else if (building.recipe_id.startsWith('city3d-') || 'yard' in building) {
      // Quays and boardwalk decks are not solid lots.
      return;
    } else if ('projection' in building) {
      insert(building.footprint, building.ground_z_m, building.ground_z_m + building.height_m);
    } else {
      for (const volume of building.volumes) {
        if (volume.envelope !== 'open') for (const level of volume.levels) insert(level.footprint, level.z_m, level.z_m + level.height_m);
        const f = volume.foundation;
        if (f) insert(f.footprint, f.z_min_m, f.z_max_m);
      }
      for (const f of building.structural_foundations ?? []) insert(f.footprint, f.z_min_m, f.z_max_m);
    }
  }

  private clearCandidates(): void {
    for (let i = 0; i < this.candidateCount; i++) this.candidates[i] = undefined;
    this.candidateCount = 0;
  }

  private nearby(x: number, y: number, dx = 0, dy = 0, cellsOnly = false): number {
    this.clearCandidates();
    const serial = ++this.serial;
    const left = Math.min(x, x + dx) - WALK_RADIUS,
      right = Math.max(x, x + dx) + WALK_RADIUS;
    const bottom = Math.min(y, y + dy) - WALK_RADIUS,
      top = Math.max(y, y + dy) + WALK_RADIUS;
    let count = 0;
    for (let cy = Math.floor(bottom / CELL); cy <= Math.floor(top / CELL); cy++) {
      const row = this.cells.get(cy);
      if (!row) continue;
      for (let cx = Math.floor(left / CELL); cx <= Math.floor(right / CELL); cx++) {
        const cell = row.get(cx);
        if (!cell) continue;
        for (let i = 0; i < cell.length; i++) {
          const entry = cell[i];
          if (!entry.deck && entry.seen !== serial) {
            entry.seen = serial;
            if (!cellsOnly && (entry.x1 < left || entry.x0 > right || entry.y1 < bottom || entry.y0 > top)) continue;
            this.candidates[count++] = entry;
          }
        }
      }
    }
    this.candidateCount = count;
    return count;
  }

  /** Match worldSeat at each corner before interpolating, including where
   * terrain exaggeration differs from the bridge's physical thickness. */
  private deckVertex(p: Vertex3): number {
    if (!this.terrain || this.terrainExaggeration <= 0 || this.terrainExaggeration === 1) return p.z;
    const ground = this.terrain.groundAt?.(p.x, p.y) ?? this.terrain.heightAt(p.x, p.y);
    return p.z + ground * (1 - 1 / this.terrainExaggeration);
  }

  /** Only the walkable surface under the feet. No radius expansion at the
   * sides, no floor outside the span, and no effect on a flyer's altitude. */
  walkHeight(x: number, y: number, ground: number): number {
    const cell = this.cells.get(Math.floor(y / CELL))?.get(Math.floor(x / CELL));
    if (!cell) return ground;
    for (const entry of cell) {
      if (!entry.deck) continue;
      const [a, b, c] = entry.deck;
      const bx = b.x - a.x,
        by = b.y - a.y,
        cx = c.x - a.x,
        cy = c.y - a.y;
      const area = bx * cy - by * cx;
      const u = ((x - a.x) * cy - (y - a.y) * cx) / area;
      const v = ((y - a.y) * bx - (x - a.x) * by) / area;
      if (u < -1e-8 || v < -1e-8 || u + v > 1 + 1e-8) continue;
      ground = Math.max(ground, (1 - u - v) * this.deckVertex(a) + u * this.deckVertex(b) + v * this.deckVertex(c));
    }
    return ground;
  }

  /** For the planner, only when touching a door. The arrays of a normal sweep stay allocation-free. */
  neighbours(x: number, y: number, reach: number): Building3dVisual[] {
    const count = this.nearby(x - reach, y - reach, reach * 2, reach * 2, true);
    return [...new Set(this.candidates.slice(0, count).map(entry => entry!.building))];
  }

  /** Native storeys keep physical height. Old-view fortifications scale whole;
   * world-view fortifications retain their height above the local terrain. */
  private overlaps(entry: Entry, feet: number, exaggeration: number, body?: CollisionBody): boolean {
    let low: number, high: number;
    if (this.terrain && entry.scaled) {
      const lift = feet * (1 - (exaggeration > 0 ? 1 / exaggeration : 1));
      low = entry.low + lift;
      high = entry.high + lift;
    } else if (entry.scaled) {
      low = entry.low * exaggeration;
      high = entry.high * exaggeration;
    } else {
      low = entry.ground * exaggeration + (entry.low - entry.ground) * (this.terrain && entry.low < entry.ground ? exaggeration : 1);
      high = entry.ground * exaggeration + (entry.high - entry.ground) * (this.terrain && entry.high < entry.ground ? exaggeration : 1);
    }
    // A walker steps over anything under 0.1 m; another body is stopped by all it meets.
    return body ? low < body.feet + body.tall && high > body.feet : low < feet + WALK_EYE_HEIGHT && high > feet + 0.1;
  }

  private feetAt(x: number, y: number, heightAt: (x: number, y: number) => number, exaggeration: number): number {
    return this.terrain ? this.terrain.heightAt(x, y) : heightAt(x, y) * exaggeration;
  }

  /** Whether a body from `low` to `high` at (x, y) is inside a solid. */
  solid(x: number, y: number, low: number, high: number, heightAt: (x: number, y: number) => number = flatHeight, exaggeration = 1): boolean {
    if (this.terrain) exaggeration = this.terrainExaggeration;
    const body = { feet: low, tall: high - low },
      count = this.nearby(x, y);
    for (let e = 0; e < count; e++) {
      const entry = this.candidates[e]!;
      if (inside(entry.shape, x, y) && this.overlaps(entry, this.feetAt(x, y, heightAt, exaggeration), exaggeration, body)) return true;
    }
    return false;
  }

  /** Callers in animation loops supply `out`; all query/contact scratch is retained. `body`: a flyer's instead of a walker's
   * (feet on the ground, eye height). */
  move(x: number, y: number, dx: number, dy: number, heightAt: (x: number, y: number) => number = flatHeight, exaggeration = 1, out: [number, number] = [0, 0], body?: CollisionBody): [number, number] {
    this.touched = undefined;
    if (this.terrain) exaggeration = this.terrainExaggeration;
    // Orbit/fly can place the initial eye inside a building. Move it to the
    // closest free edge rather than leaving the walker trapped behind walls.
    for (let pass = 0; pass < 12; pass++) {
      let corrected = false;
      const count = this.nearby(x, y);
      for (let e = 0; e < count; e++) {
        const entry = this.candidates[e]!;
        if (!this.overlaps(entry, this.feetAt(x, y, heightAt, exaggeration), exaggeration, body)) continue;
        const contained = inside(entry.shape, x, y);
        let best = Infinity,
          qx = x,
          qy = y,
          ax = 0,
          ay = 0;
        for (let r = 0; r < entry.rings.length; r++) {
          const ring = entry.rings[r];
          for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
            const a = ring[j],
              b = ring[i];
            const ex = b.x - a.x,
              ey = b.y - a.y,
              length2 = ex * ex + ey * ey;
            if (length2 < 1e-16) continue;
            const t = Math.max(0, Math.min(1, ((x - a.x) * ex + (y - a.y) * ey) / length2));
            const px = a.x + t * ex,
              py = a.y + t * ey,
              distance = Math.hypot(x - px, y - py);
            if (distance < best) {
              best = distance;
              qx = px;
              qy = py;
              ax = -ey;
              ay = ex;
            }
          }
        }
        if ((!contained && best >= WALK_RADIUS - SKIN) || !Number.isFinite(best)) continue;
        let nx = best > 1e-9 ? (x - qx) / best : ax / Math.hypot(ax, ay);
        let ny = best > 1e-9 ? (y - qy) / best : ay / Math.hypot(ax, ay);
        if ((contained && best > 1e-9) || (best <= 1e-9 && inside(entry.shape, qx + nx * SKIN, qy + ny * SKIN))) {
          nx = -nx;
          ny = -ny;
        }
        x = qx + nx * (WALK_RADIUS + SKIN);
        y = qy + ny * (WALK_RADIUS + SKIN);
        corrected = true;
        break;
      }
      if (!corrected) break;
    }
    // Successive contacts remove only motion into a wall, retaining its tangent.
    for (let pass = 0; pass < 6 && Math.hypot(dx, dy) > 1e-8; pass++) {
      let t = Infinity,
        nx = 0,
        ny = 0;
      const count = this.nearby(x, y, dx, dy),
        contact = this.contact;
      for (let e = 0; e < count; e++) {
        const entry = this.candidates[e]!;
        for (let r = 0; r < entry.rings.length; r++) {
          const ring = entry.rings[r];
          for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
            sweep(x, y, dx, dy, ring[j], ring[i], contact);
            if (contact.t >= t) continue;
            const feet = this.feetAt(x + dx * contact.t, y + dy * contact.t, heightAt, exaggeration);
            if (this.overlaps(entry, feet, exaggeration, body)) {
              this.touched = entry.building;
              t = contact.t;
              nx = contact.nx;
              ny = contact.ny;
            }
          }
        }
      }
      if (t === Infinity) {
        x += dx;
        y += dy;
        break;
      }
      x += dx * t + nx * SKIN;
      y += dy * t + ny * SKIN;
      dx *= 1 - t;
      dy *= 1 - t;
      const into = Math.min(0, dx * nx + dy * ny);
      dx -= into * nx;
      dy -= into * ny;
    }
    out[0] = x;
    out[1] = y;
    return out;
  }
}
