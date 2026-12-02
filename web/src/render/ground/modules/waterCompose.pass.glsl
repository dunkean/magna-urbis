// Final tile pass "water-compose": sea or fresh composition over the packed land material, then the three ground planes.
void main() {
  LandSite s;
  Material m;
  waterSiteUnpack(tWater0(), tWater1(), s, m);
  // physical.rs: Appearance::finish_water sees the land sample before water (B: the Diagnostic water, physical/lookDiagnostic.glsl).
  Material land = m;
  WaterFresh w = waterFreshUnpack(tFresh0(), tFresh1(), tFresh2());
  if (w.touched) {
    uvec4 i = tIce0();
    uvec4 f = tSurf0();
    m = waterCompose(s, m, w, vec4(unpackHalf2x16(i.x), unpackHalf2x16(i.y)), vec4(unpackHalf2x16(i.z), unpackHalf2x16(i.w)), vec4(unpackHalf2x16(f.x), unpackHalf2x16(f.y)), unpackHalf2x16(f.z).x);
  }
  lookDiagnosticWater(land, m);
  encodeMaterial(m);
}
