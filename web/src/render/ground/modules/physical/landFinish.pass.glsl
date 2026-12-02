// Tile pass "land-finish": the appearance finish over the land-cover words (cover0..1), written as the water-site words (oWater0..1).
void main() {
  uvec4 w0 = tCover0(), w1 = tCover1();
  if (uPhysicalLookKind == 2 || uPhysicalLookKind == 3 || uPhysicalLookKind == 4) {
    LandSite site;
    Material m;
    waterSiteUnpack(w0, w1, site, m);
    ivec2 pixel = bakePixel();
    LandGround g = landUnpack(pixel);
    landFinish(bakeWorld(), g, paintUnpack(pixel, g), site, m);
    waterSitePack(site, m, w0, w1);
  }
  oWater0 = w0;
  oWater1 = w1;
}
