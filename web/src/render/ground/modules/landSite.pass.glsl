// Tile pass "land-site": site and substrate into the LandSiteSub words (outputs oSite0..3, RGBA32UI).
void main() {
  sitePack(landSite(bakeWorld()), oSite0, oSite1, oSite2, oSite3);
}
