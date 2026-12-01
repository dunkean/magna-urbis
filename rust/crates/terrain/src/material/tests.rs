//! Coverage and GPU-replay tests for the Satellite material.

use super::forest::CrownCache;
use super::*;
use std::path::{Path, PathBuf};

const ENCODING: HeightEncoding = HeightEncoding {
    min: -50.0,
    span: 650.0,
};

fn synthetic<'a>(height: &'a HeightPyramid, forest: &'a ForestField) -> LandInputs<'a> {
    LandInputs {
        height,
        shore: None,
        bank_ribbon: None,
        coast_distance: None,
        inland_water: None,
        forest: Some(forest),
        seed: 33_439_031,
        temperature: 0.0,
        rainfall: 1000.0,
        season: 0.5,
    }
}

fn synthetic_fields() -> (HeightPyramid, ForestField) {
    let n = 16;
    let height = (0..n * n)
        .map(|i| 31.0 + (i % n) as f32 * 0.6 + (i / n) as f32 * 0.9)
        .collect();
    let forest = (0..n * n)
        .flat_map(|i| [if i % n < 8 { 200 } else { 40 }, 135, 14, 108])
        .collect::<Vec<_>>();
    (
        HeightPyramid::new([400.0, -300.0], 128.0, n, height),
        ForestField::new([400.0, -300.0], 128.0, n, &forest),
    )
}

fn bake(inputs: &LandInputs<'_>, tile: Tile, parallel: bool) -> MaterialPlanes {
    let mut planes = MaterialPlanes::new(tile.size);
    bake_land_tile(inputs, tile, ENCODING, &mut planes, parallel);
    planes
}

#[test]
fn season_and_rows_are_deterministic() {
    let (height, forest) = synthetic_fields();
    let mut inputs = synthetic(&height, &forest);
    let tile = Tile {
        origin: [401.13, -300.96],
        pixel_origin: [1, 2],
        metres_per_pixel: 1.87,
        size: 40,
    };
    let summer = bake(&inputs, tile, false);
    assert_eq!(summer, bake(&inputs, tile, false));
    assert_eq!(summer, bake(&inputs, tile, true));
    assert!(summer.albedo_canopy.chunks_exact(4).any(|p| p[3] > 128));
    for (i, relief) in summer.normal_height.chunks_exact(4).enumerate() {
        let height = u16::from_be_bytes([relief[2], relief[3]]) as f32 / 65535.0 * ENCODING.span
            + ENCODING.min;
        if summer.albedo_canopy[i * 4 + 3] > 230 && height > 50.0 {
            inputs.season = 0.0;
            let winter = bake(&inputs, tile, true);
            assert!(
                winter
                    .water_ice_snow_roughness
                    .chunks_exact(4)
                    .any(|p| p[2] > 192)
            );
            assert_ne!(summer.albedo_canopy, winter.albedo_canopy);
            assert_ne!(summer.normal_height, winter.normal_height);
            return;
        }
    }
    panic!("expected resolved crowns above the ground");
}

#[test]
fn overlapping_tiles_match_on_every_plane() {
    let (height, forest) = synthetic_fields();
    let mut inputs = synthetic(&height, &forest);
    inputs.season = 0.0;
    let left = Tile {
        origin: [400.44, -299.27],
        pixel_origin: [-2, 3],
        metres_per_pixel: 1.73,
        size: 28,
    };
    let right = Tile {
        pixel_origin: [24, 1],
        size: 33,
        ..left
    };
    let a = bake(&inputs, left, true);
    let b = bake(&inputs, right, false);
    for (pa, pb) in [
        (&a.albedo_canopy, &b.albedo_canopy),
        (&a.normal_height, &b.normal_height),
        (&a.water_ice_snow_roughness, &b.water_ice_snow_roughness),
    ] {
        for y in 0..left.size {
            let i = (y * left.size + 26) * 4;
            let j = ((y + 2) * right.size) * 4;
            assert_eq!(&pa[i..i + 8], &pb[j..j + 8], "overlap row {y}");
        }
    }
}

