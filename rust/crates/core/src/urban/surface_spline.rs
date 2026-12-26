//! Interpolation metadata shared by every urban consumer of a physical field.

use std::sync::atomic::{AtomicU32, Ordering};
use std::sync::{Arc, OnceLock};

use super::{Point, Stencil};
use crate::shore_detail;

const TILE: usize = 4;
const READY: u32 = 1 << (TILE * TILE);
/// Shore field: node spacing aimed at (m), within this range of nodes per cell (even, so the half-cell edges of the
/// clamped spline fall on nodes).
const FIELD_STEP: f64 = 0.5;
const FIELD_SUBDIVISIONS: (usize, usize) = (16, 32);
/// Shore field tiles per side of a directory block.
const BLOCK: usize = 16;
/// A shore field node not computed yet (the bits of a NaN no offset has).
const UNREAD: u32 = u32::MAX;

/// The controls and their immutable sampling metadata have the same lifetime.
/// Shore certificates are filled on demand to avoid visiting the whole field
/// for a town that only samples a small part of it.
pub struct PreparedSpline {
    height: Arc<Vec<f32>>,
    width: f64,
    side: usize,
    cell: f64,
    floor: f32,
    shore: bool,
    columns: Arc<[[usize; 4]]>,
    rows: Arc<[[usize; 4]]>,
    tiles_per_side: usize,
    shore_tiles: Arc<[AtomicU32]>,
    /// A town request's copy only (`Surface::town_ground`).
    shore_field: Option<ShoreField>,
}

/// The shore offset of the drawn ground (`shore_detail::offset`), sampled on a grid aligned with the spline cells
/// (`subdivisions` intervals per cell) and read bilinearly. Its tiles of `TILE`² cells are allocated on first read and
/// each node computed when a query first needs it, so a town pays the noise once per node it reads, however sparse its
/// probes are. Tiles are
/// indexed through lazily allocated blocks of `BLOCK`² tiles, which bounds the directory on large fields.
///
/// The noise's smallest wavelength is half a cell, so the spacing follows the cell. The bilinear error measured on the
/// four octaves is 0.8 · slope · cell / subdivisions² at most (slope in m/m): with the subdivisions set by
/// `FIELD_STEP`, at most 2.5 cm per unit of slope for cells up to 32 m (2 cm at 45° on 6 m cells), 0.08 % of
/// slope · cell beyond. A tile holds at most 129² nodes (66 KB).
/// The field is continuous: its nodes in certified (offset-free) cells are zero, as is the exact offset there.
struct ShoreField {
    subdivisions: usize,
    blocks_per_side: usize,
    blocks: Box<[OnceLock<Box<[OnceLock<Box<[AtomicU32]>>]>>]>,
}

impl PreparedSpline {
    /// `height` is a validated, square, finite physical field.
    pub(crate) fn new(height: Vec<f32>, width: f64, side: usize, floor: f32, shore: bool) -> Self {
        let columns: Arc<[_]> = (0..=side).map(|i| axis_stencil(i, side)).collect();
        let rows = columns
            .iter()
            .map(|offsets| offsets.map(|i| i * side))
            .collect();
        let cell = width / side as f64;
        let tiles_per_side = (side + 1).div_ceil(TILE);
        let shore_tiles: Arc<[AtomicU32]> = if shore && (1e-100..=1e100).contains(&cell) {
            (0..tiles_per_side * tiles_per_side)
                .map(|_| AtomicU32::new(0))
                .collect()
        } else {
            Arc::from([])
        };
        Self {
            height: Arc::new(height),
            width,
            side,
            cell,
            floor,
            shore,
            columns,
            rows,
            tiles_per_side,
            shore_tiles,
            shore_field: None,
        }
    }

