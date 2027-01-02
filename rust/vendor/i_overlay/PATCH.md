# i_overlay 4.5.2, patched

Copy of the published crate (MIT OR Apache-2.0, https://github.com/iShape-Rust/iOverlay) without its tests, used through
`[patch.crates-io]` in `rust/Cargo.toml`. Every change carries a `Patched (PATCH.md)` comment.

**The defect.** Above 16 000 segments the splitter works in columns, and it lost crossings at the column borders. The graph then
had open contours, and the contour walk, which only stops on its first node, went back and forth over the same links until an
allocation failed: 62 GB asked by one `/landuse` request on 2026-12-24. That aborts the native engine, and `catch_unwind` cannot
see it.

**The changes.**

1. `src/split/solver_fragment.rs`: the crossings of a vertical segment on a border are looked for in the group on its left,
   where the segments ending there are stored, and a crossing is no longer dropped when its rounded point falls outside its
   column. Both come from upstream 9.x.
2. `src/core/extract.rs`, `src/core/extract_ogc.rs`: a contour walk stops once it has taken more steps than the graph has
   links. Unwinding builds (native, threaded WASM) panic, which the callers already catch before retrying on a coarser grid;
   aborting builds (single-thread WASM) drop the contour. Upstream 9.5.0 has no such bound.
3. `src/split/grid_layout.rs`: above 16 000 segments, a segment that spans several columns is boxed column by column. The height
   at each border came from a rounded slope, then was counted up one by one to the true value: for a segment as long as the
   drawing, tens of millions of steps, and boxes far taller than their piece. Both bounds are now computed directly.

Upgrading to 9.x would remove the first change, but it moves vertices everywhere and changes the API.
