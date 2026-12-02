//! The illustration brush stamp plan: retained sprite instances in world coordinates, planned once per world and look
//! over the registered grids (the wash beneath them is baked on the GPU).

mod clearance;
mod cover;
mod placement;

pub use clearance::{BrushClearance, BrushCorridor, BrushOrchard, BrushRing, BrushTown};
pub use placement::{BrushOptions, BrushStamp, BrushStampKind, BrushStampPlan};

use serde::{Deserialize, Serialize};

use super::{ForestField, MaterialError, Point, RegisteredSource, ScalarGrid, forest::ByteTexture, source::Grid};

#[derive(Clone, Copy, Debug, Deserialize, Serialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct BrushClimate {
    pub temperature: f32,
    pub rainfall: f32,
}

impl BrushClimate {
    fn valid(self) -> bool {
        self.temperature.is_finite() && self.rainfall.is_finite() && self.rainfall >= 0.0
    }
}

pub(super) struct Inputs<'a> {
    pub origin: Point,
    pub width: f32,
    pub height: ScalarGrid<'a>,
    pub forest: Option<&'a ForestField>,
    pub coast: Option<ScalarGrid<'a>>,
    pub lake: Option<&'a Grid<[f32; 2]>>,
    pub lake_paint: Option<ScalarGrid<'a>>,
}

#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
enum Landuse {
    #[default]
    Open,
    Field,
    Meadow,
    Pasture,
    Orchard,
    Garden,
    Commons,
    Built,
    Marsh,
    Woods,
}

impl Landuse {
    fn from_occupation([_, woods, class, _]: [u8; 4]) -> Self {
        match class {
            7..=9 => Self::Built,
            1 => Self::Field,
            3 => Self::Pasture,
            4 => Self::Orchard,
            5 => Self::Garden,
            _ if woods > 128 => Self::Woods,
            2 => Self::Meadow,
            6 => Self::Commons,
            10 => Self::Marsh,
            _ => Self::Open,
        }
    }

    fn cultivated(self) -> bool {
        matches!(
            self,
            Self::Field | Self::Pasture | Self::Orchard | Self::Garden
        )
    }
}

impl Inputs<'_> {
    fn contains(&self, at: Point) -> bool {
        (0..2)
            .all(|axis| at[axis] >= self.origin[axis] && at[axis] < self.origin[axis] + self.width)
    }

    fn occupation(&self) -> Option<(&ByteTexture, Option<&ByteTexture>)> {
        self.forest.and_then(ForestField::land_occupation)
    }

    fn landuse(&self, at: Point) -> Landuse {
        self.occupation()
            .and_then(|(classes, _)| classes.brush_texel(at))
            .map_or(Landuse::Open, Landuse::from_occupation)
    }

    fn wet(&self, at: Point) -> bool {
        self.coast
            .as_ref()
            .is_some_and(|coast| coast.sample(at) > 0.0)
            || self
                .lake
                .and_then(|lake| lake.brush_texel(at))
                .is_some_and(|[height, _]| height > 0.0)
            || self
                .lake_paint
                .as_ref()
                .is_some_and(|lake| lake.sample(at) > 96.0 / 255.0)
    }
}

fn surrounding_relief(
    at: Point,
    height: f32,
    radius: f32,
    sample: impl Fn(Point) -> f32,
) -> (f32, f32) {
    const DIAGONAL: f32 = std::f32::consts::FRAC_1_SQRT_2;
    const DIRECTIONS: [Point; 8] = [
        [1.0, 0.0],
        [DIAGONAL, DIAGONAL],
        [0.0, 1.0],
        [-DIAGONAL, DIAGONAL],
        [-1.0, 0.0],
        [-DIAGONAL, -DIAGONAL],
        [0.0, -1.0],
        [DIAGONAL, -DIAGONAL],
    ];
    let (mut low, mut high, mut sum) = (height, height, 0.0);
    for [dx, dy] in DIRECTIONS {
        let h = sample([at[0] + dx * radius, at[1] + dy * radius]);
        low = low.min(h);
        high = high.max(h);
        sum += h;
    }
    (high - low, (height - sum / 8.0) / radius)
}

impl RegisteredSource {
    /// Plan the foreground marks of an illustrated sheet with the recipe's seed. Geometry is retained by the caller
    /// and can be edited without touching the wash, which the GPU bakes.
    pub fn brush_stamps(&self, seed: u32, options: BrushOptions, geometry: &BrushClearance, cancelled: impl Fn() -> bool) -> Result<BrushStampPlan, MaterialError> {
        placement::plan(self.brush_inputs(), seed, options, geometry, cancelled)
    }
}

#[cfg(test)]
mod tests;
