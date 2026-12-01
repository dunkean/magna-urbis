use serde::{Deserialize, Serialize};

use super::{
    Color, ConfiguredMaterial, ForestField, HeightPyramid, MaterialError, MaterialSample, Point,
    ScalarGrid, Tile, hillshade, hypsometry, mix_color,
    planes::write_rows,
    smooth,
    symbols::{WoodCell, texture},
};

pub use super::symbols::{WoodDrawing, WoodSymbols};

pub(super) const VERSION: &str = "paper/1";

#[derive(Clone, Debug, Deserialize, Serialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct PaperRecipe {
    pub seed: u32,
    pub color: Color,
    pub ramp: Vec<hypsometry::RampStop>,
    /// Datum and ceiling of the retained terrain used by the display ramp.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub height_range: Option<[f32; 2]>,
    pub shade: f32,
    pub grain: f32,
    pub elevation: bool,
    pub hatch: Option<Hatch>,
    pub symbols: Option<WoodSymbols>,
    pub cavern: Option<CavernInk>,
}

#[derive(Clone, Debug, Deserialize, Serialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Hatch {
    pub amount: f32,
    pub ink: Color,
}

#[derive(Clone, Debug, Deserialize, Serialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct CavernInk {
    pub color: Color,
    pub minerals: Minerals,
}

#[derive(Clone, Copy, Debug, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub enum Minerals {
    Natural,
    Blue,
    None,
}

impl PaperRecipe {
    pub(super) fn validated(&self) -> Result<Self, MaterialError> {
        use hypsometry::unit_value;
        if !self.color.into_iter().all(unit_value)
            || !hypsometry::valid(&self.ramp)
            || self
                .height_range
                .is_some_and(|[min, max]| !min.is_finite() || !max.is_finite() || min > max)
            || !(0.0..=2.0).contains(&self.shade)
            || !unit_value(self.grain)
            || self.hatch.as_ref().is_some_and(|hatch| {
                !unit_value(hatch.amount) || !hatch.ink.into_iter().all(unit_value)
            })
            || self
                .symbols
                .as_ref()
                .is_some_and(|symbols| !symbols.valid())
            || self
                .cavern
                .as_ref()
                .is_some_and(|cave| !cave.color.into_iter().all(unit_value))
        {
            return Err(MaterialError::InvalidRecipe);
        }
        let mut recipe = self.clone();
        recipe.canonicalize();
        Ok(recipe)
    }

    pub(super) fn canonicalize(&mut self) {
        if self.ramp.is_empty() {
            self.height_range = None;
        }
        if self.hatch.as_ref().is_some_and(|hatch| hatch.amount == 0.0) {
            self.hatch = None;
        }
        if self.grain == 0.0 && self.symbols.is_none() && self.cavern.is_none() {
            self.seed = 0;
        }
    }

    fn albedo(&self, source: &PaperInputs<'_>, height: f32) -> Color {
        let min = if self.elevation && source.coast.is_none() {
            source.height_range[0]
        } else {
            source.height_range[0].max(0.0)
        };
        let t = ((height - min) / (source.height_range[1] - min).max(1.0)).clamp(0.0, 1.0);
        let t = if self.elevation {
            if source.coast.is_some() {
                // The first stop is the deep elevation blue, reserved for the sea.
                self.ramp
                    .get(1)
                    .map_or(t, |stop| super::mix(stop.0, 1.0, t))
            } else {
                t
            }
        } else {
            t.powf(0.85)
        };
        hypsometry::color_at(&self.ramp, self.color, t)
    }
}

pub(super) struct PaperInputs<'a> {
    pub height: &'a HeightPyramid,
    pub height_range: [f32; 2],
    pub width: f32,
    pub coast: Option<ScalarGrid<'a>>,
    pub forest: Option<&'a ForestField>,
    pub cave: Option<ScalarGrid<'a>>,
}

