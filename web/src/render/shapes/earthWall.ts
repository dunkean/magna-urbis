/** Walls that lean in as they rise, and the holes cut in them (earthHouse.ts). */
import type { Vertex3 } from '../../../../rust/bridge/housesContract';
import { loft, type ShapeSink } from './shapeSink';

/** One side of a block, leaning in as it rises. `out` stands it proud of the wall. */
export class Side {
  readonly length: number;
  private readonly u: [number, number];
  constructor(
    readonly sink: ShapeSink,
    private readonly a: readonly [number, number],
    b: readonly [number, number],
    private readonly lean: number,
    private readonly foot: number,
  ) {
    this.length = Math.hypot(b[0] - a[0], b[1] - a[1]);
    this.u = [(b[0] - a[0]) / this.length, (b[1] - a[1]) / this.length];
  }
  at(u: number, z: number, out = 0): Vertex3 {
    const k = this.lean * (z - this.foot),
      // The ends of the wall draw in as much as its face.
      s = k + (u * (this.length - 2 * k)) / this.length,
      o = out - k;
    return { x: this.a[0] + this.u[0] * s + this.u[1] * o, y: this.a[1] + this.u[1] * s - this.u[0] * o, z };
  }
  quad(u0: number, u1: number, z0: number, z1: number, out: number, material: string): void {
    if (u1 - u0 > 1e-3 && z1 - z0 > 1e-3) this.sink.face([this.at(u0, z0, out), this.at(u1, z0, out), this.at(u1, z1, out), this.at(u0, z1, out)], material);
  }
  /** A flat piece of four corners on the wall. */
  piece(points: readonly (readonly [number, number])[], out: number, material: string): void {
    this.sink.face(
      points.map(([u, z]) => this.at(u, z, out)),
      material,
    );
  }
  box(u0: number, u1: number, z0: number, z1: number, out0: number, out1: number, material: string): void {
    const ring = (out: number): Vertex3[] => [this.at(u0, z0, out), this.at(u1, z0, out), this.at(u1, z1, out), this.at(u0, z1, out)];
    loft(this.sink, ring(out1), ring(out0), material);
    this.sink.face(ring(out1), material);
  }
}

export interface Hole {
  u: number;
  half: number;
  low: number;
  high: number;
  kind: 'door' | 'window' | 'slit' | 'loggia';
}

/** A storey of wall with its holes cut in it. */
export function course(side: Side, z: number, h: number, holes: Hole[], skin: string, fine: number, dress: (hole: Hole) => void): void {
  let u = 0;
  if (fine > 0)
    for (const o of holes.filter(o => o.kind !== 'slit').sort((p, q) => p.u - q.u)) {
      const [a, b] = [o.u - o.half, o.u + o.half];
      if (a < u + 0.05 || b > side.length - 0.05) continue;
      side.quad(u, a, z, z + h, 0, skin);
      side.quad(a, b, z, z + o.low, 0, skin);
      side.quad(a, b, z + o.high, z + h, 0, skin);
      dress({ ...o, low: z + o.low, high: z + o.high });
      u = b;
    }
  side.quad(u, side.length, z, z + h, 0, skin);
  if (fine > 1) for (const o of holes) if (o.kind === 'slit' && o.u > 0.4 && o.u < side.length - 0.4) dress({ ...o, low: z + o.low, high: z + o.high });
}

/** A hole with its four thicknesses and what closes it. */
export function pierce(side: Side, o: Hole, deep: number, skin: string, back: string): void {
  const ring = (out: number): Vertex3[] => [side.at(o.u - o.half, o.low, out), side.at(o.u + o.half, o.low, out), side.at(o.u + o.half, o.high, out), side.at(o.u - o.half, o.high, out)];
  loft(side.sink, ring(0), ring(-deep), skin);
  side.sink.face(ring(-deep), back);
}
/** Bars across a hole, `n` wide and `m` high. */
export function lattice(side: Side, o: Hole, out: number, n: number, m: number, size: number, material: string): void {
  for (let k = 0; k <= n; k++) {
    const u = o.u - o.half + ((2 * o.half - size) * k) / n;
    side.quad(u, u + size, o.low, o.high, out, material);
  }
  for (let k = 0; k <= m; k++) {
    const z = o.low + ((o.high - o.low - size) * k) / m;
    side.quad(o.u - o.half, o.u + o.half, z, z + size, out + 0.006, material);
  }
}
