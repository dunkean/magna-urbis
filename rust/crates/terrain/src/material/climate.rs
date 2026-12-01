//! Zone palettes and the seasonal values resolved once per material revision.

use serde::{Deserialize, Serialize};

use super::{
    Color, MaterialError,
    cavern::{self, CavernRecipe},
    mix, mix_color,
};

#[derive(Clone, Copy, Debug, Deserialize, Serialize)]
#[serde(tag = "kind", rename_all = "camelCase", deny_unknown_fields)]
pub enum PhysicalTerrain {
    Surface {
        #[serde(default, skip_serializing_if = "Option::is_none")]
        zone: Option<ClimateZone>,
        #[serde(default)]
        calendar: SeasonCalendar,
    },
    Cavern(CavernRecipe),
}

impl PhysicalTerrain {
    pub(super) fn prepare(
        self,
        date: f32,
    ) -> Result<(Season, Option<CavernRecipe>), MaterialError> {
        match self {
            Self::Surface { zone, calendar } if calendar.valid() => {
                Ok((Season::surface(date, zone, calendar), None))
            }
            Self::Cavern(settings) if settings.valid() => Ok((Season::new(date), Some(settings))),
            _ => Err(MaterialError::InvalidRecipe),
        }
    }

    pub(super) fn version(self) -> &'static str {
        match self {
            Self::Cavern(_) => cavern::VERSION,
            Self::Surface {
                zone: Some(
                    ClimateZone::Nordic
                    | ClimateZone::Tropical
                    | ClimateZone::Desert
                    | ClimateZone::Steppe,
                ),
                ..
            } => "physical-zoned/2",
            Self::Surface { .. } => "physical-zoned/1",
        }
    }
}

#[derive(Clone, Copy, Debug, Deserialize, Eq, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
#[repr(usize)]
pub enum ClimateZone {
    Temperate,
    Mediterranean,
    Continental,
    Nordic,
    Alpine,
    Arctic,
    Steppe,
    Desert,
    Savanna,
    Tropical,
    Wetland,
}

#[derive(Clone, Copy, Debug, Default, Deserialize, Serialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct SeasonCalendar {
    #[serde(skip_serializing_if = "Option::is_none")]
    pub thaw_spring: Option<f32>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub thaw_autumn: Option<f32>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub winter_cold: Option<f32>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub rain: Option<f32>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub leaf_winter: Option<f32>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub leaf_spring: Option<f32>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub leaf_autumn: Option<f32>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub larch: Option<f32>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub greenery: Option<f32>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub snow_patches: Option<f32>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub crown_snow: Option<f32>,
}

impl SeasonCalendar {
    fn valid(self) -> bool {
        [
            (self.thaw_spring, -10.0, 20.0),
            (self.thaw_autumn, -10.0, 20.0),
            (self.winter_cold, -20.0, 10.0),
            (self.rain, -1.0, 1.0),
            (self.leaf_winter, 0.0, 1.0),
            (self.leaf_spring, 0.0, 1.0),
            (self.leaf_autumn, 0.0, 1.0),
            (self.larch, 0.0, 1.0),
            (self.greenery, 0.0, 2.0),
            (self.snow_patches, 0.0, 1.0),
            (self.crown_snow, 0.0, 1.0),
        ]
        .into_iter()
        .all(|(value, low, high)| value.is_none_or(|v| (low..=high).contains(&v)))
    }
}

#[derive(Clone, Copy)]
pub(super) struct Season {
    pub date: f32,
    pub zone: Option<ClimateZone>,
    pub broadleaf: f32,
    pub thaw: f32,
    pub herb: Color,
    pub rain: f32,
    pub winter_cooling: f32,
    pub larch: f32,
    pub wet: f32,
    pub snow_patches: f32,
    pub crown_snow: f32,
}

impl Season {
    pub fn new(date: f32) -> Self {
        Self::surface(date, None, SeasonCalendar::default())
    }