impl ConfiguredMaterial {
    pub(super) fn bake_paper(
        &self,
        recipe: &PaperRecipe,
        tile: Tile,
        parallel: bool,
        cancelled: impl Fn() -> bool + Sync,
    ) -> Result<Vec<u8>, MaterialError> {
        let source = self.source.paper(recipe);
        let fp = tile.metres_per_pixel;
        let relief = hillshade::PaperRelief::new(source.height, fp);
        let grain = (source.width / 1024.0).max(0.4);
        let period = (source.width / 250.0).max(5.0);
        let stride = tile.size * tile.size * 4;
        let mut bytes = vec![0; stride * 3];
        let (albedo, rest) = bytes.split_at_mut(stride);
        let (normals, masks) = rest.split_at_mut(stride);
        write_rows(
            [albedo, normals, masks],
            tile,
            self.encoding,
            parallel,
            cancelled,
            |world, cache: &mut WoodCell| {
                let mut sample = MaterialSample {
                    albedo: recipe.color,
                    ..MaterialSample::default()
                };
                if !source.height.contains(world) {
                    return sample;
                }
                let land = source.coast.as_ref().map_or(1.0, |coast| {
                    (0.5 - coast.sample(world) / fp).clamp(0.0, 1.0)
                });
                if land == 0.0 {
                    sample.height = relief.height(world);
                    return sample;
                }
                let gradient = if recipe.shade > 0.0 || recipe.hatch.is_some() {
                    let surface = relief.sample(world);
                    sample.height = surface.height;
                    sample.normal = hillshade::normal(surface.gradient, recipe.shade);
                    surface.gradient
                } else {
                    sample.height = relief.height(world);
                    [0.0; 2]
                };
                if !recipe.ramp.is_empty() {
                    sample.albedo = recipe.albedo(&source, sample.height);
                }
                if recipe.grain > 0.0 && fp < grain * 3.0 {
                    let strength = recipe.grain * (1.0 - smooth(grain, grain * 3.0, fp));
                    let fleck = 2.0 * texture(world, grain, recipe.seed) - 1.0;
                    sample.albedo = sample
                        .albedo
                        .map(|channel| channel * (1.0 + strength * fleck));
                }
                if let Some(hatch) = &recipe.hatch {
                    sample.albedo = hatch.paint(sample.albedo, world, gradient, fp, period);
                }
                if let (Some(symbols), Some(forest)) = (&recipe.symbols, source.forest) {
                    sample.albedo =
                        symbols.paint(sample.albedo, forest, world, fp, recipe.seed, cache);
                }
                if let (Some(ink), Some(cave)) = (&recipe.cavern, &source.cave) {
                    let rock = smooth(0.42, 0.58, cave.sample(world));
                    if rock > 0.0 {
                        sample.albedo =
                            mix_color(sample.albedo, ink.rock(world, fp, recipe.seed), rock);
                        sample.normal =
                            super::unit(mix_color(sample.normal, [0.0, 0.0, 1.0], rock));
                    }
                }
                if land < 1.0 {
                    sample.albedo = mix_color(recipe.color, sample.albedo, land);
                    sample.normal = super::unit(mix_color([0.0, 0.0, 1.0], sample.normal, land));
                }
                sample
            },
        )?;
        Ok(bytes)
    }
}

impl Hatch {
    fn paint(
        &self,
        color: Color,
        [east, south]: Point,
        [x, y]: Point,
        fp: f32,
        period: f32,
    ) -> Color {
        // The conventional north-west engraving direction is fixed to the sheet.
        let lee = (-(east + south) * 0.707).max(0.0);
        let density = smooth(0.04, 0.38, lee);
        if density == 0.0 {
            return color;
        }
        let width = 0.12 + 0.24 * density;
        let line = hatch_line((x + y) / period, width, fp / period);
        let cross = hatch_line((x - y) / period, width * 0.8, fp / period);
        let ink = self.amount * (line * density * 0.65 + cross * smooth(0.52, 1.0, density) * 0.25);
        mix_color(color, self.ink, ink)
    }
}

fn hatch_line(phase: f32, width: f32, footprint: f32) -> f32 {
    let footprint = footprint.max(0.001);
    let integral = |x: f32| width * x.floor() + (x - x.floor()).min(width);
    let phase = phase.rem_euclid(1.0);
    ((integral(phase + 0.5 * footprint) - integral(phase - 0.5 * footprint)) / footprint)
        .clamp(0.0, 1.0)
}

