use serde::{Deserialize, Serialize};

use super::{FreshWaterPalette, RiverTile, math::rgb};
use crate::material::{MaterialError, Tile, climate::ClimateZone, smooth};

type Color = [f32; 3];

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
    pub reach: Color,
    pub bed: Color,
    #[serde(default = "sea_in_material", skip_serializing_if = "is_true")]
    pub sea_in_material: bool,
    #[serde(default, skip_serializing_if = "RiverWidth::is_physical")]
    pub river_width: RiverWidth,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub look: Option<WaterLook>,
}

fn sea_in_material() -> bool {
    true
}

fn is_true(value: &bool) -> bool {
    *value
}

#[derive(Clone, Copy, Debug, Default, PartialEq, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub enum RiverWidth {
    #[default]
    Physical,
    Cartographic,
    Thinned,
}

impl RiverWidth {
    fn is_physical(&self) -> bool {
        *self == Self::Physical
    }

    pub(super) fn radius(self, radius: f32, footprint: f32) -> f32 {
        match self {
            Self::Physical => radius,
            Self::Cartographic | Self::Thinned => {
                let width = 2.0 * radius;
                let screen_width = (0.35 + 0.4 * (width.max(6.0) / 6.0).log2()).min(3.2);
                radius.max(0.5 * footprint * screen_width)
            }
        }
    }
}

#[derive(Clone, Debug, Deserialize, Serialize)]
#[serde(
    tag = "kind",
    rename_all = "camelCase",
    rename_all_fields = "camelCase",
    deny_unknown_fields
)]
pub enum WaterLook {
    Multiscale {
        ramp: WaterRamp,
        ink: RiverInks,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        lake_ice: Option<f32>,
    },
    Painted {
        ramp: WaterRamp,
        river: Color,
        ink: RiverInks,
    },
    Cave,
}

#[derive(Clone, Debug, Deserialize, Serialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct WaterRamp {
    pub stops: Vec<(f32, Color)>,
    pub band_fraction: f32,
}

impl WaterRamp {
    fn valid(&self) -> bool {
        (2..=8).contains(&self.stops.len())
            && self.band_fraction.is_finite()
            && self.band_fraction > 0.0
            && self
                .stops
                .iter()
                .all(|(at, color)| at.is_finite() && valid_color(*color))
            && self.stops.windows(2).all(|pair| pair[0].0 < pair[1].0)
    }

    pub(super) fn sample(&self, distance: f32, map_width: f32) -> Color {
        let position = distance.max(0.0) / (map_width * self.band_fraction).max(f32::MIN_POSITIVE);
        for pair in self.stops.windows(2) {
            let [(a, low), (b, high)] = [pair[0], pair[1]];
            if position <= b {
                return rgb(low, high, smooth(a, b, position));
            }
        }
        self.stops.last().expect("validated water ramp").1
    }
}

#[derive(Clone, Copy, Debug, Deserialize, Serialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct RiverInks {
    pub dry: Color,
    pub bed: Color,
    pub ice: Color,
    pub ice_line: Color,
}

impl RiverInks {
    fn valid(self) -> bool {
        [self.dry, self.bed, self.ice, self.ice_line]
            .into_iter()
            .all(valid_color)
    }
}

impl WaterLook {
    pub(super) fn inks(&self) -> Option<&RiverInks> {
        match self {
            Self::Multiscale { ink, .. } | Self::Painted { ink, .. } => Some(ink),
            Self::Cave => None,
        }
    }

    fn valid(&self) -> bool {
        match self {
            Self::Multiscale {
                ramp,
                ink,
                lake_ice,
            } => ramp.valid() && ink.valid() && lake_ice.is_none_or(unit_interval),
            Self::Painted { ramp, river, ink } => {
                ramp.valid() && valid_color(*river) && ink.valid()
            }
            Self::Cave => true,
        }
    }
}

impl WaterRecipe {
    pub(in crate::material) fn dry_bed_through_crowns(zone: Option<ClimateZone>) -> bool {
        use ClimateZone::{Desert, Mediterranean, Savanna, Steppe};
        matches!(zone, Some(Mediterranean | Steppe | Desert | Savanna))
    }

    pub(in crate::material) fn rivers(
        &self,
        tile: Tile,
        capsules: &[[f32; 12]],
    ) -> Result<RiverTile, MaterialError> {
        RiverTile::try_new(tile, capsules, self.river_width, self.look.as_ref())
    }

    pub(in crate::material) fn valid(&self) -> bool {
        unit_interval(self.waves)
            && self.cold_offset.is_finite()
            && self.thaw.is_finite()
            && self.sea_ice.is_none_or(unit_interval)
            && unit_interval(self.lake_drawdown)
            && self
                .fresh
                .into_iter()
                .chain(self.reach)
                .chain(self.bed)
                .all(unit_interval)
            && self.look.as_ref().is_none_or(WaterLook::valid)
    }

    pub(in crate::material) fn palette(&self) -> FreshWaterPalette {
        FreshWaterPalette {
            seasonal: self.fresh,
            reach: self.reach,
            bed: self.bed,
        }
    }

    pub(in crate::material) fn canonicalize(&mut self) {
        if !self.visible {
            self.lakes = false;
            self.cold_offset = 0.0;
            self.thaw = 0.0;
            self.river_mouths = false;
            self.fresh = [0.0; 4];
            self.reach = [0.0; 3];
            self.bed = [0.0; 3];
            self.sea_in_material = true;
            self.river_width = RiverWidth::Physical;
            self.look = None;
        }
        if !self.visible || !self.sea_in_material || matches!(self.look, Some(WaterLook::Cave)) {
            self.waves = 0.0;
            self.sea_ice = None;
        }
        if !self.lakes {
            self.lake_drawdown = 0.0;
            self.procedural_lake_shore = false;
            if let Some(WaterLook::Multiscale { lake_ice, .. }) = &mut self.look {
                *lake_ice = None;
            }
        }
    }
}

fn valid_color(color: Color) -> bool {
    color.into_iter().all(unit_interval)
}

fn unit_interval(value: f32) -> bool {
    (0.0..=1.0).contains(&value)
}
