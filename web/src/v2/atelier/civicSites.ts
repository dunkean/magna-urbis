import { Rng } from '../../gen/core/rng';
import { familyOf } from '../interiors/families';
import { level, part } from './document';
import { area, polygon, rectangle } from './geometry';
import { habitat } from './habitat';
import type { Level, Part, Point, Roof } from './types';

type CivicUse = 'arsenal' | 'baths' | 'exchange' | 'market' | 'quay' | 'warehouse' | 'inn' | 'tavern';
type BayUse = 'hall' | 'range' | 'pavilion' | 'aisle' | 'awning' | 'vault';
type Bay = { left: number; front: number; right: number; back: number; use: BayUse };

function purpose(role: string): CivicUse | undefined {
  const family = familyOf(role);
  if (role === 'defence.arsenal' || role === 'arsenal') return 'arsenal';
  if (['commerce.exchange', 'commerce.bank', 'civic.customs', 'weigh_house', 'trade_office'].includes(role)) return 'exchange';
  if (role === 'civic.harbour' || role === 'harbour_master_house') return 'quay';
  if (['warehouse', 'commerce.warehouse', 'river_port_warehouse', 'sea_port_warehouse', 'canal_warehouse', 'fish_merchant_store', 'net_loft'].includes(role)) return 'warehouse';
  if (family === 'market' && !['commerce.department-store', 'commerce.mall'].includes(role)) return 'market';
  if (family === 'inn' || family === 'tavern' || family === 'baths') return family;
}

// Each set describes an order of construction. The first bay and every
// subsequent prefix remain connected even if the upper floor stops short.
const repertory = {
  arsenal: ['racks', 'muster', 'twin', 'court', 'cross', 'gatehouse', 'foundry', 'elbow', 'sheds', 'quadrangle'],
  baths: ['triple', 'rotunda', 'court', 'vaults', 'cross', 'stagger', 'quadrangle', 'twins', 'garden', 'apse'],
  exchange: ['gatehouse', 'rotunda', 'court', 'quadrangle', 'cross', 'steps', 'twins', 'muster', 'apse', 'gallery'],
  market: ['rows', 'court', 'marketStreet', 'quadrangle', 'racks', 'steps', 'sheds', 'gallery', 'cross', 'fork'],
  warehouse: ['sheds', 'racks', 'foundry', 'twin', 'fork', 'marketStreet', 'stagger', 'elbow', 'gallery', 'muster'],
  quay: ['beacon', 'fork', 'muster', 'elbow', 'gatehouse', 'twin', 'steps', 'gallery', 'stagger', 'foundry'],
  inn: ['garden', 'court', 'stagger', 'gallery', 'twins', 'elbow', 'gatehouse', 'steps', 'fork', 'cross'],
  tavern: ['gallery', 'garden', 'muster', 'elbow', 'apse', 'stagger', 'twin', 'steps', 'fork', 'foundry'],
} as const satisfies Record<CivicUse, readonly string[]>;
const narrow = ['elbow', 'garden', 'stagger', 'head', 'tail', 'twin', 'steps', 'apse', 'pair', 'offset'] as const;
type Form = (typeof repertory)[CivicUse][number] | (typeof narrow)[number];

/** Coordinates are percentages, measured from the street into the plot.
 * Street, arcade and quay gaps are actual unbuilt space. No second isolated
 * public door or stair is necessary to reach a shop or a rear store. */
