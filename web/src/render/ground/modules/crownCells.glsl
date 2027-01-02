// The crown cell table of a tile (pass "land-crown-cells"): every candidate crown cell the tile's pixels can visit is searched
// once (forestCrown with search = true) instead of once per pixel that visits it. A pixel visits up to 7 x 25 cells and its
// neighbours visit almost the same ones, so the per-pixel search repeated each cell tens to thousands of times per tile.
//
// Layout (RGBA32UI, the tile's size): level L keeps an n x n torus of cells (n a multiple of 4, cell c at c mod n), 4 x 4
// cells per texel (16 serial searches per fragment keeps enough fragments in flight), a byte per cell, four to a
// component: 0 for no crown, else the species plus one, and 128 in the interior of a stand (edge exactly 0, see forestCrown). Levels sit on shelves from the coarsest; a finer level that no longer fits is
// left out: where crowns show (crownVis needs a stand radius of 0.9 px), their level is above 2 log2(fp / 1.8) - 1, so the
// levels that drop out at large footprints hold no visible crowns. Texel (L, side - 1) is level L's header (n, x, y; n = 0
// when left out), so readers take the layout the table was built with. The torus lets a reader index a cell without the
// builder's tile-origin rounding.

const int CROWN_TABLE_BLOCK = 4;

// Positive modulo for cell coordinates of either sign (GLSL leaves % of negative operands undefined).
ivec2 crownTorus(ivec2 cell, int n) {
  return (cell + n * 65536) % n;
}
