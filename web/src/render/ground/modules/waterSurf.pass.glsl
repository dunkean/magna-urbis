// Tile pass "water-surf": the estuary share and the coastal swell, foam and wave slope for water-compose.
// Word: swell, foam | slope x, y | estuary, unused (halves) | unused.
void main() {
  LandSite s;
  Material m;
  waterSiteUnpack(tWater0(), tWater1(), s, m);
  WaterFresh w = waterFreshUnpack(tFresh0(), tFresh1(), tFresh2());
  vec4 surf = vec4(0.0);
  vec3 estuary = vec3(0.0);
  if (w.touched) {
    uvec4 i = tIce0();
    uint seed = waterSeed();
    estuary = waterEstuary(s, w, vec4(unpackHalf2x16(i.x), unpackHalf2x16(i.y)), vec4(unpackHalf2x16(i.z), unpackHalf2x16(i.w)), seed);
    if (estuary.z > 0.0) surf = waterSurf(s, seed, estuary.y) * (1.0 - estuary.x);
  }
  oSurf0 = uvec4(packHalf2x16(surf.xy), packHalf2x16(surf.zw), packHalf2x16(vec2(estuary.x, 0.0)), 0u);
}
