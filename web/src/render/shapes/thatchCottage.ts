/**
 * A low cottage of thick rounded walls under a thatch pulled down like a hat: the trades of the small folk that
 * cannot live in a bank (mill, smithy, barn, inn). Rounded plan, walls leaning in, one soft roof in a single skin.
 */
import type { Vertex3 } from '../../../../rust/bridge/housesContract';
import { block, loft, type ShapeSink } from './shapeSink';

export interface CottagePlan {
  /** Half length along x, half width along y, height of the eave, height of the ridge. */
  half: [number, number];
  eave: number;
  ridge: number;
  /** Where the ridge starts and ends, share of the half length; the hat leans when they differ. */
  crown: [number, number];
  openings: { side: 0 | 1 | 2 | 3; at: number; kind: 'door' | 'window'; width: number; height: number; sill: number }[];
  chimney?: { at: number; across: number; height: number; stone: boolean };
  seed: number;
}
export interface CottageLook {
  wall: string;
  plinth: string;
  thatch: string;
  thatchEdge: string;
  ridge: string;
  door: string;
  frame: string;
  glass: string;
  brick: string;
  pot: string;
  iron: string;
}
export const COTTAGE_DETAIL = { minimal: { corner: 1, rows: 2, joinery: 0 }, flat: { corner: 2, rows: 3, joinery: 0 }, v2: { corner: 3, rows: 5, joinery: 1 }, crafted: { corner: 5, rows: 7, joinery: 2 }, ultra: { corner: 7, rows: 10, joinery: 2 } } as const;

/** Rounded rectangle at a height; `k` corner points, the same number for every ring so that rings can be joined. */
function rounded(hx: number, hy: number, r: number, z: number, k: number, cx = 0): Vertex3[] {
  const out: Vertex3[] = [];
  for (const [sx, sy, a0] of [
    [1, -1, -Math.PI / 2],
    [1, 1, 0],
    [-1, 1, Math.PI / 2],
    [-1, -1, Math.PI],
  ])
    for (let i = 0; i <= k; i++) {
      const a = a0 + (Math.PI / 2) * (i / k);
      out.push({ x: cx + sx * (hx - r) + Math.cos(a) * r, y: sy * (hy - r) + Math.sin(a) * r, z });
    }
  return out;
}

export function thatchCottage(sink: ShapeSink, plan: CottagePlan, look: CottageLook, detail: keyof typeof COTTAGE_DETAIL): void {
  const { corner, rows, joinery } = COTTAGE_DETAIL[detail],
    [hx, hy] = plan.half,
    r = Math.min(hx, hy) * 0.42,
    lean = 0.14;
  const foot = rounded(hx + 0.1, hy + 0.1, r, -0.1, corner),
    kerb = rounded(hx + 0.08, hy + 0.08, r, 0.42, corner),
    sill = rounded(hx, hy, r, 0.46, corner),
    head = rounded(hx - lean, hy - lean, r, plan.eave + 0.25, corner);
  loft(sink, foot, kerb, look.plinth);
  loft(sink, kerb, sill, look.plinth);
  loft(sink, sill, head, look.wall);
  hat(sink, plan, look, corner, rows, r);
  for (const o of plan.openings) opening(sink, plan, look, o, lean, joinery);
  const c = plan.chimney;
  if (!c) return;
  const z = plan.eave * 0.6,
    top = plan.ridge + c.height;
  block(sink, c.at, c.across, z, 1.0, 0.8, top - 0.5 - z, 0, c.stone ? look.plinth : look.brick);
  block(sink, c.at, c.across, top - 0.5, 0.72, 0.6, 0.5, 0, c.stone ? look.plinth : look.brick);
  block(sink, c.at, c.across, top, 0.86, 0.74, 0.1, 0, look.plinth);
  if (joinery) for (const s of [-0.17, 0.17]) block(sink, c.at + s, c.across, top + 0.1, 0.2, 0.2, 0.3, 0.4, look.pot);
}

