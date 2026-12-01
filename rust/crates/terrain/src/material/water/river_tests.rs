use super::*;
use crate::material::{
    HeightEncoding, HeightPyramid, LandInputs, MaterialPlanes, MaterialSample, bake_water_tile,
    water::{WaterClimate, WaterInputs, WaterMaterial, WaterSite, apply},
};

fn tile(x: i32, y: i32, size: usize, fp: f32) -> Tile {
    Tile {
        origin: [120.0, -50.0],
        pixel_origin: [x, y],
        size,
        metres_per_pixel: fp,
    }
}

fn capsule(start: [f32; 2], end: [f32; 2], widths: [f32; 2], flow: f32, marker: f32) -> [f32; 12] {
    [
        start[0], start[1], end[0], end[1], widths[0], widths[1], flow, 1.0, marker, 0.0, 0.0, 0.0,
    ]
}

#[test]
fn resolved_taper_and_round_caps_match_gpu_alpha() {
    let fp = 0.5;
    let reach = Capsule::new(capsule(
        [138.0, -28.0],
        [168.0, -28.0],
        [5.0, 13.0],
        1.0,
        0.0,
    ))
    .unwrap();
    // Independent transcription of the reference vertex-to-fragment calculation, in pixel units.
    for (x, y) in (0..=160).flat_map(|x| (0..=32).map(move |y| (x, y))) {
        let p = [130.0 + x as f32 * 0.3, -34.0 + y as f32 * 0.4];
        let [px, py] = [(p[0] - 138.0) / fp, (p[1] + 28.0) / fp];
        let h = (px / (30.0 / fp)).clamp(0.0, 1.0);
        let d = (px - h * 30.0 / fp).hypot(py);
        let alpha = (0.5 + (2.5 * (1.0 - h) + 6.5 * h) / fp - d).clamp(0.0, 1.0);
        assert!(
            (reach.point(p).coverage(fp) - alpha).abs() < 0.00002,
            "{p:?}"
        );
    }
}

#[test]
fn subpixel_streams_keep_the_gpu_bank_ramp_at_every_footprint() {
    let width = 0.48;
    for fp in [0.25, 1.0, 5.859375, 46.875] {
        let t = tile(0, 0, 32, fp);
        let [x, y] = t.world(16, 16);
        for phase in [0.0, 0.125, 0.25, 0.375, 0.5] {
            let dy = phase * fp;
            let lines = [capsule(
                [x - fp, y + dy],
                [x + fp, y + dy],
                [width; 2],
                1.0,
                0.0,
            )];
            let rivers = RiverTile::new(t, &lines);
            let expected = (0.5 + 0.5 * width / fp - phase).min(1.0);
            let alpha = rivers.coverage([x, y], fp);
            assert!((alpha - expected).abs() < 2e-5 && alpha * 255.0 >= 1.0);
        }
    }
}

#[test]
fn cartographic_width_keeps_the_analytic_crown_footprint() {
    let fp = 24.0;
    let tile = tile(0, 0, 16, fp);
    let [x, y] = tile.world(6, 6);
    let records = [capsule([x - fp, y], [x + fp, y], [2.0; 2], 1.0, 0.0)];
    let river = RiverTile::try_new(tile, &records, RiverWidth::Cartographic, None).unwrap();
    assert!((river.channel([x, y], fp).liquid - 0.675).abs() < 1e-6);
    assert!((river.coverage([x, y], fp) - (0.5 + 1.0 / fp)).abs() < 1e-6);
}

#[test]
fn mean_canopy_does_not_hide_the_water_beneath_it() {
    let fp = 5.859375;
    let t = tile(0, 0, 32, fp);
    let world = t.world(12, 12);
    let [x, y] = world;
    let rivers = RiverTile::new(
        t,
        &[capsule([x - 6.0, y], [x + 6.0, y], [2.0; 2], 1.0, 0.0)],
    );
    let water = WaterMaterial::new(WaterInputs::default()).with_rivers(&rivers, false);
    let base = MaterialSample {
        albedo: [0.33, 0.39, 0.2],
        canopy: 0.95,
        ..MaterialSample::default()
    };
    let site = WaterSite {
        world,
        footprint: fp,
        height: 15.0,
        ..WaterSite::default()
    };
    let clear = apply(
        &water,
        WaterSite {
            resolved_crown: Some(0.0),
            ..site
        },
        base,
    );
    let crown = apply(
        &water,
        WaterSite {
            resolved_crown: Some(0.75),
            ..site
        },
        base,
    );
    let physical = rivers.coverage(world, fp);
    assert!((physical - (0.5 + 1.0 / fp)).abs() < 1e-5);
    assert!((clear.liquid - physical - 0.26).abs() < 1e-5);
    assert!((crown.liquid - clear.liquid * 0.25).abs() < 1e-5);
    assert!(clear.albedo[0] < crown.albedo[0]);
    assert_eq!(clear.canopy, base.canopy);
}