#[test]
fn holdings_keep_their_crop_and_seam_at_fit_without_forest() {
    let origin = [400.0, -300.0];
    let width = 128.0;
    let height = HeightPyramid::new(origin, width, 16, vec![40.0; 16 * 16]);
    let classes = [255, 0, 1, 255].repeat(16);
    let holdings: Vec<_> = (0..64)
        .flat_map(|i| [if i % 8 < 4 { 54 } else { 227 }, 255, 128, 255])
        .collect();
    let plain = ForestField::land_only(origin, width).with_occupation(origin, width, 4, &classes);
    let field = ForestField::land_only(origin, width)
        .with_occupation(origin, width, 4, &classes)
        .with_land_detail(origin, width, 8, &holdings);
    let mut inputs = synthetic(&height, &field);
    inputs.temperature = 11.0;
    inputs.rainfall = 800.0;
    let tile = Tile {
        origin,
        pixel_origin: [0, 0],
        metres_per_pixel: 6.0,
        size: 20,
    };
    let summer = bake(&inputs, tile, false);
    let at = |planes: &MaterialPlanes, tile: Tile, x: usize, y: usize| -> [u8; 4] {
        let i = (y * tile.size + x) * 4;
        planes.albedo_canopy[i..i + 4].try_into().unwrap()
    };
    let stubble = at(&summer, tile, 3, 5);
    let clover = at(&summer, tile, 15, 5);
    assert!(stubble[0] > clover[0] + 30, "{stubble:?}, {clover:?}");
    assert_eq!([stubble[3], clover[3]], [0, 0]);

    let overlapping = Tile {
        pixel_origin: [9, 3],
        size: 8,
        ..tile
    };
    let parallel = bake(&inputs, overlapping, true);
    for y in 0..overlapping.size {
        for x in 0..overlapping.size {
            assert_eq!(
                at(&summer, tile, x + 9, y + 3),
                at(&parallel, overlapping, x, y)
            );
        }
    }

    inputs.season = 0.0;
    let winter = bake(&inputs, tile, false);
    assert!(at(&winter, tile, 3, 5)[0] < stubble[0]);
    inputs.season = 0.5;
    inputs.forest = Some(&plain);
    let class_only = bake(&inputs, tile, false);
    assert!(at(&class_only, tile, 3, 5)[0] < stubble[0]);
    assert_ne!(class_only.albedo_canopy, summer.albedo_canopy);
}

#[test]
fn occupation_never_paints_through_forced_woods() {
    let (height, _) = synthetic_fields();
    let classes = [255, 255, 1, 255].repeat(16);
    let vacant = ForestField::land_only([400.0, -300.0], 128.0);
    let booked = ForestField::land_only([400.0, -300.0], 128.0).with_occupation(
        [400.0, -300.0],
        128.0,
        4,
        &classes,
    );
    let tile = Tile {
        origin: [400.0, -300.0],
        pixel_origin: [0, 0],
        metres_per_pixel: 6.0,
        size: 20,
    };
    assert_eq!(
        bake(&synthetic(&height, &vacant), tile, false),
        bake(&synthetic(&height, &booked), tile, true),
    );
}

#[derive(serde::Deserialize)]
#[serde(rename_all = "camelCase")]
struct Header {
    width: f32,
    n: usize,
    seed: i32,
    climate: Climate,
    ring_n: usize,
    ring_width: f32,
    ring_x: f32,
    ring_y: f32,
    coast_n: usize,
    coast_width: f32,
    coast_x: f32,
    coast_y: f32,
    bank_n: usize,
    forest_n: usize,
    map_pixels: usize,
    metres_per_pixel: f32,
}

#[derive(serde::Deserialize)]
struct Climate {
    temperature: f32,
    precipitation: f32,
}

struct Fixture {
    header: Header,
    height: HeightPyramid,
    coast: Vec<f32>,
    shore: Vec<[f32; 4]>,
    bank: Vec<f32>,
    water: Vec<f32>,
    forest: ForestField,
}

fn fixture_dir() -> PathBuf {
    std::env::var_os("SATELLITE_FIXTURE_DIR").map_or_else(
        || Path::new(env!("CARGO_MANIFEST_DIR")).join("../../../web/out/satellite-rust-vs-gpu"),
        PathBuf::from,
    )
}

fn read(directory: &Path, file: &str) -> Vec<u8> {
    let path = directory.join(file);
    std::fs::read(&path).unwrap_or_else(|e| panic!("{}: {e}", path.display()))
}

impl Fixture {
    fn load(directory: &Path) -> Self {
        let bytes = read(directory, "fixture.bin");
        let (prefix, data) = bytes.split_at(4);
        let size = u32::from_le_bytes(prefix.try_into().unwrap()) as usize;
        let (json, mut data) = data.split_at(size);
        let header: Header = serde_json::from_slice(json).expect("fixture header");
        let mut grid = |n: usize, channels: usize| {
            let (plane, rest) = data.split_at(n * n * channels * 4);
            data = rest;
            plane
                .chunks_exact(4)
                .map(|c| f32::from_le_bytes(c.try_into().unwrap()))
                .collect::<Vec<_>>()
        };
        let height = HeightPyramid::new([0.0; 2], header.width, header.n, grid(header.n, 1));
        let coast = grid(header.coast_n, 1);
        let shore = grid(header.ring_n, 4)
            .chunks_exact(4)
            .map(|c| c.try_into().unwrap())
            .collect();
        let bank = grid(header.bank_n, 1);
        let water = grid(header.map_pixels, 1);
        assert!(data.is_empty());
        let forest = ForestField::new(
            [0.0; 2],
            header.width,
            header.forest_n,
            &read(directory, "forest.rgba"),
        )
        .with_bank(&read(directory, "forest-bank.rgba"));
        Self {
            header,
            height,
            coast,
            shore,
            bank,
            water,
            forest,
        }
    }

