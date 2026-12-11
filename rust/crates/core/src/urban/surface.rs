//! The terrain a town is laid on: heights (bilinear or B-spline), the
//! planning water grid and the vector geography, as `Surface`.
use super::{Geography, Point, Shape, geometry};
// The fractal shore detail of the drawn coast (terrain crate, mirrored by web/src/render/shoreDetail.ts).
use crate::shore_detail;

#[path = "surface_spline.rs"]
mod spline;
pub use spline::PreparedSpline;

#[derive(Clone, Copy, Default)]
pub enum HeightInterpolation<'a> {
    #[default]
    Bilinear,
    /// Explicit physical source using bilinear samples; coastal wet checks apply even at planning n.
    PhysicalBilinear,
    /// `shore`: the field has a sea (and no cave), so its height carries the fractal shore detail of the drawn coast.
    BSpline { floor: f32, shore: bool },
    #[doc(hidden)]
    PreparedBSpline(&'a PreparedSpline),
}

#[derive(Clone, Copy)]
pub struct Surface<'a> {
    pub geometry: Option<&'a Geography>,
    pub width: f64,
    pub n: usize,
    /// Cell-centred metres. This may be finer than `n`/`water`; wet routing stays on the planning grid.
    pub height: &'a [f32],
    pub water: &'a [u8],
    pub interpolation: HeightInterpolation<'a>,
}

/// For cell fractions in [0, 1], the cubic weights sum to one. Their derivatives sum
/// to zero, and the sum of their absolute values is 1 + 2t(1-t) <= 1.5. Thus a
/// constant can be subtracted from the controls when bounding the exact derivative.
/// If all controls are within |value|/4 of the computed value, each component is at
/// most 0.375 |value| before rounding.
#[inline]
fn outside_shore_reach(controls: &[[f64; 4]; 4], value: f64, cell: f64) -> bool {
    // Keep the reference division by cell and multiplication by cell away from
    // overflow. Nonzero f32 controls are between 2^-149 and 2^128 in magnitude.
    if !(1e-100..=1e100).contains(&cell) || !value.is_finite() {
        return false;
    }
    let radius = value.abs() * 0.25;
    // The rounded subtraction in this test can admit at most one extra ulp of
    // radius. Each basis polynomial has absolute error < 2^-44 on [0, 1]
    // (at most eight operations, sum of absolute coefficient terms <= 10).
    // The two products and 16 sequential additions then give absolute error
    // < 2^-36 max|control| per derivative. Here max|control| < 1.26 |value|
    // unless every control is zero. Both rounded components are <= 0.38 |value|.
    // Their hypot and the cell scale round-trip thus stay below 0.55 |value|.
    // REACH * 0.55 < 1 leaves the original offset's early return certain.
    let within = |h: f64| (h - value).abs() <= radius;
    shore_detail::REACH * 0.55 < 1.0 && controls.iter().all(|row| {
        within(row[0]) & within(row[1]) & within(row[2]) & within(row[3])
    })
}

/// The cubic B-spline at clamped cell-centred grid coordinates: its interval (stencil column and row), fractions,
/// weights, sixteen controls and value.
struct Stencil {
    column: usize,
    row: usize,
    t: [f64; 2],
    weights: [[f64; 4]; 2],
    controls: [[f64; 4]; 4],
    value: f64,
}

impl Stencil {
    #[inline]
    fn at(x: f64, y: f64, controls: impl FnOnce(usize, usize) -> [[f64; 4]; 4]) -> Self {
        // Clamping leaves only [-0.5, 0) below zero. Truncation plus this
        // correction gives the same integer as floor (including NaN casts).
        let (ix, iy) = (x as isize - isize::from(x < 0.0), y as isize - isize::from(y < 0.0));
        let (tx, ty) = (x - ix as f64, y - iy as f64);
        let weights = |t: f64| [
            (1.0 - t).powi(3) / 6.0,
            (3.0 * t.powi(3) - 6.0 * t * t + 4.0) / 6.0,
            (-3.0 * t.powi(3) + 3.0 * t * t + 3.0 * t + 1.0) / 6.0,
            t.powi(3) / 6.0,
        ];
        let (wx, wy) = (weights(tx), weights(ty));
        let (column, row) = ((ix + 1) as usize, (iy + 1) as usize);
        let controls = controls(column, row);
        // Keep the reference row-major additions and the order of each product.
        let mut value = 0.0;
        for (j, weight_y) in wy.into_iter().enumerate() {
            for (i, weight_x) in wx.into_iter().enumerate() {
                value += controls[j][i] * weight_x * weight_y;
            }
        }
        Self { column, row, t: [tx, ty], weights: [wx, wy], controls, value }
    }

