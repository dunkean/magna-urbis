// Tile pass "water-look" (Physical looks with a Multiscale or Painted water look): the authored sea, estuary and fresh
// pigments and the inked fresh-ice sheet (Water::authored_pigment, mod.rs apply) for water-ice and water-compose.
// Words: sea rgb, estuary rgb, fresh rgb, ice sheet rgb as halves.
void main() {
  LandSite s;
  Material m;
  waterSiteUnpack(tWater0(), tWater1(), s, m);
  WaterFresh w = waterFreshUnpack(tFresh0(), tFresh1(), tFresh2());
  vec3 sea = vec3(0.0), estuary = vec3(0.0), fresh = vec3(0.0), sheet = vec3(0.0);
  if (w.touched) {
    int kind = waterSeaCover(s) > 0.0 ? 0 : w.interior ? 1 : 2;
    sea = waterLookPigment(0, waterLookShore(s), 0.0, s);
    estuary = waterLookPigment(2, 0.0, w.f.light, s);
    fresh = waterLookFresh(kind, w.f.bank, w.f.light, w.f.foam, s);
    sheet = mix(uWaterLookIce * (1.0 + 0.04 * pattern(s.world, 37.0, s.footprint, waterSeed() + 773u)), uWaterLookIceLine, w.f.ice.edge * 0.9);
  }
  oLook0 = uvec4(packHalf2x16(sea.rg), packHalf2x16(vec2(sea.b, estuary.r)), packHalf2x16(estuary.gb), packHalf2x16(fresh.rg));
  oLook1 = uvec4(packHalf2x16(vec2(fresh.b, sheet.r)), packHalf2x16(sheet.gb), 0u, 0u);
}