impl CavernInk {
    fn rock(&self, world: Point, fp: f32, seed: u32) -> Color {
        let noise = |scale, salt| {
            let detail = 1.0 - smooth(0.6 * scale, 2.0 * scale, fp);
            (2.0 * texture(world, scale, seed ^ salt) - 1.0) * detail
        };
        let coarse = noise(240.0, 413);
        let fracture = 1.0 - noise(48.0, 419).abs();
        let seam = noise(13.0, 421);
        let brightness = (coarse * 5.0 + fracture * 12.0 + seam * 9.0) / 255.0;
        let bed = noise(310.0, 431);
        let flecks = noise(120.0, 433);
        let minerals = match self.minerals {
            Minerals::Natural => [bed * 5.0 - flecks, flecks * 2.0, -bed * 4.0 + flecks * 2.0],
            Minerals::Blue => [-bed, bed, 3.0 * bed],
            Minerals::None => [0.0; 3],
        };
        std::array::from_fn(|i| {
            (self.color[i] + brightness + minerals[i] / 255.0).clamp(7.0 / 255.0, 48.0 / 255.0)
        })
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::material::{
        HeightEncoding, MaterialRecipe, MaterialSourceBuilder, SourceIdentity, TileRequest,
    };

    const ENCODING: HeightEncoding = HeightEncoding {
        min: -10.0,
        span: 300.0,
    };

    fn recipe() -> MaterialRecipe {
        serde_json::from_str(
            r#"{
                "schemaVersion": 1, "kind": "paper",
                "paper": {
                    "seed": 71, "color": [0.9, 0.8, 0.7],
                    "ramp": [[0, [0.9, 0.8, 0.7]], [1, [0.6, 0.5, 0.4]]],
                    "shade": 0.8, "grain": 0.1, "elevation": false,
                    "hatch": {"amount": 0.9, "ink": [0.2, 0.17, 0.14]},
                    "symbols": {
                        "fill": [0.5, 0.6, 0.4], "ink": [0.3, 0.4, 0.2], "wash": [0.4, 0.5, 0.3], "washOpacity": 0.7, "density": 0.5,
                        "leaf": 0.8, "autumn": 0.3, "snow": 0.2, "spring": 0.1, "conifer": 0.1, "palm": 0, "larch": 0
                    },
                    "cavern": {"color": [0.063, 0.098, 0.137], "minerals": "blue"}
                }
            }"#,
        )
        .unwrap()
    }

    fn configured(recipe: MaterialRecipe) -> ConfiguredMaterial {
        let heights = (0..256).map(|i| (16 - i % 16) as f32 * 4.0).collect();
        let mut source = MaterialSourceBuilder::new(0.0, 0.0, 96.0, 16, heights).unwrap();
        source
            .set_byte_raster(
                "occupation",
                0.0,
                0.0,
                96.0,
                16,
                [40, 190, 6, 255].repeat(256),
            )
            .unwrap();
        let cave = (0..256)
            .map(|i| if i % 16 >= 8 { 255 } else { 0 })
            .collect();
        source
            .set_byte_raster("cave", 0.0, 0.0, 96.0, 16, cave)
            .unwrap();
        source
            .register(
                1,
                Some(SourceIdentity {
                    world: "paper".into(),
                    products: "board".into(),
                }),
            )
            .unwrap()
            .configure(recipe, ENCODING)
            .unwrap()
    }

    fn request(configured: &ConfiguredMaterial, x: i32) -> TileRequest {
        TileRequest {
            source_handle: 1,
            material_identity: configured.material_identity(),
            request_id: 1,
            level: 1,
            signed_pixel_origin: [x, 18],
            interior_size: 24,
            gutter: 3,
            metres_per_texel: 1.0,
        }
    }

    #[test]
    fn paper_planes_match_across_workers_and_overlapping_gutters() {
        check_gutters(recipe());
    }

    #[test]
    fn scalloped_woods_match_across_workers_and_overlapping_gutters() {
        let mut engraving = recipe();
        if let MaterialRecipe::Paper { paper, .. } = &mut engraving {
            let symbols = paper.symbols.as_mut().unwrap();
            symbols.density = 1.0;
            symbols.drawing = Some(WoodDrawing::Scalloped);
        }
        check_gutters(engraving);
    }

    fn check_gutters(recipe: MaterialRecipe) {
        let configured = configured(recipe);
        let left = request(&configured, 24);
        let serial = configured.bake_tile(left, &[], false, || false).unwrap();
        let parallel = configured.bake_tile(left, &[], true, || false).unwrap();
        assert_eq!(serial.bytes, parallel.bytes);
        let right = configured
            .bake_tile(request(&configured, 48), &[], true, || false)
            .unwrap();
        let side = 30;
        for plane in 0..3 {
            for y in 0..side {
                let i = (plane * side * side + y * side) * 4;
                assert_eq!(
                    &serial.bytes[i + 24 * 4..i + 30 * 4],
                    &right.bytes[i..i + 6 * 4]
                );
            }
        }
        let floor = &serial.bytes[(15 * side + 12) * 4..][..3];
        let rock = &right.bytes[(15 * side + 15) * 4..][..3];
        assert!(
            rock.iter().all(|&channel| channel <= 48) && rock[2] > rock[0],
            "{rock:?}"
        );
        assert!(
            floor
                .iter()
                .zip(rock)
                .any(|(&floor, &rock)| floor > rock + 8),
            "floor {floor:?}, rock {rock:?}"
        );
    }