    /// A copy sharing the controls and certificates, with an empty shore field; `None` without shore detail or when
    /// this spline already has a field.
    pub(super) fn with_shore_field(&self) -> Option<Self> {
        if self.shore_tiles.is_empty() || self.shore_field.is_some() {
            return None;
        }
        let (fewest, most) = FIELD_SUBDIVISIONS;
        let subdivisions = ((self.cell / FIELD_STEP).ceil() as usize).clamp(fewest, most).next_multiple_of(2);
        let blocks_per_side = self.tiles_per_side.div_ceil(BLOCK);
        Some(Self {
            height: self.height.clone(),
            columns: self.columns.clone(),
            rows: self.rows.clone(),
            shore_tiles: self.shore_tiles.clone(),
            shore_field: Some(ShoreField { subdivisions, blocks_per_side, blocks: (0..blocks_per_side * blocks_per_side).map(|_| OnceLock::new()).collect() }),
            ..*self
        })
    }

    /// The sampled shore offset at clamped cell-centred grid coordinates `x`, `y` of interval (`column`, `row`), or
    /// `None` without a field.
    pub(super) fn sampled_offset(&self, x: f64, y: f64, column: usize, row: usize) -> Option<f64> {
        let field = self.shore_field.as_ref()?;
        let (tx, ty) = (column / TILE, row / TILE);
        let block = field.blocks[ty / BLOCK * field.blocks_per_side + tx / BLOCK].get_or_init(|| (0..BLOCK * BLOCK).map(|_| OnceLock::new()).collect());
        let tile = block[ty % BLOCK * BLOCK + tx % BLOCK].get_or_init(|| (0..(TILE * field.subdivisions + 1).pow(2)).map(|_| AtomicU32::new(UNREAD)).collect());
        let span = TILE * field.subdivisions;
        // Node u of the tile sits at grid coordinate (first node + u) / subdivisions - 1.
        let local = |g: f64, t: usize| {
            let u = (g + 1.0) * field.subdivisions as f64 - (t * span) as f64;
            let i = (u.max(0.0) as usize).min(span - 1);
            (i, (u - i as f64).clamp(0.0, 1.0))
        };
        let ((i, fx), (j, fy)) = (local(x, tx), local(y, ty));
        let at = |i: usize, j: usize| {
            let node = &tile[j * (span + 1) + i];
            let bits = node.load(Ordering::Relaxed);
            if bits != UNREAD {
                return f64::from(f32::from_bits(bits));
            }
            let offset = self.field_node(tx * span + i, ty * span + j, field.subdivisions);
            // Pure: threads that meet on a node store the same value.
            node.store(offset.to_bits(), Ordering::Relaxed);
            f64::from(offset)
        };
        Some((at(i, j) * (1.0 - fx) + at(i + 1, j) * fx) * (1.0 - fy) + (at(i, j + 1) * (1.0 - fx) + at(i + 1, j + 1) * fx) * fy)
    }

    #[cold]
    fn field_node(&self, i: usize, j: usize, subdivisions: usize) -> f32 {
        let max = self.side as f64 - 0.5;
        let grid = |k: usize| (k as f64 / subdivisions as f64 - 1.0).clamp(-0.5, max);
        let (x, y) = (grid(i), grid(j));
        let stencil = Stencil::at(x, y, |column, row| self.controls(column, row));
        if !stencil.value.is_finite() || self.shore_free(stencil.column, stencil.row) {
            return 0.0;
        }
        let p = Point { x: (x + 0.5) * self.cell, y: (y + 0.5) * self.cell };
        stencil.shore_offset(p, self.cell) as f32
    }

    pub(crate) fn height(&self) -> &[f32] {
        &self.height
    }

    #[inline]
    pub(super) fn matches_height(&self, height: &[f32]) -> bool {
        std::ptr::eq(self.height.as_slice(), height)
    }

    #[inline]
    pub(super) fn matches(&self, height: &[f32], width: f64) -> bool {
        self.matches_height(height) && width == self.width
    }

    #[inline]
    pub(super) fn side(&self) -> usize {
        self.side
    }

    #[inline]
    pub(super) fn cell(&self) -> f64 {
        self.cell
    }

    #[inline]
    pub(in crate::urban) fn floor(&self) -> f32 {
        self.floor
    }

    #[inline]
    pub(in crate::urban) fn shore(&self) -> bool {
        self.shore
    }