    /// The exact shore offset at world point `p` (this stencil's point) on cells of `cell` metres.
    fn shore_offset(&self, p: Point, cell: f64) -> f64 {
        // The gradient from the same sixteen controls, for the uncertain coast cells.
        let slopes = |t: f64| [-0.5 * (1.0 - t).powi(2), 1.5 * t * t - 2.0 * t, -1.5 * t * t + t + 0.5, 0.5 * t * t];
        let (dx, dy) = (slopes(self.t[0]), slopes(self.t[1]));
        let [wx, wy] = self.weights;
        let (mut sx, mut sy) = (0.0, 0.0);
        for j in 0..4 {
            for i in 0..4 {
                let h = self.controls[j][i];
                sx += h * dx[i] * wy[j];
                sy += h * wx[i] * dy[j];
            }
        }
        shore_detail::offset(p.x, p.y, self.value, sx.hypot(sy) / cell, cell)
    }
}

/// The ground of one town request (`generate_quarters`): on a coastal B-spline, a prepared copy sharing the retained
/// controls and certificates, with a shore field sampled lazily over the stretches of coast the town touches
/// (`PreparedSpline::sampled_offset`). It is dropped with the request.
pub(crate) struct TownGround(Option<PreparedSpline>);

impl TownGround {
    pub(crate) fn surface<'a>(&'a self, surface: Surface<'a>) -> Surface<'a> {
        match &self.0 {
            Some(spline) => Surface { height: spline.height(), interpolation: HeightInterpolation::PreparedBSpline(spline), ..surface },
            None => surface,
        }
    }
}