    fn inputs(&self, forest: bool) -> LandInputs<'_> {
        let h = &self.header;
        LandInputs {
            height: &self.height,
            shore: Some(ShoreRing::new(
                [h.ring_x, h.ring_y],
                h.ring_width,
                h.ring_n,
                &self.shore,
            )),
            bank_ribbon: Some(ScalarGrid::new([0.0; 2], h.width, h.bank_n, &self.bank)),
            coast_distance: Some(ScalarGrid::new(
                [h.coast_x, h.coast_y],
                h.coast_width,
                h.coast_n,
                &self.coast,
            )),
            inland_water: Some(ScalarGrid::new(
                [0.0; 2],
                h.width,
                h.map_pixels,
                &self.water,
            )),
            forest: forest.then_some(&self.forest),
            seed: h.seed as u32,
            temperature: h.climate.temperature,
            rainfall: h.climate.precipitation,
            season: 0.5,
        }
    }
}

fn reference_render(inputs: &LandInputs<'_>, tile: Tile) -> Vec<u8> {
    let sampler = inputs.tile(tile);
    let mut cache = CrownCache::default();
    (0..tile.size)
        .flat_map(|y| (0..tile.size).map(move |x| (x, y)))
        .flat_map(|(x, y)| sampler.reference_pixel(tile.world(x, y), &mut cache))
        .collect()
}

fn compare(actual: &[u8], expected: &[u8]) -> ([f64; 3], [u8; 3], usize, usize) {
    assert_eq!(actual.len(), expected.len());
    let mut sum = [0_u64; 3];
    let mut max = [0_u8; 3];
    let (mut pixels, mut mask_mismatches) = (0, 0);
    for (a, b) in actual.chunks_exact(4).zip(expected.chunks_exact(4)) {
        mask_mismatches += usize::from(a[3] != b[3]);
        if a[3] > 0 && b[3] > 0 {
            pixels += 1;
            for c in 0..3 {
                let d = a[c].abs_diff(b[c]);
                sum[c] += u64::from(d);
                max[c] = max[c].max(d);
            }
        }
    }
    assert!(pixels > 0);
    (
        sum.map(|v| v as f64 / pixels as f64),
        max,
        pixels,
        mask_mismatches,
    )
}

#[test]
#[ignore = "requires the retained WebGL2 fixture in web/out/satellite-rust-vs-gpu"]
fn webgl_open_component_parity() {
    let dir = fixture_dir();
    let fixture = Fixture::load(&dir);
    let origin = [0.0; 2];
    let metres_per_pixel = fixture.header.metres_per_pixel;
    for (size, origin_y) in [(256, 256), (512, 0)] {
        let tile = Tile {
            size,
            metres_per_pixel,
            origin,
            pixel_origin: [0, origin_y],
        };
        let open = reference_render(&fixture.inputs(false), tile);
        let target = read(&dir, &format!("component-{size}.rgba"));
        let (mean, max, pixels, mismatch) = compare(&open, &target);
        eprintln!(
            "{size} open GPU comparison {pixels} px, mean {mean:?}, max {max:?}, masks {mismatch}"
        );
        assert_eq!(mismatch, 0);
        assert!(max.into_iter().all(|v| v <= 1));
        assert!(mean.into_iter().all(|v| v <= 0.04));

        let complete = reference_render(&fixture.inputs(true), tile);
        let full = read(&dir, &format!("gpu-{size}.rgba"));
        let (mean, max, pixels, _) = compare(&complete, &full);
        eprintln!("{size} full diagnostic comparison {pixels} px, mean {mean:?}, max {max:?}");
        if let Some(output) = std::env::var_os("SATELLITE_PARITY_OUT") {
            std::fs::write(
                Path::new(&output).join(format!("k1-lit-{size}.rgba")),
                complete,
            )
            .unwrap();
        }
    }
}

#[cfg(not(target_arch = "wasm32"))]
#[derive(serde::Deserialize)]
struct BoardHeader {
    planes: std::collections::BTreeMap<String, BoardGrid>,
    fit: BoardFit,
    seed: u32,
    temperature: f32,
    rainfall: f32,
    date: f32,
}

#[cfg(not(target_arch = "wasm32"))]
#[derive(serde::Deserialize)]
struct BoardFit {
    scale: f32,
}

#[cfg(not(target_arch = "wasm32"))]
#[derive(serde::Deserialize)]
struct BoardGrid {
    x: f32,
    y: f32,
    width: f32,
    n: usize,
}