    pub fn surface(date: f32, zone: Option<ClimateZone>, calendar: SeasonCalendar) -> Self {
        let year = &ZONE_CLIMATES[zone.unwrap_or(ClimateZone::Temperate) as usize];
        let date = date.rem_euclid(1.0);
        let phase = date * 4.0;
        let quarter = (phase as usize).min(3);
        let next = (quarter + 1) % 4;
        let fraction = phase - quarter as f32;
        let interpolate = |year: [f32; 4]| mix(year[quarter], year[next], fraction);
        let leaf = interpolate([
            calendar.leaf_winter.unwrap_or(year.leaf[0]),
            calendar.leaf_spring.unwrap_or(year.leaf[1]),
            year.leaf[2],
            calendar.leaf_autumn.unwrap_or(year.leaf[3]),
        ]);
        let herb = mix_color(year.herb[quarter], year.herb[next], fraction);
        Self {
            date,
            zone,
            broadleaf: if leaf < 0.5 { 0.0 } else { leaf },
            thaw: interpolate([
                year.thaw[0],
                calendar.thaw_spring.unwrap_or(year.thaw[1]),
                year.thaw[2],
                calendar.thaw_autumn.unwrap_or(year.thaw[3]),
            ]),
            herb: calendar
                .greenery
                .map_or(herb, |v| mix_color([1.0; 3], herb, v)),
            rain: calendar.rain.unwrap_or(year.rain),
            winter_cooling: calendar.winter_cold.map_or(year.winter_cooling, |v| -v),
            larch: calendar.larch.unwrap_or(year.larch),
            wet: interpolate(year.wet),
            snow_patches: calendar.snow_patches.unwrap_or(0.4),
            crown_snow: calendar.crown_snow.unwrap_or(0.7),
        }
    }

    pub(super) fn art(self) -> &'static ZoneArt {
        &ZONE_CLIMATES[self.zone.unwrap_or(ClimateZone::Temperate) as usize].art
    }
}

pub(super) struct ZoneArt {
    /// Cover multiplier, target needle share, blend toward target, low-ground water table.
    pub forest: [f32; 4],
    /// Rock exposure, sand, organic matter, grass multiplier.
    pub soil: [f32; 4],
    /// RGB and pigment weight.
    pub sward: [f32; 4],
    pub bare: [f32; 4],
    /// RGB colour ratio and scrub strength.
    pub canopy: [f32; 4],
    /// RGB and warm-season shift of the treeline in degrees Celsius.
    pub wet: [f32; 4],
    /// Sand, gravel, pavement and pan extent.
    pub landforms: [f32; 4],
    /// RGB, then frost sorting, wash strength and salt crust, respectively.
    pub pavement: [f32; 4],
    pub gravel: [f32; 4],
    pub pan: [f32; 4],
}

struct ZoneClimate {
    art: ZoneArt,
    herb: [Color; 4],
    leaf: [f32; 4],
    wet: [f32; 4],
    thaw: [f32; 4],
    rain: f32,
    winter_cooling: f32,
    larch: f32,
}

