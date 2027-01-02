//! Finite window plan for one square map, from the delivered crop back to coarse.
//!
//! Coordinates are integer cells of each stage: residual cells of 30 m, latent
//! cells of 240 m and coarse cells of 7 680 m. Tile `t` of a stage covers
//! `[stride·t, stride·t + size)`, exactly as the upstream infinite tensors.

pub const NATIVE_M: f64 = 30.0;
pub const MAX_EXTENT_M: f64 = 200_000.0;
pub const LATENT: i64 = 8;
pub const COARSE: i64 = 32;
pub const DECODER_SIZE: i64 = 512;
pub const DECODER_STRIDE: i64 = 384;
pub const BASE_SIZE: i64 = 64;
pub const BASE_STRIDE: i64 = 32;
pub const COARSE_SIZE: i64 = 64;
pub const COARSE_STRIDE: i64 = 48;
/// Laplacian reconstruction margin: (11 // 2 + 1) latent cells.
pub const ELEVATION_PAD: i64 = 6 * LATENT;

/// World-grid placements that keep a regional map inside one coarse tile, also
/// with the dependency graph of the infinite reference (the Python service).
/// The first one puts a 40 km map in the middle of one block of 192 latents:
/// five base windows per axis and a single decoder image.
pub const REGIONAL_ORIGIN: i64 = 19 * COARSE * LATENT + 104;
pub const WIDE_ORIGIN: i64 = 4784;
/// Largest native size (195 km) placed at `REGIONAL_ORIGIN`.
pub const REGIONAL_CELLS: usize = 6504;
/// Antialiased downsampling reads one low cell beyond the blur and upscale halo.
const REGIONAL_PAD: i64 = 7 * LATENT;
/// Decoder context kept around the cells read by the reconstruction.
const DECODER_MARGIN: i64 = 7 * LATENT;
/// Blended overlap of neighbouring decoder windows, as in the reference.
const DECODER_OVERLAP: i64 = DECODER_SIZE - DECODER_STRIDE;

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct Span {
    pub start: i64,
    pub end: i64,
}

impl Span {
    pub fn len(&self) -> usize {
        (self.end - self.start).max(0) as usize
    }
    pub fn is_empty(&self) -> bool {
        self.end <= self.start
    }
    pub fn tiles(&self) -> impl Iterator<Item = i64> {
        self.start..self.end
    }
}

/// Tiles whose `[stride·t, stride·t + size)` intersects `[a, b)`.
fn overlapping(a: i64, b: i64, size: i64, stride: i64) -> Span {
    Span {
        start: (a - size).div_euclid(stride) + 1,
        end: (b - 1).div_euclid(stride) + 1,
    }
}

#[derive(Clone, Debug)]
pub struct Plan {
    /// Delivered native crop `[origin, origin + size)` on both axes.
    pub origin: i64,
    pub size: usize,
    /// Residual cells read by the reconstruction.
    pub residual: Span,
    /// First cell of each decoder window on one axis, and the side of the windows.
    pub decoder: Vec<i64>,
    pub decoder_size: i64,
    /// Latent cells written by base windows and read downstream.
    pub latent: Span,
    pub base: Span,
    pub coarse_cells: Span,
    pub coarse: Span,
}

impl Plan {
    /// Finite plan of one regional map. Only the windows that cover the map are
    /// evaluated; the infinite reference also blends the windows around it.
    /// Rejects a request that would need a second coarse window.
    pub fn regional(extent_m: f64) -> Result<Self, String> {
        if !extent_m.is_finite() || !(500.0..=MAX_EXTENT_M).contains(&extent_m) {
            return Err(format!(
                "Neural extent must be between 500 and {MAX_EXTENT_M} metres"
            ));
        }
        let size = Self::cells(extent_m);
        let origin = if size <= REGIONAL_CELLS {
            REGIONAL_ORIGIN
        } else {
            WIDE_ORIGIN
        };
        let residual = Self::residual(origin, size, REGIONAL_PAD);
        let first = residual.start.div_euclid(BASE_STRIDE * LATENT);
        let missing = residual.end / LATENT - first * BASE_STRIDE - BASE_SIZE;
        let base = Span {
            start: first,
            end: first + 1 + missing.max(0).unsigned_abs().div_ceil(BASE_STRIDE as u64) as i64,
        };
        let latent = Span {
            start: base.start * BASE_STRIDE,
            end: (base.end - 1) * BASE_STRIDE + BASE_SIZE,
        };
        let mut plan = Self::from_base(origin, size, residual, latent, base);
        if plan.coarse.len() != 1 {
            return Err("Neural region requires more than one coarse window".into());
        }
        plan.fit_decoder(DECODER_SIZE);
        Ok(plan)
    }

    /// Cuts a regional decoder area into the fewest windows of at most `limit` cells.
    /// The decoder is convolutional: one larger window saves every overlap.
    pub fn fit_decoder(&mut self, limit: i64) {
        let start = (self.latent.start * LATENT).max(self.residual.start - DECODER_MARGIN);
        let end = (self.latent.end * LATENT).min(self.residual.end + DECODER_MARGIN);
        let (length, limit) = (end - start, limit.max(DECODER_SIZE) / LATENT * LATENT);
        if length <= limit {
            self.decoder_size = length;
            self.decoder = vec![start];
            return;
        }
        let up = |value: i64, step: i64| (value + step - 1).div_euclid(step);
        let count = up(length - DECODER_OVERLAP, limit - DECODER_OVERLAP);
        let side = up(length + (count - 1) * DECODER_OVERLAP, count * LATENT) * LATENT;
        self.decoder_size = side;
        self.decoder = (0..count)
            .map(|k| start + k * (length - side) / (count - 1) / LATENT * LATENT)
            .collect();
    }

