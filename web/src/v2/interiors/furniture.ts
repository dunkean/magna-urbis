/** What stands in the rooms: beds and tables, pews and altars, stalls, shelves, pools. One table for the plan and for the 3D view. */
import type { FittingKind, InteriorPlan, PlanFitting, Point } from './contract';

/** Colour from above, height (m), and the marks drawn on it. */
interface Look {
  colour: string;
  height: number;
  /** Lines across its length, one each so many metres: the seats of a bench, the books of a shelf. */
  ribs?: number;
  /** A smaller shape inside it: the pillow of a bed, the water of a font, the eye of a millstone. */
  inner?: readonly [colour: string, size: number];
  /** On the line of the walls: as dark as they are. */
  stone?: boolean;
}
export const FITTINGS: Readonly<Record<FittingKind, Look>> = {
  tree: { colour: '#477842', height: 3.2, inner: ['#84a353', 0.66] },
  rail: { colour: '#735237', height: 0.88, ribs: 1.6 },
  trough: { colour: '#80664b', height: 0.62, inner: ['#69adbd', 0.81] },
  hay: { colour: '#cea24b', height: 1.15, inner: ['#f0d484', 0.72] },
  logs: { colour: '#845634', height: 0.65, ribs: 0.32 },
  rack: { colour: '#90582c', height: 1.15, ribs: 0.48 },
  stone: { colour: '#837a6e', height: 1.3, stone: true, inner: ['#aaa08e', 0.76] },
  rubble: { colour: '#91836e', height: 0.54, ribs: 0.54, stone: true },
  grave: { colour: '#bcb4a3', height: 0.58, inner: ['#8e897b', 0.73] },
  furnace: { colour: '#984b30', height: 1.45, inner: ['#392b23', 0.68] },
  stokemouth: { colour: '#3b2825', height: 0.32, inner: ['#ed7929', 0.64] },
  pump: { colour: '#486575', height: 1.48, inner: ['#889d9c', 0.65] },
  crop: { colour: '#4a7742', height: 0.68, ribs: 0.42 },
  upperstep: { colour: '#dac9aa', height: 1.04, ribs: 0.65 },
  landingslab: { colour: '#ccbb9f', height: 0.81 },
  tread: { colour: '#b8a78d', height: 0.55, ribs: 0.65 },
  lowerstep: { colour: '#a49785', height: 0.28, ribs: 0.65 },
  rope: { colour: '#a56b31', height: 0.73 },
  path: { colour: '#d5b990', height: 0.035 },
  pier: { colour: '#93846d', height: 2.1, stone: true, inner: ['#bfb39f', 0.76] },
  dais: { colour: '#dcc7a2', height: 0.18 },
  stage: { colour: '#b98a58', height: 0.8, ribs: 0.5 },
  sand: { colour: '#e6cf98', height: 0.02 },
  rug: { colour: '#a8493d', height: 0.03, inner: ['#c97a55', 0.72] },
  pool: { colour: '#5fa9bd', height: 0.05, inner: ['#86c6d2', 0.8] },
  pillar: { colour: '#5a4a40', height: 2, stone: true },
  altar: { colour: '#f4ecd8', height: 1, inner: ['#b3372c', 0.55] },
  pulpit: { colour: '#7a4c28', height: 1.8, ribs: 0.35 },
  niche: { colour: '#2f7f78', height: 1.9, inner: ['#e9c766', 0.55] },
  statue: { colour: '#8e8a80', height: 1.95, inner: ['#e2b64a', 0.6], stone: true },
  font: { colour: '#d8d2c4', height: 0.95, inner: ['#6fb4c6', 0.62] },
  bench: { colour: '#8a5a33', height: 0.5 },
  tier: { colour: '#b9ab90', height: 0.45 },
  table: { colour: '#a8733f', height: 0.76 },
  desk: { colour: '#96683a', height: 0.76, inner: ['#efe6cf', 0.45] },
  shelf: { colour: '#6b4526', height: 1.85, ribs: 0.22 },
  counter: { colour: '#b5532f', height: 0.95, ribs: 0.36 },
  throne: { colour: '#c9992e', height: 1.5, inner: ['#8b2630', 0.55] },
  bed: { colour: '#8fa0ae', height: 0.5, inner: ['#f1ece0', 0.5] },
  crates: { colour: '#ad8652', height: 1.1, ribs: 0.63 },
  stall: { colour: '#d3b45c', height: 1.1, ribs: 9 },
  millstone: { colour: '#a7a49b', height: 0.7, inner: ['#5d5a54', 0.24] },
  fire: { colour: '#5c4a40', height: 0.35, inner: ['#ef7c2c', 0.66] },
  bell: { colour: '#b98a35', height: 1.3, inner: ['#6e4d18', 0.5] },
  chest: { colour: '#7d4f2a', height: 0.55, inner: ['#a06c3c', 0.72] },
  barrel: { colour: '#5f3f24', height: 0.9, inner: ['#a87c4a', 0.74] },
  stool: { colour: '#8a5a33', height: 0.45 },
  workbench: { colour: '#8f6a41', height: 0.88, ribs: 0.5 },
};
/** Where one sits and sleeps on the floor: mats and cushions around a low table. */
const ON_THE_FLOOR = new Set(
  (
    'medina al-andalus oasis-caravan hadhrami-tower persian ottoman sahel hausa-kano ksar-oasis nubian-fortified mesopotamian levantine-tell indus-planned yoruba kraal great-zimbabwe ethiopian-highland ' +
    'native-iroquoian guarani-village mississippian budj-bim native-pueblo native-plains siberian-camp inuit-camp nomad-camp mongol-ordu japanese-jokamachi korean newar himalayan-terraces tibetan-monastery ' +
    'indian-temple dravidian-temple rajput-fort khmer bagan javanese-courts stilt-town maori-pa pnw-plank-village swahili-stone-town aztec maya inca lizardfolk-swamp'
  ).split(' '),
);
const LOW: Partial<Record<FittingKind, Look>> = {
  table: { colour: '#9a6536', height: 0.34 },
  bench: { colour: '#b0573f', height: 0.1, ribs: 0.62 },
  stool: { colour: '#b0573f', height: 0.12, inner: ['#cf8a5c', 0.6] },
  bed: { colour: '#b79a6c', height: 0.14, inner: ['#f1ece0', 0.5] },
  desk: { colour: '#96683a', height: 0.34, inner: ['#efe6cf', 0.45] },
};
/** The houses, shops, inns and farms, against the great buildings. */
const LIVED_IN = new Set<InteriorPlan['recipe']>(['inn', 'tavern', 'house', 'shop', 'craft', 'mansion', 'farm', 'lodging']);
export const isLivedIn = ({ recipe }: Pick<InteriorPlan, 'recipe'>): boolean => LIVED_IN.has(recipe);
/** How the things of a plan look in its culture. */
export function fittingLook(plan: Pick<InteriorPlan, 'recipe' | 'culture'>): (kind: FittingKind) => Look {
  const low = isLivedIn(plan) && ON_THE_FLOOR.has(plan.culture ?? '');
  return kind => (low && LOW[kind]) || FITTINGS[kind];
}
/** Shows its frame rather than its top: a horse stands in it. */
const HOLLOW = 'stall';

