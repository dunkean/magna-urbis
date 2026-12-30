import { familyOf } from '../interiors/families';
import { keptCity } from './citySource';
/** A map building is a projection. The project keeps the complete workshop document beside it. */
import { bbox } from '../../gen/core/geom';
import { orientedBox } from '../../render/city3d/roofGeometry';
import type { MassingPiece } from '../../render/cityMassing';
import { plainRoof } from '../plainMassing';
import { validateStandaloneBuilding, type StandaloneBuilding } from '../standaloneBuildings';
import { t } from './catalogue';
import { clip } from './planFootprint';
import { roofSurfaces, type RoofSurface } from './roofLayer';
import { roofPatches, type RoofTradition } from './sceneRoof';
import type { Design, Level, Point, Shape } from './types';

import historicalStyles from '../../../../rust/crates/core/src/urban/forms/styles.json';
import modernStyles from '../../../../rust/crates/core/src/urban/forms/styles_modern.json';
import { cultureHouseLook } from '../../render/farmRoofs';
const traditions: Record<string, { traits?: { tradition?: RoofTradition } }> = { ...historicalStyles.cultures, ...modernStyles.cultures } as Record<string, { traits?: { tradition?: RoofTradition } }>;

export function traditionOf(id: string): RoofTradition {
  return traditions[id]?.traits?.tradition ?? cultureHouseLook(id);
}

function massing(part: RoofSurface, level: Level, floors: number, height: number, style: RoofTradition): MassingPiece {
  const pitch = part.roof === 'auto' && !part.pitch ? style.pitch : part.pitch;
  const roof = !pitch || part.roof === 'none' ? 'flat' : part.roof === 'auto' ? style.roof : part.roof;
  const axis = orientedBox(part.outer)?.axis ?? { x: 1, y: 0 };
  const turn = Math.atan2(axis.y, axis.x) + (Math.PI * part.turn) / 180;
  const piece: MassingPiece = {
    ...plainRoof(part.outer, turn, height, part.holes.length && roof !== 'flat' ? 'ring' : roof, pitch),
    floors,
    eave_m: height + (part.extra ?? 0),
    wall: level.wallMaterial ?? style.wall,
    cover: part.coverMaterial ?? level.coverMaterial ?? style.cover,
  };
  if ((part.windows ?? level.windows) === 'none') piece.openings = 'none';
  // A city sub-volume only has one ring. With a courtyard the parent piece
  // must own the roof, otherwise the renderer would fill the court.
  if (part.holes.length) return piece;
  const panels = roofPatches({ ...part, extra: 0 }, piece.eave_m, style);
  const pans: number[][] = [],
    gables: number[][] = [];
  let top = piece.eave_m;
  for (const { points, kind } of panels) {
    for (const p of points) top = Math.max(top, p.z);
    (kind === 'cover' ? pans : gables).push(points.flatMap(p => [p.x, p.y, p.z]));
  }
  piece.rise_m = top - piece.eave_m;
  piece.volumes = [{ ...piece, ring: part.outer.map(p => [p.x, p.y]), pans, gables }];
  return piece;
}

/** Project the roof of each exposed wing down to the map. A projecting
 * storey occupies its entire shadow, including for collision checks. */
export function projectCity(d: Design, center: Point, source?: string): StandaloneBuilding {
  const atelier = source ? { name: d.name.trim() || d.role, source } : undefined;
  const city = keptCity(d);
  if (city) {
    const ground = d.levels[d.basements ?? 0];
    const entrance = (ground.fixed ?? ground.layout)?.doors.find(door => door.front)?.at ?? d.entrance;
    return validateStandaloneBuilding({...city, ruin:d.condition==='ruin', ...(d.condition==='neglected' && { neglected: true }), center, entrance, atelier});
  }
  const ground = d.basements ?? 0;
  const levels = d.levels.slice(ground);
  const box = bbox(levels.flatMap(l => l.parts.flatMap(p => p.outer)));
  const width = box.maxX - box.minX,
    depth = box.maxY - box.minY;
  if (Math.max(width, depth) > 800) throw Error(t('Emprise maximale sur la carte : 800 × 800 m.', 'Maximum map footprint: 800 × 800 m.'));
  const local = (p: Point) => ({ x: p.x - (box.minX + width / 2), y: p.y - (box.minY + depth / 2) });
  const style = traditionOf(d.culture === 'maghreb' ? 'medina' : d.culture === 'medieval-england' ? 'european-organic' : d.culture);
  const rings: Point[][] = [],
    pieces: NonNullable<StandaloneBuilding['pieces']> = [];
  const drawn: Shape[] = [];
  let height = 0,
    storeys = 0;
  for (let i = levels.length - 1; i >= 0; i--) {
    const level = levels[i];
    const eave = levels.slice(0, i + 1).reduce((h, l) => h + l.height, 0);
    for (const part of roofSurfaces(d, ground + i)) {
      // Remove any remaining overlap between separate bodies or a high bridge and the roof below.
      const bounds = bbox(part.outer);
      const above = drawn.filter(shape => {
        const b = bbox(shape.outer);
        return b.minX < bounds.maxX && b.maxX > bounds.minX && b.minY < bounds.maxY && b.maxY > bounds.minY;
      });
      for (const shape of above.length ? clip([part], above, 'difference') : [part]) {
        if (rings.length >= 64 || shape.outer.length > 512 || shape.holes.some(h => h.length > 512)) throw Error(t('La carte accepte 64 volumes et 512 sommets par contour.', 'The map supports 64 volumes and 512 vertices per ring.'));
        drawn.push(shape);
        const outer = shape.outer.map(local),
          holes = shape.holes.map(h => h.map(local));
        const mass = massing({ ...part, outer, holes }, level, i + 1, eave, style);
        if (i === 0 && familyOf(d.role) === 'shipyard' && ((level.fixed ?? level.layout)?.wall ?? 0) === 0 && !level.looseWalls?.length) {
          mass.yardFrame = part.roof === 'none' ? 'deck' : 'shed';
        }
        rings.push(outer);
        pieces.push({ label: part.program ?? 'atelier', holes, massing: mass });
        height = Math.max(height, mass.eave_m + mass.rise_m);
        storeys = Math.max(storeys, i + 1);
      }
    }
  }
  const front = (levels[0].fixed ?? levels[0].layout)?.doors.find(door => door.front)?.at ?? d.entrance;
  return validateStandaloneBuilding({
    id: 'standalone-preview',
    center,
    angle: 0,
    ruin: d.condition==='ruin',
    ...(d.condition==='neglected' && { neglected: true }),
    culture: d.culture,
    role: d.role,
    seed: String(d.seed),
    lot: [width, depth],
    rings,
    pieces,
    storeys,
    height,
    entrance: front && local(front),
    atelier,
  });
}
