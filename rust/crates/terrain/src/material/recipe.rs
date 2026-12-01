use serde::{Deserialize, Serialize};

use super::{cavern::{self, CavernRecipe}, climate::PhysicalTerrain};
use super::water::{FreshWaterPalette, Winter};
use super::variants::{Appearance, ForestAppearance};
use super::{HeightEncoding, MaterialError, climate::Season, water::WaterClimate};
pub use super::water::WaterRecipe;

pub const RECIPE_SCHEMA_VERSION: u16 = 1;

// Bump the relevant domain whenever a sampler or a baked asset changes its bytes.
pub(super) const PHYSICAL_VERSION: &str = "physical/3";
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
        #[serde(default, skip_serializing_if = "Option::is_none")]
        terrain: Option<PhysicalTerrain>,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        appearance: Option<Appearance>,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        forest: Option<ForestAppearance>,
    },
    Flat {
        schema_version: u16,
        albedo: [f32; 3],
        height: f32,
    },
    Paper {
        schema_version: u16,
        paper: super::paper::PaperRecipe,
    },
    PaintedMap {
        schema_version: u16,
        painted_map: super::painted_map::PaintedMapRecipe,
    },
    Illustration {
        schema_version: u16,
        seed: u32,
        paper: [f32; 3],
        #[serde(default, skip_serializing_if = "Option::is_none")]
        wash: Option<super::brushes::BrushWash>,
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

pub(super) enum Sampler {
    Physical(PreparedPhysical),
    Flat { albedo: [f32; 3], height: f32 },
    Paper(super::paper::PaperRecipe),
    PaintedMap(super::painted_map::PaintedMap),
    Illustration(super::brushes::Illustration),
}

pub(super) struct PreparedPhysical {
    pub seed: u32,
    pub climate: ClimateRecipe,
    pub season: Season,
    pub winter: Winter,
    pub water_climate: WaterClimate,
    pub water: WaterRecipe,
    pub palette: FreshWaterPalette,
    pub appearance: Option<Appearance>,
    pub forest: ForestAppearance,
    pub cavern: Option<CavernRecipe>,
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
            Self::Physical { schema_version, .. }
            | Self::Flat { schema_version, .. }
            | Self::Paper { schema_version, .. }
            | Self::PaintedMap { schema_version, .. }
            | Self::Illustration { schema_version, .. } => *schema_version,
        };
        if version != RECIPE_SCHEMA_VERSION {
            return Err(MaterialError::UnsupportedRecipe);
        }
        match self {
            Self::Illustration { seed, paper, wash, .. } => {
                let look = super::brushes::Illustration { seed: *seed, paper: *paper, wash: *wash };
                if !look.valid() {
                    return Err(MaterialError::InvalidRecipe);
                }
                Ok(Sampler::Illustration(look))
            }
            Self::Paper { paper, .. } => paper.validated().map(Sampler::Paper),
            Self::PaintedMap { painted_map, .. } => painted_map.prepare(encoding).map(Sampler::PaintedMap),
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
                appearance,
                forest,
                terrain,
                ..
            } => {
                if !climate.temperature.is_finite()
                    || !climate.rainfall.is_finite()
                    || climate.rainfall < 0.0
                    || !unit_interval(climate.date)
                    || !water.valid()
                    || appearance.is_some_and(|appearance| !appearance.valid())
                    || forest.is_some_and(|forest| forest.crowns && !forest.floor)
                {
                    return Err(MaterialError::InvalidRecipe);
                }
                let (season, cavern) = terrain.map_or_else(
                    || Ok((Season::new(climate.date), None)),
                    |terrain| terrain.prepare(climate.date),
                )?;
                let mut water = water.clone();
                if cavern.is_some() {
                    cavern::prepare_water(&mut water);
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
                    season,
                    winter: Winter::new(water_climate),
                    water_climate,
                    palette: water.palette(),
                    water,
                    appearance: *appearance,
                    forest: forest.unwrap_or_default(),
                    cavern,
                }))
            }
        }
    }

    pub(super) fn canonicalize(&mut self) {
        if let Self::PaintedMap { painted_map, .. } = self {
            painted_map.canonicalize();
        }
        if let Self::Paper { paper, .. } = self {
            paper.canonicalize();
        }
        if let Self::Physical { water, climate, forest, terrain, .. } = self {
            if matches!(terrain, Some(PhysicalTerrain::Cavern(_))) {
                climate.date = 0.0;
                cavern::prepare_water(water);
            }
            water.canonicalize();
            if forest.is_some_and(|forest| forest == ForestAppearance::default()) {
                *forest = None;
            }
        }
    }

    pub(super) fn appearance_version(&self) -> Option<&'static str> {
        match self {
            Self::Physical { appearance, forest, .. } if appearance.is_some() || forest.is_some() => {
                Some(super::variants::VERSION)
            }
            _ => None,
        }
    }

    pub(super) fn terrain_version(&self) -> Option<&'static str> {
        match self {
            Self::Physical { terrain, .. } => terrain.map(PhysicalTerrain::version),
            _ => None,
        }
    }

    pub(super) fn module_version(&self) -> &'static str {
        match self {
            Self::Illustration { .. } => super::brushes::VERSION,
            Self::Physical { .. } => PHYSICAL_VERSION,
            Self::Flat { .. } => FLAT_VERSION,
            Self::Paper { .. } => super::paper::VERSION,
            Self::PaintedMap { .. } => super::painted_map::VERSION,
        }
    }
}

fn unit_interval(value: f32) -> bool {
    (0.0..=1.0).contains(&value)
}
