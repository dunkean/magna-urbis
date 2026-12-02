// Tile pass "painted-trees": the stand tint and the beach in the water site words (waterSitePack), so the shared water-river /
// water-fresh / water-ice passes run on the painted land unchanged; the crowns, crown shadows and hedges as a separate layer
// (pcrown0) that painted-compose lays over the water: crowns on the bank overhang rivers and lakes.
void main() {
  vec2 at = bakeWorld();
  float fp = bakeFootprint();
  uvec4 a = tPground0(), b = tPground1();
  vec2 rg = unpackHalf2x16(a.x), bb = unpackHalf2x16(a.y), gradient = unpackHalf2x16(a.w);
  float height = uintBitsToFloat(a.z), beach = bb.y, edge = uintBitsToFloat(b.x);
  // Outside the grid and on open sea the water passes leave the pixel alone; painted-compose paints it.
  bool inside = b.y == 0u;
  Material m = materialDefault();
  m.albedo = vec3(rg, bb.x);
  m.height = height;
  m.normal = normalize(vec3(-gradient * 0.47, 1.0));
  // The crown layer (below * k + c) and its height bump, laid by painted-compose over the water.
  vec4 layer = vec4(0.0, 0.0, 0.0, 1.0);
  float bump = 0.0;
  if (inside) {
    float mottle = paintMottle(at, fp), bloom = paintBloom(at, fp);
    float grain = uPaintShape.x * paintGrain(at, fp);
    if (beach < 0.98 && uPaintRows.z > 0.0 && mHasForestField() && beach < 0.66) {
      uvec4 c = tPcover0();
      paintTrees(m, layer, bump, at, fp, mottle, edge, vec3(uintBitsToFloat(c.x), uintBitsToFloat(c.y), uintBitsToFloat(c.z)), (c.w >> 18 & 1u) != 0u, c.w & 0x3ffffu);
    }
    m.albedo = prmix(m.albedo, uPaintSand + (grain + 0.025 * bloom), beach);
  }
  // LandSite of apply_with_freshwater_pigment: crown ink belongs on dry ground and cannot blot out a river or lake.
  LandSite s = LandSite(at, inside, fp, height, gradient, temperature(), 0.0, 0.0, 0.0, uPaintSand, beach, 0.0, 0.0, 0.0);
  waterSitePack(s, m, oWater0, oWater1);
  oPcrown0 = uvec4(packHalf2x16(layer.rg), packHalf2x16(layer.ba), floatBitsToUint(bump), 0u);
}