impl Surface<'_> {
    /// Side of the height grid, independent of the planning resolution.
    #[inline]
    pub fn height_resolution(&self) -> usize {
        if let HeightInterpolation::PreparedBSpline(spline) = self.interpolation {
            if spline.matches_height(self.height) {
                return spline.side();
            }
        }
        let len = self.height.len();
        if len == self.n * self.n {
            return self.n;
        }
        let mut side = (len as f64).sqrt() as usize;
        while side * side > len {
            side -= 1;
        }
        while (side + 1) * (side + 1) <= len {
            side += 1;
        }
        side
    }
    pub fn height_at(&self, p: Point) -> f64 {
        let height = self.raw_height_at(p);
        match self.interpolation {
            HeightInterpolation::Bilinear | HeightInterpolation::PhysicalBilinear => height,
            HeightInterpolation::BSpline { floor, .. } => height.max(floor as f64),
            HeightInterpolation::PreparedBSpline(spline) => height.max(f64::from(spline.floor())),
        }
    }
    /// The ground as drawn: the B-spline with, on a coastal field, the fractal shore detail near its zero line, so the
    /// town's ground meets the traced sea polygon (`wet`) and the 2D and 3D coast.
    pub fn raw_height_at(&self, p: Point) -> f64 {
        let (shore, prepared) = match self.interpolation {
            HeightInterpolation::BSpline { shore, .. } => (shore, None),
            HeightInterpolation::PreparedBSpline(spline) => (
                spline.shore(),
                spline.matches(self.height, self.width).then_some(spline),
            ),
            _ => return self.bilinear_height_at(p),
        };
        self.spline_height_at(p, shore, prepared)
    }

    fn spline_height_at(&self, p: Point, shore: bool, prepared: Option<&PreparedSpline>) -> f64 {
        let n = prepared.map_or_else(|| self.height_resolution(), PreparedSpline::side);
        let max = n as f64 - 0.5;
        let x = (p.x / self.width * n as f64 - 0.5).clamp(-0.5, max);
        let y = (p.y / self.width * n as f64 - 0.5).clamp(-0.5, max);
        let s = Stencil::at(x, y, |col, row| match prepared {
            Some(spline) => spline.controls(col, row),
            None => {
                let cols = spline::axis_stencil(col, n);
                spline::axis_stencil(row, n).map(|r| cols.map(|c| f64::from(self.height[r * n + c])))
            }
        });
        if !shore {
            return s.value;
        }
        let cell = prepared.map_or_else(|| self.width / n as f64, PreparedSpline::cell);
        let certified = prepared.is_some_and(|spline| s.value.is_finite() && spline.shore_free(s.column, s.row));
        if certified || outside_shore_reach(&s.controls, s.value, cell) {
            return s.value + 0.0;
        }
        // A town request reads the offset from its sampled field (`town_ground`); off the map the field's clamped
        // nodes would not carry the noise at `p`.
        let on_map = (0.0..=self.width).contains(&p.x) && (0.0..=self.width).contains(&p.y);
        if let Some(offset) = prepared.filter(|_| on_map).and_then(|spline| spline.sampled_offset(x, y, s.column, s.row)) {
            return s.value + offset;
        }
        s.value + s.shore_offset(p, cell)
    }

    /// The town request's ground: see `TownGround`.
    pub(crate) fn town_ground(&self) -> TownGround {
        let spline = match self.interpolation {
            HeightInterpolation::PreparedBSpline(spline) if spline.matches(self.height, self.width) => spline.with_shore_field(),
            HeightInterpolation::BSpline { floor, shore: true } => {
                let side = self.height_resolution();
                let valid = side >= 2 && side * side == self.height.len() && self.width.is_finite() && self.width > 0.0 && self.height.iter().all(|h| h.is_finite());
                valid.then(|| PreparedSpline::new(self.height.to_vec(), self.width, side, floor, true)).and_then(|spline| spline.with_shore_field())
            }
            _ => None,
        };
        TownGround(spline)
    }

    fn bilinear_height_at(&self, p: Point) -> f64 {
        let n = self.height_resolution();
        let x = p.x / self.width * n as f64 - 0.5;
        let y = p.y / self.width * n as f64 - 0.5;
        let x = x.clamp(0.0, (n - 1) as f64);
        let y = y.clamp(0.0, (n - 1) as f64);
        let (ix, iy) = (x.floor() as usize, y.floor() as usize);
        let h = |dx: usize, dy: usize| {
            self.height[(iy + dy).min(n - 1) * n + (ix + dx).min(n - 1)] as f64
        };
        let (tx, ty) = (x.fract(), y.fract());
        (h(0, 0) * (1.0 - tx) + h(1, 0) * tx) * (1.0 - ty)
            + (h(0, 1) * (1.0 - tx) + h(1, 1) * tx) * ty
    }

    pub(super) fn foundation_sample_axes(
        self,
        corners: [Point; 4],
        axis: Point,
        extents: [f64; 2],
        divisions: usize,
        limit: Option<f64>,
    ) -> ([bool; 2], bool) {
        if let HeightInterpolation::PreparedBSpline(spline) = self.interpolation {
            if spline.matches(self.height, self.width) {
                return spline.foundation_sample_axes(corners, axis, extents, divisions, limit);
            }
        }
        ([false; 2], false)
    }
    /// Underdark cave rock (vector geography only): `wet` for building, but never a shore, a
    /// navigable channel or a bridge span.
    pub fn solid(&self, p: Point) -> bool {
        self.geometry.is_some_and(|geometry| geometry.solid(p))
    }
    pub fn wet(&self, p: Point) -> bool {
        if p.x < 0.0 || p.y < 0.0 || p.x >= self.width || p.y >= self.width {
            return true;
        }
        // The vector water is the drawn shoreline itself, finer than the height cells.
        if let Some(geometry) = self.geometry { return geometry.wet(p); }
        let x = (p.x / self.width * self.n as f64) as usize;
        let y = (p.y / self.width * self.n as f64) as usize;
        let x = x.min(self.n - 1);
        let y = y.min(self.n - 1);
        if matches!(self.interpolation, HeightInterpolation::Bilinear)
            && self.height.len() == self.n * self.n {
            return self.water[y * self.n + x] != 0;
        }
        // A coastline can cross a dry planning cell on a large map. Only use
        // negative physical elevation where a neighbouring cell is already sea;
        // an isolated inland depression remains dry.
        let sea_nearby = (y.saturating_sub(1)..=(y + 1).min(self.n - 1)).any(|j|
            (x.saturating_sub(1)..=(x + 1).min(self.n - 1)).any(|i| self.water[j * self.n + i] == 1));
        if sea_nearby && self.raw_height_at(p) <= 0.0 { return true; }
        self.water[y * self.n + x] != 0
    }

    pub(super) fn classify_water(&self, p: Point) -> u8 {
        // Cave rock shares the lake code on the planning grid.
        if p.x < 0.0 || p.y < 0.0 || p.x >= self.width || p.y >= self.width || self.solid(p) {
            return 0;
        }
        let x = (p.x / self.width * self.n as f64) as usize;
        let y = (p.y / self.width * self.n as f64) as usize;
        let code = self.water[y.min(self.n - 1) * self.n + x.min(self.n - 1)];
        if code != 0 || !self.wet(p) {
            return code;
        }
        // Wet shoreline margins can lie inside dry planning cells. Use the
        // nearest water class, falling back to sea if the grid has none nearby.
        let mut nearest = (f64::INFINITY, 1);
        let cell = self.width / self.n as f64;
        for j in y.saturating_sub(2)..=(y + 2).min(self.n - 1) {
            for i in x.saturating_sub(2)..=(x + 2).min(self.n - 1) {
                let kind = self.water[j * self.n + i];
                let distance = p.distance(Point {
                    x: (i as f64 + 0.5) * cell,
                    y: (j as f64 + 0.5) * cell,
                });
                if kind != 0 && distance < nearest.0 {
                    nearest = (distance, kind);
                }
            }
        }
        nearest.1
    }
}