/** The thatch: a thick edge that dips at the corners and lifts over doors and windows, then one soft curve to the ridge. */
function hat(sink: ShapeSink, plan: CottagePlan, look: CottageLook, corner: number, rows: number, r: number): void {
  const [hx, hy] = plan.half,
    over = 0.55,
    base = rounded(hx + over, hy + over, r + over, 0, corner),
    n = base.length,
    mid = ((plan.crown[0] + plan.crown[1]) / 2) * hx,
    long = ((plan.crown[1] - plan.crown[0]) / 2) * hx;
  const lift = (p: Vertex3): number => {
    let up = -0.16 * Math.min(1, (Math.abs(p.x) / hx) * (Math.abs(p.y) / hy));
    for (const o of plan.openings) {
      const along = o.side % 2 ? p.y : p.x,
        facing = o.side === 0 ? -p.y / hy : o.side === 1 ? p.x / hx : o.side === 2 ? p.y / hy : -p.x / hx,
        d = Math.abs(along - o.at) / (o.width * 1.3 + 0.9),
        need = o.sill + o.height + 0.3 - plan.eave;
      if (facing > 0.8 && d < 1) up = Math.max(up, Math.max(0, need) * (0.5 + 0.5 * Math.cos(Math.PI * d)));
    }
    return up;
  };
  // Points between the corners let the edge follow its eyebrows.
  const dense: Vertex3[] = [];
  for (let i = 0; i < n; i++) {
    const a = base[i],
      b = base[(i + 1) % n],
      cuts = Math.max(1, Math.round((Math.hypot(b.x - a.x, b.y - a.y) * rows) / 5));
    for (let k = 0; k < cuts; k++) dense.push({ x: a.x + ((b.x - a.x) * k) / cuts, y: a.y + ((b.y - a.y) * k) / cuts, z: 0 });
  }
  const ups = dense.map(lift),
    ring = (t: number): Vertex3[] =>
      dense.map((p, i) => {
        // Round shoulder first, straight slope above it.
        const rise = Math.sin((t * Math.PI) / 2) * 0.42 + t * 0.58,
          tx = mid + Math.max(-1, Math.min(1, p.x / hx)) * long,
          sag = 0.1 * Math.sin(p.x * 0.9 + plan.seed) * t;
        return { x: p.x + (tx - p.x) * t, y: p.y * (1 - t), z: plan.eave + ups[i] * (1 - t) ** 2 + (plan.ridge - plan.eave) * rise + sag };
      });
  const edge = ring(0),
    under = edge.map((p, i) => ({ x: p.x * 0.955, y: p.y * 0.93, z: p.z - 0.24 })),
    inside = dense.map((p, i) => ({ x: p.x * ((hx - 0.2) / (hx + over)), y: p.y * ((hy - 0.2) / (hy + over)), z: plan.eave + ups[i] + 0.05 }));
  loft(
    sink,
    inside.map(p => ({ ...p })),
    under,
    look.thatchEdge,
  );
  loft(sink, under, edge, look.thatchEdge);
  let low = edge;
  for (let k = 1; k <= rows; k++) {
    const high = ring(k / rows);
    loft(sink, low, high, look.thatch);
    low = high;
  }
  // The ridge is sewn with a thicker roll of straw.
  const a = { x: mid - long, z: plan.ridge },
    roll = 0.11,
    steps = Math.max(2, rows);
  for (let i = 0; i < steps; i++) {
    const x0 = a.x - 0.2 + ((2 * long + 0.4) * i) / steps,
      x1 = a.x - 0.2 + ((2 * long + 0.4) * (i + 1)) / steps,
      z = (x: number): number => plan.ridge + 0.1 * Math.sin(x * 0.9 + plan.seed);
    for (const s of [1, -1]) {
      const q = [
        { x: x0, y: -s * roll * 2, z: z(x0) - 0.18 },
        { x: x1, y: -s * roll * 2, z: z(x1) - 0.18 },
        { x: x1, y: 0, z: z(x1) + roll },
        { x: x0, y: 0, z: z(x0) + roll },
      ];
      sink.face(s > 0 ? q : q.reverse(), look.ridge);
    }
  }
}

function opening(sink: ShapeSink, plan: CottagePlan, look: CottageLook, o: CottagePlan['openings'][number], lean: number, joinery: number): void {
  const [hx, hy] = plan.half,
    reach = (o.side % 2 ? hx : hy) + 0.02,
    at = (u: number, z: number, out: number): Vertex3 => {
      const d = reach + out - (lean * Math.max(0, z - 0.46)) / plan.eave,
        v = o.at + u;
      return o.side === 0 ? { x: v, y: -d, z } : o.side === 1 ? { x: d, y: v, z } : o.side === 2 ? { x: -v, y: d, z } : { x: -d, y: -v, z };
    };
  const w = o.width / 2,
    arch = (k: number, out: number): Vertex3[] => {
      const spring = o.sill + o.height - w * 0.55,
        n = joinery ? 6 : 2,
        pts: Vertex3[] = [at(-w * k, o.sill, out), at(w * k, o.sill, out)];
      for (let i = 0; i <= n; i++) pts.push(at(Math.cos((i / n) * Math.PI) * w * k, spring + Math.sin((i / n) * Math.PI) * w * 0.55 * k, out));
      return pts;
    };
  sink.face(arch(1, 0.02), o.kind === 'door' ? look.door : look.glass);
  const inner = arch(1, 0.035),
    outer = arch(1 + 0.07 / w, 0.035),
    back = arch(1 + 0.07 / w, -0.1);
  for (let i = o.kind === 'door' ? 1 : 0; i < inner.length; i++) {
    const j = (i + 1) % inner.length;
    if (o.kind === 'door' && j === 0) continue;
    sink.face([inner[i], outer[i], outer[j], inner[j]], look.frame);
    sink.face([outer[i], back[i], back[j], outer[j]], look.frame);
  }
  if (!joinery) return;
  if (o.kind === 'door') {
    // Boards, two straps and a latch.
    const boards = joinery > 1 ? 6 : 3,
      lip = o.sill + o.height - w * 0.5;
    for (let i = 1; i < boards; i++) {
      const u = -w + (2 * w * i) / boards;
      sink.face([at(u - 0.012, o.sill, 0.03), at(u + 0.012, o.sill, 0.03), at(u + 0.012, lip, 0.03), at(u - 0.012, lip, 0.03)], look.iron);
    }
    for (const z of [o.sill + o.height * 0.22, o.sill + o.height * 0.66]) sink.face([at(-w, z, 0.035), at(w * 0.5, z, 0.035), at(w * 0.5, z + 0.05, 0.035), at(-w, z + 0.05, 0.035)], look.iron);
    return;
  }
  for (const [a, b, c, d] of [
    [-0.025, 0.025, o.sill, o.sill + o.height],
    [-w, w, o.sill + o.height * 0.48, o.sill + o.height * 0.48 + 0.05],
  ])
    sink.face([at(a, c, 0.05), at(b, c, 0.05), at(b, d, 0.05), at(a, d, 0.05)], look.frame);
}
