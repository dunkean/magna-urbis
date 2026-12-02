// Tile pass "cavern-wall": oCavern0 = rock mass (-1 outside the height grid), rim, occlusion, floor wetness;
// oCavern1 = surface height, gradient, material height (the vault section where the rock rises). f32 bits.
void main() {
  vec2 world = bakeWorld();
  float fp = bakeFootprint();
  if (!mHeightContains(world)) {
    oCavern0 = uvec4(floatBitsToUint(-1.0), 0u, 0u, 0u);
    oCavern1 = uvec4(0u);
    return;
  }
  vec3 surface = mHeightFiltered(world, mHeightLodOf(fp));
  vec3 wall = cavernWall(world, fp, uCaveRect.z / float(textureSize(uCave, 0).x));
  float wetAt = cavernWetAt(world, fp);
  float wet = wall.x < 1.0 ? cavernWet(world, fp, wetAt) : 0.0;
  float height = wall.x > 0.0 ? rmix(surface.x, cavernVault(world), wall.x) : surface.x;
  oCavern0 = uvec4(floatBitsToUint(wall), floatBitsToUint(wet));
  oCavern1 = uvec4(floatBitsToUint(surface), floatBitsToUint(height));
  // wetAt is the LandSite water coverage, which water never reads (waterSite.glsl): not carried.
}
