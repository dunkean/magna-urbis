use serde::{Deserialize, Serialize};

use super::water::{FreshWaterPalette, Winter};
use super::{HeightEncoding, MaterialError, climate::Season, water::WaterClimate};

pub const RECIPE_SCHEMA_VERSION: u16 = 1;

// Bump the relevant domain whenever a sampler or a baked asset changes its bytes.
pub(super) const PHYSICAL_VERSION: &str = "physical-temperate/1";
pub(super) const FLAT_VERSION: &str = "flat/1";

/// Effective inputs on the wire. The transport binds style values to world climate and seed.
#[derive(Clone, Debug, Deserialize, Serialize)]
#[serde(
    tag = "kind",
    rename_all = "camelCase",
    rename_all_fields = "camelCase",
    deny_unknown_fields
)]
pub enum MaterialRecipe {
    Physical {
        schema_version: u16,
        seed: u32,
        climate: ClimateRecipe,
        water: WaterRecipe,
    },
    Flat {
        schema_version: u16,
        albedo: [f32; 3],
        height: f32,
    },
}

#[derive(Clone, Debug, Deserialize, Serialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct ClimateRecipe {
    pub temperature: f32,
    pub rainfall: f32,
    /// Fraction of a year. Winter is 0 and summer is 0.5.
    pub date: f32,
}

#[derive(Clone, Debug, Deserialize, Serialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct WaterRecipe {
    pub visible: bool,
    pub lakes: bool,
    pub waves: f32,
    pub cold_offset: f32,
    pub thaw: f32,
    pub sea_ice: Option<f32>,
    pub lake_drawdown: f32,
    pub river_mouths: bool,
    pub procedural_lake_shore: bool,
    pub fresh: [f32; 4],
    pub reach: [f32; 3],
    pub bed: [f32; 3],
}

pub(super) enum Sampler {
    Physical(PreparedPhysical),
    Flat { albedo: [f32; 3], height: f32 },
}

pub(super) struct PreparedPhysical {
    pub seed: u32,
    pub climate: ClimateRecipe,
    pub season: Season,
    pub winter: Winter,
    pub water_climate: WaterClimate,
    pub water: WaterRecipe,
    pub palette: FreshWaterPalette,
}

impl MaterialRecipe {
    pub(super) fn prepare(&self, encoding: HeightEncoding) -> Result<Sampler, MaterialError> {
        if !encoding.min.is_finite()
            || !encoding.span.is_finite()
            || encoding.span <= 0.0
            || !(encoding.min + encoding.span).is_finite()
        {
            return Err(MaterialError::InvalidHeightEncoding);
        }
        let version = match self {
            Self::Physical { schema_version, .. } | Self::Flat { schema_version, .. } => {
                *schema_version
            }
        };
        if version != RECIPE_SCHEMA_VERSION {
            return Err(MaterialError::UnsupportedRecipe);
        }
        match self {
            Self::Flat { albedo, height, .. } => {
                if !height.is_finite() || !albedo.iter().copied().all(unit_interval) {
                    return Err(MaterialError::InvalidRecipe);
                }
                Ok(Sampler::Flat {
                    albedo: *albedo,
                    height: *height,
                })
            }
            Self::Physical {
                seed,
                climate,
                water,
                ..
            } => {
                if !climate.temperature.is_finite()
                    || !climate.rainfall.is_finite()
                    || climate.rainfall < 0.0
                    || !unit_interval(climate.date)
                    || !unit_interval(water.waves)
                    || !water.cold_offset.is_finite()
                    || !water.thaw.is_finite()
                    || !water.sea_ice.is_none_or(unit_interval)
                    || !unit_interval(water.lake_drawdown)
                    || !water
                        .fresh
                        .into_iter()
                        .chain(water.reach)
                        .chain(water.bed)
                        .all(unit_interval)
                {
                    return Err(MaterialError::InvalidRecipe);
                }
                let water_climate = WaterClimate {
                    temperature: climate.temperature,
                    rainfall: climate.rainfall,
                    season: climate.date,
                    cold_offset: water.cold_offset,
                    thaw: water.thaw,
                    sea_ice: water.sea_ice,
                };
                Ok(Sampler::Physical(PreparedPhysical {
                    seed: *seed,
                    climate: climate.clone(),
                    season: Season::new(climate.date),
                    winter: Winter::new(water_climate),
                    water_climate,
                    palette: FreshWaterPalette {
                        seasonal: water.fresh,
                        reach: water.reach,
                        bed: water.bed,
                    },
                    water: water.clone(),
                }))
            }
        }
    }

    pub(super) fn canonicalize(&mut self) {
        if let Self::Physical { water, .. } = self {
            if !water.visible {
                *water = WaterRecipe {
                    visible: false,
                    lakes: false,
                    waves: 0.0,
                    cold_offset: 0.0,
                    thaw: 0.0,
                    sea_ice: None,
                    lake_drawdown: 0.0,
                    river_mouths: false,
                    procedural_lake_shore: false,
                    fresh: [0.0; 4],
                    reach: [0.0; 3],
                    bed: [0.0; 3],
                };
            } else if !water.lakes {
                water.lake_drawdown = 0.0;
                water.procedural_lake_shore = false;
            }
        }
    }

    pub(super) fn module_version(&self) -> &'static str {
        match self {
            Self::Physical { .. } => PHYSICAL_VERSION,
            Self::Flat { .. } => FLAT_VERSION,
        }
    }
}

fn unit_interval(value: f32) -> bool {
    (0.0..=1.0).contains(&value)
}
