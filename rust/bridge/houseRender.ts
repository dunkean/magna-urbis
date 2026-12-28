import type { HouseCatalogue, Surface, Point, Vertex3, HouseMaterial, MaterialPattern, Feature, HouseExterior } from './housesContract';

export const PAPER = '#f4efdf';
const INK = '#393a31';
const CURVED_RF = ['RF-CONE', 'RF-DOME', 'RF-DOME-CONE', 'RF-CURVED', 'RF-SADDLE', 'RF-VAULT', 'RF-THATCH-VAULT', 'RF-SHELL', 'RF-SNOW'];
const MATERIAL_COLORS: Record<MaterialPattern, string> = { tile: '#ad7f62', thatch: '#c9b47b', wood: '#b69b72', stone: '#bbb9a9', earth: '#c5ac8a', fabric: '#dad1b4', snow: '#e5e9e4', plain: '#cfbf9b' };
export function xml(value: unknown): string {
  return String(value)
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]/g, '�')
    .replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;' })[char]!);
}
function n(value: number): string {
  return Number(value.toFixed(4)).toString();
}
export function surfacePath(surface: Surface): string {
  return surface
    .flatMap(polygon => [polygon.outer, ...polygon.holes])
    .map(ring => (ring.length ? `M${ring.map(p => `${n(p.x)},${n(p.y)}`).join('L')}Z` : ''))
    .join('');
}
function ringArea(ring: Point[]): number {
  return Math.abs(
    ring.reduce((sum, point, index) => {
      const next = ring[(index + 1) % ring.length];
      return sum + point.x * next.y - next.x * point.y;
    }, 0) / 2,
  );
}
export function surfaceArea(surface: Surface): number {
  return surface.reduce((sum, polygon) => sum + ringArea(polygon.outer) - polygon.holes.reduce((holes, ring) => holes + ringArea(ring), 0), 0);
}
function bounds(points: Point[]): { x: number; y: number; width: number; height: number } {
  if (!points.length) return { x: -1, y: -1, width: 2, height: 2 };
  let minX = Infinity,
    minY = Infinity,
    maxX = -Infinity,
    maxY = -Infinity;
  for (const p of points) {
    minX = Math.min(minX, p.x);
    minY = Math.min(minY, p.y);
    maxX = Math.max(maxX, p.x);
    maxY = Math.max(maxY, p.y);
  }
  return { x: minX, y: minY, width: Math.max(0.1, maxX - minX), height: Math.max(0.1, maxY - minY) };
}
function surfacePoints(surface: Surface): Point[] {
  return surface.flatMap(p => p.outer);
}
export type HouseMaterialCatalogue = Pick<HouseCatalogue, 'materials'>;
export type { HouseExterior } from './housesContract';
export function houseMaterialColor(catalogue: HouseMaterialCatalogue, id: string): string {
  return MATERIAL_COLORS[material(catalogue, id)?.pattern ?? 'plain'];
}
const materialIndices = new WeakMap<HouseMaterial[], Map<string, HouseMaterial>>();
function material(catalogue: HouseMaterialCatalogue, id: string): HouseMaterial | undefined {
  let index = materialIndices.get(catalogue.materials);
  if (!index) {
    index = new Map(catalogue.materials.map(m => [m.id, m]));
    materialIndices.set(catalogue.materials, index);
  }
  return index.get(id);
}
function paint(catalogue: HouseMaterialCatalogue, id: string, prefix: string): string {
  const pattern = material(catalogue, id)?.pattern ?? 'plain';
  return `url(#${prefix}-mat-${pattern})`;
}
export function houseMaterialPatterns(prefix: string): string {
  const marks: Record<MaterialPattern, string> = {
    tile: '<path d="M0 .4H.8M.4 0V.4M0 .4V.8M.8 .4V.8"/>',
    thatch: '<path d="M.12 .08L.28 .7M.4 .05L.5 .62M.63 .12L.77 .78"/>',
    wood: '<path d="M0 .2H.8M0 .55H.8M.35 .2L.5 .3M.1 .55L.25 .64"/>',
    stone: '<path d="M0 .4H.8M.34 0V.4M.65 .4V.8"/>',
    earth: '<path d="M.08 .15H.18M.5 .55H.62"/>',
    fabric: '<path d="M0 .8L.8 0M-.4 .8L.4 0M.4 .8L1.2 0"/>',
    snow: '<circle cx=".2" cy=".25" r=".025"/><circle cx=".65" cy=".7" r=".025"/>',
    plain: '',
  };
  return Object.entries(MATERIAL_COLORS)
    .map(
      ([pattern, color]) =>
        `<pattern id="${prefix}-mat-${pattern}" patternUnits="userSpaceOnUse" width=".8" height=".8"><rect width=".8" height=".8" fill="${color}"/><g fill="${INK}" stroke="${INK}" stroke-width=".025" opacity=".19">${marks[pattern as MaterialPattern]}</g></pattern>`,
    )
    .join('');
}
function drawSurface(surface: Surface, attributes: string): string {
  return surface.length ? `<path d="${surfacePath(surface)}" fill-rule="evenodd" ${attributes}/>` : '';
}
function title(text: string): string {
  return `<title>${xml(text)}</title>`;
}
function featureDraw(feature: Feature, catalogue: HouseMaterialCatalogue, prefix: string, context = false): string {
  const fill =
    feature.kind === 'courtyard'
      ? PAPER
      : feature.kind === 'water' || feature.kind === 'impluvium'
        ? '#bdd0ca'
        : feature.kind === 'street'
          ? '#dbd3bc'
          : feature.kind === 'excavation' || feature.kind === 'rock_shelter' || feature.kind === 'rock_face'
            ? '#b2ada1'
            : paint(catalogue, feature.material, prefix);
  let axis = '';
  const vertices = feature.vertices3d;
  if (feature.kind === 'post' && vertices.length >= 6 && vertices.length % 2 === 0) {
    const mean = (ring: Vertex3[]): Vertex3 => ring.reduce((c, v) => ({ x: c.x + v.x / ring.length, y: c.y + v.y / ring.length, z: c.z + v.z / ring.length }), { x: 0, y: 0, z: 0 });
    const a = mean(vertices.slice(0, vertices.length / 2)),
      b = mean(vertices.slice(vertices.length / 2));
    if (b.z > a.z + 0.01 && Math.hypot(b.x - a.x, b.y - a.y) > 0.001) axis = `<path d="M${n(a.x)},${n(a.y)}L${n(b.x)},${n(b.y)}" fill="none" stroke="${INK}" stroke-width=".85" vector-effect="non-scaling-stroke"/>`;
  } else if ((feature.kind === 'beam' || feature.kind === 'mooring') && vertices.length === 2) axis = `<path d="M${n(vertices[0].x)},${n(vertices[0].y)}L${n(vertices[1].x)},${n(vertices[1].y)}" fill="none" stroke="${INK}" stroke-width=".75" vector-effect="non-scaling-stroke"/>`;
  const label = feature.kind === 'flue' ? 'Conduit de fumée / air' : feature.kind === 'drain' ? 'Évacuation d’eau' : feature.kind;
  return `<g data-feature-id="${xml(feature.id)}" opacity="${context ? '.46' : '.92'}">${title(`${label} · z ${n(feature.z_m)} m · hauteur ${n(feature.height_m)} m`)}${drawSurface(feature.surface, `fill="${fill}" stroke="${feature.kind === 'flue' ? '#546653' : INK}" stroke-width=".65" vector-effect="non-scaling-stroke"`)}${axis}</g>`;
}
function center(surface: Surface): Point {
  const b = bounds(surfacePoints(surface));
  return { x: b.x + b.width / 2, y: b.y + b.height / 2 };
}
// Depth comes from the exported triangles; no roof shape is reconstructed.
function roofHeightAt(unit: HouseExterior, point: Point): number {
  let height = 0;
  for (const face of unit.roofs.faces) {
    if (face.normal[2] <= 0) continue;
    const points = face.vertices.map(index => unit.roofs.vertices[index]);
    for (let i = 1; i + 1 < points.length; i++) {
      const [a, b, c] = [points[0], points[i], points[i + 1]];
      const d = (b.y - c.y) * (a.x - c.x) + (c.x - b.x) * (a.y - c.y);
      if (Math.abs(d) < 1e-9) continue;
      const u = ((b.y - c.y) * (point.x - c.x) + (c.x - b.x) * (point.y - c.y)) / d;
      const v = ((c.y - a.y) * (point.x - c.x) + (a.x - c.x) * (point.y - c.y)) / d;
      if (u >= -1e-6 && v >= -1e-6 && u + v <= 1 + 1e-6) height = Math.max(height, u * a.z + v * b.z + (1 - u - v) * c.z);
    }
  }
  return height;
}
export function renderHouseExteriorSvg(unit: HouseExterior, catalogue: HouseMaterialCatalogue, prefix: string, orientationDeg = 0, groundZ = 0, colors?: { roof?: string; edge?: string }): string {
  let drawing = '';
  drawing += unit.features
    .filter(f => !['roof_gable', 'roof_tympanum', 'stepped_gable', 'roof_riser', 'roof_pavilion', 'roof_drum', 'portal_lintel', 'floor_slab'].includes(f.kind))
    .map(feature => featureDraw(feature, catalogue, prefix))
    .join('');
  const mesh = unit.roofs;
  const groups = (mesh.groups?.length ? mesh.groups : [{ id: 'exterior', rf: '', body_id: '', level: 0, domain: [] }])
    .map(group => ({ group, faces: mesh.faces.filter(face => (face.roof_group ?? 'exterior') === group.id && face.normal[2] >= 0) }))
    .sort((a, b) => {
      const z = (faces: typeof mesh.faces) => Math.max(0, ...faces.flatMap(face => face.vertices.map(index => mesh.vertices[index].z)));
      return z(a.faces) - z(b.faces);
    });
  for (const { group, faces } of groups) {
    const topZ = Math.max(0, ...faces.flatMap(face => face.vertices.map(index => mesh.vertices[index].z - groundZ)));
    drawing += `<g>${title(`${group.rf} · ${group.body_id}`)}${drawSurface(group.domain, `fill="#343831" opacity=".12" transform="translate(${n(Math.min(0.7, topZ * 0.035))} ${n(Math.min(0.9, topZ * 0.05))})"`)}`;
    const fills = new Map<string, string[]>(),
      shades = new Map<string, string[]>();
    for (const face of faces.sort((a, b) => a.vertices.reduce((sum, index) => sum + mesh.vertices[index].z, 0) / a.vertices.length - b.vertices.reduce((sum, index) => sum + mesh.vertices[index].z, 0) / b.vertices.length)) {
      const points = face.vertices.map(index => mesh.vertices[index]);
      const angle = (orientationDeg * Math.PI) / 180,
        [nx, ny, nz] = face.normal;
      const rx = nx * Math.cos(angle) - ny * Math.sin(angle),
        ry = nx * Math.sin(angle) + ny * Math.cos(angle);
      const darkness = Math.max(0, Math.min(0.3, 0.16 - 0.18 * (-rx * 0.48 - ry * 0.64 + nz * 0.6)));
      const path = `M${points.map(point => `${n(point.x)},${n(point.y)}`).join('L')}Z`;
      const fill = colors?.roof ?? paint(catalogue, face.material, prefix),
        shade = n(darkness);
      if (!fills.has(fill)) fills.set(fill, []);
      fills.get(fill)!.push(path);
      if (darkness > 0) {
        if (!shades.has(shade)) shades.set(shade, []);
        shades.get(shade)!.push(path);
      }
    }
    // A compound path keeps the native triangles and holes while avoiding
    // antialias gaps along their shared edges. Only mesh.edges draws seams.
    for (const [fill, paths] of fills) drawing += `<path d="${paths.join('')}" fill="${fill}"/>`;
    for (const [shade, paths] of shades) drawing += `<path d="${paths.join('')}" fill="#29332d" opacity="${shade}"/>`;
    for (const edge of mesh.edges ?? []) {
      const related = edge.faces.filter((index): index is number => index !== null).map(index => mesh.faces[index]);
      if (!related.some(face => (face.roof_group ?? 'exterior') === group.id && face.normal[2] >= 0)) continue;
      const samePatch = related.length === 2 && related.every(face => (face.roof_group ?? 'exterior') === group.id && face.material === related[0].material && face.kind === related[0].kind);
      const smoothCurve = CURVED_RF.includes(group.rf) && (edge.kind === 'crease' || edge.kind === 'hip') && samePatch && related[0].normal.reduce((dot, value, index) => dot + value * related[1].normal[index], 0) > 0.94;
      const a = mesh.vertices[edge.vertices[0]],
        b = mesh.vertices[edge.vertices[1]];
      drawing += `<path d="M${n(a.x)},${n(a.y)}L${n(b.x)},${n(b.y)}" fill="none" stroke="${colors?.edge ?? (edge.kind === 'valley' ? '#736e53' : INK)}" stroke-width="${smoothCurve ? '.18' : edge.kind === 'ridge' ? '1.05' : edge.kind === 'eave' || edge.kind === 'verge' ? '.85' : '.65'}" opacity="${smoothCurve ? '.18' : '1'}" ${edge.kind === 'junction' ? 'stroke-dasharray="2 2"' : ''} vector-effect="non-scaling-stroke"/>`;
    }
    drawing += '</g>';
  }
  drawing += unit.features
    .filter(feature => (feature.kind === 'flue' || feature.kind === 'windcatcher') && feature.z_m + feature.height_m > roofHeightAt(unit, center(feature.surface)) + 0.01)
    .map(feature => featureDraw(feature, catalogue, prefix))
    .join('');
  return drawing;
}