function ranges(form: Form, use: CivicUse, rng: Rng) {
  const bays: Bay[] = [];
  const add = (left: number, front: number, right: number, back: number, kind: BayUse = 'range') => bays.push({ left, front, right, back, use: kind });
  const wing = use === 'market' ? 'awning' : use === 'baths' ? 'vault' : 'range';
  const end = use === 'arsenal' || use === 'exchange' || use === 'quay' ? 'pavilion' : wing;
  const a = rng.int(26, 31),
    b = 100 - a;
  const shoulder = rng.int(31, 39);
  const mid = rng.int(45, 54);
  switch (form) {
    case 'quadrangle':
      add(0, 0, 100, shoulder, 'hall');
      add(0, shoulder, a, 74, wing);
      add(0, 74, 100, 100, 'range');
      add(b, shoulder, 100, 74, wing);
      break;
    case 'court':
    case 'muster':
      // An open forecourt with two wings, or the armoury and inspection
      // pavilion brought forward along one edge of the drill yard.
      add(0, 60, 100, 100, 'hall');
      add(0, form === 'muster' ? 28 : 0, a, 60, wing);
      if (form === 'muster') add(0, 0, a + 8, 28, end);
      else add(b, rng.int(8, 22), 100, 60, end);
      break;
    case 'fork':
    case 'racks':
      // Side ranges service the long loading bays from a dry transverse hall.
      add(0, 0, 100, shoulder, 'hall');
      add(0, shoulder, a - 2, 100, wing);
      add(b + 2, shoulder, 100, form === 'fork' ? 100 : 87, wing);
      if (form === 'racks') add(38, shoulder, 62, 100);
      break;
    case 'rows':
      add(0, 36, 100, 64, 'hall');
      for (const x of [0, 38, 76]) {
        add(x, 0, x + 24, 36, x === 38 ? 'pavilion' : 'awning');
        add(x, 64, x + 24, rng.int(90, 100), 'awning');
      }
      break;
    case 'marketStreet':
    case 'gallery':
      add(a, 0, b, 100, 'hall');
      add(0, 0, a, form === 'marketStreet' ? 54 : 70, wing);
      add(b, form === 'marketStreet' ? 43 : 27, 100, 100, wing);
      if (form === 'marketStreet') {
        add(0, 70, a, 100, 'range');
        add(b, 0, 100, 27, 'pavilion');
      }
      break;
    case 'sheds':
      add(31, 0, 69, 100, 'hall');
      add(0, 17, 31, 100);
      add(69, 17, 100, 100);
      break;
    case 'foundry':
      add(0, 0, 60, 77, 'hall');
      add(60, shoulder, 100, 77, 'range');
      add(60, 0, 100, shoulder, end);
      add(0, 77, 100, 100, 'aisle');
      break;
    case 'gatehouse':
      add(a, 0, b, 34, 'pavilion');
      add(0, 34, 100, 70, 'hall');
      add(0, 70, a, 100, end);
      add(b, 70, 100, 100, end);
      break;
    case 'beacon':
      add(0, 0, 64, mid, 'hall');
      add(64, 0, 100, 36, 'pavilion');
      add(0, mid, 34, 100);
      break;
    case 'triple':
      add(0, 0, 100, shoulder, 'vault');
      add(0, shoulder, mid, 81, 'hall');
      add(mid, shoulder, 100, 81, 'pavilion');
      add(20, 81, 80, 100, 'aisle');
      break;
    case 'vaults':
      add(0, 0, 100, 31, 'range');
      add(0, 31, a, 100, 'vault');
      add(a, 31, b, 85, 'hall');
      add(b, 31, 100, 100, 'vault');
      break;
    case 'rotunda':
    case 'cross':
      add(a, 28, b, 72, 'hall');
      add(a, 0, b, 28, 'aisle');
      add(a, 72, b, 100, form === 'rotunda' ? 'pavilion' : wing);
      for (const [l, r] of [
        [0, a],
        [b, 100],
      ]) {
        const inset = form === 'rotunda' ? 33 : 23;
        add(l, inset, r, 100 - inset, form === 'rotunda' ? 'pavilion' : wing);
      }
      break;
    case 'twins':
      add(0, 35, 100, 100, 'hall');
      add(0, 0, a, 35, 'pavilion');
      add(b, 0, 100, 35, 'pavilion');
      break;
    case 'stagger':
      add(0, 0, 73, mid, 'hall');
      add(27, mid, 100, 100, wing);
      break;
    case 'twin':
    case 'pair':
      add(0, 0, mid + 4, form === 'twin' ? 86 : 100, 'hall');
      add(mid + 4, form === 'twin' ? 16 : 0, 100, 100, end);
      break;
    case 'steps':
      add(0, 0, 60, 38, end);
      add(0, 38, 100, 72, 'hall');
      add(40, 72, 100, 100, wing);
      break;
    case 'garden':
    case 'head':
      add(0, mid, 100, 100, 'hall');
      add(form === 'garden' ? 0 : 20, 0, form === 'garden' ? 55 : 80, mid, wing);
      break;
    case 'apse':
      add(16, 29, 84, 100, 'hall');
      add(0, 0, 100, 29, 'aisle');
      break;
    case 'offset':
      add(0, 0, 76, 69, 'hall');
      add(0, 69, 100, 100, 'range');
      break;
    case 'elbow':
    case 'tail':
      add(0, 0, 100, mid, 'hall');
      add(form === 'elbow' ? 0 : 20, mid, form === 'elbow' ? 54 : 80, 100, end);
      break;
  }
  return bays;
}

