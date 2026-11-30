//! Street guidance parameter tests.

use super::{FieldOrientation, FieldParams};
use crate::urban::resolve;

#[test]
fn field_params_match_morphology_defaults_and_overrides() {
    use serde_json::json;

    for (overrides, orientation) in [
        (json!({}), FieldOrientation::Cardinal),
        (
            json!({
                "streetOp": "organic",
                "orientation": "water",
                "fieldWavelength": 190.25,
                "fieldNoise": 3.5,
                "gridSkew": 0.025,
                "contourFollow": 0.25,
                "fieldTwist": -0.125,
                "fieldRandom": 0.625,
                "contourBlend": 0.75,
                "curvature": 0.375,
            }),
            FieldOrientation::Water,
        ),
    ] {
        let m = resolve("chinese", "culture", "core", "core", 1.0, &overrides, "quarters")
            .unwrap();
        let params = FieldParams::new(&m);
        assert_eq!(params.orientation, orientation);
        assert_eq!(params.grid, m.text("streetOp") == "grid");
        for (value, expected) in [
            (params.wavelength, m.number("fieldWavelength")),
            (params.noise, m.number("fieldNoise")),
            (params.grid_skew, m.number("gridSkew")),
            (params.contour_follow, m.number_or("contourFollow", 0.0)),
            (params.twist, m.number("fieldTwist")),
            (params.random, m.number("fieldRandom")),
            (params.contour_blend, m.number_or("contourBlend", 0.0)),
            (params.curvature, m.number("curvature")),
        ] {
            assert_eq!(value.to_bits(), expected.to_bits());
        }
    }
}

#[test]
fn retraced_cut_matches_a_fresh_trace_at_each_grade() {
    use super::{Bins, Field, Noise, RegionalIndex, TraceIndex, TraceParams, TraceReplay};
    use crate::rng::Rng;
    use crate::urban::{Point, Surface, geometry as g};

    let (width, n) = (480.0, 96);
    let height: Vec<f32> = (0..n * n).map(|i| {
        let x = ((i % n) as f64 + 0.5) * width / n as f64;
        ((x - 205.0).clamp(0.0, 30.0) * 0.33) as f32
    }).collect();
    let water = vec![0; n * n];
    let surface = Surface {
        geometry: None, width, n, height: &height, water: &water, interpolation: Default::default(),
    };
    let morph = resolve("chinese", "culture", "core", "core", 1.0, &serde_json::json!({}), "quarters").unwrap();
    let regional = RegionalIndex::new(&[], 100.0);
    let base_bins = Bins::new(20.0, usize::MAX);
    let bins = std::sync::Mutex::new(Bins::new(20.0, usize::MAX));
    let seed = Point { x: 170.0, y: 240.0 };
    let field = Field {
        regional: &regional, align_regional: false, adaptation: 0.0, p: &morph, center: seed,
        angle: 0.0, terrain: 0.0, water: 0.0, surface, noise: Noise::new(Rng::new("retrace")),
        radius: 160.0, population: 10_000, radial: false, phases: &[], phase_morphs: &[], phase_index: &[],
        base: &[], base_bins: &base_bins, others: &[], bins: &bins, reads: None, major: &base_bins,
        frame: Some(0.0), blend: None,
    };
    let params = TraceParams::new(&field);
    assert!(params.default.grid);
    let shape = g::rectangle(130.0, 195.0, 270.0, 285.0);
    let index = TraceIndex::new(&shape);
    let bits = |p: &Point| (p.x.to_bits(), p.y.to_bits());
    let mut replay = TraceReplay::new(seed, 0.0);
    for grade in [0.05, 0.27, 0.4, 0.6, 0.05] {
        let mut fresh = TraceReplay::new(seed, 0.0);
        let expected = field.trace(&shape, &index, &params, grade, &mut fresh);
        let reused = field.trace(&shape, &index, &params, grade, &mut replay);
        assert_eq!(reused, expected, "grade {grade}");
        assert!(replay.path.iter().map(bits).eq(fresh.path.iter().map(bits)), "grade {grade}");
        if grade == 0.05 {
            assert!(!reused && replay.stable > 0);
        }
        if grade >= 0.4 {
            assert!(reused && replay.complete);
        }
    }
}
