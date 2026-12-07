/**
 * Satellite's ground under the Painted map's trees (the FMG embed's detailed view): the plain Physical passes, then the
 * Painted map's own ground, cover and tree passes for its crown layer only (crowns, their shadows and hedges, read from the
 * same forest field and occupation, so they keep off the town, the roads and the water), laid over the Satellite
 * composition as painted-compose lays them. Selected only by a Physical recipe that carries `paintedTrees`; the studio's
 * styles never emit one.
 */
import { words, type GroundFamily, type GroundPass } from '../assemble';
import type { AnyGroundBakeContext } from '../module';
import { PAINTED_PASS_MAINS } from '../modules/painted/painted';
import { PHYSICAL_FAMILY } from './physical';

// painted-trees without its water site words: the Physical land-cover already wrote them.
const CROWNS = `// Tile pass "painted-crowns": painted-trees' crown layer (pcrown0) over a Physical ground.
void main() {
  vec2 at = bakeWorld();
  float fp = bakeFootprint();
  uvec4 a = tPground0(), b = tPground1();
  vec2 rg = unpackHalf2x16(a.x), bb = unpackHalf2x16(a.y), gradient = unpackHalf2x16(a.w);
  float height = uintBitsToFloat(a.z), beach = bb.y, edge = uintBitsToFloat(b.x);
  Material m = materialDefault();
  m.albedo = vec3(rg, bb.x);
  m.height = height;
  m.normal = normalize(vec3(-gradient * 0.47, 1.0));
  vec4 layer = vec4(0.0, 0.0, 0.0, 1.0);
  float bump = 0.0;
  if (b.y == 0u && beach < 0.66 && uPaintRows.z > 0.0 && mHasForestField()) {
    float bloom = paintBloom(at, fp), mottle = paintMottle(at, bloom, fp);
    uvec4 c = tPcover0();
    paintTrees(m, layer, bump, at, fp, mottle, uintBitsToFloat(b.z), edge, vec3(uintBitsToFloat(c.x), uintBitsToFloat(c.y), uintBitsToFloat(c.z)), (c.w >> 18 & 1u) != 0u, c.w & 0x3ffffu);
  }
  oPcrown0 = uvec4(packHalf2x16(layer.rg), packHalf2x16(layer.ba), floatBitsToUint(bump), 0u);
}
`;
// water-compose, then the crown layer as painted-compose lays it (below * k + c, with its height bump).
const COMPOSE = `// Final tile pass "painted-trees-compose": the Satellite composition, then the painted crowns.
void main() {
  LandSite s;
  Material m;
  waterSiteUnpack(tWater0(), tWater1(), s, m);
  Material land = m;
  WaterFresh w = waterFreshUnpack(tFresh0(), tFresh1(), tFresh2());
  if (w.touched) {
    uvec4 i = tIce0();
    uvec4 f = tSurf0();
    m = waterCompose(s, m, w, vec4(unpackHalf2x16(i.x), unpackHalf2x16(i.y)), vec4(unpackHalf2x16(i.z), unpackHalf2x16(i.w)), vec4(unpackHalf2x16(f.x), unpackHalf2x16(f.y)), unpackHalf2x16(f.z).x);
  }
  lookDiagnosticWater(land, m);
  uvec4 c = tPcrown0();
  vec4 crowns = vec4(unpackHalf2x16(c.x), unpackHalf2x16(c.y));
  float dry = 1.0 - clamp(max(m.liquid, m.ice), 0.0, 1.0);
  m.albedo = mix(m.albedo, m.albedo * crowns.w + crowns.rgb, dry);
  m.height += dry * uintBitsToFloat(c.z);
  encodeMaterial(m);
}
`;

const base = PHYSICAL_FAMILY.passes.filter(pass => pass.name !== 'water-compose');
const compose = PHYSICAL_FAMILY.passes.find(pass => pass.name === 'water-compose')!;

export const PHYSICAL_PAINTED_TREES_FAMILY: GroundFamily = {
  name: 'physical-painted-trees',
  priority: 2,
  registry: PHYSICAL_FAMILY.registry,
  substitute: PHYSICAL_FAMILY.substitute,
  matches: recipe => recipe.kind === 'physical' && !!recipe.paintedTrees && PHYSICAL_FAMILY.matches(recipe),
  // The painted modules read the paint as PaintedMapRecipe::prepare's Physical recipe carries it (modules/painted/painted.ts).
  context: (context: AnyGroundBakeContext) => {
    const recipe = context.recipe as Extract<AnyGroundBakeContext['recipe'], { kind: 'physical' }>;
    const trees = recipe.paintedTrees!;
    return { ...context, recipe: { ...recipe, painted: trees.paintedMap, params: trees.params ?? undefined } } as AnyGroundBakeContext;
  },
  passes: [
    ...base,
    { name: 'painted-ground', kind: 'tile', modules: ['paintedGround'], main: PAINTED_PASS_MAINS.ground, outputs: words('pground', 2) },
    { name: 'painted-cover', kind: 'tile', modules: ['paintedTrees'], main: PAINTED_PASS_MAINS.cover, outputs: words('pcover', 1), reads: ['pground0', 'pground1'] },
    { name: 'painted-crowns', kind: 'tile', modules: ['paintedTrees'], main: CROWNS, outputs: words('pcrown', 1), reads: ['pground0', 'pground1', 'pcover0'] },
    { ...compose, name: 'painted-trees-compose', main: COMPOSE, reads: [...(compose.reads ?? []), 'pcrown0'] } satisfies GroundPass,
  ],
};
