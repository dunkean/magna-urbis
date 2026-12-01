// Tile pass "water-ice": the fresh-ice sheet (winter::fresh_ice) and the iced sea colour (sea_color + winter::sea_ice).
// Word: sheet rgb + cover, sea rgb + ice cover, as halves.
void main() {
  LandSite s;
  Material m;
  waterSiteUnpack(tWater0(), tWater1(), s, m);
  WaterFresh w = waterFreshUnpack(tFresh0(), tFresh1(), tFresh2());
  vec4 sheet = vec4(0.0), sea = vec4(0.0);
  if (w.touched) {
    bool coarse = s.footprint >= 16.0, freshOn = w.f.ice.freeze > 0.001;
    // The sea cover mixes in the fresh water left after its ice, so the fresh sheet's cover comes first.
    float wet = w.f.wet * (freshOn ? 1.0 - freshIceCoverage(w.f.ice) : 1.0), seaCover = waterSeaCover(s);
    float cover = (seaCover + (1.0 - seaCover) * wet) * waterCrown(s);
    bool seaOn = seaCover > 0.0 && cover > 0.0;
    winterIces(s, w.f.ice, freshOn, seaOn ? waterSeaColor(s, cover, coarse) : vec3(0.0), seaOn, coarse, waterSeed(), sheet, sea);
  }
  oIce0 = uvec4(packHalf2x16(sheet.rg), packHalf2x16(sheet.ba), packHalf2x16(sea.rg), packHalf2x16(sea.ba));
}