    /// Windows of the infinite reference for a crop at an explicit origin.
    /// `exact` blends every decoder window of the margin, as the reference does.
    pub fn new(origin: i64, size: usize, exact: bool) -> Self {
        let residual = Self::residual(origin, size, ELEVATION_PAD);
        let tiles = if exact {
            overlapping(residual.start, residual.end, DECODER_SIZE, DECODER_STRIDE)
        } else {
            overlapping(origin, origin + size as i64, DECODER_SIZE, DECODER_STRIDE)
        };
        let decoder: Vec<i64> = tiles.tiles().map(|t| t * DECODER_STRIDE).collect();
        let latent = Span {
            start: (decoder[0] / LATENT).min(residual.start / LATENT),
            end: ((decoder[decoder.len() - 1] + DECODER_SIZE) / LATENT).max(residual.end / LATENT),
        };
        let base = overlapping(latent.start, latent.end, BASE_SIZE, BASE_STRIDE);
        let mut plan = Self::from_base(origin, size, residual, latent, base);
        plan.decoder = decoder;
        plan
    }

    fn residual(origin: i64, size: usize, pad: i64) -> Span {
        Span {
            start: (origin - pad).div_euclid(LATENT) * LATENT,
            end: -(-(origin + size as i64 + pad)).div_euclid(LATENT) * LATENT,
        }
    }

    fn from_base(origin: i64, size: usize, residual: Span, latent: Span, base: Span) -> Self {
        // Every base window is conditioned by 4×4 coarse cells.
        let coarse_cells = Span {
            start: base.start - 1,
            end: base.end + 2,
        };
        let coarse = overlapping(
            coarse_cells.start,
            coarse_cells.end,
            COARSE_SIZE,
            COARSE_STRIDE,
        );
        Self {
            origin,
            size,
            residual,
            decoder: Vec::new(),
            decoder_size: DECODER_SIZE,
            latent,
            base,
            coarse_cells,
            coarse,
        }
    }

    /// Native cells for an extent in metres (1 334 for 40 km).
    pub fn cells(extent_m: f64) -> usize {
        (extent_m / NATIVE_M).ceil() as usize
    }

    pub fn evaluations(&self, coarse_steps: usize) -> (usize, usize, usize) {
        (
            self.coarse.len().pow(2) * coarse_steps,
            self.base.len().pow(2),
            self.decoder.len().pow(2),
        )
    }

    /// Map metres of a coarse cell centre, relative to the delivered crop origin.
    pub fn coarse_center_m(&self, cell: i64) -> f64 {
        (cell as f64 + 0.5) * (COARSE * LATENT) as f64 * NATIVE_M - self.origin as f64 * NATIVE_M
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn reference_origin_matches_validation_counts() {
        let plan = Plan::new(0, Plan::cells(40000.0), true);
        assert_eq!(plan.evaluations(4), (16, 100, 25));
    }

    #[test]
    fn a_40_km_map_fits_one_latent_block_and_one_decoder_image() {
        let mut plan = Plan::regional(40_000.0).unwrap();
        plan.fit_decoder(1536);
        assert_eq!(plan.evaluations(4), (4, 25, 1));
        assert_eq!((plan.decoder_size, plan.latent.len()), (1536, 192));
        plan.fit_decoder(1100);
        assert_eq!(plan.decoder.len(), 2);
    }

    /// Coarse windows of the infinite reference, which the Python service evaluates.
    fn reference_coarse(plan: &Plan) -> Span {
        let (start, end) = (plan.origin, plan.origin + plan.size as i64);
        let pad = 6 * LATENT;
        let decoder = overlapping(start - pad, end + pad, DECODER_SIZE, DECODER_STRIDE);
        let latent = decoder.start * DECODER_STRIDE / LATENT;
        let latent_end = ((decoder.end - 1) * DECODER_STRIDE + DECODER_SIZE) / LATENT;
        let base = overlapping(latent, latent_end, BASE_SIZE, BASE_STRIDE);
        overlapping(base.start - 1, base.end + 2, COARSE_SIZE, COARSE_STRIDE)
    }

    #[test]
    fn regional_plan_covers_the_map_with_one_coarse_window() {
        for extent in [
            500.0, 2_000.0, 40_000.0, 120_000.0, 195_120.0, 195_121.0, 200_000.0,
        ] {
            let mut plan = Plan::regional(extent).unwrap();
            assert_eq!(plan.coarse.len(), 1, "{extent}");
            assert_eq!(reference_coarse(&plan).len(), 1, "{extent}");
            assert!(plan.latent.start * LATENT <= plan.residual.start);
            assert!(plan.latent.end * LATENT >= plan.residual.end);
            for limit in [512, 1100, 1536] {
                plan.fit_decoder(limit);
                let (first, last) = (plan.decoder[0], plan.decoder[plan.decoder.len() - 1]);
                assert!(plan.decoder_size <= limit, "{extent} {limit}");
                assert!(first >= plan.latent.start * LATENT && first <= plan.residual.start);
                assert!(last + plan.decoder_size >= plan.residual.end);
                assert!(last + plan.decoder_size <= plan.latent.end * LATENT);
                for pair in plan.decoder.windows(2) {
                    assert!(pair[0] + plan.decoder_size - pair[1] >= DECODER_OVERLAP - LATENT);
                }
            }
        }
        assert!(Plan::regional(200_001.0).is_err());
        assert!(Plan::regional(f64::NAN).is_err());
    }
}