impl magna_urbis_geom::surface::TerrainView for Surface<'_> {
    fn width(&self) -> f64 {
        self.width
    }

    fn height_resolution(&self) -> usize {
        Surface::height_resolution(self)
    }

    fn water_resolution(&self) -> usize {
        self.n
    }

    fn height_at(&self, p: Point) -> f64 {
        Surface::height_at(self, p)
    }

    fn wet(&self, p: Point) -> bool {
        Surface::wet(self, p)
    }

    fn water_code(&self, p: Point) -> u8 {
        self.classify_water(p)
    }

    fn dry_clip(&self, shape: &Shape) -> Vec<Shape> {
        geometry::dry_clip(self, shape)
    }
}

#[cfg(test)]
mod physical_surface_tests {
    use super::*;
    use crate::urban::routing;

    #[test]
    fn local_heights_and_grades_use_physical_cells_with_capped_water() {
        let height: Vec<f32> = (0..64 * 64).map(|i| (i % 64) as f32 + 0.5 + 2.0 * ((i / 64) as f32 + 0.5)).collect();
        let mut water = vec![0; 16 * 16];
        water[7 * 16 + 5] = 1;
        let surface = Surface { geometry: None, width: 64.0, n: 16, height: &height, water: &water, interpolation: Default::default(),};
        assert_eq!(surface.height_resolution(), 64);
        assert!((surface.height_at(Point { x: 20.5, y: 30.5 }) - 81.5).abs() < 1e-6);
        assert!(surface.wet(Point { x: 20.5, y: 30.5 }));
        assert!((routing::segment_grade(surface, Point { x: 10.5, y: 10.5 }, Point { x: 30.5, y: 10.5 }) - 1.0).abs() < 1e-6);
    }

    #[test]
    fn physical_sea_inside_a_dry_large_map_cell_is_wet_but_inland_depression_is_dry() {
        let width = 200_000.0;
        let mut water = vec![0; 16 * 16];
        for y in 0..16 { for x in 0..7 { water[y * 16 + x] = 1; } }
        let mut height = vec![20.0; 64 * 64];
        for y in 0..64 { for x in 0..29 { height[y * 64 + x] = -5.0; } }
        for y in 30..34 { for x in 36..40 { height[y * 64 + x] = -5.0; } }
        let surface = Surface { geometry: None, width, n: 16, height: &height, water: &water,
            interpolation: HeightInterpolation::BSpline { floor: 0.3, shore: false } };
        assert!(surface.wet(Point { x: 89_000.0, y: 100_000.0 }));
        assert!(!surface.wet(Point { x: 118_750.0, y: 100_000.0 }));
    }

