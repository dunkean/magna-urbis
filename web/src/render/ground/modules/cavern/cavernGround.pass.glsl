// Tile pass "cavern-ground": oCavernGround0 = the lit floor colour and the grove share (f32 bits) on open floor (mass < 1).
void main() {
  uvec4 a = tCavern0(), b = tCavern1();
  float mass = uintBitsToFloat(a.x);
  vec4 g = vec4(0.0);
  if (mass >= 0.0 && mass < 1.0) g = cavernGround(bakeWorld(), bakeFootprint(), uintBitsToFloat(b.yz), uintBitsToFloat(a.w), uintBitsToFloat(a.z));
  oCavernGround0 = floatBitsToUint(g);
}
