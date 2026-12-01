use super::*;
use crate::material::{MaterialRecipe, MaterialSourceBuilder, SourceIdentity, TileRequest};

fn board() -> ConfiguredMaterial {
    let mut source =
        MaterialSourceBuilder::new(-200.0, -100.0, 800.0, 16, vec![65.0; 256]).unwrap();
    source
        .set_byte_raster(
            "occupation",
            -200.0,
            -100.0,
            800.0,
            16,
            [128, 255, 0, 255].repeat(256),
        )
        .unwrap();
    source
        .register(
            1,
            Some(SourceIdentity {
                world: "brush-board".into(),
                products: "base".into(),
            }),
        )
        .unwrap()
        .configure(recipe(BrushAtlas::Color), encoding())
        .unwrap()
}

fn encoding() -> HeightEncoding {
    HeightEncoding {
        min: -50.0,
        span: 300.0,
    }
}

fn climate() -> BrushClimate {
    BrushClimate {
        temperature: 12.0,
        rainfall: 850.0,
    }
}

fn recipe(atlas: BrushAtlas) -> MaterialRecipe {
    MaterialRecipe::Illustration {
        schema_version: 1,
        seed: 414_842_290,
        paper: [0.933, 0.902, 0.808],
        wash: Some(BrushWash {
            climate: climate(),
            atlas,
        }),
    }
}

fn options() -> BrushOptions {
    BrushOptions {
        climate: climate(),
        density: 1.0,
        size: 1.0,
        spacing: 1.0,
        follow_landuse: false,
        forests: true,
        forests_only: false,
        detail: true,
    }
}

#[test]
fn stamps_keep_corridors_and_sites_clear_and_sort_back_to_front() {
    let source = board();
    let clearance = BrushClearance {
        corridors: vec![
            BrushCorridor {
                path: vec![[62.0, -100.0], [62.0, 700.0]],
                radius: 11.0,
            },
            BrushCorridor {
                path: vec![[-200.0, 320.0], [600.0, 320.0]],
                radius: 8.0,
            },
        ],
        towns: vec![BrushTown {
            center: [150.0, 132.0],
            radius: 52.0,
        }],
        rings: vec![BrushRing {
            points: vec![
                [315.0, 485.0],
                [390.0, 485.0],
                [390.0, 535.0],
                [315.0, 535.0],
            ],
            pad: 6.0,
        }],
        orchards: Vec::new(),
    };
    let detail = source
        .brush_stamps(options(), &clearance, || false)
        .unwrap();
    assert!(!detail.stamps.is_empty());
    assert!(detail.stamps.iter().any(|stamp| stamp.detail));
    let open = source
        .brush_stamps(options(), &BrushClearance::default(), || false)
        .unwrap();
    assert!(open.stamps.len() > detail.stamps.len());

    let input = source.source.brush_inputs();
    let index = clearance::Index::new(&input, &clearance).unwrap();
    for stamp in &detail.stamps {
        assert!(input.contains(stamp.anchor));
        assert!(!index.cleared(stamp.anchor));
        if stamp.brush == 20 {
            let [x, y] = stamp.anchor;
            let width = stamp.scale[0];
            for dx in [-0.45, 0.0, 0.45] {
                for dy in [-0.18, 0.0, 0.03] {
                    assert!(!index.cleared([x + dx * width, y + dy * width]));
                }
            }
        }
    }
    assert!(
        detail
            .stamps
            .windows(2)
            .all(|pair| pair[0].anchor[1] <= pair[1].anchor[1])
    );
    let coarse = source
        .brush_stamps(
            BrushOptions {
                detail: false,
                ..options()
            },
            &clearance,
            || false,
        )
        .unwrap();
    assert_eq!(
        coarse.stamps,
        detail
            .stamps
            .iter()
            .copied()
            .filter(|s| !s.detail)
            .collect::<Vec<_>>()
    );
    let packed = detail.clone().packed();
    assert_eq!(&packed[..3], &[-200.0, -100.0, 800.0]);
    assert_eq!(packed.len(), 3 + detail.stamps.len() * 9);
    let next = source
        .brush_stamps(options(), &clearance, || false)
        .unwrap();
    assert_eq!(detail, next);
    assert_eq!(
        source.brush_stamps(options(), &clearance, || true),
        Err(MaterialError::Cancelled)
    );
}

#[test]
fn wash_is_seamless_and_byte_identical_between_serial_and_parallel_rows() {
    let source = board();
    let address = TileRequest {
        source_handle: 1,
        material_identity: source.material_identity(),
        request_id: 1,
        level: 0,
        signed_pixel_origin: [10, 10],
        interior_size: 24,
        gutter: 2,
        metres_per_texel: 10.0,
    };
    let serial = source.bake_tile(address, &[], false, || false).unwrap();
    let parallel = source.bake_tile(address, &[], true, || false).unwrap();
    assert_eq!(serial.bytes, parallel.bytes);
    let right = source
        .bake_tile(
            TileRequest {
                signed_pixel_origin: [34, 10],
                ..address
            },
            &[],
            false,
            || false,
        )
        .unwrap();
    let side = 28;
    for plane in 0..3 {
        for y in 0..side {
            let left = (plane * side * side + y * side + 24) * 4;
            let right_start = (plane * side * side + y * side) * 4;
            assert_eq!(
                serial.bytes[left..left + 16],
                right.bytes[right_start..right_start + 16]
            );
        }
    }
    let ink = source
        .source
        .configure(recipe(BrushAtlas::Ink), encoding())
        .unwrap();
    let ink_address = TileRequest {
        material_identity: ink.material_identity(),
        ..address
    };
    let ink_tile = ink.bake_tile(ink_address, &[], false, || false).unwrap();
    assert_ne!(
        serial.bytes[..side * side * 4],
        ink_tile.bytes[..side * side * 4]
    );
    assert_eq!(
        serial.bytes[side * side * 4..],
        ink_tile.bytes[side * side * 4..]
    );
    assert_ne!(
        source.tile_cache_key(address, &[]).unwrap(),
        ink.tile_cache_key(ink_address, &[]).unwrap()
    );
}