    #[test]
    fn planning_deck_remains_dry_but_same_resolution_physical_coast_is_wet() {
        let mut water = vec![0; 16 * 16];
        for row in 0..16 { for x in 0..7 { water[row * 16 + x] = 1; } }
        let mut height = vec![10.0; 16 * 16];
        height[8 * 16 + 7] = -3.0;
        let point = Point { x: 7.5 * 12_500.0, y: 8.5 * 12_500.0 };
        let planning = Surface { geometry: None, width: 200_000.0, n: 16, height: &height, water: &water,
            interpolation: HeightInterpolation::Bilinear };
        assert!(!planning.wet(point));
        let physical = Surface { interpolation: HeightInterpolation::PhysicalBilinear, ..planning };
        assert!(physical.wet(point));
    }

    #[test]
    fn spline_matches_cell_centred_planar_metres_at_n1334() {
        let n = 1334;
        let width = 40_020.0;
        let height: Vec<f32> = (0..n * n).map(|i| 3.0 + (i % n) as f32 * 0.07 + (i / n) as f32 * 0.11).collect();
        let water = vec![0; 16 * 16];
        let surface = Surface { geometry: None, width, n: 16, height: &height, water: &water,
            interpolation: HeightInterpolation::BSpline { floor: 0.3, shore: false } };
        for k in 0..100 {
            let gx = 3.5 + ((k * 811) % (n - 8)) as f64 + (k % 7) as f64 / 7.0;
            let gy = 3.5 + ((k * 613) % (n - 8)) as f64 + (k % 11) as f64 / 11.0;
            let p = Point { x: (gx + 0.5) * width / n as f64, y: (gy + 0.5) * width / n as f64 };
            let expected = 3.0 + gx * 0.07 + gy * 0.11;
            assert!((surface.height_at(p) - expected).abs() < 1e-3, "{k}: {} vs {expected}", surface.height_at(p));
        }
        let below = vec![-5.0; 16 * 16];
        let floor = Surface { geometry: None, width: 160.0, n: 16, height: &below, water: &water,
            interpolation: HeightInterpolation::BSpline { floor: 0.3, shore: false } };
        assert_eq!(floor.height_at(Point { x: 80.0, y: 80.0 }), 0.3_f32 as f64);
        assert!(floor.raw_height_at(Point { x: 80.0, y: 80.0 }) < 0.0);
    }

    /// The town's coastal ground is the drawn one: the values of `shoreOffset` (web/src/render/shoreDetail.ts) on a
    /// plane of slope 0.1 crossing sea level, and the plain spline a few cells inland or without a sea.
    #[test]
    fn coastal_spline_carries_the_shore_detail_of_the_drawn_coast() {
        let (n, width) = (64, 1920.0);
        let height: Vec<f32> = (0..n * n).map(|i| (0.1 * (((i % n) as f64 + 0.5) * 30.0 - 960.0)) as f32).collect();
        let water = vec![0; 16 * 16];
        let coast = Surface { geometry: None, width, n: 16, height: &height, water: &water,
            interpolation: HeightInterpolation::BSpline { floor: 0.0, shore: true } };
        for (x, y, drawn) in [(955.0, 700.0, -0.6588865110248115), (962.5, 1010.0, 0.1465371810229688), (940.0, 333.3, -1.9631985271900376), (1200.0, 900.0, 24.0)] {
            let at = coast.raw_height_at(Point { x, y });
            assert!((at - drawn).abs() < 1e-4, "({x}, {y}): {at} vs {drawn}");
        }
        let plain = Surface { interpolation: HeightInterpolation::BSpline { floor: 0.0, shore: false }, ..coast };
        assert!((plain.raw_height_at(Point { x: 955.0, y: 700.0 }) + 0.5).abs() < 1e-4);
    }