#[cfg(not(target_arch = "wasm32"))]
impl BoardGrid {
    fn origin(&self) -> Point {
        [self.x, self.y]
    }
}

#[cfg(not(target_arch = "wasm32"))]
#[test]
#[ignore = "native measurement, requires the V2 board capture from k1-board-capture.mjs"]
fn native_fit_timing() {
    use std::{hint::black_box, time::Instant};

    let dir = fixture_dir().join("../rust-ground-pilot/k1-board");
    let header: BoardHeader = serde_json::from_slice(&read(&dir, "meta.json")).unwrap();
    let load = |name| read(&dir, &format!("{name}.bin"));
    let floats = |name| {
        load(name)
            .chunks_exact(4)
            .map(|p| f32::from_le_bytes(p.try_into().unwrap()))
            .collect::<Vec<_>>()
    };
    let geometry = &header.planes["height"];
    let height = HeightPyramid::new(
        geometry.origin(),
        geometry.width,
        geometry.n,
        floats("height"),
    );
    let forest_grid = &header.planes["forest"];
    let mut forest = ForestField::new(
        forest_grid.origin(),
        forest_grid.width,
        forest_grid.n,
        &load("forest"),
    );
    if header.planes.contains_key("bank") {
        forest = forest.with_bank(&load("bank"));
    }
    if let Some(grid) = header.planes.get("occupation") {
        forest = forest.with_occupation(grid.origin(), grid.width, grid.n, &load("occupation"));
    }
    if let Some(grid) = header.planes.get("beach") {
        forest = forest.with_beach(grid.origin(), grid.width, grid.n, load("beach"));
    }
    let shore = header.planes.get("shore").map(|grid| {
        let data = floats("shore")
            .chunks_exact(2)
            .map(|p| [p[0], p[1], 0.0, 0.0])
            .collect::<Vec<_>>();
        (grid, data)
    });
    let coast = header.planes.get("coast").map(|grid| {
        let data = floats("coast")
            .into_iter()
            .map(|m| m * grid.n as f32 / grid.width)
            .collect::<Vec<_>>();
        (grid, data)
    });
    let inland = header.planes.get("lakeCoverage").map(|grid| {
        let data = load("lakeCoverage")
            .into_iter()
            .map(|v| f32::from(v) / 255.0)
            .collect::<Vec<_>>();
        (grid, data)
    });
    let footprint = header.fit.scale.recip();
    let size = 256;
    let fit_pixels = (geometry.width * header.fit.scale).round() as usize;
    let side = fit_pixels.div_ceil(size);
    let pool_15 = rayon::ThreadPoolBuilder::new()
        .num_threads(15)
        .build()
        .unwrap();
    let pool_4 = rayon::ThreadPoolBuilder::new()
        .num_threads(4)
        .build()
        .unwrap();
    let mut planes = MaterialPlanes::new(size);
    for season in [header.date, 0.0] {
        let inputs = LandInputs {
            height: &height,
            shore: shore
                .as_ref()
                .map(|(g, v)| ShoreRing::new(g.origin(), g.width, g.n, v)),
            bank_ribbon: None,
            coast_distance: coast
                .as_ref()
                .map(|(g, v)| ScalarGrid::new(g.origin(), g.width, g.n, v)),
            inland_water: inland
                .as_ref()
                .map(|(g, v)| ScalarGrid::new(g.origin(), g.width, g.n, v)),
            forest: Some(&forest),
            seed: header.seed,
            temperature: header.temperature,
            rainfall: header.rainfall,
            season,
        };
        let sweep = |parallel, planes: &mut MaterialPlanes| {
            for y in 0..side {
                for x in 0..side {
                    let tile = Tile {
                        origin: geometry.origin(),
                        pixel_origin: [(x * size) as i32, (y * size) as i32],
                        metres_per_pixel: footprint,
                        size,
                    };
                    bake_land_tile(&inputs, tile, ENCODING, black_box(planes), parallel);
                }
            }
        };
        for (threads, pool) in [(1, None), (4, Some(&pool_4)), (15, Some(&pool_15))] {
            let mut measures = [0.0_f64; 4];
            for time in &mut measures {
                let start = Instant::now();
                match pool {
                    Some(pool) => pool.install(|| sweep(true, &mut planes)),
                    None => sweep(false, &mut planes),
                }
                *time = start.elapsed().as_secs_f64() * 1000.0;
            }
            measures.sort_by(f64::total_cmp);
            let median = 0.5 * (measures[1] + measures[2]);
            eprintln!(
                "season {season} threads {threads}: fit {fit_pixels}px / {side}x{side} tiles, median {median:.1} ms {measures:?}"
            );
        }
    }
}
