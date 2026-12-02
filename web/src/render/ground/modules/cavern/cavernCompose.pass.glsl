// Final tile pass "cavern-compose": cave water over the floor (only where the rock does not fully cover it), the paper
// ramp of the paper-wash appearance, the rock mix, the vault height, then the three ground planes.
void main() {
  uvec4 a = tCavern0();
  float mass = uintBitsToFloat(a.x);
  if (mass < 0.0) {
    encodeMaterial(materialDefault());
    return;
  }
  LandSite s;
  Material material;
  waterSiteUnpack(tWater0(), tWater1(), s, material);
  Material m = material;
  if (mass < 1.0) {
    uvec4 i = tIce0();
    m = cavernWater(s, material, waterFreshUnpack(tFresh0(), tFresh1(), tFresh2()), vec4(unpackHalf2x16(i.x), unpackHalf2x16(i.y)));
  }
  vec3 flr = uCavernPainted ? cavernPaper(m.albedo) : m.albedo;
  vec3 stone = flr;
  if (mass > 0.0) {
    stone = uintBitsToFloat(tCavernRock0().rgb);
    if (uCavernPainted) stone = cavernPaper(stone) * vec3(0.42, 0.38, 0.36);
  }
  m.albedo = cavernMix(flr, stone, mass);
  m.height = material.height;
  m.liquid *= 1.0 - mass;
  encodeMaterial(m);
}
