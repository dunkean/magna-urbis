use magna_urbis_core::satellite::{
    ForestField, HeightEncoding, HeightPyramid, LandInputs, MaterialPlanes, ScalarGrid, ShoreRing,
    Tile, bake_water_tile,
    water::{
        FreshWaterPalette, InlandWater, RiverTile, WaterClimate, WaterGrid, WaterInputs,
        WaterMaterial,
    },
};
use serde::Deserialize;
use wasm_bindgen::prelude::*;

struct Grid<T> {
    origin: [f32; 2],
    width: f32,
    n: usize,
    data: Vec<T>,
}

impl<T: Copy> Grid<T> {
    fn water(&self) -> WaterGrid<'_, T> {
        WaterGrid::new(
            self.origin,
            [self.n; 2],
            self.width / self.n as f32,
            &self.data,
        )
    }

    fn with_data<U>(&self, data: Vec<U>) -> Grid<U> {
        Grid {
            origin: self.origin,
            width: self.width,
            n: self.n,
            data,
        }
    }
}

impl Grid<f32> {
    fn scalar(&self) -> ScalarGrid<'_> {
        ScalarGrid::new(self.origin, self.width, self.n, &self.data)
    }
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct Look {
    seed: u32,
    temperature: f32,
    rainfall: f32,
    date: f32,
    height_min: f32,
    height_span: f32,
    water: bool,
    lakes: bool,
    waves: f32,
    cold_offset: f32,
    thaw: f32,
    sea_ice: Option<f32>,
    lake_drawdown: f32,
    river_mouths: bool,
    procedural_lake_shore: bool,
    fresh: [f32; 4],
    reach: [f32; 3],
    bed: [f32; 3],
}

#[wasm_bindgen]
pub struct SatelliteMaterialSource {
    origin: [f32; 2],
    width: f32,
    height: HeightPyramid,
    shore: Option<Grid<[f32; 4]>>,
    coast: Option<Grid<f32>>,
    coast_cells: Option<Grid<f32>>,
    lake: Option<Grid<[f32; 2]>>,
    lake_paint: Option<Grid<[u8; 4]>>,
    lake_land: Option<Grid<f32>>,
    forest: Option<ForestField>,
    look: Option<Look>,
}

fn grid_size(width: f32, n: usize, channels: usize, len: usize) -> Result<(), JsValue> {
    if width.is_finite()
        && width > 0.0
        && n > 0
        && n.checked_mul(n).and_then(|area| area.checked_mul(channels)) == Some(len)
    {
        Ok(())
    } else {
        Err(JsValue::from_str("Invalid Satellite material grid"))
    }
}

#[wasm_bindgen]
impl SatelliteMaterialSource {
    #[wasm_bindgen(constructor)]
    pub fn new(x: f32, y: f32, width: f32, n: usize, height: Vec<f32>) -> Result<Self, JsValue> {
        grid_size(width, n, 1, height.len())?;
        Ok(Self {
            origin: [x, y],
            width,
            height: HeightPyramid::new([x, y], width, n, height),
            shore: None,
            coast: None,
            coast_cells: None,
            lake: None,
            lake_paint: None,
            lake_land: None,
            forest: None,
            look: None,
        })
    }

    pub fn set_float_raster(
        &mut self,
        kind: &str,
        x: f32,
        y: f32,
        width: f32,
        n: usize,
        data: Vec<f32>,
    ) -> Result<(), JsValue> {
        let origin = [x, y];
        grid_size(width, n, if kind == "coast" { 1 } else { 2 }, data.len())?;
        match kind {
            "shore" => {
                self.shore = Some(Grid {
                    origin,
                    width,
                    n,
                    data: data
                        .chunks_exact(2)
                        .map(|p| [p[0], p[1], 0.0, 0.0])
                        .collect(),
                })
            }
            "lake" => {
                self.lake = Some(Grid {
                    origin,
                    width,
                    n,
                    data: data.chunks_exact(2).map(|p| [p[0], p[1]]).collect(),
                })
            }
            "coast" => {
                let cells_per_metre = n as f32 / width;
                self.coast_cells = Some(Grid {
                    origin,
                    width,
                    n,
                    data: data.iter().map(|m| m * cells_per_metre).collect(),
                });
                self.coast = Some(Grid {
                    origin,
                    width,
                    n,
                    data,
                });
            }
            _ => return Err(JsValue::from_str("Unknown Satellite float raster")),
        }
        Ok(())
    }

