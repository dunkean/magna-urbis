// The search half of ForestTile::crowns (pass "land-crown-sites"): two bits per candidate cell of the flat (level, cell) loop
// (k = level * 25 + row * 5 + column, 7 levels x 25 cells): alive, rooting included (words 0-5), and stand-interior, whose
// edge is exactly 0 (words 6-11). land-crowns then builds and blends only the alive crowns, without the tests.

void crownSites(vec2 world, float fp, out uvec4 w0, out uvec4 w1, out uvec4 w2) {
  float aa = fp * 0.75;
  w0 = uvec4(0u);
  w1 = uvec4(0u);
  w2 = uvec4(0u);
  for (int k = 0; k < uForestLevels * 25; k++) {
    ivec2 cell;
    int level;
    float spacing;
    if (!crownCell(world, aa, k, cell, level, spacing)) continue;
    Crown c = forestCrown(cell, level, spacing, true, false);
    if (!c.alive) continue;
    uint bit = 1u << uint(k & 31);
    int w = k >> 5, e = c.edge > 0.5 ? 6 + w : -1;
    w0 |= uvec4(equal(ivec4(w), ivec4(0, 1, 2, 3))) * bit;
    w1 |= (uvec4(equal(ivec4(w), ivec4(4, 5, 6, 7))) | uvec4(equal(ivec4(e), ivec4(4, 5, 6, 7)))) * bit;
    w2 |= uvec4(equal(ivec4(e), ivec4(8, 9, 10, 11))) * bit;
  }
}
