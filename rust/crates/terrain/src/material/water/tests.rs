use super::*;
use crate::material::{
    HeightEncoding, HeightPyramid, LandInputs, MaterialPlanes, Tile, bake_water_tile,
};
use serde::Deserialize;

fn styled_recipe(look: WaterLook, sea_in_material: bool) -> WaterRecipe {
    let mut recipe: WaterRecipe = serde_json::from_value(
        serde_json::from_str::<serde_json::Value>(include_str!("../contract_fixture.json"))
            .unwrap()["physical"]["water"]
            .clone(),
    )
    .unwrap();
    recipe.look = Some(look);
    recipe.sea_in_material = sea_in_material;
    recipe
}

fn authored_ramp() -> WaterRamp {
    WaterRamp {
        band_fraction: 0.02,
        stops: vec![
            (0.0, [0.2, 0.4, 0.3]),
            (0.5, [0.1, 0.5, 0.4]),
            (1.0, [0.0, 0.1, 0.3]),
        ],
    }
}

fn authored_ink() -> RiverInks {
    RiverInks {
        dry: [0.6, 0.3, 0.2],
        bed: [0.8, 0.5, 0.3],
        ice: [0.7, 0.85, 0.91],
        ice_line: [0.3, 0.5, 0.6],
    }
}

#[test]
fn painted_water_applies_authored_freshwater_and_leaves_sea_to_replay() {
    let recipe = styled_recipe(
        WaterLook::Painted {
            ramp: authored_ramp(),
            river: [0.71, 0.08, 0.52],
            ink: authored_ink(),
        },
        false,
    );
    let tile = Tile {
        origin: [0.0; 2],
        pixel_origin: [0; 2],
        size: 32,
        metres_per_pixel: 1.0,
    };
    let river = [[
        2.0, 10.0, 25.0, 10.0, 8.0, 8.0, 1.0, 1.0, 0.0, 0.0, 0.0, 0.0,
    ]];
    let rivers = recipe.rivers(tile, &river).unwrap();
    let material = WaterMaterial::new(WaterInputs {
        coastal: true,
        ..WaterInputs::default()
    })
    .with_recipe(&recipe)
    .with_rivers(&rivers, false);
    let base = MaterialSample {
        albedo: [0.4, 0.5, 0.3],
        ..MaterialSample::default()
    };
    let site = WaterSite {
        world: [12.0, 10.0],
        footprint: 1.0,
        height: 10.0,
        ..WaterSite::default()
    };
    let wet = apply(&material, site, base);
    let marine = apply(
        &material,
        WaterSite {
            height: -30.0,
            ..site
        },
        base,
    );
    assert_eq!(wet.liquid, 1.0);
    assert!(wet.albedo[0] > 0.65 && wet.albedo[1] < 0.1 && wet.albedo[2] > 0.47);
    assert_eq!(marine.albedo, base.albedo);
    assert_eq!([marine.liquid, marine.ice], [0.0; 2]);
}

#[test]
fn multiscale_reads_ramp_stops_and_paints_the_retained_ice() {
    let ramp = authored_ramp();
    assert_eq!(ramp.sample(60.0, 6000.0), [0.1, 0.5, 0.4]);
    let mid = ramp.sample(90.0, 6000.0);
    assert!(
        mid.into_iter()
            .zip([0.05, 0.3, 0.35])
            .all(|(a, b)| (a - b).abs() < 1e-6)
    );
    let ink = authored_ink();
    let recipe = styled_recipe(
        WaterLook::Multiscale {
            ramp,
            ink,
            lake_ice: None,
        },
        true,
    );
    let tile = Tile {
        origin: [0.0; 2],
        pixel_origin: [0; 2],
        size: 48,
        metres_per_pixel: 1.0,
    };
    let river = [[
        4.0, 20.0, 40.0, 20.0, 24.0, 24.0, 1.0, 0.0, 0.0, 0.0, 0.0, 0.0,
    ]];
    let rivers = recipe.rivers(tile, &river).unwrap();
    let material = WaterMaterial::new(WaterInputs::default())
        .with_recipe(&recipe)
        .with_rivers(&rivers, false);
    let base = MaterialSample::default();
    let site = WaterSite {
        world: [14.0, 20.0],
        footprint: 1.0,
        height: 10.0,
        ..WaterSite::default()
    };
    let center = apply(&material, site, base);
    let bank = apply(
        &material,
        WaterSite {
            world: [14.0, 32.0],
            ..site
        },
        base,
    );
    assert_eq!([center.liquid, center.ice], [0.0, 1.0]);
    assert_eq!([bank.liquid, bank.ice], [0.0, 0.5]);
    assert!((center.albedo[0] - ink.ice[0]).abs() < 0.04);
    assert!(bank.albedo[0] < 0.5 * center.albedo[0]);
}

