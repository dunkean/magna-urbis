//! Illustrated sheets and retained sprite instances in world coordinates.

mod clearance;
mod placement;
mod wash;

pub use clearance::{BrushClearance, BrushCorridor, BrushOrchard, BrushRing, BrushTown};
pub use placement::{BrushOptions, BrushStamp, BrushStampKind, BrushStampPlan};

use serde::{Deserialize, Serialize};

use super::{
    ConfiguredMaterial, ForestField, HeightEncoding, HeightPyramid, MaterialError, MaterialSample,
    Point, ScalarGrid, Tile, forest::ByteTexture, planes::write_rows, recipe::Sampler,
    source::Grid, unit,
};

pub(super) const VERSION: &str = "illustration-wash/1";

#[derive(Clone, Copy, Debug, Deserialize, Eq, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub enum BrushAtlas {
    Color,
    Ink,
}

#[derive(Clone, Copy, Debug, Deserialize, Serialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct BrushClimate {
    pub temperature: f32,
    pub rainfall: f32,
}

#[derive(Clone, Copy, Debug, Deserialize, Serialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct BrushWash {
    pub climate: BrushClimate,
    pub atlas: BrushAtlas,
}

pub(super) struct Illustration {
    pub seed: u32,
    pub paper: [f32; 3],
    pub wash: Option<BrushWash>,
}

impl Illustration {
    pub fn valid(&self) -> bool {
        self.paper.into_iter().all(|v| (0.0..=1.0).contains(&v))
            && self.wash.is_none_or(|wash| wash.climate.valid())
    }
}

impl BrushClimate {
    fn valid(self) -> bool {
        self.temperature.is_finite() && self.rainfall.is_finite() && self.rainfall >= 0.0
    }
}

pub(super) struct Inputs<'a> {
    pub origin: Point,
    pub width: f32,
    pub height: &'a HeightPyramid,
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

    fn relief(&self, at: Point, height: f32, radius: f32, lod: usize) -> (f32, f32) {
        surrounding_relief(at, height, radius, |p| self.height.height_level(p, lod))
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

impl ConfiguredMaterial {
    /// Plan foreground marks for the current illustrated sheet. Geometry is retained by the
    /// caller alongside the immutable material revision and can be edited without rebaking wash tiles.
    pub fn brush_stamps(
        &self,
        options: BrushOptions,
        geometry: &BrushClearance,
        cancelled: impl Fn() -> bool,
    ) -> Result<BrushStampPlan, MaterialError> {
        let Sampler::Illustration(look) = &self.sampler else {
            return Err(MaterialError::InvalidRecipe);
        };
        placement::plan(
            self.source.brush_inputs(),
            look.seed,
            options,
            geometry,
            cancelled,
        )
    }
}

pub(super) fn render(
    source: Inputs<'_>,
    look: &Illustration,
    tile: Tile,
    encoding: HeightEncoding,
    parallel: bool,
    cancelled: impl Fn() -> bool + Sync,
) -> Result<Vec<u8>, MaterialError> {
    let stride = tile.size * tile.size * 4;
    let mut bytes = vec![0; stride * 3];
    let (albedo, rest) = bytes.split_at_mut(stride);
    let (relief, masks) = rest.split_at_mut(stride);
    let lod = source.height.lod(tile.metres_per_pixel).round() as usize;
    write_rows(
        [albedo, relief, masks],
        tile,
        encoding,
        parallel,
        cancelled,
        |at, _: &mut ()| {
            let surface = source.height.level(at, lod);
            MaterialSample {
                albedo: wash::color(
                    &source,
                    look,
                    at,
                    surface.height,
                    surface.gradient,
                    lod,
                    tile.metres_per_pixel,
                ),
                height: surface.height,
                normal: unit([-surface.gradient[0], -surface.gradient[1], 1.0]),
                ..MaterialSample::default()
            }
        },
    )?;
    Ok(bytes)
}

#[cfg(test)]
mod tests;