#[test]
fn illustrated_recipe_accepts_flat_paper_and_rejects_bad_wash() {
    let source = board();
    let parse = |json: &str| {
        source
            .source
            .configure(serde_json::from_str(json).unwrap(), encoding())
    };
    let base = r#"{"schemaVersion":1,"kind":"illustration","seed":303,"paper":[0.9,0.8,0.7]}"#;
    assert!(parse(base).is_ok());
    let bad = r#"{"schemaVersion":1,"kind":"illustration","seed":303,"paper":[0.9,0.8,0.7],"wash":{"atlas":"ink","climate":{"temperature":3,"rainfall":-0.01}}}"#;
    assert!(matches!(parse(bad), Err(MaterialError::InvalidRecipe)));
}

#[test]
#[ignore = "requires the retained Lot A/T board and D2 clearance fixture"]
fn retained_board_stamp_plan() {
    use std::{fs, path::PathBuf, time::Instant};

    let board_dir = PathBuf::from(std::env::var_os("D2_BOARD").expect("D2_BOARD"));
    let output = PathBuf::from(std::env::var_os("D2_RESULT").expect("D2_RESULT"));
    let meta: serde_json::Value =
        serde_json::from_slice(&fs::read(board_dir.join("meta.json")).unwrap()).unwrap();
    let read =
        |r: &serde_json::Value| fs::read(board_dir.join(r["file"].as_str().unwrap())).unwrap();
    let floats = |data: Vec<u8>| {
        data.as_chunks::<4>()
            .0
            .iter()
            .map(|b| f32::from_le_bytes(*b))
            .collect::<Vec<_>>()
    };
    let descriptor = |r: &serde_json::Value| {
        let value = |key| r[key].as_f64().unwrap() as f32;
        (
            value("x"),
            value("y"),
            value("width"),
            r["n"].as_u64().unwrap() as usize,
        )
    };
    let rasters = meta["rasters"].as_object().unwrap();
    let (x, y, width, n) = descriptor(&rasters["height"]);
    let mut builder =
        MaterialSourceBuilder::new(x, y, width, n, floats(read(&rasters["height"]))).unwrap();
    let ordered = rasters
        .iter()
        .filter(|(kind, _)| kind.as_str() != "bank")
        .chain(rasters.get_key_value("bank"));
    for (kind, r) in ordered {
        if kind == "height" {
            continue;
        }
        let (x, y, width, n) = descriptor(r);
        let data = read(r);
        if r["type"] == "f32" {
            builder
                .set_float_raster(kind, x, y, width, n, floats(data))
                .unwrap();
        } else {
            builder.set_byte_raster(kind, x, y, width, n, data).unwrap();
        }
    }
    let climate = BrushClimate {
        temperature: meta["climate"]["temperature"].as_f64().unwrap() as f32,
        rainfall: meta["climate"]["rainfall"].as_f64().unwrap() as f32,
    };
    let recipe = MaterialRecipe::Illustration {
        schema_version: 1,
        seed: meta["seed"].as_u64().unwrap() as u32,
        paper: [238.0 / 255.0, 230.0 / 255.0, 206.0 / 255.0],
        wash: Some(BrushWash {
            climate,
            atlas: BrushAtlas::Color,
        }),
    };
    let ground = builder
        .register(1, None)
        .unwrap()
        .configure(
            recipe,
            serde_json::from_value(meta["heightEncoding"].clone()).unwrap(),
        )
        .unwrap();
    let clearance: BrushClearance =
        serde_json::from_slice(&fs::read(output.join("clearance.json")).unwrap()).unwrap();
    let start = Instant::now();
    let plan = ground
        .brush_stamps(
            BrushOptions {
                climate,
                ..options()
            },
            &clearance,
            || false,
        )
        .unwrap();
    let elapsed = start.elapsed();
    let input = ground.source.brush_inputs();
    let index = clearance::Index::new(&input, &clearance).unwrap();
    assert!(plan.stamps.iter().all(|stamp| !index.cleared(stamp.anchor)));
    let landforms = plan
        .stamps
        .iter()
        .take_while(|stamp| stamp.kind == BrushStampKind::Landform)
        .count();
    let coarse = plan.stamps.iter().filter(|stamp| !stamp.detail).count();
    assert!(landforms > 0 && landforms < coarse);
    assert!(
        plan.stamps[landforms..]
            .iter()
            .all(|stamp| stamp.kind != BrushStampKind::Landform)
    );
    assert!(
        plan.stamps[landforms..]
            .windows(2)
            .all(|pair| pair[0].anchor[1] <= pair[1].anchor[1])
    );
    eprintln!(
        "{} stamps, {coarse} coarse, {landforms} landforms in {elapsed:?}",
        plan.stamps.len()
    );
    fs::write(
        output.join("native-stamps.f32"),
        plan.packed()
            .into_iter()
            .flat_map(f32::to_le_bytes)
            .collect::<Vec<_>>(),
    )
    .unwrap();
}
