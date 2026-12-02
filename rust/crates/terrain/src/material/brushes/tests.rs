use super::*;
use crate::material::MaterialSourceBuilder;
use std::sync::Arc;

const SEED: u32 = 414_842_290;

fn board() -> Arc<RegisteredSource> {
    let mut source = MaterialSourceBuilder::new(-200.0, -100.0, 800.0, 16, vec![65.0; 256]).unwrap();
    source.set_byte_raster("occupation", -200.0, -100.0, 800.0, 16, [128, 255, 0, 255].repeat(256)).unwrap();
    source.register(1).unwrap()
}

fn climate() -> BrushClimate {
    BrushClimate {
        temperature: 12.0,
        rainfall: 850.0,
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
        .brush_stamps(SEED, options(), &clearance, || false)
        .unwrap();
    assert!(!detail.stamps.is_empty());
    assert!(detail.stamps.iter().any(|stamp| stamp.detail));
    let open = source
        .brush_stamps(SEED, options(), &BrushClearance::default(), || false)
        .unwrap();
    assert!(open.stamps.len() > detail.stamps.len());

    let input = source.brush_inputs();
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
            SEED,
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
        .brush_stamps(SEED, options(), &clearance, || false)
        .unwrap();
    assert_eq!(detail, next);
    assert_eq!(
        source.brush_stamps(SEED, options(), &clearance, || true),
        Err(MaterialError::Cancelled)
    );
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
    // The grids the stamp plan reads; the board also holds the GPU-only ones (shore, cave, bank, beach).
    for (kind, r) in rasters.iter().filter(|(kind, _)| ["coast", "lake", "lakeCoverage", "forest", "occupation", "landDetail"].contains(&kind.as_str())) {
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
    let ground = builder.register(1).unwrap();
    let seed = meta["seed"].as_u64().unwrap() as u32;
    let clearance: BrushClearance =
        serde_json::from_slice(&fs::read(output.join("clearance.json")).unwrap()).unwrap();
    let start = Instant::now();
    let plan = ground
        .brush_stamps(
            seed,
            BrushOptions {
                climate,
                ..options()
            },
            &clearance,
            || false,
        )
        .unwrap();
    let elapsed = start.elapsed();
    let input = ground.brush_inputs();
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