    /// The town's sampled shore field stays within its stated bilinear error (0.8 · slope · cell / subdivisions², here
    /// 6 m cells, 16 subdivisions and a slope of about 1.1: 2.1 cm) of the exact drawn ground, on a winding coast.
    #[test]
    fn town_shore_field_matches_the_exact_drawn_ground() {
        let (n, width) = (64, 384.0);
        let cell = width / n as f64;
        let height: Vec<f32> = (0..n * n).map(|i| {
            let (x, y) = (((i % n) as f64 + 0.5) * cell, ((i / n) as f64 + 0.5) * cell);
            (x - 192.0 + 0.3 * (y - 192.0) + 4.0 * (y / 50.0).sin()) as f32
        }).collect();
        let water = vec![1; 16 * 16];
        let spline = PreparedSpline::new(height.clone(), width, n, -50.0, true);
        let exact = Surface { geometry: None, width, n: 16, height: spline.height(), water: &water,
            interpolation: HeightInterpolation::PreparedBSpline(&spline) };
        let plain = Surface { height: &height, interpolation: HeightInterpolation::BSpline { floor: -50.0, shore: false }, ..exact };
        let ground = exact.town_ground();
        let town = ground.surface(exact);
        let unprepared = Surface { height: &height, interpolation: HeightInterpolation::BSpline { floor: -50.0, shore: true }, ..exact };
        assert!(matches!(unprepared.town_ground().surface(unprepared).interpolation, HeightInterpolation::PreparedBSpline(_)));
        let mut random = 0x9e37_79b9_u32;
        let mut fraction = || {
            random ^= random << 13;
            random ^= random >> 17;
            random ^= random << 5;
            f64::from(random) / f64::from(u32::MAX)
        };
        let (mut worst, mut largest) = (0.0_f64, 0.0_f64);
        for _ in 0..20_000 {
            let p = Point { x: 120.0 + 145.0 * fraction(), y: fraction() * width };
            let drawn = exact.raw_height_at(p);
            worst = worst.max((town.raw_height_at(p) - drawn).abs());
            largest = largest.max((drawn - plain.raw_height_at(p)).abs());
        }
        assert!(largest > 0.3, "the coast carries no shore detail: {largest}");
        assert!(worst < 0.025, "field error {worst} m");
    }

    #[test]
    fn shore_certificate_includes_its_radius_and_rejects_uncertain_inputs() {
        for sign in [1.0, -1.0] {
            let value = sign * 8.0;
            let mut controls = [[value; 4]; 4];
            controls[0][0] = sign * 6.0;
            controls[3][3] = sign * 10.0;
            assert!(outside_shore_reach(&controls, value, 30.0));
            controls[3][3] = sign * 10.0_f64.next_up();
            assert!(!outside_shore_reach(&controls, value, 30.0));
        }
        let flat = [[-0.0; 4]; 4];
        assert!(outside_shore_reach(&flat, -0.0, 1.0));
        for cell in [-1.0, 0.0, f64::MIN_POSITIVE, f64::MAX, f64::INFINITY, f64::NAN] {
            assert!(!outside_shore_reach(&flat, 0.0, cell));
        }
        assert!(!outside_shore_reach(&flat, f64::NAN, 1.0));
        assert!(!outside_shore_reach(&flat, f64::INFINITY, 1.0));
        assert!(!outside_shore_reach(&[[f64::NAN; 4]; 4], 1.0, 1.0));
    }

    #[test]
    fn coastal_height_matches_the_full_gradient_bit_for_bit() {
        // For this power-of-two side, x / width * n and x / cell coincide on
        // these points. drawn_height always evaluates the reference gradient.
        let (n, width) = (16, 480.0);
        let cell = width / n as f64;
        let water = vec![1; n * n];
        let mut random = 0x3e19_768c_u32;
        let mut fraction = || {
            random ^= random << 13;
            random ^= random >> 17;
            random ^= random << 5;
            f64::from(random) / f64::from(u32::MAX)
        };
        let mut points = vec![Point { x: 0.0, y: width }, Point { x: width, y: 0.0 }];
        for i in 0..n {
            let center = (i as f64 + 0.5) * cell;
            for x in [center.next_down(), center, center.next_up()] {
                points.push(Point { x, y: width - center });
            }
        }
        for _ in 0..256 {
            points.push(Point { x: fraction() * width, y: fraction() * width });
        }
        let coast: Vec<_> = (0..n * n).map(|i| {
            ((i % n) as f64 - 7.5 + 0.3 * (i / n) as f64 + fraction() - 0.5) as f32
        }).collect();
        for height in [coast, vec![f32::MAX; n * n], vec![-f32::from_bits(1); n * n],
            vec![1.0; n * n], vec![-0.0; n * n]] {
            let surface = Surface { geometry: None, width, n, height: &height, water: &water,
                interpolation: HeightInterpolation::BSpline { floor: -1.5, shore: true } };
            let spline = PreparedSpline::new(height.clone(), width, n, -1.5, true);
            let prepared = Surface {
                height: spline.height(),
                interpolation: HeightInterpolation::PreparedBSpline(&spline),
                ..surface
            };
            for &p in &points {
                let expected = shore_detail::drawn_height(&height, n, cell, p.x, p.y, cell);
                assert_eq!(surface.raw_height_at(p).to_bits(), expected.to_bits(), "{p:?}");
                assert_eq!(surface.height_at(p).to_bits(), expected.max(-1.5).to_bits(), "{p:?}");
                assert_eq!(prepared.raw_height_at(p).to_bits(), expected.to_bits(), "{p:?}");
                assert_eq!(prepared.height_at(p).to_bits(), expected.max(-1.5).to_bits(), "{p:?}");
            }
        }
    }