    #[test]
    fn replay_capsules_do_not_affect_paper_cache_or_tiles() {
        let configured = configured(recipe());
        let tile = request(&configured, 24);
        let uncluttered = configured.tile_cache_key(tile, &[]).unwrap();
        let with_river = configured.tile_cache_key(tile, &[[1.0; 12]]).unwrap();
        assert!(uncluttered.is_some());
        assert_eq!(uncluttered, with_river);
        assert_eq!(
            configured
                .bake_tile(tile, &[], false, || false)
                .unwrap()
                .bytes,
            configured
                .bake_tile(tile, &[[1.0; 12]], false, || false)
                .unwrap()
                .bytes
        );
    }

    #[test]
    fn elevation_preserves_sea_height_under_the_diagnostic_sheet() {
        let height = (0..256).map(|i| 32.0 - 4.0 * (i % 16) as f32).collect();
        let coast = (0..256).map(|i| 4.0 * (i % 16) as f32 - 30.0).collect();
        let mut source = MaterialSourceBuilder::new(0.0, 0.0, 96.0, 16, height).unwrap();
        source
            .set_float_raster("coast", 0.0, 0.0, 96.0, 16, coast)
            .unwrap();
        let recipe: MaterialRecipe = serde_json::from_str(
            r#"{"schemaVersion":1,"kind":"paper","paper":{
                "seed":0,"color":[0,0.125,0.375],
                "ramp":[[0,[0,0.125,0.375]],[0.2,[0,0.6,0.3]],[1,[1,1,1]]],
                "shade":0,"grain":0,"elevation":true
            }}"#,
        )
        .unwrap();
        let source = source.register(1, None).unwrap();
        let configured = source.configure(recipe.clone(), ENCODING).unwrap();
        let land = configured
            .bake_tile(request(&configured, 16), &[], false, || false)
            .unwrap();
        let sea = configured
            .bake_tile(request(&configured, 56), &[], false, || false)
            .unwrap();
        let pixel = 4 * (30 * 15 + 15);
        assert_ne!(&land.bytes[pixel..pixel + 3], [0, 32, 96]);
        assert_eq!(&sea.bytes[pixel..pixel + 3], [0, 32, 96]);
        let h = 30 * 30 * 4 + pixel + 2;
        assert!(sea.bytes[h..h + 2] < land.bytes[h..h + 2]);

        let MaterialRecipe::Paper {
            mut paper,
            schema_version,
        } = recipe
        else {
            unreachable!();
        };
        paper.height_range = Some([-30.0, 100.0]);
        let full_range = source
            .configure(
                MaterialRecipe::Paper {
                    paper,
                    schema_version,
                },
                ENCODING,
            )
            .unwrap();
        let shaded = full_range
            .bake_tile(request(&full_range, 16), &[], false, || false)
            .unwrap();
        assert!(shaded.bytes[pixel] < land.bytes[pixel]);
        assert_eq!(&shaded.bytes[h..h + 2], &land.bytes[h..h + 2]);
    }

    #[test]
    fn inactive_hatch_and_seed_share_the_same_flat_paper_identity() {
        let recipe = |seed, inactive_hatch: bool| MaterialRecipe::Paper {
            schema_version: 1,
            paper: PaperRecipe {
                color: [0.9; 3],
                seed,
                ramp: vec![],
                height_range: None,
                grain: 0.0,
                shade: 0.0,
                elevation: false,
                hatch: inactive_hatch.then_some(Hatch {
                    amount: 0.0,
                    ink: [0.5; 3],
                }),
                symbols: None,
                cavern: None,
            },
        };
        let flat = configured(recipe(7, false));
        let equivalent = configured(recipe(19, true));
        assert_eq!(flat.material_identity(), equivalent.material_identity());
        let sample = flat
            .bake_tile(request(&flat, 24), &[], false, || false)
            .unwrap();
        assert!(
            sample.bytes[..30 * 30 * 4]
                .chunks_exact(4)
                .all(|p| p == [230, 230, 230, 0])
        );
        assert_ne!(
            sample.bytes[30 * 30 * 4 + 2],
            sample.bytes[30 * 30 * 4 + 29 * 4 + 2]
        );
    }
}