#[test]
fn cave_water_keeps_the_whole_channel_through_a_frozen_dry_season() {
    let recipe = styled_recipe(WaterLook::Cave, true);
    let tile = Tile {
        origin: [0.0; 2],
        pixel_origin: [0; 2],
        size: 24,
        metres_per_pixel: 1.0,
    };
    let river = [[
        2.0, 10.0, 22.0, 10.0, 8.0, 8.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0,
    ]];
    let rivers = recipe.rivers(tile, &river).unwrap();
    let material = WaterMaterial::new(WaterInputs {
        climate: WaterClimate {
            temperature: -20.0,
            season: 0.0,
            ..WaterClimate::default()
        },
        ..WaterInputs::default()
    })
    .with_recipe(&recipe)
    .with_rivers(&rivers, false);
    let base = MaterialSample::default();
    let site = WaterSite {
        world: [12.0, 10.0],
        footprint: 1.0,
        height: 10.0,
        ..WaterSite::default()
    };
    let center = apply(&material, site, base);
    let edge = apply(
        &material,
        WaterSite {
            world: [12.0, 14.0],
            ..site
        },
        base,
    );
    assert_eq!(
        [center.liquid, center.ice, edge.liquid, edge.ice],
        [1.0, 0.0, 0.5, 0.0]
    );
    assert!(edge.albedo[1] > center.albedo[1]);
}

