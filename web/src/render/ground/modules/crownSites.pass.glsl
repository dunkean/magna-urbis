// Tile pass "land-crown-sites": the alive candidate crowns of each pixel (outputs oCrownSite0..2, RGBA32UI). Skipped with land-crowns.
void main() {
  crownSites(bakeWorld(), max(bakeFootprint(), 0.02), oCrownSite0, oCrownSite1, oCrownSite2);
}
