// Tile pass "cavern-floor": the land-use classes' floor (CavernStand) and the fungus caps over it, then the material and the LandSite render() hands to
// water::apply (LandSite::default plus world, footprint, height, gradient and the cap cover as the resolved crown), packed
// for C's water passes (oWater0/1).
void main() {
  vec2 world = bakeWorld();
  float fp = bakeFootprint();
  uvec4 a = tCavern0(), b = tCavern1();
  float mass = uintBitsToFloat(a.x);
  vec2 gradient = uintBitsToFloat(b.yz);
  bool inside = mass >= 0.0;
  vec4 flr = vec4(0.0);
  if (inside && mass < 1.0) {
    float clear = cavernClearance(world, fp);
    CavernStand st = cavernStand(world, fp, uintBitsToFloat(tCavernGround0()), clear);
    flr = cavernCaps(world, fp, st.color, st.grove, uintBitsToFloat(a.z), st.density, st.spacing, st.stand);
  }
  Material m = materialDefault();
  m.albedo = flr.rgb * uCavernShade;
  m.height = uintBitsToFloat(b.w);
  m.normal = cavernUnit(vec3(-gradient, 1.0));
  m.roughness = 0.93;
  LandSite s = LandSite(world, inside, fp, uintBitsToFloat(b.x), gradient, 0.0, 0.0, 0.0, 0.0, vec3(0.0), 0.0, 0.0, flr.a, 0.0);
  waterSitePack(s, m, oWater0, oWater1);
}