    #[test]
    fn prepared_spline_matches_source_at_partial_tiles_clamped_edges_and_replacements() {
        let n = 18;
        let width = 647.31;
        let height: Vec<f32> = (0..n * n).map(|k| {
            let (x, y) = ((k % n) as f64 - 9.0, (k / n) as f64);
            (2.0 * x + (0.53 * y).cos() + (0.02 * x).sin() * y) as f32
        }).collect();
        let water = vec![0; 16 * 16];
        let p = Point { x: width / 2.0, y: width / 3.0 };
        for shore in [false, true] {
            let spline = PreparedSpline::new(height.clone(), width, n, -2.0, shore);
            let source = Surface {
                geometry: None, width, n: 16, height: &height, water: &water,
                interpolation: HeightInterpolation::BSpline { floor: -2.0, shore },
            };
            let prepared = Surface {
                height: spline.height(),
                interpolation: HeightInterpolation::PreparedBSpline(&spline),
                ..source
            };
            for j in -1..=(3 * n + 3) as isize {
                for i in -1..=(3 * n + 3) as isize {
                    let p = Point { x: i as f64 * width / (3 * n) as f64, y: j as f64 * width / (3 * n) as f64 };
                    assert_eq!(prepared.raw_height_at(p).to_bits(), source.raw_height_at(p).to_bits(), "{p:?}");
                }
            }
            if shore {
                assert!(spline.shore_free(0, 2));
                assert!(!spline.shore_free(n / 2, 2));
                assert!(spline.shore_free(n, n));
            }

            // Struct updates using prepared interpolation may replace the field
            // or the extent. Neither replacement may reuse the old certificate.
            let flat = vec![8.0; 9 * 9];
            let changed = Surface { height: &flat, ..prepared };
            assert_eq!(changed.height_resolution(), 9);
            assert_eq!(changed.raw_height_at(p).to_bits(), Surface { height: &flat, ..source }.raw_height_at(p).to_bits());
            let changed = Surface { width: width + 1.0, ..prepared };
            assert_eq!(changed.raw_height_at(p).to_bits(), Surface { width: width + 1.0, ..source }.raw_height_at(p).to_bits());
        }
    }

    #[test]
    fn curved_spline_matches_terrain_engine_at_edges_and_interior() {
        let n = 1334;
        let width = 40_020.0;
        let controls: Vec<f32> = (0..n * n).map(|i| {
            let x = (i % n) as f64;
            let y = (i / n) as f64;
            (20.0 + 7.0 * (x * 0.017).sin() + 5.0 * (y * 0.013).cos()
                + 3.0 * ((x + y) * 0.011).sin()) as f32
        }).collect();
        let generator = crate::TerrainGenerator::with_surface("spline-parity", width, &controls).unwrap();
        let water = vec![0; 16 * 16];
        let surface = Surface { geometry: None, width, n: 16, height: &controls, water: &water,
            interpolation: HeightInterpolation::BSpline { floor: 0.0, shore: false } };
        for (ox, oy) in [(0.0, 0.0), (20_000.0, 18_000.0), (width - 64.0, width - 64.0)] {
            let sampled = generator.sample_region(ox, oy, 64.0, 64).unwrap();
            for row in [0, 5, 17, 31, 63] { for col in [0, 7, 23, 44, 63] {
                let point = Point { x: ox + col as f64 + 0.5, y: oy + row as f64 + 0.5 };
                let expected = sampled.height[row * 64 + col] as f64;
                assert!((surface.raw_height_at(point) - expected).abs() < 1e-3,
                    "sample ({}, {}) differs at ({}, {})", ox, oy, row, col);
            }}
        }
    }
}