/** Individual civic ranges remain editable MU bodies. Roof height over a
 * single-volume hall is clear space, never a fictitious upper storey. */
export function civicSite(role: string, culture: string, width: number, depth: number, wealth: number, seed: number): { levels: Level[]; entrance: Point } | undefined {
  const use = purpose(role);
  if (!use || !(width >= 10 && depth >= 15)) return;
  const h = habitat(culture, wealth);
  const canopy = culture === 'elven';
  const domed = h.dry || ['ottoman', 'byzantine-greek', 'indian-temple'].includes(culture);
  const merchant = use === 'market' || use === 'exchange';
  const hostel = use === 'inn' || use === 'tavern';
  const waterside = use === 'quay' || use === 'warehouse' || /fishmarket|fish_market_hall|emporium/.test(role);
  const rng = new Rng('civic/' + role + '/' + culture + '/' + seed);
  const half = (n: number) => Math.round(n * 2) / 2;
  const yard = hostel && depth >= 24 ? 8 : waterside && depth >= 21 ? 4 : 0;
  const lane = yard && width >= 15 ? 2 : 0;
  const widthCap = use === 'quay' ? 21 : hostel ? 25 : use === 'arsenal' ? 40 : 34;
  const depthCap = use === 'quay' ? 24 : hostel ? 25 : use === 'arsenal' ? 44 : 39;
  const scale = 0.79 + h.wealth * 0.15 + rng.range(0, 0.06);
  const span = (available: number, cap: number, proportion: number, minimum: number) => Math.min(available, Math.max(minimum, half(Math.min(available, cap) * proportion)));
  const w = span(width - lane, widthCap, scale * (h.row ? 0.87 : 1), 17);
  const d = span(depth - yard, depthCap, scale * (h.court ? 0.93 : 1), 18);
  const mirror = rng.chance(0.5) ? 1 : -1;
  const south = yard ? depth / 2 : d / 2;
  const point = (x: number, y: number): Point => ({ x: mirror * (w * (x / 100 - 0.5) - lane / 2), y: south - (y / 100) * d });

  // Spread nearby seeds before rotating the set by local tradition. Roof
  // rolls and changes in wealth do not consume the choice of ground plan.
  const ticket = (Math.imul(seed ^ (seed >>> 8), 0x9e3779b1) >>> 0) / 4294967296;
  // Fish merchants leave loading courts open to the quay, while covered
  // halls favour an internal street. A gate market also needs a forecourt.
  let forms: readonly Form[] = repertory[use];
  if (use === 'market') {
    if (waterside) forms = ['fork', 'racks', 'muster', 'court', 'gallery', 'rows', 'marketStreet', 'sheds', 'elbow', 'stagger'];
    else if (role === 'commerce.market.gate') forms = ['gatehouse', 'twins', 'court', 'marketStreet', 'racks', 'muster', 'cross', 'steps', 'rows', 'fork'];
    else if (/hall|souk|bazaar|macellum/.test(role)) forms = ['quadrangle', 'vaults', 'sheds', 'gallery', 'cross', 'twin', 'marketStreet', 'gatehouse', 'rows', 'steps'];
  }
  if (w < 16 || d < 17) forms = narrow;
  const offset = new Rng('civic/' + culture + '/' + role).int(0, forms.length - 1);
  const form = forms[(Math.floor(ticket * forms.length) + offset) % forms.length];
  const bays = ranges(form, use, rng);
  const forecourt = form === 'court' || form === 'twins' || form === 'muster';
  const frontage = bays.filter(b => b.front === 0);
  const centered = (b: Bay) => Math.abs(b.left + b.right - 100);
  const gate = forecourt ? bays[0] : frontage.sort((a, b) => centered(a) - centered(b))[0];
  const at = point((gate.left + gate.right) / 2, gate.front);
  const entrance = { x: Math.round(at.x * 1000) / 1000, y: Math.round(at.y * 1000) / 1000 };
  const roofs = rng.fork('roof');
  const rise = half(1.5 + h.wealth * 1.8 + roofs.range(0, 1));
  const tiled = h.court || roofs.chance(0.3 + h.wealth * 0.4);
  const steep = h.row || h.communal;
  const ridge: Roof = h.dry ? 'flat' : canopy ? 'hip' : steep || !tiled || use === 'warehouse' ? 'gable' : 'hip';
  const pitch = steep ? roofs.int(40, 48) : h.court ? roofs.int(24, 31) : roofs.int(29, 39);

  // A harbour master's lookout faces the water. Raise only the roof above
  // a working room, so the watch does not create an isolated stair tower.
  const lookout = use === 'quay' ? bays.reduce((a, b) => (b.back > a.back ? b : a)) : undefined;
  function cap(p: Part, bay: Bay) {
    const hall = bay.use === 'hall',
      tower = bay.use === 'pavilion' || bay === lookout;
    let roof: Roof = ridge;
    let angle = pitch,
      extra = 0;
    if (use === 'baths') {
      // The furnace, dressing range and vaulted flanks sit below the main
      // bathing chamber. Long ranges take a barrel instead of a wide dome.
      const breadth = w * (bay.right - bay.left),
        length = d * (bay.back - bay.front);
      const long = Math.max(breadth, length) > 1.7 * Math.min(breadth, length);
      if (hall || tower) {
        roof = long && !domed ? 'barrel' : 'dome';
        angle = hall ? roofs.int(39, 51) : roofs.int(30, 42);
        extra = hall ? rise : 1;
        if (!canopy) p.coverMaterial = domed ? 'plaster' : 'lead';
      } else if (bay.use === 'vault') {
        roof = 'barrel';
        angle = 29;
      }
    } else if (tower) {
      roof = canopy ? 'cone' : domed ? 'dome' : 'pyramid';
      angle = canopy ? 59 : domed ? 43 : 48;
      extra = use === 'quay' || use === 'arsenal' ? rise + 2.5 : rise;
    } else if (hall) {
      extra = use === 'exchange' ? rise + 2 : hostel ? 0.5 : rise;
      if (use === 'exchange' && (domed || canopy || form === 'rotunda')) {
        roof = 'dome';
        angle = 43;
      } else if (use === 'market' && domed) {
        roof = 'barrel';
        angle = 30;
      }
    } else if (bay.use === 'awning') {
      const cloth = h.dry || /souk|bazaar/.test(role);
      roof = cloth ? 'tent' : waterside ? 'shed' : 'gable';
      angle = cloth ? 25 : waterside ? 16 : 29;
      if (cloth) p.coverMaterial = 'felt';
    } else if (bay.use === 'aisle' && !h.dry) {
      roof = 'shed';
      angle = 17;
    }
    if (canopy && (hall || tower)) p.coverMaterial = 'shingle';
    if (roof === 'flat' && !canopy) p.coverMaterial = 'plaster';
    p.roof = roof;
    p.pitch = roof === 'flat' ? 0 : angle;
    if (extra) p.extra = extra;
  }

  function body(bay: Bay) {
    const { left, front, right, back } = bay;
    const ring: Point[] = [];
    // Only bevel exterior corners. Cutting the ends of common seams would
    // leave narrow shafts between wings and shorten their usable door run.
    const facet = canopy || (use === 'baths' && ['hall', 'pavilion'].includes(bay.use)) || (bay.use === 'pavilion' && !h.row && !h.dry) || (bay.use === 'hall' && form === 'rotunda');
    const cut = Math.min(0.17 * w * (right - left), 0.17 * d * (back - front), 190);
    function corner(x: number, y: number, dx: number, dy: number) {
      const shared = bays.some(b => b !== bay && b.left <= x && x <= b.right && b.front <= y && y <= b.back);
      if (!facet || shared) ring.push(point(x, y));
      else {
        const a = point(x + (dx * cut) / w, y),
          b = point(x, y + (dy * cut) / d);
        ring.push(...(dx === dy ? [b, a] : [a, b]));
      }
    }
    corner(left, front, 1, 1);
    corner(right, front, -1, 1);
    corner(right, back, -1, -1);
    corner(left, back, 1, -1);
    return part(polygon(ring));
  }

  const bodies = bays.map(body);
  const floors = rng.fork('floors');
  const double = use === 'inn' || use === 'exchange' || use === 'quay' || (use !== 'baths' && floors.chance((use === 'market' ? 0.02 : h.row ? 0.5 : 0.18) + h.wealth * 0.35));
  const upper = double ? (area(bodies[0]) < 65 || (use === 'inn' && floors.chance(0.6)) ? 2 : 1) : 0;
  const high = upper && h.row && use !== 'market' && area(bodies[0]) >= 75 && floors.chance(h.wealth * 0.48);
  const levels: Level[] = [];
  const firstRise = half((hostel ? 3.2 : merchant ? 4.1 : 3.8) + h.wealth * 0.7 + floors.range(0, 0.5));
  const counts = [bodies.length];
  if (upper) counts.push(upper);
  if (high) counts.push(1);
  for (const [i, count] of counts.entries()) {
    const storey = level(
      bodies.slice(0, count).map((source, j) => {
        const p = part(structuredClone(source));
        cap(p, bays[j]);
        if (j < (counts[i + 1] ?? 0)) delete p.extra;
        if (merchant || use === 'quay') p.windows = 'more';
        return p;
      }),
      i === 0 ? firstRise : half(2.8 + h.wealth * 0.6),
    );
    if (!canopy && !h.communal) {
      if (h.dry) storey.wallMaterial = 'plaster';
      else if (use === 'arsenal' || use === 'exchange') storey.wallMaterial = h.row ? 'brick' : 'ashlar';
      else if (waterside && h.row) storey.wallMaterial = 'brick';
    }
    levels.push(storey);
  }

  // On large inn lots the side lane reaches detached services. The same
  // additions go through MU's normal yard access and programme assignment.
  if (hostel && yard >= 8 && w >= 13) {
    const rear = -depth / 2;
    const shed = (x: number, a: number, b: number, kind: 'privy' | 'stable' | 'store') => {
      const p = part(rectangle({ x, y: rear }, { x: x + a, y: rear + b }));
      p.annexUse = kind;
      p.roof = h.dry ? 'flat' : 'gable';
      p.pitch = h.dry ? 0 : 29;
      levels[0].parts.push(p);
    };
    shed(-w / 2, Math.min(9, w - 5), 6, use === 'tavern' ? 'store' : 'stable');
    if (!h.indoorSanitation) shed(w / 2 - 2, 2, 2, 'privy');
  }
  return { levels, entrance };
}