    pub fn set_byte_raster(
        &mut self,
        kind: &str,
        x: f32,
        y: f32,
        width: f32,
        n: usize,
        data: Vec<u8>,
    ) -> Result<(), JsValue> {
        let origin = [x, y];
        grid_size(
            width,
            n,
            if matches!(kind, "beach" | "lakeCoverage") {
                1
            } else {
                4
            },
            data.len(),
        )?;
        match kind {
            "lakeCoverage" => {
                let coverage = Grid {
                    origin,
                    width,
                    n,
                    data,
                };
                self.lake_land = Some(
                    coverage.with_data(
                        coverage
                            .data
                            .iter()
                            .map(|&a| f32::from(a) / 255.0)
                            .collect(),
                    ),
                );
                self.lake_paint = Some(
                    coverage.with_data(
                        coverage
                            .data
                            .iter()
                            .map(|&a| {
                                [
                                    0,
                                    (f32::from(a) * 0.30).round() as u8,
                                    (f32::from(a) * 0.36).round() as u8,
                                    a,
                                ]
                            })
                            .collect(),
                    ),
                );
            }
            "forest" | "occupation" | "landDetail" => {
                let field = self
                    .forest
                    .take()
                    .unwrap_or_else(|| ForestField::land_only(self.origin, self.width));
                self.forest = Some(match kind {
                    "forest" => field.with_stands(origin, width, n, &data),
                    "occupation" => field.with_occupation(origin, width, n, &data),
                    _ => field.with_land_detail(origin, width, n, &data),
                });
            }
            "bank" => self.forest = self.forest.take().map(|field| field.with_bank(&data)),
            "beach" => {
                self.forest = self
                    .forest
                    .take()
                    .map(|field| field.with_beach(origin, width, n, data))
            }
            _ => return Err(JsValue::from_str("Unknown Satellite byte raster")),
        }
        Ok(())
    }

    pub fn set_material(&mut self, json: &str) -> Result<(), JsValue> {
        let look: Look =
            serde_json::from_str(json).map_err(|error| JsValue::from_str(&error.to_string()))?;
        self.look = Some(look);
        Ok(())
    }

    pub fn bake(
        &self,
        x: i32,
        y: i32,
        size: usize,
        metres_per_pixel: f32,
        river_capsules: &[f32],
    ) -> Result<Vec<u8>, JsValue> {
        let look = self
            .look
            .as_ref()
            .ok_or_else(|| JsValue::from_str("Satellite material is not configured"))?;
        if size == 0 || size > 1024 || !metres_per_pixel.is_finite() || metres_per_pixel <= 0.0 {
            return Err(JsValue::from_str("Invalid Satellite tile address"));
        }
        let tile = Tile {
            origin: self.origin,
            pixel_origin: [x, y],
            metres_per_pixel,
            size,
        };
        let (records, remainder) = river_capsules.as_chunks();
        if !remainder.is_empty() {
            return Err(JsValue::from_str("Invalid Satellite river capsule list"));
        }
        let rivers = RiverTile::new(tile, records);
        let encoding = HeightEncoding {
            min: look.height_min,
            span: look.height_span,
        };
        let land = LandInputs {
            height: &self.height,
            shore: self
                .shore
                .as_ref()
                .map(|s| ShoreRing::new(s.origin, s.width, s.n, &s.data)),
            coast_distance: self.coast_cells.as_ref().map(Grid::scalar),
            inland_water: self
                .lake_land
                .as_ref()
                .filter(|_| look.water && look.lakes)
                .map(Grid::scalar),
            bank_ribbon: None,
            forest: self.forest.as_ref(),
            seed: look.seed,
            temperature: look.temperature,
            rainfall: look.rainfall,
            season: look.date,
        };
        let water = WaterMaterial::new(WaterInputs {
            seed: look.seed,
            visible: look.water,
            coastal: self.coast.is_some(),
            coast_distance: self.coast.as_ref().map(Grid::water),
            coast_waves: look.waves,
            inland: self
                .lake_paint
                .as_ref()
                .filter(|_| look.lakes)
                .map(|r| InlandWater::Painted(r.water())),
            lake: self.lake.as_ref().filter(|_| look.lakes).map(Grid::water),
            procedural_lake_shore: look.procedural_lake_shore,
            map_width: self.width,
            lake_drawdown: look.lake_drawdown,
            coarse: metres_per_pixel >= 16.0,
            palette: FreshWaterPalette {
                seasonal: look.fresh,
                reach: look.reach,
                bed: look.bed,
            },
            climate: WaterClimate {
                temperature: look.temperature,
                rainfall: look.rainfall,
                season: look.date,
                cold_offset: look.cold_offset,
                thaw: look.thaw,
                sea_ice: look.sea_ice,
            },
            ..WaterInputs::default()
        })
        .with_rivers(&rivers, look.river_mouths);
        let mut out = MaterialPlanes::new(size);
        bake_water_tile(
            &land,
            &water,
            tile,
            encoding,
            &mut out,
            cfg!(feature = "threads"),
        );
        let mut bytes = out.albedo_canopy;
        bytes.reserve(out.normal_height.len() + out.water_ice_snow_roughness.len());
        bytes.extend(out.normal_height);
        bytes.extend(out.water_ice_snow_roughness);
        Ok(bytes)
    }
}
