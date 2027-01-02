// Tile pass "land-crown-cells": the crown cell table of the tile (output oCrownCell0, layout in crownCells.glsl), read by
// land-crowns. Skipped with land-crowns.
void main() {
  ivec2 texel = bakePixel();
  // Every tile scratch target has the tile's size.
  int side = textureSize(uStand0, 0).x;
  float fp = max(bakeFootprint(), 0.02), extent = float(side) * fp;
  // land-cover shows crowns where the pixel's stand radius exceeds 0.9 px (crownVis). Cells whose own stand radius stays under
  // 0.7 of that bound (stands vary between a crown and the pixels it covers) hold no crown worth searching, and since a crown's
  // level exceeds 2 log2(radius / 1.8) - 1 (forestCrown), neither do levels up to 2 log2(0.35 fp) - 1.
  float minRadius = 0.63 * fp, minLevel = 2.0 * log2(0.35 * fp) - 1.0;
  // The layout, coarsest level first, on shelves: n cells a side cover the tile, the reach of forestHit's neighbourhood
  // (2 cells before, 1 after) and a margin. The last row holds the headers.
  int found = -1, n = 0, x = 0, y = 0, shelf = 0;
  ivec2 corner = ivec2(0);
  for (int level = uForestLevels - 1; level >= 0; level--) {
    int cells = (int(extent / (2.0 * exp2(0.5 * float(level)))) + 11) / CROWN_TABLE_BLOCK * CROWN_TABLE_BLOCK, blocks = cells / CROWN_TABLE_BLOCK;
    if (float(level) <= minLevel) continue;
    if (x + blocks > side) {
      y += shelf;
      x = 0;
      shelf = 0;
    }
    if (x + blocks > side || y + blocks >= side) continue;
    if (texel.y == side - 1 && texel.x == level) {
      oCrownCell0 = uvec4(uint(cells), uint(x), uint(y), 0u);
      return;
    }
    if (texel.x >= x && texel.x < x + blocks && texel.y >= y && texel.y < y + blocks) {
      found = level;
      corner = ivec2(x, y);
      n = cells;
    }
    x += blocks;
    shelf = max(shelf, blocks);
  }
  oCrownCell0 = uvec4(0u);
  if (found < 0) return;
  float spacing = 2.0 * exp2(0.5 * float(found));
  // The torus holds the cells [lo, lo + n): lo two cells before the reach of the tile's first pixel.
  ivec2 lo = ivec2(floor((uBakeOrigin + vec2(uBakePixel) * uBakeMetres) / spacing)) - 4;
  ivec2 base = (texel - corner) * CROWN_TABLE_BLOCK;
  uvec4 bits = uvec4(0u);
  for (int j = 0; j < CROWN_TABLE_BLOCK * CROWN_TABLE_BLOCK + uLoopZero; j++) {
    ivec2 cell = lo + crownTorus(base + ivec2(j % CROWN_TABLE_BLOCK, j / CROWN_TABLE_BLOCK) - lo, n);
    // The widest crown the cell's stand can grow: the riparian one (needle share x 0.3, see forestCrown).
    vec2 centre = crownCentre(cell, found, spacing);
    if (!rectContains(uForestRect, centre)) continue;
    Stand st = standAt0(centre);
    st.needle *= 0.3;
    if (standRadius(st) < minRadius) continue;
    Crown c = forestCrown(cell, found, spacing, true, false, 0);
    if (!c.alive) continue;
    uint seed = landSeed() ^ 0x2c1b3c6du;
    int species = standSpecies(centre, c.species, c.radius, c.depth, draw(fhash(ivec3(cell, found * 2 + 1), seed), 8), draw(fhash(ivec3(cell, found * 2 + 83), seed), 8), landSeed());
    bits |= uvec4(equal(ivec4(j >> 2), ivec4(0, 1, 2, 3))) * ((uint(species + 1) | (c.edge > 0.5 ? 128u : 0u)) << uint(8 * (j & 3)));
  }
  oCrownCell0 = bits;
}