    #[inline]
    pub(super) fn controls(&self, column: usize, row: usize) -> [[f64; 4]; 4] {
        let rows = self.rows[row];
        if column >= 2 && column + 1 < self.side {
            let first = column - 2;
            return rows.map(|offset| {
                let row = self.height[offset + first..].first_chunk::<4>().unwrap();
                row.map(f64::from)
            });
        }
        let columns = self.columns[column];
        rows.map(|offset| columns.map(|c| f64::from(self.height[offset + c])))
    }

    #[inline]
    pub(super) fn shore_free(&self, column: usize, row: usize) -> bool {
        let x = column / TILE;
        let y = row / TILE;
        let Some(tile) = self.shore_tiles.get(y * self.tiles_per_side + x) else {
            return false;
        };
        let bits = tile.load(Ordering::Relaxed);
        let bits = if bits == 0 {
            self.fill_tile(tile, x * TILE, y * TILE)
        } else {
            bits
        };
        bits & (1 << ((row % TILE) * TILE + column % TILE)) != 0
    }

    #[cold]
    fn fill_tile(&self, tile: &AtomicU32, column: usize, row: usize) -> u32 {
        let last_column = (column + TILE - 1).min(self.side);
        let last_row = (row + TILE - 1).min(self.side);
        let mut bits = READY;
        if self.certify(column, row, last_column, last_row) {
            bits |= READY - 1;
        } else {
            for y in row..=last_row {
                for x in column..=last_column {
                    if self.certify(x, y, x, y) {
                        bits |= 1 << ((y - row) * TILE + x - column);
                    }
                }
            }
        }
        // A simultaneous first reader may compute the same bits. Every read
        // and write is of this one word, over the same immutable controls.
        tile.store(bits, Ordering::Relaxed);
        bits
    }

    fn certify(&self, column: usize, row: usize, last_col: usize, last_row: usize) -> bool {
        let left = self.columns[column][0];
        let right = self.columns[last_col][3];
        let top = self.rows[row][0];
        let bottom = self.rows[last_row][3];
        let mut lo = f64::INFINITY;
        let mut hi = f64::NEG_INFINITY;
        let mut dx: f64 = 0.0;
        let mut dy: f64 = 0.0;
        let mut previous_row = &self.height[top + left..=top + right];
        for offset in (top..=bottom).step_by(self.side) {
            let this_row = &self.height[offset + left..=offset + right];
            let mut previous = f64::from(this_row[0]);
            for (&h, &above) in this_row.iter().zip(previous_row) {
                let h = f64::from(h);
                lo = lo.min(h);
                hi = hi.max(h);
                dx = dx.max((h - previous).abs());
                dy = dy.max((h - f64::from(above)).abs());
                previous = h;
            }
            previous_row = this_row;
        }

        // On [0, 1] the cubic weights are nonnegative and sum to one. Its
        // derivative is the weighted sum of the three adjacent differences,
        // using the quadratic weights (1-t)²/2, 1/2+t-t², t²/2, also
        // nonnegative and summing to one. Applying the other axis's cubic
        // weights gives |sx| <= dx and |sy| <= dy. Edge clamping repeats
        // controls and only adds zero adjacent differences.
        //
        // The reference's basis error is below 2^-44 per coefficient (fewer
        // than nine operations on [0, 1], absolute coefficient sums <= 10).
        // Products and sixteen sequential additions give errors below 2^-36
        // times max|control| for value and each derivative. The 2^-30 margin
        // also covers bounding the rounded differences, the norm (<= dx+dy),
        // and the normal-range cell division and multiplications in offset.
        let magnitude = lo.abs().max(hi.abs());
        let error = magnitude / 1_073_741_824.0;
        magnitude == 0.0 || lo.max(-hi) > (dx + dy) * shore_detail::REACH + error
    }