#[derive(Deserialize)]
struct GpuFixture {
    seed: u32,
    base: [f32; 3],
    palette: [f32; 4],
    reach: [f32; 3],
    cases: Vec<Probe>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct Probe {
    name: String,
    kind: u8,
    world: [f32; 2],
    footprint: f32,
    height: f32,
    gradient: [f32; 2],
    temperature: f32,
    sand: f32,
    moisture: f32,
    mineral: f32,
    season: f32,
    annual: f32,
    rain: f32,
    potential: f32,
    coarse: bool,
    lake_distance: f32,
    waves: f32,
    plume: Option<u8>,
    paint: Option<[u8; 4]>,
    #[serde(default)]
    unpainted: bool,
    gpu: [u8; 4],
}

#[test]
fn gpu_water_fixture() {
    let fixture: GpuFixture = serde_json::from_str(include_str!("water_gpu.json")).unwrap();
    let coast_values: Vec<_> = (0..48 * 48)
        .map(|i| (i % 48) as f32 * 50.0 + 25.0 - 600.0)
        .collect();
    let coast = WaterGrid::new([0.0; 2], [48; 2], 50.0, &coast_values);
    let mut total_rgb_delta = 0;
    let mut max_rgb_delta = 0;
    let mut max_ice_delta = 0;
    for probe in &fixture.cases {
        let lake = [[1.0, probe.lake_distance]; 64];
        let plume = [probe.plume.unwrap_or_default()];
        let paint = [probe.paint.unwrap_or_default()];
        let coverage = [paint[0][3]];
        let inland = probe.paint.map(|_| {
            if probe.unpainted {
                InlandWater::Coverage(WaterGrid::new([0.0; 2], [1; 2], 2400.0, &coverage))
            } else {
                InlandWater::Painted(WaterGrid::new([0.0; 2], [1; 2], 2400.0, &paint))
            }
        });
        let material = WaterMaterial::new(WaterInputs {
            seed: fixture.seed,
            palette: FreshWaterPalette {
                seasonal: fixture.palette,
                reach: fixture.reach,
                ..FreshWaterPalette::default()
            },
            climate: WaterClimate {
                temperature: probe.annual,
                rainfall: probe.rain,
                season: probe.season,
                sea_ice: Some(probe.potential),
                ..WaterClimate::default()
            },
            coastal: probe.kind == 1,
            coast_distance: Some(coast),
            coast_waves: probe.waves,
            inland,
            lake: (probe.kind == 2).then(|| WaterGrid::new([0.0; 2], [8; 2], 300.0, &lake)),
            inlet: probe
                .plume
                .map(|_| WaterGrid::new([0.0; 2], [1; 2], 2400.0, &plume)),
            coarse: probe.coarse,
            ..WaterInputs::default()
        });
        let site = WaterSite {
            world: probe.world,
            footprint: probe.footprint,
            height: probe.height,
            gradient: probe.gradient,
            temperature: probe.temperature,
            sand: probe.sand,
            moisture: probe.moisture,
            mineral: probe.mineral,
            ..WaterSite::default()
        };
        let base = MaterialSample {
            albedo: fixture.base,
            height: probe.height,
            ..MaterialSample::default()
        };
        let output = apply(&material, site, base);
        let [r, g, b] = output.albedo;
        let output = [r, g, b, output.ice].map(|v| (v.clamp(0.0, 1.0) * 255.0).round() as u8);
        let delta: [u8; 4] = std::array::from_fn(|i| probe.gpu[i].abs_diff(output[i]));
        assert!(
            delta.iter().all(|&d| d <= 2),
            "{} Rust {:?}, GPU {:?}",
            probe.name,
            output,
            probe.gpu
        );
        max_rgb_delta = max_rgb_delta.max(*delta[..3].iter().max().unwrap());
        max_ice_delta = max_ice_delta.max(delta[3]);
        total_rgb_delta += delta[..3].iter().map(|&v| u32::from(v)).sum::<u32>();
        println!("{} {:?} {:?}", probe.name, probe.gpu, output);
    }
    println!(
        "{} WebGL2 probes: max absolute RGB {max_rgb_delta}, mean absolute RGB {:.4}, max ice {max_ice_delta}",
        fixture.cases.len(),
        total_rgb_delta as f64 / (3 * fixture.cases.len()) as f64,
    );
}

#[test]
fn painted_water_distinguishes_foam_bed_and_damp() {
    let sample = |color| {
        let pixels = [color];
        let material = WaterMaterial::new(WaterInputs {
            inland: Some(InlandWater::Painted(WaterGrid::new(
                [0.0; 2], [1; 2], 10.0, &pixels,
            ))),
            ..WaterInputs::default()
        });
        apply(
            &material,
            WaterSite {
                world: [5.0; 2],
                footprint: 1.0,
                height: 10.0,
                ..WaterSite::default()
            },
            MaterialSample {
                albedo: [0.2; 3],
                ..MaterialSample::default()
            },
        )
    };
    let clear = sample([20, 77, 80, 255]);
    let foam = sample([20, 148, 80, 255]);
    let bed = sample([179, 146, 98, 255]);
    let damp = sample([15, 23, 12, 255]);
    assert_eq!(clear.liquid, 1.0);
    assert_eq!(foam.liquid, 1.0);
    assert!(foam.roughness > clear.roughness && foam.albedo[2] > clear.albedo[2]);
    assert_eq!(bed.liquid, 0.0);
    assert!(bed.albedo[0] > 0.2);
    assert_eq!(damp.liquid, 0.0);
    assert!(damp.albedo[0] < 0.2);
}

#[test]
fn river_freezes_in_from_banks_and_reopens_in_summer() {
    let cells = 128;
    let pixels: Vec<u8> = (0..cells * cells)
        .map(|i| {
            if (16..112).contains(&(i % cells)) {
                255
            } else {
                0
            }
        })
        .collect();
    let grid = WaterGrid::new([0.0; 2], [cells; 2], 2.0, &pixels);
    let winter = WaterInputs {
        inland: Some(InlandWater::Coverage(grid)),
        climate: WaterClimate {
            temperature: 7.0,
            season: 0.0,
            ..WaterClimate::default()
        },
        ..WaterInputs::default()
    };
    let sample = |material, x| {
        apply(
            material,
            WaterSite {
                world: [x, 92.5],
                footprint: 2.0,
                height: 430.0,
                ..WaterSite::default()
            },
            MaterialSample::default(),
        )
    };
    let material = WaterMaterial::new(winter);
    let bank = sample(&material, 35.0);
    let center = sample(&material, 129.0);
    let summer = WaterMaterial::new(WaterInputs {
        climate: WaterClimate {
            season: 0.5,
            ..winter.climate
        },
        ..winter
    });
    assert!(
        bank.ice > 0.6 && center.ice < 0.1,
        "bank {}, channel {}",
        bank.ice,
        center.ice
    );
    assert_eq!(sample(&summer, 35.0).ice, 0.0);
}

#[test]
fn drawdown_leaves_the_lake_inlet_open() {
    let pixels: Vec<[f32; 2]> = (0..64)
        .map(|i| {
            let distance = ((i % 8) as f32 + 0.5) * 10.0 - 40.0;
            [(distance / 5.0).clamp(-1.0, 1.0), distance]
        })
        .collect();
    let lake = WaterGrid::new([0.0; 2], [8; 2], 10.0, &pixels);
    let inputs = WaterInputs {
        lake: Some(lake),
        procedural_lake_shore: false,
        lake_drawdown: 0.4,
        ..WaterInputs::default()
    };
    let shore = WaterSite {
        world: [41.5, 47.5],
        height: 15.0,
        footprint: 1.0,
        gradient: [0.02, 0.0],
        ..WaterSite::default()
    };
    let base = MaterialSample {
        albedo: [0.26, 0.34, 0.17],
        ..MaterialSample::default()
    };
    let exposed = apply(&WaterMaterial::new(inputs), shore, base);
    let mouth = apply(
        &WaterMaterial::new(WaterInputs {
            inlet: Some(WaterGrid::new([0.0; 2], [1; 2], 80.0, &[255])),
            ..inputs
        }),
        shore,
        base,
    );
    assert_eq!(exposed.liquid, 0.0);
    assert!(exposed.albedo[0] > base.albedo[0]);
    assert_eq!(mouth.liquid, 1.0);
}

#[test]
fn water_tile_seams_and_determinism() {
    let n = 64;
    let width = 256.0;
    let cell = width / n as f32;
    let height: Vec<_> = (0..n * n)
        .map(|i| 0.06 * ((i % n) as f32 * cell + 2.0 - 125.0))
        .collect();
    let distance: Vec<_> = height.iter().map(|v| -v / 0.06).collect();
    let land_dist: Vec<_> = distance.iter().map(|v| v / cell).collect();
    let paint: Vec<_> = (0..n * n)
        .map(|i| {
            if (25..36).contains(&(i / n)) {
                [25, 115, 140, 255]
            } else {
                [0; 4]
            }
        })
        .collect();
    let height = HeightPyramid::new([0.0; 2], width, n, height);
    let land = LandInputs {
        height: &height,
        shore: None,
        bank_ribbon: None,
        inland_water: None,
        forest: None,
        coast_distance: Some(crate::material::ScalarGrid::new(
            [0.0; 2], width, n, &land_dist,
        )),
        seed: 493,
        temperature: 5.0,
        rainfall: 800.0,
        season: 0.0,
    };
    let water = WaterMaterial::new(WaterInputs {
        seed: land.seed,
        coastal: true,
        coast_waves: 1.1,
        climate: WaterClimate {
            temperature: 6.0,
            season: 0.0,
            sea_ice: Some(0.96),
            ..WaterClimate::default()
        },
        coast_distance: Some(WaterGrid::new([0.0; 2], [n; 2], cell, &distance)),
        inland: Some(InlandWater::Painted(WaterGrid::new(
            [0.0; 2], [n; 2], cell, &paint,
        ))),
        ..WaterInputs::default()
    });
    let tile = Tile {
        origin: [0.0; 2],
        pixel_origin: [96, 95],
        metres_per_pixel: 1.0,
        size: 64,
    };
    let render = |tile: Tile, parallel| {
        let mut out = MaterialPlanes::new(tile.size);
        let encoding = HeightEncoding {
            min: -12.0,
            span: 30.0,
        };
        bake_water_tile(&land, &water, tile, encoding, &mut out, parallel);
        out
    };
    let full = render(tile, false);
    assert_eq!(full, render(tile, false));
    assert_eq!(full, render(tile, true));
    assert!(
        full.water_ice_snow_roughness
            .chunks_exact(4)
            .any(|p| p[0] > 0)
    );
    assert!(
        full.water_ice_snow_roughness
            .chunks_exact(4)
            .any(|p| p[1] > 0)
    );
    for [dx, dy] in [[0, 0], [32, 0], [0, 32], [32, 32], [31, 31]] {
        let crop = render(
            Tile {
                pixel_origin: [tile.pixel_origin[0] + dx, tile.pixel_origin[1] + dy],
                size: 32,
                ..tile
            },
            true,
        );
        for (outer, inner) in [
            (&full.albedo_canopy, &crop.albedo_canopy),
            (&full.normal_height, &crop.normal_height),
            (
                &full.water_ice_snow_roughness,
                &crop.water_ice_snow_roughness,
            ),
        ] {
            for y in 0..32 {
                let i = ((y + dy as usize) * 64 + dx as usize) * 4;
                assert_eq!(&outer[i..i + 32 * 4], &inner[y * 32 * 4..(y + 1) * 32 * 4]);
            }
        }
    }
}

/// Run explicitly on a native build, with the CPU affinity in COMMON.md.
#[cfg(not(target_arch = "wasm32"))]
#[test]
#[ignore = "native water material timing"]
fn native_water_timing() {
    use rayon::prelude::*;
    use std::{hint::black_box, time::Instant};

    const SIZE: [usize; 2] = [1400, 1000];
    let fp = 6000.0 / SIZE[0] as f32;
    let pixel_count = SIZE[0] * SIZE[1];
    let coast_x = |y: f32| 1150.0 + 240.0 * (y / 380.0).sin();
    let mut coast = Vec::with_capacity(pixel_count);
    let mut paint = Vec::with_capacity(pixel_count);
    let mut sites = Vec::with_capacity(pixel_count);
    for y in 0..SIZE[1] {
        for x in 0..SIZE[0] {
            let world = [(x as f32 + 0.5) * fp, (y as f32 + 0.5) * fp];
            let [wx, wy] = world;
            let bank = coast_x(wy);
            let distance = bank - wx;
            let height = -distance * 0.055;
            let river = (wy - (2100.0 + 235.0 * (wx / 430.0).sin())).abs();
            let alpha = ((13.0 - river) / fp + 0.5).clamp(0.0, 1.0);
            paint.push([26.0, 114.0, 91.0, 255.0].map(|v| (v * alpha).round() as u8));
            coast.push(distance);
            sites.push(WaterSite {
                world,
                footprint: fp,
                height,
                gradient: [0.055, -0.035 * (wy / 380.0).cos()],
                temperature: 11.0,
                sand: 0.35,
                moisture: 0.9,
                mineral: 0.58,
                ..WaterSite::default()
            });
        }
    }
    let water = WaterInputs {
        seed: 123456789,
        coastal: true,
        coast_waves: 1.0,
        coast_distance: Some(WaterGrid::new([0.0; 2], SIZE, fp, &coast)),
        inland: Some(InlandWater::Painted(WaterGrid::new(
            [0.0; 2], SIZE, fp, &paint,
        ))),
        palette: FreshWaterPalette {
            seasonal: [0.29, 0.22, 0.16, 0.64],
            ..FreshWaterPalette::default()
        },
        ..WaterInputs::default()
    };
    let mut out = vec![MaterialSample::default(); pixel_count];
    let base = MaterialSample {
        albedo: [0.3, 0.26, 0.18],
        ..MaterialSample::default()
    };
    for threads in [1, 4, 15] {
        let pool = rayon::ThreadPoolBuilder::new()
            .num_threads(threads)
            .build()
            .unwrap();
        for (season, ice) in [(0.5, 0.0), (0.0, 0.0), (0.0, 0.62)] {
            let climate = WaterClimate {
                temperature: 11.0,
                season,
                sea_ice: Some(ice),
                ..water.climate
            };
            let material = WaterMaterial::new(WaterInputs { climate, ..water });
            let mut timings = Vec::new();
            for _ in 0..8 {
                let started = Instant::now();
                if threads == 1 {
                    for (&site, out) in sites.iter().zip(&mut out) {
                        *out = apply(&material, site, base);
                    }
                } else {
                    pool.install(|| {
                        sites
                            .par_iter()
                            .zip(&mut out)
                            .for_each(|(&site, out)| *out = apply(&material, site, base))
                    });
                }
                black_box(&out);
                timings.push(started.elapsed().as_secs_f64() * 1000.0);
            }
            timings[1..].sort_by(f64::total_cmp);
            println!(
                "{threads} threads, season {season}, sea ice {ice}: first {:.3} ms, median {:.3} ms, min {:.3} ms",
                timings[0], timings[4], timings[1]
            );
        }
    }
}
