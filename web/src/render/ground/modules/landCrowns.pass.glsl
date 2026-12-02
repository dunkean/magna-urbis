// Tile pass "land-crowns": the resolved crowns of the alive sites of land-crown-sites (reads uCrownSite0..1, outputs oCrown0..1, RGBA32UI). The baker skips it when the tile
// footprint is at least uCrownLimit (see B-passes.md); the forest stage then never reads these words.
void main() {
  crownPack(forestHit(bakeWorld(), max(bakeFootprint(), 0.02)), oCrown0, oCrown1);
}