#[test]
fn a_crown_root_beyond_a_subregion_still_sees_the_water() {
    let t = tile(0, 0, 16, 1.0);
    let lines = [capsule([121.0, -67.0], [130.0, -67.0], [2.0; 2], 1.0, 0.0)];
    let rivers = RiverTile::new(t, &lines);
    assert!(!rivers.root_is_dry([124.0, -67.0]));
    assert!(rivers.root_is_dry([124.0, -62.0]));
}

#[test]
fn optical_mouths_leave_physical_cover_unchanged() {
    let tile = tile(0, 0, 32, 4.0);
    let records = [
        capsule([132.0, -16.0], [200.0, -16.0], [10.0, 100.0], 0.8, -1.0),
        capsule([132.0, -16.0], [200.0, -16.0], [10.0, 14.0], 1.0, -2.0),
    ];
    let rivers = RiverTile::new(tile, &records);
    let world = [143.0, -16.0];
    assert!(rivers.mouth(world, 4.0, false) > 0.4);
    assert!(rivers.mouth(world, 4.0, true) > 0.8);
    assert_eq!(rivers.mouth([203.0, -16.0], 4.0, false), 0.0);
    assert_eq!(rivers.coverage(world, 4.0), 0.0);
    let channel = rivers.channel(world, 4.0);
    assert_eq!([channel.liquid, channel.damp, channel.bed], [0.0; 3]);
}

#[test]
fn wide_running_channel_freezes_from_analytic_banks() {
    let fp = 0.75;
    let tile = tile(0, 0, 192, fp);
    let records = [capsule([126.0, -2.0], [210.0, -2.0], [120.0; 2], 1.0, 0.0)];
    let rivers = RiverTile::new(tile, &records);
    let make = |season| {
        WaterMaterial::new(WaterInputs {
            climate: WaterClimate {
                temperature: 7.0,
                season,
                ..WaterClimate::default()
            },
            ..WaterInputs::default()
        })
        .with_rivers(&rivers, false)
    };
    let base = MaterialSample::default();
    let render = |water: &WaterMaterial, dy: f32| {
        apply(
            water,
            WaterSite {
                world: [160.0, -2.0 + dy],
                footprint: fp,
                height: 430.0,
                ..WaterSite::default()
            },
            base,
        )
    };
    let winter = make(0.0);
    let centre = render(&winter, 0.0);
    let bank = render(&winter, 59.0);
    assert!(
        centre.liquid > 0.8 && bank.ice > 0.6 && bank.liquid < centre.liquid,
        "centre: {} {}, bank: {} {}",
        centre.liquid,
        centre.ice,
        bank.liquid,
        bank.ice
    );
    let summer = render(&make(0.5), 59.0);
    assert!(summer.liquid > 0.95 && summer.ice == 0.0);
}

#[test]
fn packed_tile_overlap_matches_with_distinct_candidate_lists() {
    let fp = 1.25;
    let all = [
        capsule([125.0, -34.0], [181.0, -34.0], [1.8, 3.5], 1.0, 0.0),
        capsule([155.0, -20.0], [182.0, -8.0], [0.9, 0.38], 1.0, 0.0),
        capsule([136.0, -35.0], [182.0, -35.0], [7.0; 2], 0.0, 0.0),
        capsule([168.0, -34.0], [180.0, -33.0], [3.0; 2], 1.0, 0.18),
        capsule([186.0, -10.0], [198.0, -16.0], [6.0; 2], 1.0, 0.0),
    ];
    let pyramid = HeightPyramid::new([120.0, -50.0], 80.0, 8, vec![15.0; 64]);
    let land = LandInputs {
        height: &pyramid,
        shore: None,
        coast_distance: None,
        inland_water: None,
        bank_ribbon: None,
        forest: None,
        seed: 3,
        temperature: 11.0,
        rainfall: 800.0,
        season: 0.5,
    };
    let bake = |tile, records: &[[f32; 12]], parallel| {
        let rivers = RiverTile::new(tile, records);
        let material = WaterMaterial::new(WaterInputs {
            climate: WaterClimate {
                season: 0.5,
                ..WaterClimate::default()
            },
            ..WaterInputs::default()
        })
        .with_rivers(&rivers, false);
        let mut out = MaterialPlanes::new(tile.size);
        bake_water_tile(
            &land,
            &material,
            tile,
            HeightEncoding {
                min: 0.0,
                span: 30.0,
            },
            &mut out,
            parallel,
        );
        [
            out.albedo_canopy,
            out.normal_height,
            out.water_ice_snow_roughness,
        ]
    };
    let a = bake(tile(-2, -2, 32, fp), &all[..4], false);
    let b = bake(tile(4, -2, 50, fp), &all, true);
    assert!(a[2].chunks_exact(4).any(|p| p[0] > 0));
    for plane in 0..3 {
        for row in 0..32 {
            let a0 = 4 * (row * 32 + 6);
            let b0 = 4 * row * 50;
            assert_eq!(
                a[plane][a0..a0 + 26 * 4],
                b[plane][b0..b0 + 26 * 4],
                "plane {plane}, row {row}"
            );
        }
    }
}
