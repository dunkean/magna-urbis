// Final tile pass "painted-compose": the painted land with its fresh water and sea, then the three ground planes.
void main() {
  vec2 at = bakeWorld();
  float fp = bakeFootprint();
  LandSite s;
  Material m;
  waterSiteUnpack(tWater0(), tWater1(), s, m);
  WaterFresh w = waterFreshUnpack(tFresh0(), tFresh1(), tFresh2());
  uvec4 i = tIce0();
  uvec4 c = tPcrown0();
  m = paintedCompose(at, fp, s, m, w, vec4(unpackHalf2x16(i.x), unpackHalf2x16(i.y)), vec4(unpackHalf2x16(c.x), unpackHalf2x16(c.y)), uintBitsToFloat(c.z));
  encodeMaterial(m);
}
