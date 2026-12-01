// Main of the Physical "land-cover" pass: land.rs forest and zone finish from the LandGround and LandPaint words, then the
// land material and the LandSite fields water reads, packed for C's water passes (water-compose writes the planes).
void main() {
  ivec2 pixel = bakePixel();
  LandGround g = landUnpack(pixel);
  LandResult r = landForest(bakeWorld(), g, paintUnpack(pixel, g));
  waterSitePack(r.site, r.material, oWater0, oWater1);
}