    /// Certify the projected directions of a foundation search, whose
    /// bounded arithmetic supplies the conservative world-coordinate margin.
    pub(super) fn foundation_sample_axes(
        &self,
        corners: [Point; 4],
        axis: Point,
        extents: [f64; 2],
        divisions: usize,
        limit: Option<f64>,
    ) -> ([bool; 2], bool) {
        const WORLD_ERROR: f64 = 1e-6;
        let undecided = ([false; 2], false);
        if !(250.0..=200_000.0).contains(&self.width) || self.side > 8192 {
            return undecided;
        }
        let cells = |ordinates: [f64; 4]| {
            let lo = ordinates.into_iter().fold(f64::INFINITY, f64::min) - 4.0 * WORLD_ERROR;
            let hi = ordinates.into_iter().fold(f64::NEG_INFINITY, f64::max) + 4.0 * WORLD_ERROR;
            let index = |world: f64| (world / self.width * self.side as f64 - 0.5_f64).floor();
            let (first, last) = (index(lo), index(hi));
            // Only use unclamped stencils. Limit the one-time derivative scan
            // to small regions so larger lots still use the regular sweep.
            (first >= 1.0 && last <= self.side as f64 - 3.0 && last - first <= 15.0)
                .then(|| (first as usize + 1, last as usize + 1))
        };
        let Some((x0, x1)) = cells(corners.map(|p| p.x)) else {
            return undecided;
        };
        let Some((y0, y1)) = cells(corners.map(|p| p.y)) else {
            return undecided;
        };

        let (left, top) = (self.columns[x0][0], self.rows[y0][0]);
        let (right, bottom) = (self.columns[x1][3], self.rows[y1][3]);
        let (mut lo, mut hi) = (f64::INFINITY, f64::NEG_INFINITY);
        let (mut dx, mut dy) = ([lo, hi], [lo, hi]);
        let update = |range: &mut [f64; 2], d: f64| {
            range[0] = range[0].min(d);
            range[1] = range[1].max(d);
        };
        for r in (top..=bottom).step_by(self.side) {
            for c in left..=right {
                let h = f64::from(self.height[r + c]);
                lo = lo.min(h);
                hi = hi.max(h);
                if c > left {
                    update(&mut dx, h - f64::from(self.height[r + c - 1]));
                }
                if r > top {
                    update(&mut dy, h - f64::from(self.height[r + c - self.side]));
                }
            }
        }
        let error = lo.abs().max(hi.abs()) / 1_073_741_824.0;
        let max_gradient = dx[0].abs().max(dx[1].abs()) + dy[0].abs().max(dy[1].abs());
        if lo - error <= f64::from(self.floor)
            || (self.shore && lo.max(-hi) <= max_gradient * shore_detail::REACH + error)
        {
            return undecided;
        }

        // The exact gradient components lie in the neighbouring-difference
        // intervals (see certify). The generous `error` margin covers their
        // rounded differences and both products in the projected derivative.
        let project = |x: f64, y: f64| {
            let (xlo, xhi) = if x >= 0.0 {
                (dx[0], dx[1])
            } else {
                (dx[1], dx[0])
            };
            let (ylo, yhi) = if y >= 0.0 {
                (dy[0], dy[1])
            } else {
                (dy[1], dy[0])
            };
            (x * xlo + y * ylo).max(-(x * xhi + y * yhi)) - 8.0 * error
        };
        let changes = [project(axis.x, axis.y), project(-axis.y, axis.x)];
        let delta = |i: usize, span| {
            // Each evaluated endpoint may differ from the ideal projected
            // endpoint by WORLD_ERROR per coordinate. Include both endpoint
            // interpolation errors and the rounding of the delta itself.
            changes[i] * span / self.cell * (1.0 - 1e-12)
                - (max_gradient + 2.0 * error) * (2.0 * WORLD_ERROR / self.cell)
                - 8.0 * error
        };
        let monotone = std::array::from_fn(|i| {
            changes[i] > 0.0 && delta(i, extents[i] / divisions as f64) > 0.0
        });
        let reject = limit
            .is_some_and(|limit| (0..2).any(|i| changes[i] > 0.0 && delta(i, extents[i]) > limit));
        (monotone, reject)
    }
}

/// Clamped controls for interval `index - 1`. The extra two half intervals
/// at the raster edges reproduce the reference's clamped stencil.
pub(super) fn axis_stencil(index: usize, side: usize) -> [usize; 4] {
    [
        index.saturating_sub(2),
        index.saturating_sub(1),
        index.min(side - 1),
        (index + 1).min(side - 1),
    ]
}
