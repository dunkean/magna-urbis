// Tile pass "cavern-rock": oCavernRock0 = the shaded rock colour (f32 bits) where the mask rises (mass > 0), else 0.
void main() {
  uvec4 a = tCavern0(), b = tCavern1();
  float mass = uintBitsToFloat(a.x);
  vec3 stone = vec3(0.0);
  if (mass > 0.0) stone = cavernRock(bakeWorld(), bakeFootprint(), uintBitsToFloat(b.yz), uintBitsToFloat(a.y)) * uCavernShade;
  oCavernRock0 = uvec4(floatBitsToUint(stone), 0u);
}
