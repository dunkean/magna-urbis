//! Replays a captured settlements + roads request (web/scripts/capture_roads.mjs) natively, printing ms per
//! phase and an FNV-1a hash of the outputs.
//!
//! `cargo run --release -p magna-urbis-core --example roads_replay -- <raster.bin> <request.json> [repeats]`
//! raster.bin is the native `/raster` upload body; request.json the `/settlements` body (seed, sites|place, roads).
use magna_urbis_core::settlements::roads::{RoadConfig, RoadSite};
use magna_urbis_core::settlements::{Config, Raster, Terrain};
use serde::Deserialize;
use serde_json::Value;
use std::time::Instant;

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct RasterHeader {
    width: f64,
    n: usize,
    physical_n: Option<usize>,
    physical_interpolation: Option<String>,
    physical_floor: Option<f32>,
    geometry: Option<magna_urbis_core::urban::VectorGeography>,
    region: Option<magna_urbis_core::resources::RegionInput>,
}

fn fnv(h: &mut u64, bytes: &[u8]) {
    for &b in bytes {
        *h ^= b as u64;
        *h = h.wrapping_mul(0x100000001b3);
    }
}

fn main() {
    let args: Vec<String> = std::env::args().collect();
    let body = std::fs::read(&args[1]).expect("raster.bin");
    let request: Value =
        serde_json::from_slice(&std::fs::read(&args[2]).expect("request.json")).unwrap();
    let repeats: usize = args.get(3).and_then(|s| s.parse().ok()).unwrap_or(1);
    let header_len = u32::from_le_bytes(body[..4].try_into().unwrap()) as usize;
    let header: RasterHeader = serde_json::from_slice(&body[4..4 + header_len]).unwrap();
    let n = header.n;
    let count = n * n;
    let data = &body[4 + header_len..];
    let (base, physical) = data.split_at(count * 17);
    let physical_n = header.physical_n.unwrap_or(0);
    assert_eq!(
        physical.len(),
        physical_n * physical_n * 4,
        "physical raster size"
    );
    let floats = |bytes: &[u8]| -> Vec<f32> {
        bytes
            .as_chunks::<4>()
            .0
            .iter()
            .map(|b| f32::from_le_bytes(*b))
            .collect()
    };
    let plane = count * 4;
    let (height, level, widths) = (
        floats(&base[..plane]),
        floats(&base[plane..2 * plane]),
        floats(&base[2 * plane..3 * plane]),
    );
    let ids: Vec<i32> = base[3 * plane..4 * plane]
        .as_chunks::<4>()
        .0
        .iter()
        .map(|b| i32::from_le_bytes(*b))
        .collect();
    let t = Instant::now();
    let mut terrain = Terrain::new(Raster {
        width: header.width,
        n,
        height: &height,
        water: &base[4 * plane..],
        water_level: &level,
        river_width: &widths,
        river_ids: &ids,
    })
    .unwrap();
    if let Some(n) = header.physical_n {
        match header.physical_interpolation.as_deref() {
            Some("bspline") => terrain
                .set_physical_spline(n, floats(physical), header.physical_floor.unwrap_or(0.0))
                .unwrap(),
            None => terrain.set_physical_height(n, floats(physical)).unwrap(),
            Some(mode) => panic!("unknown physical interpolation: {mode}"),
        }
    }
    if let Some(geometry) = header.geometry {
        terrain.set_urban_geometry(geometry).unwrap();
    }
    if let Some(region) = header.region {
        terrain.set_region(region);
    }
    println!(
        "raster {n}² fields {:>8.1} ms",
        t.elapsed().as_secs_f64() * 1e3
    );
    let seed = request["seed"].as_str().unwrap();
    let mut hash = 0xcbf29ce484222325_u64;
    let mut sites: Vec<RoadSite> = request
        .get("sites")
        .filter(|v| !v.is_null())
        .map(|v| serde_json::from_value(v.clone()).unwrap())
        .unwrap_or_default();
    if let Some(place) = request.get("place").filter(|v| !v.is_null()) {
        let cfg: Config = serde_json::from_value(place.clone()).unwrap();
        let t = Instant::now();
        let placed = terrain.place(seed, &cfg).unwrap();
        println!(
            "place  {:>8.1} ms ({} settlements)",
            t.elapsed().as_secs_f64() * 1e3,
            placed.settlements.len()
        );
        fnv(
            &mut hash,
            serde_json::to_string(&placed).unwrap().as_bytes(),
        );
        sites = placed.road_sites();
    }
    let cfg: RoadConfig = serde_json::from_value(request["roads"].clone()).unwrap();
    for _ in 0..repeats {
        let t = Instant::now();
        let roads = terrain.roads(seed, &sites, &cfg).unwrap();
        println!(
            "roads  {:>8.1} ms ({} sites, {} segments)",
            t.elapsed().as_secs_f64() * 1e3,
            sites.len(),
            roads.segments.len()
        );
        fnv(&mut hash, serde_json::to_string(&roads).unwrap().as_bytes());
    }
    println!("hash {hash:016x}");
}
