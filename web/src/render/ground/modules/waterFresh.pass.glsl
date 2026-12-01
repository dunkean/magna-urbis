// Tile pass "water-fresh": the fresh-water stage of water::apply from the packed site and material, into the WaterFresh words.
void main() {
  LandSite s;
  Material m;
  waterSiteUnpack(tWater0(), tWater1(), s, m);
  waterFreshPack(waterFreshStage(s, m), oFresh0, oFresh1, oFresh2);
}