// Each year is winter, spring, summer and autumn. Numeric temperature and rainfall remain
// independent inputs, so the palette also works when the world supplies measured climate.
const ZONE_CLIMATES: [ZoneClimate; 11] = [
    // Temperate
    ZoneClimate {
        art: ZoneArt {
            forest: [1.0, 0.12, 0.45, 0.25],
            soil: [0.0, 0.0, 0.05, 1.0],
            sward: [0.29, 0.39, 0.17, 0.35],
            bare: [0.42, 0.36, 0.27, 0.2],
            canopy: [1.0, 1.0, 1.0, 0.1],
            wet: [0.27, 0.38, 0.18, 0.0],
            landforms: [0.0, 0.0, 0.0, 0.0],
            pavement: [0.45, 0.43, 0.4, 0.0],
            gravel: [0.5, 0.46, 0.4, 0.0],
            pan: [0.8, 0.78, 0.72, 0.0],
        },
        herb: [
            [0.86, 0.8, 0.7],
            [0.98, 1.12, 0.9],
            [0.96, 1.06, 0.92],
            [1.06, 0.96, 0.78],
        ],
        leaf: [0.0, 0.62, 1.0, 0.85],
        wet: [1.0; 4],
        thaw: [0.0, 5.3, 0.0, 3.0],
        rain: 0.1,
        winter_cooling: 1.0,
        larch: 0.0,
    },
    // Mediterranean
    ZoneClimate {
        art: ZoneArt {
            forest: [0.62, 0.3, 0.45, 0.0],
            soil: [0.35, 0.0, -0.1, 0.75],
            sward: [0.5, 0.5, 0.36, 0.6],
            bare: [0.78, 0.75, 0.66, 0.72],
            canopy: [1.06, 1.03, 0.86, 0.55],
            wet: [0.4, 0.42, 0.28, 0.0],
            landforms: [0.0, 0.0, 0.05, 0.0],
            pavement: [0.63, 0.6, 0.53, 0.0],
            gravel: [0.66, 0.62, 0.54, 0.0],
            pan: [0.8, 0.78, 0.72, 0.0],
        },
        herb: [
            [0.9, 1.08, 0.86],
            [0.92, 1.12, 0.84],
            [1.18, 1.02, 0.74],
            [1.1, 0.98, 0.78],
        ],
        leaf: [0.82, 0.92, 1.0, 0.95],
        wet: [1.0; 4],
        thaw: [0.0; 4],
        rain: -0.75,
        winter_cooling: 0.0,
        larch: 0.0,
    },
    // Continental
    ZoneClimate {
        art: ZoneArt {
            forest: [1.0, 0.55, 0.55, 0.15],
            soil: [0.0, 0.0, 0.05, 1.0],
            sward: [0.33, 0.4, 0.2, 0.3],
            bare: [0.4, 0.35, 0.27, 0.2],
            canopy: [0.97, 1.0, 1.0, 0.05],
            wet: [0.28, 0.36, 0.2, 0.5],
            landforms: [0.0, 0.0, 0.0, 0.0],
            pavement: [0.45, 0.43, 0.4, 0.0],
            gravel: [0.5, 0.46, 0.4, 0.0],
            pan: [0.8, 0.78, 0.72, 0.0],
        },
        herb: [
            [0.85, 0.8, 0.72],
            [0.96, 1.12, 0.9],
            [0.97, 1.05, 0.93],
            [1.08, 0.94, 0.74],
        ],
        leaf: [0.0, 0.55, 1.0, 0.8],
        wet: [1.0; 4],
        thaw: [0.0, 10.5, 0.0, 4.0],
        rain: 0.25,
        winter_cooling: 6.0,
        larch: 0.1,
    },
    // Nordic
    ZoneClimate {
        art: ZoneArt {
            forest: [1.0, 0.92, 0.75, 0.45],
            soil: [0.6, 0.0, 0.12, 0.95],
            sward: [0.3, 0.36, 0.21, 0.4],
            bare: [0.52, 0.5, 0.48, 0.55],
            canopy: [0.86, 0.95, 1.02, 0.1],
            wet: [0.36, 0.33, 0.22, 1.0],
            landforms: [0.0, 0.04, 0.08, 0.0],
            pavement: [0.34, 0.35, 0.33, 0.6],
            gravel: [0.58, 0.57, 0.54, 0.0],
            pan: [0.8, 0.78, 0.72, 0.0],
        },
        herb: [
            [0.8, 0.76, 0.72],
            [0.94, 1.04, 0.88],
            [0.98, 1.04, 0.96],
            [1.08, 0.94, 0.76],
        ],
        leaf: [0.0, 0.4, 1.0, 0.75],
        wet: [1.0; 4],
        thaw: [0.0, 4.5, 0.0, 0.0],
        rain: 0.0,
        winter_cooling: 7.0,
        larch: 0.12,
    },
    // Alpine
    ZoneClimate {
        art: ZoneArt {
            forest: [1.0, 0.9, 0.85, 0.05],
            soil: [0.3, 0.0, 0.0, 1.0],
            sward: [0.33, 0.45, 0.19, 0.45],
            bare: [0.6, 0.6, 0.58, 0.55],
            canopy: [0.9, 0.97, 1.0, 0.05],
            wet: [0.3, 0.4, 0.2, 3.5],
            landforms: [0.0, 0.06, 0.1, 0.0],
            pavement: [0.42, 0.42, 0.41, 0.8],
            gravel: [0.64, 0.63, 0.61, 0.0],
            pan: [0.8, 0.78, 0.72, 0.0],
        },
        herb: [
            [0.85, 0.82, 0.76],
            [0.98, 1.1, 0.9],
            [1.0, 1.06, 0.96],
            [1.07, 0.95, 0.78],
        ],
        leaf: [0.0, 0.4, 1.0, 0.75],
        wet: [1.0; 4],
        thaw: [0.0; 4],
        rain: 0.15,
        winter_cooling: 9.0,
        larch: 0.35,
    },
    // Arctic
    ZoneClimate {
        art: ZoneArt {
            forest: [0.05, 0.98, 0.95, 0.45],
            soil: [0.45, 0.0, 0.15, 0.9],
            sward: [0.44, 0.44, 0.33, 0.6],
            bare: [0.34, 0.33, 0.31, 0.55],
            canopy: [1.05, 1.0, 0.9, 0.15],
            wet: [0.42, 0.4, 0.27, 2.0],
            landforms: [0.0, 0.14, 0.12, 0.0],
            pavement: [0.34, 0.33, 0.31, 1.0],
            gravel: [0.54, 0.53, 0.5, 0.0],
            pan: [0.8, 0.78, 0.72, 0.0],
        },
        herb: [
            [0.9, 0.88, 0.86],
            [0.92, 0.92, 0.84],
            [0.98, 1.02, 0.88],
            [1.12, 0.9, 0.72],
        ],
        leaf: [0.0, 0.3, 1.0, 0.65],
        wet: [1.0; 4],
        thaw: [0.0, 0.0, 0.0, -3.5],
        rain: 0.2,
        winter_cooling: 6.0,
        larch: 0.0,
    },
    // Steppe
    ZoneClimate {
        art: ZoneArt {
            forest: [0.22, 0.2, 0.5, 0.08],
            soil: [0.0, 0.06, 0.0, 1.0],
            sward: [0.58, 0.56, 0.34, 0.65],
            bare: [0.58, 0.52, 0.4, 0.4],
            canopy: [1.05, 1.03, 0.86, 0.2],
            wet: [0.42, 0.46, 0.27, 0.0],
            landforms: [0.0, 0.05, 0.0, 0.04],
            pavement: [0.5, 0.46, 0.4, 0.0],
            gravel: [0.6, 0.55, 0.45, 0.25],
            pan: [0.76, 0.73, 0.66, 0.6],
        },
        herb: [
            [0.92, 0.86, 0.76],
            [0.86, 1.14, 0.82],
            [1.06, 0.98, 0.84],
            [1.04, 0.94, 0.8],
        ],
        leaf: [0.0, 0.6, 1.0, 0.7],
        wet: [1.0; 4],
        thaw: [0.0; 4],
        rain: 0.3,
        winter_cooling: 6.0,
        larch: 0.0,
    },
    // Desert
    ZoneClimate {
        art: ZoneArt {
            forest: [0.12, 0.0, 1.0, 0.0],
            soil: [0.25, 0.55, -0.2, 0.12],
            sward: [0.66, 0.6, 0.46, 0.7],
            bare: [0.77, 0.69, 0.55, 0.82],
            canopy: [1.0, 1.06, 0.86, 0.0],
            wet: [0.3, 0.4, 0.2, 0.0],
            landforms: [0.45, 0.3, 0.06, 0.03],
            pavement: [0.36, 0.31, 0.27, 0.0],
            gravel: [0.69, 0.61, 0.48, 0.8],
            pan: [0.85, 0.81, 0.72, 1.0],
        },
        herb: [
            [0.9, 0.9, 0.92],
            [0.96, 1.02, 0.9],
            [1.08, 1.0, 0.88],
            [1.02, 0.97, 0.9],
        ],
        leaf: [0.9, 1.0, 1.0, 0.95],
        wet: [1.0; 4],
        thaw: [0.0; 4],
        rain: 0.0,
        winter_cooling: 0.0,
        larch: 0.0,
    },
    // Savanna
    ZoneClimate {
        art: ZoneArt {
            forest: [0.42, 0.0, 1.0, 0.1],
            soil: [0.0, 0.1, 0.0, 1.0],
            sward: [0.72, 0.61, 0.33, 0.8],
            bare: [0.67, 0.46, 0.31, 0.5],
            canopy: [1.1, 1.05, 0.76, 0.6],
            wet: [0.36, 0.42, 0.22, 0.0],
            landforms: [0.0, 0.0, 0.05, 0.02],
            pavement: [0.45, 0.32, 0.24, 0.0],
            gravel: [0.6, 0.44, 0.32, 0.3],
            pan: [0.74, 0.67, 0.55, 0.12],
        },
        herb: [
            [1.12, 1.0, 0.74],
            [1.04, 1.02, 0.8],
            [0.72, 1.14, 0.74],
            [0.92, 1.08, 0.78],
        ],
        leaf: [0.3, 0.55, 1.0, 0.8],
        wet: [0.2, 0.6, 1.6, 1.1],
        thaw: [0.0; 4],
        rain: 0.95,
        winter_cooling: 0.0,
        larch: 0.0,
    },
    // Tropical
    ZoneClimate {
        art: ZoneArt {
            forest: [1.0, 0.0, 1.0, 0.55],
            soil: [0.0, 0.0, 0.1, 1.0],
            sward: [0.22, 0.37, 0.14, 0.45],
            bare: [0.52, 0.34, 0.23, 0.4],
            canopy: [0.86, 1.1, 0.86, 0.1],
            wet: [0.36, 0.56, 0.24, 0.0],
            landforms: [0.0, 0.0, 0.0, 0.0],
            pavement: [0.45, 0.3, 0.22, 0.0],
            gravel: [0.5, 0.4, 0.3, 0.0],
            pan: [0.8, 0.78, 0.72, 0.0],
        },
        herb: [
            [1.1, 1.02, 0.82],
            [1.0, 1.02, 0.96],
            [0.92, 1.06, 0.92],
            [0.96, 1.04, 0.94],
        ],
        leaf: [0.85, 0.95, 1.0, 1.0],
        wet: [0.7, 0.9, 1.3, 1.2],
        thaw: [0.0; 4],
        rain: 0.45,
        winter_cooling: 0.0,
        larch: 0.0,
    },
    // Wetland
    ZoneClimate {
        art: ZoneArt {
            forest: [0.55, 0.08, 0.7, 1.0],
            soil: [-0.4, 0.0, 0.45, 1.0],
            sward: [0.31, 0.38, 0.2, 0.45],
            bare: [0.23, 0.21, 0.15, 0.5],
            canopy: [1.0, 1.02, 0.9, 0.2],
            wet: [0.3, 0.29, 0.18, 0.0],
            landforms: [0.0, 0.0, 0.0, 0.0],
            pavement: [0.4, 0.38, 0.34, 0.0],
            gravel: [0.45, 0.42, 0.36, 0.0],
            pan: [0.8, 0.78, 0.72, 0.0],
        },
        herb: [
            [0.92, 0.84, 0.7],
            [0.92, 1.14, 0.9],
            [0.96, 1.07, 0.92],
            [1.08, 0.95, 0.74],
        ],
        leaf: [0.0, 0.62, 1.0, 0.85],
        wet: [0.9, 1.35, 0.75, 1.0],
        thaw: [0.0, 5.3, 0.0, 3.0],
        rain: 0.0,
        winter_cooling: 2.0,
        larch: 0.0,
    },
];

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn year_wraps_and_interpolates_edits() {
        let calendar = SeasonCalendar {
            leaf_winter: Some(0.8),
            thaw_autumn: Some(-6.0),
            winter_cold: Some(-8.0),
            greenery: Some(0.0),
            ..SeasonCalendar::default()
        };
        let season = Season::surface(0.875, Some(ClimateZone::Savanna), calendar);
        assert_eq!(season.broadleaf, 0.8);
        assert_eq!(season.thaw, -3.0);
        assert_eq!(season.winter_cooling, 8.0);
        assert_eq!(season.herb, [1.0; 3]);
        assert_eq!(Season::new(1.0).herb, Season::new(0.0).herb);
    }

    #[test]
    fn every_surface_zone_bakes_deterministically_at_both_solstices() {
        use super::super::{HeightEncoding, MaterialRecipe, MaterialSourceBuilder, TileRequest};
        use serde_json::{Value, json};

        let mut builder = MaterialSourceBuilder::new(
            0.0,
            0.0,
            600.0,
            20,
            (0..400).map(|i| (i / 20) as f32 * 0.7 + 4.0).collect(),
        )
        .unwrap();
        builder
            .set_byte_raster(
                "forest",
                0.0,
                0.0,
                600.0,
                20,
                [145, 100, 98, 128].repeat(400),
            )
            .unwrap();
        let source = builder.register(1, None).unwrap();
        let initial: Value = serde_json::from_str(include_str!("contract_fixture.json")).unwrap();
        let mut colors = std::collections::BTreeSet::new();
        for zone in [
            "temperate",
            "mediterranean",
            "continental",
            "nordic",
            "alpine",
            "arctic",
            "steppe",
            "desert",
            "savanna",
            "tropical",
            "wetland",
        ] {
            for date in [0.0, 0.5] {
                let mut recipe = initial["physical"].clone();
                recipe["terrain"] = json!({"kind": "surface", "zone": zone});
                recipe["climate"]["date"] = json!(date);
                let recipe: MaterialRecipe = serde_json::from_value(recipe).unwrap();
                let configured = source
                    .configure(
                        recipe,
                        HeightEncoding {
                            min: 0.0,
                            span: 120.0,
                        },
                    )
                    .unwrap();
                let request = TileRequest {
                    source_handle: 1,
                    material_identity: configured.material_identity(),
                    request_id: 1,
                    level: 1,
                    signed_pixel_origin: [10, 10],
                    interior_size: 16,
                    gutter: 3,
                    metres_per_texel: 6.0,
                };
                let serial = configured.bake_tile(request, &[], false, || false).unwrap();
                let rayon = configured.bake_tile(request, &[], true, || false).unwrap();
                assert_eq!(serial.bytes, rayon.bytes, "{zone} {date}");
                if date > 0.0 {
                    colors.insert(
                        serial.bytes
                            [..usize::from(request.interior_size + 2 * request.gutter).pow(2) * 4]
                            .to_vec(),
                    );
                }
            }
        }
        assert_eq!(colors.len(), 11);
    }
}