const middle = (ring: readonly Point[]): Point => ({ x: ring.reduce((s, p) => s + p.x, 0) / ring.length, y: ring.reduce((s, p) => s + p.y, 0) / ring.length });
export const shrunk = (ring: readonly Point[], by: number): Point[] => {
  const c = middle(ring);
  return ring.map(p => ({ x: c.x + (p.x - c.x) * by, y: c.y + (p.y - c.y) * by }));
};

/** `ctx` counts in map metres. */
export function paintFurniture(ctx: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D, look: (kind: FittingKind) => Look, furniture: readonly PlanFitting[] = []): void {
  const trace = (ring: readonly Point[]): void => {
    ctx.beginPath();
    ring.forEach((p, i) => (i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y)));
    ctx.closePath();
  };
  ctx.save();
  ctx.lineJoin = 'round';
  for (const { kind, outline } of furniture) {
    const { colour, ribs, inner, stone } = look(kind);
    trace(outline);
    ctx.fillStyle = colour;
    ctx.fill();
    ctx.strokeStyle = stone ? '#2b211a' : 'rgb(52 34 18 / 0.72)';
    ctx.lineWidth = stone ? 0.08 : 0.05;
    ctx.stroke();
    if (inner) {
      // The pillow lies at the head of the bed.
      trace(kind === 'bed' ? pillow(outline) : shrunk(outline, inner[1]));
      ctx.fillStyle = inner[0];
      ctx.fill();
    }
    if (ribs && outline.length === 4) {
      const [a, b, , d] = outline,
        [u, v] = [Math.hypot(b.x - a.x, b.y - a.y), Math.hypot(d.x - a.x, d.y - a.y)],
        // Across the longer side.
        [from, to, long] = u >= v ? [b, d, u] : [d, b, v],
        n = Math.max(1, Math.round(long / ribs));
      ctx.beginPath();
      for (let k = 1; k < n; k++) {
        const p = { x: a.x + ((from.x - a.x) * k) / n, y: a.y + ((from.y - a.y) * k) / n };
        ctx.moveTo(p.x, p.y);
        ctx.lineTo(p.x + to.x - a.x, p.y + to.y - a.y);
      }
      ctx.strokeStyle = 'rgb(40 24 12 / 0.45)';
      ctx.lineWidth = 0.035;
      ctx.stroke();
    }
    if (kind === HOLLOW) {
      trace(shrunk(outline, 0.86));
      ctx.fillStyle = '#e8d391';
      ctx.fill();
    }
  }
  ctx.restore();
}
/** The end of a bed that is nearer to its first corner. */
export function pillow([a, b, c, d]: readonly Point[]): Point[] {
  const mix = (p: Point, q: Point, t: number): Point => ({ x: p.x + (q.x - p.x) * t, y: p.y + (q.y - p.y) * t });
  return Math.hypot(b.x - a.x, b.y - a.y) > Math.hypot(d.x - a.x, d.y - a.y) ? [mix(a, b, 0.05), mix(a, b, 0.27), mix(d, c, 0.27), mix(d, c, 0.05)] : [mix(a, d, 0.05), mix(a, d, 0.27), mix(b, c, 0.27), mix(b, c, 0.05)];
}
