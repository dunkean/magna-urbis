use super::*;
fn rect(x0: f64, y0: f64, x1: f64, y1: f64) -> Shape {
    super::super::geometry::rectangle(x0, y0, x1, y1)
}

#[test]
fn khmer_hillside_houses_get_retaining_walls_and_wet_houses_keep_their_posts() {
    let arch = &super::super::catalogue()["presets"]["khmer/core"]["params"]["arch"];
    let house = rect(2.0, 2.0, 8.0, 8.0);
    let lot = rect(0.0, 0.0, 10.0, 10.0);
    let uphill = Point { x: 1.0, y: 0.0 };
    let slope = |p: Point| 0.5 * p.x;
    let dry = hillside("khmer", arch, false);
    let foundation = footing(dry.way, &house.outer, uphill, &lot, &slope, 1.0, 4.0).unwrap();
    let terrace = &foundation["terrace"];
    assert!(terrace["ring"].as_array().unwrap().len() >= 3);
    assert!(terrace["wall_m"].as_f64().unwrap() >= 3.0);
    assert!(footing(dry.way, &house.outer, uphill, &lot, &|_| 1.0, 1.0, 1.0).is_none());

    let wet = hillside("khmer", arch, true);
    let posts = footing(wet.way, &house.outer, uphill, &lot, &slope, 1.0, 4.0).unwrap();
    assert_eq!(posts["way"], "stilts");
    assert!(posts.get("terrace").is_none());
}
fn input<'a>(parts: &'a [(Shape, &'static str)], arch: &'a Value, fronts: &'a [[Point; 2]], seed: &'a str) -> Input<'a> {
    Input { parts, arch, culture: "european-organic", zone: "core", role: "dwelling.row", function: "domestic",
        landmark: false, wealth: 0.5, pressure: 0.8, small_home: false, population: 0, fronts, seed, low_rural: true, distance: 0.0, archetype: "", user_core: false, campaign: "", house: None }
}
#[test]
fn a_storey_edit_keeps_the_front_of_a_house_and_the_plan_of_a_hut() {
    let ground = [rect(0.0, 0.0, 6.0, 10.0)];
    let house = json!([{"floors":2,"eave_m":6.0,"rise_m":3.0,"roof":"gable","ridges":[[3.0,0.0,3.0,10.0]],
        "front":{"edge":[0.0,0.0,6.0,0.0],"type":"diele","who":"merchant","floors":2,"ground":3.2,"storey":2.8,"rise":3.0,"oriel":[1.0,1.0,1]}}]);
    let mut taller = house.clone();
    apply_edit(&mut taller, &ground, &json!({"overrides":{"floors":3}})).unwrap();
    assert!((taller[0]["eave_m"].as_f64().unwrap() - 8.8).abs() < 1e-9, "{taller}");
    assert!(taller[0]["front"]["floors"] == 3 && taller[0]["front"]["rise"] == 3.0 && taller[0]["front"]["type"] == "diele" && taller[0]["front"].get("oriel").is_none(), "{taller}");
    let mut flat = house;
    apply_edit(&mut flat, &ground, &json!({"overrides":{"roof":"RF-FLAT"}})).unwrap();
    assert!(flat[0]["front"]["type"] == "diele" && flat[0]["front"].get("rise").is_none(), "{flat}");

    let hut = json!([{"floors":1,"eave_m":2.0,"rise_m":4.0,"roof":"cone","volumes":[{"ring":[[0,0],[6,0],[6,10],[0,10]],"floors":1,"eave_m":2.0,"rise_m":4.0,"roof":"cone","plan":{"kind":"round","place":[3.0,5.0,0.0]}}]}]);
    let mut edited = hut.clone();
    apply_edit(&mut edited, &ground, &json!({"overrides":{"floors":2}})).unwrap();
    assert_eq!(edited[0]["volumes"][0]["plan"]["size"], json!([1.0, 1.0, 1.5]));
    assert!(edited[0]["volumes"][0]["rise_m"] == 6.0 && edited[0]["eave_m"] == 3.0, "{edited}");
    apply_edit(&mut edited, &ground, &json!({"overrides":{"floors":1}})).unwrap();
    assert!(edited[0]["volumes"][0]["eave_m"] == 2.0 && edited[0]["volumes"][0]["plan"]["size"][2].as_f64().is_some_and(|k| (k - 1.0).abs() < 1e-9), "{edited}");
}
#[test]
fn a_roof_edit_keeps_the_authored_procedural_bodies_without_replacing_their_plan() {
    let parts = [(rect(0.0,0.0,12.0,6.0),"building"),(rect(1.0,6.0,5.5,12.0),"wing")];
    let shapes: Vec<Shape> = parts.iter().map(|(shape,_)|shape.clone()).collect();
    let arch = json!({"typology":"stone-house","roof":"gable","storeys":[2,2],"material":"stone"});
    let mut original = massing(&input(&parts,&arch,&[],"roof-edit"));
    let volume = &mut original[0]["volumes"][0];
    volume["pan_lines"] = json!([[[0,0.0,0.5]]]);
    volume["pan_snow_sources"] = json!([[0.0,0.0,5.0,12.0,0.0,5.0,0.0,3.0,8.0]]);
    let rings: Vec<Value> = original.as_array().unwrap().iter().map(|piece|piece["volumes"].as_array().map(|volumes|json!(volumes.iter().map(|v|v["ring"].clone()).collect::<Vec<_>>())).unwrap_or(Value::Null)).collect();
    apply_edit(&mut original,&shapes,&json!({"overrides":{"roof":"RF-FLAT","floors":3}})).unwrap();
    assert!(original[0]["volumes"][0].get("pan_lines").is_none());
    assert!(original[0]["volumes"][0].get("pan_snow_sources").is_none());
    for (index,piece) in original.as_array().unwrap().iter().enumerate() {
        assert_eq!(piece["roof"],"flat"); assert_eq!(piece["floors"],3);
        if let Some(volumes)=piece["volumes"].as_array(){assert_eq!(json!(volumes.iter().map(|v|v["ring"].clone()).collect::<Vec<_>>()),rings[index]);}
    }
    let retained=original.clone();
    assert!(apply_edit(&mut original,&shapes,&json!({"overrides":{"roof":"RF-INVALID"}})).is_err());
    assert_eq!(original,retained);
}

fn roof_body(plan: &Shape) -> Value {
    json!({"ring":ring_json(&plan.outer),"floors":2,"eave_m":6.0,"rise_m":2.0,"roof":"hip","ridges":[]})
}

fn check_roof_faces(plan: &Shape, piece: &Value, kind: &str) {
    use super::super::geometry::{area, intersection, union};
    let bodies = piece["volumes"].as_array().unwrap();
    let main = bodies.iter().max_by(|a, b| area(&ring_of(a)).total_cmp(&area(&ring_of(b)))).unwrap();
    assert_eq!(main["roof"], kind, "{piece}");
    assert_eq!(main["rise_m"].as_f64().unwrap() > 0.0, kind != "flat");
    let mut faces = vec![];
    for v in bodies {
        let pans = v["pans"].as_array().unwrap_or_else(|| panic!("Missing faces: {v}"));
        assert!(!pans.is_empty(), "{v}");
        for pan in pans {
            let outer = pan.as_array().unwrap().chunks_exact(3).map(|p| {
                assert!(p[2].as_f64().unwrap() >= v["eave_m"].as_f64().unwrap());
                Point { x: p[0].as_f64().unwrap(), y: p[1].as_f64().unwrap() }
            }).collect();
            faces.push(Shape { outer, holes: vec![] });
        }
    }
    let covered = union(&faces);
    let total: f64 = faces.iter().map(area).sum();
    let unique: f64 = covered.iter().map(area).sum();
    let inside: f64 = covered.iter().flat_map(|f| intersection(plan, f)).map(|s| area(&s)).sum();
    // Display coordinates are rounded to centimetres.
    assert!((total - unique).abs() < 0.05, "overlap: {total} vs {unique}, {piece}");
    assert!((area(plan) - inside).abs() < 0.05 && (unique - inside).abs() < 0.05, "coverage: {inside} of {}, {piece}", area(plan));
}

#[test]
fn roof_edits_cover_the_small_jog_and_the_l_shaped_house() {
    let jog = shape(&[(2493.16,1282.33), (2482.44,1279.17), (2483.53,1275.47),
        (2488.54,1273.55), (2488.54,1273.39), (2495.21,1275.36)]);
    let ell = shape(&[(0.,0.), (12.,0.), (12.,6.), (4.,6.), (4.,13.), (0.,13.)]);
    for plan in [jog, ell] {
        let mut m = json!([{"volumes":[roof_body(&plan)]}]);
        for kind in ["gable", "hip", "shed", "flat", "pyramid"] {
            let code = format!("RF-{}", kind.to_uppercase());
            apply_edit(&mut m, std::slice::from_ref(&plan), &json!({"overrides":{"roof":code}})).unwrap();
            check_volumes(&plan, &m, 0);
            check_roof_faces(&plan, &m[0], kind);
        }
        for kind in ["dome", "cone", "barrel"] {
            apply_edit(&mut m, std::slice::from_ref(&plan), &json!({"overrides":{"roof":kind}})).unwrap();
            check_volumes(&plan, &m, 0);
            let main = &m[0]["volumes"][0];
            assert_eq!(main["roof"], kind);
            assert!(main["rise_m"].as_f64().unwrap() > 0.0 && main.get("pans").is_none());
        }
    }
}

#[test]
fn a_narrow_annex_uses_a_shed_without_vetoing_the_house_roof() {
    let house = rect(0., 0., 12., 6.);
    let wing = rect(2., 6., 4., 11.);
    let whole = shape(&[(0.,0.), (12.,0.), (12.,6.), (4.,6.), (4.,11.), (2.,11.), (2.,6.), (0.,6.)]);
    for kind in ["gable", "hip"] {
        let patch = json!({"overrides":{"roof":kind}});
        let mut m = json!([{"volumes":[roof_body(&wing),roof_body(&house)]}]);
        apply_edit(&mut m, std::slice::from_ref(&whole), &patch).unwrap();
        assert_eq!(m[0]["volumes"][0]["roof"], "shed");
        check_roof_faces(&whole, &m[0], kind);

        let mut separate = json!([{"volumes":[roof_body(&house)]},{"volumes":[roof_body(&wing)]}]);
        apply_edit(&mut separate, &[house.clone(), wing.clone()], &patch).unwrap();
        check_roof_faces(&house, &separate[0], kind);
        check_roof_faces(&wing, &separate[1], "shed");
    }
}

#[test]
fn a_low_gable_closes_at_the_wall_and_a_thin_return_stays_flat() {
    let house = rect(0., 0., 8., 2.);
    let wing = rect(1., 2., 6., 2.3);
    let mut m = json!([{"volumes":[roof_body(&house),roof_body(&wing)]}]);
    let plan = shape(&[(0.,0.), (8.,0.), (8.,2.), (6.,2.), (6.,2.3), (1.,2.3), (1.,2.), (0.,2.)]);
    apply_edit(&mut m, std::slice::from_ref(&plan), &json!({"overrides":{"roof":"gable","roof_pitch_deg":5}})).unwrap();
    check_roof_faces(&plan, &m[0], "gable");
    assert_eq!(m[0]["volumes"][1]["roof"], "flat");
    let main = &m[0]["volumes"][0];
    for x in [0., 8.] {
        assert!(main["gables"].as_array().unwrap().iter().any(|face| face.as_array().unwrap().chunks_exact(3)
            .any(|p| p[0] == x && p[1] == 1.0 && p[2] == 6.09)), "{main}");
    }
}

#[test]
fn generated_courts_never_replace_their_footprint_with_solid_volumes() {
    let mut plan = rect(0., 0., 38., 34.);
    plan.holes.push(rect(4., 4., 34., 30.).outer);
    let parts = [(plan, "building")];
    for (culture, roof) in [("medina", "flat"), ("european-organic", "gable"), ("medina", "dome")] {
        let arch = json!({"roof":roof, "storeys":[2,2], "material":"stone"});
        let m = massing(&Input { culture, ..input(&parts, &arch, &[], "courtyard") });
        let p = &m[0];
        assert!(p.get("volumes").is_none(), "{culture} {roof}: {p}");
        assert!(p["roof"] == "ring" || p["roof"] == "flat");
        if roof == "flat" {
            assert_eq!(p["roof"], "flat");
            assert_eq!(p["rise_m"], 0.0);
        }
    }
}

#[test]
fn a_court_keeps_its_opening_through_roof_and_pitch_edits() {
    let mut plan = rect(0., 0., 20., 20.);
    plan.holes.push(rect(6., 6., 14., 14.).outer);
    let mut m = json!([{"floors":2,"eave_m":6.0,"roof":"flat","ridges":[]}]);
    let plans = &[plan];
    for kind in ["gable", "hip", "shed"] {
        apply_edit(&mut m, plans, &json!({"overrides":{"roof":kind,"roof_pitch_deg":45}})).unwrap();
        assert_eq!(m[0]["roof"], "ring");
        assert_eq!(m[0]["rise_m"], 3.0);
        assert!(m[0].get("pans").is_none() && m[0].get("volumes").is_none());
    }
    apply_edit(&mut m, plans, &json!({"overrides":{"roof_pitch_deg":30}})).unwrap();
    assert_eq!(m[0]["rise_m"], 1.73);
    let before = m.clone();
    assert!(apply_edit(&mut m, plans, &json!({"overrides":{"roof":"cone"}})).unwrap_err().contains("courtyard"));
    assert_eq!(m, before);
    apply_edit(&mut m, plans, &json!({"overrides":{"roof":"flat"}})).unwrap();
    assert_eq!(m[0]["roof"], "flat");
    assert!(m[0].get("pans").is_none());
}

#[test]
fn a_floor_edit_lifts_composed_roofs_and_their_raised_details() {
    let outline = rect(0.0, 0.0, 10.0, 8.0);
    let minor = rect(4.0, 3.0, 5.0, 5.0);
    let pan = json!([0,0,6,10,0,6,5,4,9]);
    let gable = json!([0,0,6,0,8,6,0,4,9]);
    let dormer = json!([4,3,8,5,3,8,4,4,8.5]);
    let mut m = json!([{"volumes":[
        {"ring":ring_json(&outline.outer),"floors":2,"eave_m":6.0,"rise_m":3,"roof":"gable","ridges":[],
            "pans":[pan],"gables":[gable],"pan_snow_sources":[null,pan],"pan_lines":[[[0,0,1]]]},
        {"ring":ring_json(&minor.outer),"floors":1,"base_m":7.0,"eave_m":8.0,"rise_m":0.5,"roof":"gable",
            "pans":[dormer],"minor":true},
    ]}]);
    let lines = m[0]["volumes"][0]["pan_lines"].clone();
    apply_edit(&mut m, &[outline], &json!({"overrides":{"floors":3}})).unwrap();
    let main = &m[0]["volumes"][0];
    assert_eq!(main["pans"], json!([[0,0,9.0,10,0,9.0,5,4,12.0]]));
    assert_eq!(main["gables"], json!([[0,0,9.0,0,8,9.0,0,4,12.0]]));
    assert_eq!(main["pan_snow_sources"], json!([null,[0,0,9.0,10,0,9.0,5,4,12.0]]));
    assert_eq!(main["pan_lines"], lines);
    assert_eq!(m[0]["eave_m"], 9.0);
    let raised = &m[0]["volumes"][1];
    assert_eq!(raised["floors"], 1);
    assert_eq!(raised["base_m"], 10.0);
    assert_eq!(raised["eave_m"], 11.0);
    assert_eq!(raised["pans"], json!([[4,3,11.0,5,3,11.0,4,4,11.5]]));
    assert!(raised.get("gables").is_none());
}

#[test]
fn a_pitch_edit_recomposes_the_same_irregular_hip() {
    let ring = vec![
        Point { x: 0.0, y: 0.0 }, Point { x: 12.0, y: 0.0 },
        Point { x: 10.0, y: 8.0 }, Point { x: 3.0, y: 8.0 },
    ];
    let shape = Shape { outer: ring.clone(), holes: vec![] };
    let mut m = json!([{"volumes":[{"ring":ring_json(&ring),"floors":2,"eave_m":6.0,"rise_m":2.0,
        "roof":"hip","ridges":[[4,4,7,4]],"pans":[]}]}]);
    for pitch in [25.0, 45.0] {
        apply_edit(&mut m, std::slice::from_ref(&shape), &json!({"overrides":{"roof_pitch_deg":pitch}})).unwrap();
        let v = &m[0]["volumes"][0];
        assert_eq!(v["ring"], ring_json(&ring));
        assert_eq!(v["roof"], "hip");
        assert_eq!(v["pans"].as_array().unwrap().len(), 4);
        assert!(v.get("gables").is_none());
    }
    assert!(m[0]["rise_m"].as_f64().unwrap() > 2.0);
}

#[test]
fn unequal_floor_changes_rebuild_a_roof_join_with_its_original_overhang() {
    let house = rect(0.0, 0.0, 12.0, 6.0);
    let wing = rect(2.0, 6.0, 6.0, 12.0);
    let volume = |shape: &Shape, floors: u32, eave: f64, axis: [f64; 2]| json!({"volumes":[{
        "ring":ring_json(&shape.outer),"floors":floors,"eave_m":eave,"rise_m":2.0,
        "roof":"gable","ridges":[],"pans":[],
        "roof_input":[axis[0],axis[1],1.0,0.0,2.0,0.25],
    }]});
    let mut m = json!([volume(&house, 2, 6.0, [1.0, 0.0]), volume(&wing, 1, 2.6, [0.0, 1.0])]);
    apply_edit(&mut m, &[house, wing], &json!({"overrides":{"floors":3}})).unwrap();
    let first = &m[0]["volumes"][0];
    let second = &m[1]["volumes"][0];
    assert_eq!(first["eave_m"], 9.0);
    assert_eq!(second["eave_m"], 7.8);
    assert!(first["pans"].as_array().unwrap().iter().any(|pan| pan.as_array().unwrap().chunks(3)
        .any(|p| p[1].as_f64().unwrap() < -0.2)));
    assert!(second["pans"].as_array().unwrap().iter().any(|pan| pan.as_array().unwrap().chunks(3)
        .any(|p| p[1].as_f64().unwrap() < 5.9)), "{m}");
    assert_eq!(second["roof_input"][5], 0.25);
}

/// A wing needs a roof junction. An unadorned rectangle needs only its ridge.
#[test]
fn touching_roofs_have_valleys_and_plain_rectangles_keep_their_ridge() {
    let parts = [(rect(0.0, 0.0, 12.0, 6.0), "building"), (rect(1.0, 6.0, 5.5, 12.0), "wing")];
    let arch = json!({"typology":"stone-house","roof":"gable","storeys":[2,2],"material":"stone"});
    let fronts = [[Point { x: 0.0, y: 0.0 }, Point { x: 12.0, y: 0.0 }]];
    let volumes = |m: &Value| -> Vec<Value> { m.as_array().unwrap().iter().flat_map(|p| p["volumes"].as_array().cloned().unwrap_or_default()).collect() };
    let rectangles: Vec<_> = (0..32).map(|i| massing(&input(&parts[..1], &arch, &fronts, &format!("home-{i}")))).collect();
    assert!(rectangles.iter().any(|r| {
        let v = volumes(r);
        v.len() == 1 && v[0].get("pans").is_none() && v[0]["ridges"].as_array().is_some_and(|a| !a.is_empty())
    }));
    let complex = massing(&Input { zone: "village", ..input(&parts, &arch, &fronts, "home") });
    let vols = volumes(&complex);
    let pitched: Vec<&Value> = vols.iter().filter(|v| v["roof"] != "flat").collect();
    assert!(pitched.len() >= 2 && pitched.iter().all(|v| v["pans"].as_array().is_some_and(|p| !p.is_empty())), "{complex}");
    // The wing's roof reaches inside the body (y < 6): a valley, not a gable wall on the body's eave.
    let wing = complex[1]["volumes"][0]["pans"].as_array().unwrap();
    assert!(wing.iter().any(|pan| pan.as_array().unwrap().chunks(3).any(|p| p[1].as_f64().unwrap() < 5.5)), "{wing:?}");
    // Deterministic.
    assert_eq!(complex, massing(&Input { zone: "village", ..input(&parts, &arch, &fronts, "home") }));
}

#[test]
fn stepped_landmark_heights_follow_nested_terraces() {
    let terrace = |outer: f64, inner: f64| Shape {
        outer: rect(-outer, -outer, outer, outer).outer,
        holes: vec![rect(-inner, -inner, inner, inner).outer],
    };
    // Deliberately shuffled: preview order must not determine tier height.
    let parts = [(terrace(6.0, 3.0), "terrace"), (rect(-3.0, -3.0, 3.0, 3.0), "shrine"),
        (terrace(12.0, 9.0), "terrace"), (terrace(9.0, 6.0), "terrace")];
    let arch = json!({"roof":"thatch-round","storeys":[1,1],"material":"thatch"});
    let m = massing(&Input { culture: "maya", role: "worship.pyramid-precinct", function: "religious", landmark: true,
        ..input(&parts, &arch, &[], "stepped") });
    let heights: Vec<f64> = m.as_array().unwrap().iter().map(|p| {
        assert_eq!(p["roof"], "flat");
        assert_eq!(p["rise_m"], 0.0);
        assert_eq!(p["cover"], "stone");
        assert_eq!(p["openings"], "none");
        p["eave_m"].as_f64().unwrap()
    }).collect();
    assert_eq!(heights, vec![9.0, 12.0, 3.0, 6.0]);
}

/// A river mill draws a water gristmill (an inca one never a water or
/// wind mill); its massing has a wheel against the rear wall, a smithy a
/// chimney through its roof, a raised granary stilts.
#[test]
fn activity_archetypes_choose_by_context_and_shape_the_massing() {
    use super::super::activities::{pick, LotContext};
    let river = LotContext { river: true, shore: false, open: false };
    for s in ["a", "b", "c", "d"] {
        assert_eq!(pick("craft.mill", "european-organic", river, s), Some("water_gristmill"));
        for ctx in [river, LotContext { open: true, ..river }, LotContext::default()] {
            let id = pick("craft.mill", "inca", ctx, s).unwrap();
            assert!(!id.starts_with("water") && !id.starts_with("wind"), "inca {id}");
        }
    }
    assert_eq!(pick("craft.mill", "european-organic", LotContext { river: false, shore: false, open: true }, "a"), Some("wind_gristmill"));
    let parts = [(rect(0.0, 0.0, 10.0, 12.0), "building")];
    let arch = json!({"roof":"gable","storeys":[2,4],"material":"timber"});
    let fronts = [[Point { x: 0.0, y: 0.0 }, Point { x: 10.0, y: 0.0 }]];
    let vols = |a: &'static str| {
        let m = massing(&Input { archetype: a, role: "craft.mill", function: "workshop", ..input(&parts, &arch, &fronts, "a") });
        m[0]["volumes"].as_array().unwrap().clone()
    };
    let mill = vols("water_gristmill");
    let wheel = mill.iter().find(|v| v["wall"] == "wood" && v["roof"] == "flat").expect("wheel");
    assert!(wheel["ring"].as_array().unwrap().iter().all(|p| p[1].as_f64().unwrap() > 11.9), "wheel behind: {wheel}");
    let smithy = vols("smithy");
    let top = |v: &Value| v["eave_m"].as_f64().unwrap() + v["rise_m"].as_f64().unwrap();
    let chimney = smithy.last().unwrap();
    assert!(chimney["wall"] == "stone" && top(chimney) > top(&smithy[0]), "{smithy:?}");
    assert!(vols("granary_raised")[0]["stilts_m"].as_f64().unwrap() > 0.5);
    assert_eq!(vols("wind_gristmill")[0]["roof"], "cone");
    let sails = &vols("wind_gristmill")[0]["features"][0];
    assert!(sails["kind"] == "sails" && sails["w"].as_f64().unwrap() > 2.0 && sails["h"].as_f64().unwrap() > 0.5, "{sails}");
    assert!(vols("water_gristmill").iter().all(|v| v.get("features").is_none()));
    assert!(vols("").iter().all(|v| v["wall"] != "wood" || v["roof"] != "flat"));
}

#[test]
fn gabled_row_house_turns_its_gable_to_the_street() {
    // 7 m frontage on y = 0, 14 m deep: gable to street → ridge along y.
    let parts = [(rect(0.0, 0.0, 7.0, 14.0), "building")];
    let arch = json!({"roof":"gable","typology":"gabled-row-house","storeys":[2,4],"material":"timber"});
    let fronts = [[Point { x: 0.0, y: 0.0 }, Point { x: 7.0, y: 0.0 }]];
    let m = massing(&input(&parts, &arch, &fronts, "a"));
    let r = &m[0]["ridges"][0];
    let (dx, dy) = (r[2].as_f64().unwrap() - r[0].as_f64().unwrap(), r[3].as_f64().unwrap() - r[1].as_f64().unwrap());
    assert!(dy.abs() > 6.0 && dx.abs() < 0.5, "{m}");
    let floors = m[0]["floors"].as_u64().unwrap();
    assert!((2..=4).contains(&floors), "{m}");
}

#[test]
fn rotated_roof_follows_its_wall_and_uses_the_matching_corner_access() {
    let theta: f64 = 0.63;
    let (s, c) = theta.sin_cos();
    let at = |x: f64, y: f64| Point { x: 30.0 + c * x - s * y, y: -15.0 + s * x + c * y };
    let ring = [at(0.0, 0.0), at(10.0, 0.0), at(10.0, 7.0), at(0.0, 7.0)];
    let fronts = [
        [at(0.0, 15.0), at(0.0, 22.0)],
        [at(-0.2, 0.0), at(-0.2, 3.0)],
        [at(0.0, -0.5), at(10.0, -1.0)],
    ];
    let front = frontage(&ring, &fronts, 1.5).expect("street beside the front wall");
    assert!((front.axis.x - c).abs() < 1e-8 && (front.axis.y - s).abs() < 1e-8);
    let eaves_to_street = roof_axis(&ring, "gable", Some(front), false);
    let gable_to_street = roof_axis(&ring, "gable", Some(front), true);
    assert!((eaves_to_street.x - c).abs() < 1e-8 && (eaves_to_street.y - s).abs() < 1e-8);
    assert!((gable_to_street.x + s).abs() < 1e-8 && (gable_to_street.y - c).abs() < 1e-8);
    assert!(roofing::rectangular_eaves(&ring, gable_to_street));

    let wing = [at(-6.0, 0.0), at(-0.5, 0.0), at(-0.5, 6.0), at(-6.0, 6.0)];
    assert!(frontage(&wing, &fronts, 1.5).is_some_and(|f| f.axis.x.abs() < c));
    let rear = [at(1.0, 8.0), at(9.0, 8.0), at(9.0, 13.0), at(1.0, 13.0)];
    assert!(frontage(&rear, &fronts, 1.5).is_none());
    let a = [at(0.0, 0.0), at(5.0, 0.0)];
    let b = [at(0.0, 0.0), at(0.0, 5.0)];
    let preferred = frontage(&ring, &[a, b], 1.5).unwrap().axis;
    let reordered = frontage(&ring, &[b, a], 1.5).unwrap().axis;
    assert_eq!((preferred.x, preferred.y), (reordered.x, reordered.y));
}

#[test]
fn deeply_skewed_plans_keep_their_walls_in_both_roof_modes() {
    let ring = vec![
        Point { x: 0.0, y: 0.0 },
        Point { x: 10.0, y: 0.0 },
        Point { x: 13.0, y: 7.0 },
        Point { x: 7.0, y: 9.0 },
    ];
    let fronts = [[ring[0], ring[1]]];
    let parts = [(Shape { outer: ring.clone(), holes: vec![] }, "building")];
    let arch = json!({"roof":"gable","typology":"gabled-row-house","storeys":[2,2],"material":"timber"});
    let axis = roof_axis(&ring, "gable", frontage(&ring, &fronts, 1.5), true);
    assert_eq!(fitted_kind(&ring, "gable", axis), "hip");
    assert_eq!(fitted_kind(&ring, "gambrel", axis), "hip");
    assert!(!roofing::rectangular_eaves(&ring, axis));
    let m = massing(&input(&parts, &arch, &fronts, "a"));
    let volume = &m[0]["volumes"][0];
    assert_eq!(volume["ring"], ring_json(&ring));
    assert_eq!(volume["roof"], "hip");
    assert!(volume["rise_m"].as_f64().unwrap() > 0.05, "{m}");
}

#[test]
fn turning_a_home_preserves_its_roof_forms_and_heights() {
    let arch = json!({"roof":"gable","typology":"stone-house","storeys":[2,2],"material":"stone"});
    let cases = [
        ("Rectangle", vec![(rect(0.0, 0.0, 12.0, 7.0), "building")]),
        ("Trapeze", vec![(shape(&[(0.0, 0.0), (12.0, 0.0), (10.0, 7.0), (4.0, 8.0)]), "building")]),
        ("L", vec![(rect(0.0, 0.0, 12.0, 6.0), "building"), (rect(1.0, 6.0, 5.5, 12.0), "wing")]),
    ];
    let mut fixtures = Vec::new();
    let mut differences = Vec::new();
    for (name, original) in cases {
        let mut reference = None;
        for degrees in [0_u32, 25, 45] {
            let (s, c) = (degrees as f64).to_radians().sin_cos();
            let turn = |p: &Point| Point { x: 120.0 + c*p.x - s*p.y, y: 80.0 + s*p.x + c*p.y };
            let parts: Vec<_> = original.iter().map(|(r, label)| (Shape { outer: r.outer.iter().map(turn).collect(), holes: vec![] }, *label)).collect();
            let fronts = [[turn(&Point { x: 0.0, y: -0.3 }), turn(&Point { x: 12.0, y: -0.9 })]];
            let m = massing(&input(&parts, &arch, &fronts, "home"));
            if name == "Trapeze" {
                let volumes = m[0]["volumes"].as_array().unwrap();
                assert!(volumes.iter().any(|v| v["minor"] == true && v["roof"] == "flat"), "trapezoid chimney, {degrees} degrees");
                for v in volumes.iter().filter(|v| v["minor"] == true) {
                    for p in v["ring"].as_array().unwrap() {
                        let p = Point { x: p[0].as_f64().unwrap(), y: p[1].as_f64().unwrap() };
                        assert!(depth_in(&parts[0].0.outer, p) > 0.02, "uncovered roof detail at {p:?}, {degrees} degrees");
                    }
                }
            }
            let signature: Vec<_> = m.as_array().unwrap().iter().flat_map(|piece| piece["volumes"].as_array().unwrap()).map(|v| {
                (v["roof"].clone(), v["eave_m"].clone(), v["rise_m"].clone(), v["minor"].clone())
            }).collect();
            if let Some(expected) = &reference {
                if &signature != expected {
                    differences.push(format!("{name}, {degrees}°: {signature:?} (0°: {expected:?})"));
                }
            } else {
                reference = Some(signature);
            }
            fixtures.push(json!({"name":name, "degrees":degrees,
                "footprint":parts.iter().map(|(shape,_)| shape).collect::<Vec<_>>(), "massing":m, "front":fronts[0]}));
        }
    }
    if let Ok(path) = std::env::var("ROOF_ROTATIONS_OUT") {
        std::fs::write(path, serde_json::to_vec(&fixtures).unwrap()).unwrap();
    }
    assert!(differences.is_empty(), "{}", differences.join("\n"));
}

#[test]
fn giant_storeys_use_the_house_metric_scale() {
    let parts = [(rect(0.0, 0.0, 10.0, 8.0), "building")];
    let arch = json!({"roof":"gable","storeys":[1,1],"material":"stone"});
    let mut i = input(&parts, &arch, &[], "giant-scale");
    let human = massing(&i);
    i.culture = "giant-hold";
    let giant = massing(&i);
    let storeys = |m: &Value| m[0]["eave_m"].as_f64().unwrap() / m[0]["volumes"][0]["body_scale"].as_f64().unwrap_or(1.0);
    assert!((2.6..=4.2).contains(&storeys(&human)) && (2.6..=3.3).contains(&storeys(&giant)), "{human} {giant}");
    assert_eq!(giant[0]["volumes"][0]["body_scale"], 3.5);
    assert_eq!(giant[0]["roof"], "flat", "{giant}");
    let recipe = json!({"roof":"gable","storeys":[3,4],"material":"timber"});
    i.arch = &recipe;
    let tall = massing(&i);
    assert_eq!(tall[0]["eave_m"], giant[0]["eave_m"], "giant houses keep one storey whatever the recipe: {tall}");
}

#[test]
fn culture_house_forms_have_physical_heights_and_roof_plans() {
    let mut fixtures = vec![];
    for (culture, form, w, d) in [
        ("elven", "tree", 14.0, 14.0), ("myconid-colony", "", 10.0, 10.0),
        ("mongol-ordu", "", 7.0, 7.0), ("native-iroquoian", "", 40.0, 6.5),
        ("tibetan-monastery", "", 14.0, 10.0), ("merfolk-tidal", "", 10.0, 8.0),
        ("giant-hold", "", 40.0, 24.0), ("wizard-city", "", 10.0, 8.0),
    ] {
        let arch = super::super::catalogue()["presets"][format!("{culture}/village")]["params"]["arch"].clone();
        let parts = [(rect(0.0, 0.0, w, d), "building")];
        let fronts = [[Point { x: 0.0, y: 0.0 }, Point { x: w, y: 0.0 }]];
        let mut i = input(&parts, &arch, &fronts, "houses-review");
        i.culture = culture;
        if culture == "wizard-city" { i.landmark = true; }
        let m = massing(&i);
        for v in m[0]["volumes"].as_array().unwrap() {
            assert!(v["eave_m"].as_f64().unwrap() > 0.0, "{culture}: {m}");
            if !form.is_empty() && culture != "elven" { assert_eq!(v["form"], form, "{culture}: {m}"); }
        }
        if culture == "myconid-colony" { assert_eq!(m[0]["roof"], "dome"); }
        if form == "longhouse" {
            assert_eq!(m[0]["roof"], "barrel");
            assert_eq!(m[0]["eave_m"], 1.5);
            let r = &m[0]["ridges"][0];
            assert!((r[2].as_f64().unwrap() - r[0].as_f64().unwrap()).abs() > 39.0);
        }
        fixtures.push(json!({"culture":culture,"footprint":[parts[0].0],"massing":m}));
    }
    if let Ok(path) = std::env::var("HOUSES_MASSING_OUT") { std::fs::write(path, serde_json::to_vec(&fixtures).unwrap()).unwrap(); }
}

#[test]
fn elven_settlements_mix_tree_and_ordinary_houses() {
    let parts = [(rect(0.0, 0.0, 14.0, 14.0), "building")];
    let arch = json!({"roof":"gable","storeys":[1,2],"material":"wood"});
    let trees = (0..100).filter(|k| {
        let seed = format!("elf-{k}");
        let mut i = input(&parts, &arch, &[], &seed); i.culture = "elven";
        massing(&i)[0]["volumes"].as_array().unwrap().iter().any(|v| v["form"] == "tree")
    }).count();
    assert!((80..=95).contains(&trees), "{trees} tree dwellings / 100 homes; ground houses must remain a small minority");
}

#[test]
fn mage_towers_are_a_frequent_varied_culture_feature() {
    let parts = [(rect(0.0, 0.0, 10.0, 8.0), "building")];
    let arch = json!({"roof":"hip","storeys":[2,4],"material":"stone"});
    let mut heights = vec![];
    for k in 0..100 {
        let seed = format!("mage-{k}");
        let mut i = input(&parts, &arch, &[], &seed); i.culture = "wizard-city";
        let m = massing(&i);
        for v in m[0]["volumes"].as_array().unwrap() {
            if v["form"] == "tower" {
                assert_eq!(v["roof"], "cone"); heights.push(v["eave_m"].as_f64().unwrap());
            }
        }
    }
    assert!(heights.len() >= 20 && heights.len() <= 55, "{} towers / 100 homes", heights.len());
    assert!(heights.iter().copied().fold(f64::MIN, f64::max) - heights.iter().copied().fold(f64::MAX, f64::min) > 10.0);
}

    /// A people that reserves its towers (`formRoles`): noble houses only, on a wing.
    #[test]
    fn drow_towers_mark_noble_houses_only() {
        let parts = [(rect(5.0, 0.0, 20.0, 9.0), "hall"), (rect(0.0, 0.0, 5.0, 11.0), "crosswing")];
        let arch = json!({"roof":"flat","storeys":[2,3],"material":"dark-stone"});
        let towers = |role: &'static str, landmark: bool| (0..40).map(|k| {
            let seed = format!("drow-{k}");
            let m = massing(&Input { culture: "drow-enclave", role, landmark, ..input(&parts, &arch, &[], &seed) });
            (0..2).map(|i| m[i]["volumes"].as_array().unwrap().iter().filter(|v| v["form"] == "tower").count()).collect::<Vec<_>>()
        }).collect::<Vec<_>>();
        assert!(towers("dwelling.townhouse", false).iter().all(|t| t == &[0, 0]));
        assert!(towers("worship.temple", true).iter().all(|t| t == &[0, 0]));
        assert!(towers("elite.manor", false).iter().all(|t| t == &[0, 1]));
    }

#[test]
fn rear_annex_is_lower_than_the_street_body() {
    let parts = [(rect(0.0, 0.0, 8.0, 10.0), "building"), (rect(2.0, 10.0, 6.0, 15.0), "building")];
    let arch = json!({"roof":"gable","typology":"gabled-row-house","storeys":[3,4],"material":"timber"});
    let fronts = [[Point { x: 0.0, y: 0.0 }, Point { x: 8.0, y: 0.0 }]];
    for seed in ["a", "b", "c", "d"] {
        let m = massing(&input(&parts, &arch, &fronts, seed));
        assert!(m[1]["eave_m"].as_f64() < m[0]["eave_m"].as_f64(), "{m}");
        assert_eq!(m[1]["roof"], "shed", "{m}");
    }
}

#[test]
fn village_homes_are_low_even_in_a_multi_storey_tradition() {
    let parts = [(rect(0.0, 0.0, 7.0, 10.0), "building")];
    let arch = json!({"roof":"gable","typology":"giebelhaus","storeys":[3,5],"material":"timber"});
    let fronts = [[Point { x: 0.0, y: 0.0 }, Point { x: 7.0, y: 0.0 }]];
    let (mut high, mut tall) = (0, 0);
    for k in 0..200 {
        let seed = format!("village-{k}");
        let mut i = input(&parts, &arch, &fronts, &seed);
        i.zone = "village"; i.population = 500; i.pressure = 0.3;
        let f = massing(&i)[0]["floors"].as_u64().unwrap();
        assert!(f <= 3, "{f}");
        high += (f >= 2) as u32; tall += (f == 3) as u32;
        i.zone = "core"; i.population = 50_000;
        assert!(massing(&i)[0]["floors"].as_u64().unwrap() >= 3);
    }
    assert!(high < 90 && tall < 30, "{high} {tall}");
    // `lowRuralHouses` off: the tradition's own range (3–4 floors here).
    for k in 0..50 {
        let seed = format!("village-{k}");
        let mut i = input(&parts, &arch, &fronts, &seed);
        i.zone = "village"; i.population = 500; i.pressure = 0.3; i.low_rural = false;
        assert!(massing(&i)[0]["floors"].as_u64().unwrap() >= 2);
    }
}

#[test]
fn small_homes_follow_distance_and_poverty_without_changing_the_core() {
    let parts = [(rect(0.0, 0.0, 24.0, 12.0), "building")];
    let arch = json!({"roof":"gable","storeys":[2,4],"material":"timber"});
    let share = |zone: &str, district: &str, wealth: f64, distance: f64, outside: bool, farm: bool| {
        let mut single = 0;
        for k in 0..1000 {
            let seed = format!("houses2-{k}");
            let mut m = input(&parts, &arch, &[], &seed);
            m.zone = zone; m.wealth = wealth; m.pressure = 0.5;
            let old = massing(&m);
            let area = super::super::house_mix::HomeContext {
                zone, district, wealth, pressure:m.pressure, distance, outside, farm, low_rural: true,
            }.area_scale(&seed);
            m.small_home = area < 1.0;
            let new = massing(&m);
            assert_eq!(new, massing(&m), "deterministic per lot");
            if m.small_home {
                assert_eq!(new[0]["floors"], 1, "no raised section: {new}");
                assert!(volumes_of(&new, 0).iter().all(|v| v["floors"] == 1));
                assert!((if zone == "middle" && !outside && !farm { 0.88..=0.93 } else { 0.7..=1.0 }).contains(&area));
            } else { assert_eq!(old, new, "unselected lots keep every original draw"); }
            single += usize::from(new[0]["floors"] == 1);
        }
        single as f64 / 1000.0
    };
    let core = share("core", "poor", 0.1, 2.0, true, true);
    let middle = share("middle", "commoner", 0.5, 0.4, false, false);
    let poor = share("middle", "poor", 0.25, 0.4, false, false);
    let low_wealth = share("middle", "commoner", 0.25, 0.4, false, false);
    let near = share("edge", "commoner", 0.5, 0.55, false, false);
    let far = share("edge", "commoner", 0.5, 1.0, false, false);
    // A town-centre middle lot is rarely a one-storey house (a lowered
    // storey range there is a gradual draw, not a rule).
    assert_eq!(core, 0.0); assert!(middle < 0.02, "middle: {middle}");
    assert!((0.45..=0.58).contains(&poor), "poor: {poor}");
    assert_eq!(poor, low_wealth);
    assert!(near > middle && far > near && far > poor, "{middle} {near} {far} {poor}");
    for (zone, district, outside, farm) in [
        ("faubourg", "commoner", false, false),
        ("middle", "commoner", true, false), ("middle", "commoner", false, true),
        ("edge", "gardens", false, false), ("edge", "poor", true, false),
    ] {
        let fringe = share(zone, district, 0.5, 1.0, outside, farm);
        // The height gradient lowers a further share of town lots (low houses in the core too).
        assert!((0.6..=0.8).contains(&fringe), "{zone}/{district}: {fringe}");
    }
    // The countryside is small houses: more of them shrink than at the fringe.
    let village = share("village", "commoner", 0.5, 1.0, false, false);
    // (and the height gradient keeps a village at one or two storeys).
    assert!((0.7..=0.95).contains(&village), "village: {village}");
    eprintln!("houses2 single-storey shares: core={core:.3}, middle={middle:.3}, near={near:.3}, fringe={far:.3}, poor={poor:.3}");
}

#[test]
fn small_home_selection_preserves_landmarks_towers_and_cultural_forms() {
    let parts = [(rect(0.0, 0.0, 24.0, 12.0), "building")];
    let arch = json!({"roof":"gable","storeys":[2,4],"material":"timber"});
    for culture in ["giant-hold", "mongol-ordu", "native-iroquoian", "myconid-colony", "wizard-city", "hadhrami-tower"] {
        let mut m = input(&parts, &Value::Null, &[], "protected");
        m.zone = "faubourg"; m.culture = culture;
        let old = massing(&m); m.small_home = true;
        assert_eq!(old, massing(&m), "{culture}");
        if culture == "giant-hold" {
            assert_eq!(old[0]["floors"], 1);
            assert_eq!(old[0]["roof"], "flat");
        }
    }
    for k in 0..100 {
        let seed = format!("elf-{k}");
        let mut m = input(&parts, &arch, &[], &seed);
        m.zone = "faubourg"; m.culture = "elven";
        let old = massing(&m); m.small_home = true;
        let new = massing(&m);
        let trees = |v: &Value| volumes_of(v, 0).iter().filter(|v| v["form"] == "tree").count();
        assert_eq!(trees(&old), trees(&new));
        if trees(&old) > 0 { assert_eq!(old, new); }
    }
    let tower = [(parts[0].0.clone(), "tower")];
    for (zone, landmark, parts) in [("core", false, parts.as_slice()), ("faubourg", true, parts.as_slice()), ("faubourg", false, tower.as_slice())] {
        let mut m = input(parts, &arch, &[], "protected"); m.zone = zone; m.landmark = landmark;
        let old = massing(&m); m.small_home = true;
        assert_eq!(old, massing(&m));
    }
}

#[test]
fn core_is_taller_than_edge_on_average() {
    let parts = [(rect(0.0, 0.0, 8.0, 12.0), "building")];
    let arch = json!({"roof":"gable","storeys":[1,5],"material":"brick"});
    let fronts = [[Point { x: 0.0, y: 0.0 }, Point { x: 8.0, y: 0.0 }]];
    let mean = |zone: &'static str, pressure: f64| {
        (0..64).map(|i| {
            let seed = format!("s{i}");
            let mut m = input(&parts, &arch, &fronts, &seed);
            m.zone = zone;
            m.pressure = pressure;
            massing(&m)[0]["floors"].as_f64().unwrap()
        }).sum::<f64>() / 64.0
    };
    assert!(mean("core", 0.9) > mean("edge", 0.2) + 1.0);
}

#[test]
fn courtyard_body_gets_a_ring_roof_and_towers_stand_out() {
    let mut court = rect(0.0, 0.0, 20.0, 20.0);
    court.holes.push(rect(6.0, 6.0, 14.0, 14.0).outer);
    let parts = [(court, "building"), (rect(22.0, 0.0, 27.0, 5.0), "tower")];
    let arch = json!({"roof":"tiled-hip","storeys":[1,2],"material":"brick"});
    let fronts = [[Point { x: 0.0, y: 0.0 }, Point { x: 20.0, y: 0.0 }]];
    let m = massing(&input(&parts, &arch, &fronts, "x"));
    assert_eq!(m[0]["roof"], "ring", "{m}");
    assert_eq!(m[1]["roof"], "pyramid", "{m}");
    assert!(m[1]["eave_m"].as_f64() > m[0]["eave_m"].as_f64(), "{m}");
}

fn shape(pts: &[(f64, f64)]) -> Shape {
    Shape { outer: pts.iter().map(|&(x, y)| Point { x, y }).collect(), holes: vec![] }
}
fn volumes_of(m: &Value, k: usize) -> Vec<Value> {
    m[k]["volumes"].as_array().cloned().unwrap_or_default()
}
fn ring_of(v: &Value) -> Shape {
    Shape {
        outer: v["ring"].as_array().unwrap().iter().map(|p| Point { x: p[0].as_f64().unwrap(), y: p[1].as_f64().unwrap() }).collect(),
        holes: vec![],
    }
}
fn check_volumes(piece: &Shape, m: &Value, k: usize) {
    let vols = volumes_of(m, k);
    assert!(!vols.is_empty(), "{m}");
    let pa = super::super::geometry::area(piece);
    let mut sum = 0.0;
    for v in &vols {
        let r = ring_of(v);
        let a = super::super::geometry::area(&r);
        // A chimney or dormer sits on the main volume, adding no ground area.
        if v["minor"] != true { sum += a; }
        let inside: f64 = super::super::geometry::intersection(piece, &r).iter().map(super::super::geometry::area).sum();
        assert!((inside - a).abs() < 0.03 * a + 0.05, "volume leaves the piece: {v}");
        if v["roof"] != "flat" {
            assert_eq!(reflex_count(&r.outer), 0, "pitched volume not convex: {v}");
        }
        for rg in v["ridges"].as_array().unwrap() {
            for (x, y) in [(0, 1), (2, 3)] {
                let p = Point { x: rg[x].as_f64().unwrap(), y: rg[y].as_f64().unwrap() };
                assert!(super::super::geometry::contains(&r, p), "ridge outside ring: {v}");
            }
        }
    }
    assert!((sum - pa).abs() < 0.03 * pa + 0.1, "volumes do not partition the piece: {sum} vs {pa}");
}

#[test]
fn volumes_partition_irregular_pieces_with_inside_ridges() {
    let arch = json!({"roof":"gable","storeys":[2,4],"material":"timber"});
    let fronts = [[Point { x: 0.0, y: 0.0 }, Point { x: 10.0, y: 0.0 }]];
    let pieces = [
        shape(&[(0.0, 0.0), (10.0, 0.0), (10.0, 5.0), (5.0, 5.0), (5.0, 12.0), (0.0, 12.0)]),
        shape(&[(0.0, 0.0), (14.0, 0.0), (12.0, 9.0), (2.0, 7.0)]),
        shape(&[(0.0, 0.0), (22.0, 0.0), (22.0, 9.0), (0.0, 9.0)]),
        shape(&[(0.0, 0.0), (30.0, 0.0), (30.0, 6.0), (18.0, 6.0), (18.0, 14.0), (12.0, 14.0), (12.0, 6.0), (0.0, 6.0)]),
        shape(&[(0.0, 0.0), (12.0, 3.0), (9.0, 14.0), (-2.0, 10.0)]),
        shape(&[(0.0, 0.0), (9.0, 0.0), (9.0, 12.0), (6.0, 12.0), (6.0, 4.0), (3.0, 4.0), (3.0, 12.0), (0.0, 12.0)]),
    ];
    for (k, p) in pieces.iter().enumerate() {
        for seed in ["a", "b", "c", "d", "e", "f"] {
            let parts = [(p.clone(), "building")];
            let m = massing(&input(&parts, &arch, &fronts, seed));
            check_volumes(p, &m, 0);
            if k == 0 || k == 3 || k == 5 {
                assert!(volumes_of(&m, 0).iter().filter(|v| v["minor"] != true).count() >= 2, "non-convex piece {k} gave one volume: {m}");
            }
        }
    }
}

#[test]
fn massing_is_deterministic_per_seed() {
    let parts = [(rect(0.0, 0.0, 20.0, 10.0), "building"), (rect(2.0, 10.0, 8.0, 16.0), "building")];
    let arch = json!({"roof":"gable","storeys":[2,4],"material":"brick"});
    let fronts = [[Point { x: 0.0, y: 0.0 }, Point { x: 20.0, y: 0.0 }]];
    assert_eq!(massing(&input(&parts, &arch, &fronts, "z")), massing(&input(&parts, &arch, &fronts, "z")));
}

#[test]
fn european_sample_mixes_roofs_and_eave_heights() {
    let arch = json!({"roof":"gable","storeys":[2,4],"material":"timber"});
    let fronts = [[Point { x: 0.0, y: 0.0 }, Point { x: 18.0, y: 0.0 }]];
    let parts = [(rect(0.0, 0.0, 18.0, 11.0), "building")];
    let (mut roofs, mut eaves) = (std::collections::BTreeSet::new(), std::collections::BTreeSet::new());
    for i in 0..24 {
        let seed = format!("eu{i}");
        let m = massing(&input(&parts, &arch, &fronts, &seed));
        for v in volumes_of(&m, 0) {
            roofs.insert(v["roof"].as_str().unwrap().to_string());
            eaves.insert((v["eave_m"].as_f64().unwrap() * 10.0) as i64);
        }
    }
    assert!(roofs.len() >= 2 && eaves.len() >= 3, "{roofs:?} {eaves:?}");
}

#[test]
fn mongol_ordu_lives_in_felt_tents() {
    let parts = [(rect(0.0, 0.0, 6.0, 6.0), "building")];
    let fronts = [[Point { x: 0.0, y: 0.0 }, Point { x: 6.0, y: 0.0 }]];
    let mut i = input(&parts, &super::super::catalogue()["presets"]["mongol-ordu/core"]["params"]["arch"], &fronts, "k");
    i.culture = "mongol-ordu";
    let m = massing(&i);
    assert_eq!((&m[0]["roof"], &m[0]["cover"], &m[0]["volumes"][0]["plan"]["people"]), (&json!("cone"), &json!("felt"), &json!("ordu")), "{m}");
    let arch = json!({"roof":"conical","typology":"tipi","storeys":[1,1],"material":"hide"});
    let m = massing(&input(&parts, &arch, &fronts, "k"));
    assert_eq!((m[0]["roof"].as_str(), m[0]["cover"].as_str(), m[0]["wall"].as_str()), (Some("cone"), Some("hide"), Some("hide")), "{m}");
}

#[test]
fn yurts_tipis_and_stilt_houses_read_as_themselves() {
    let parts = [(rect(0.0, 0.0, 6.0, 6.0), "building")];
    let fronts = [[Point { x: 0.0, y: 0.0 }, Point { x: 6.0, y: 0.0 }]];
    let vol = |arch: &Value| massing(&input(&parts, arch, &fronts, "k"))[0]["volumes"][0].clone();
    let yurt = vol(&json!({"roof":"dome","typology":"ger","storeys":[1,1],"material":"felt"}));
    assert_eq!((yurt["form"].as_str(), yurt["roof"].as_str(), yurt["eave_m"].as_f64()), (Some("yurt"), Some("tent"), Some(1.6)), "{yurt}");
    assert!(yurt["rise_m"].as_f64().unwrap() < 1.6, "{yurt}");
    let tipi = vol(&json!({"roof":"conical","typology":"tipi","storeys":[1,1],"material":"hide"}));
    assert_eq!(tipi["plan"]["huts"][0]["form"], "tipi", "{tipi}");
    assert!(tipi["rise_m"].as_f64().unwrap() > 4.0 && tipi["eave_m"].as_f64().unwrap() <= 0.3, "{tipi}");
    let stilt = vol(&json!({"roof":"thatch-round","typology":"stilt-house","storeys":[1,1],"material":"thatch"}));
    assert!(stilt["stilts_m"].as_f64().unwrap() >= 1.8, "{stilt}");
        // A snow house: a low dome and its entrance tunnel towards the street.
        let igloo = massing(&input(&parts, &json!({"roof":"dome","typology":"igloo","storeys":[1,1],"material":"snow"}), &fronts, "k"));
        let (way, dome) = (&igloo[0]["volumes"][0], &igloo[0]["volumes"][1]);
        assert_eq!((way["roof"].as_str(), dome["roof"].as_str(), igloo[0]["roof"].as_str()), (Some("barrel"), Some("dome"), Some("dome")), "{igloo}");
        assert!(dome["eave_m"].as_f64().unwrap() < 1.0 && way["eave_m"].as_f64().unwrap() + way["rise_m"].as_f64().unwrap() < 1.6, "{igloo}");
        for v in [way, dome] {
            let r = ring_of(v);
            let inside: f64 = super::super::geometry::intersection(&parts[0].0, &r).iter().map(super::super::geometry::area).sum();
            assert!((inside - super::super::geometry::area(&r)).abs() < 0.05, "outside its plan: {v}");
        }
        assert!(ring_of(way).outer.iter().any(|p| p.y < 0.3), "the mouth looks on the street: {way}");
    // A landmark of a tent people is a tent, not a stone nave.
    let church = [(rect(0.0, 0.0, 8.0, 14.0), "nave"), (rect(0.0, 14.0, 5.0, 19.0), "tower")];
    let tipi_arch = json!({"roof":"conical","typology":"tipi","storeys":[1,1],"material":"hide"});
    let mut i = input(&church, &tipi_arch, &fronts, "k");
    i.landmark = true;
    for m in massing(&i).as_array().unwrap() { assert_eq!(m["roof"], "tent", "{m}"); }
}

#[test]
fn medina_flat_roofs_get_parapets_and_inner_features() {
    let parts = [(rect(0.0, 0.0, 12.0, 10.0), "building")];
    let fronts = [[Point { x: 0.0, y: 0.0 }, Point { x: 12.0, y: 0.0 }]];
    let arch = json!({"roof":"flat","storeys":[1,2],"material":"adobe"});
    let (mut seen, mut kinds) = (0, std::collections::BTreeSet::new());
    for k in 0..40 {
        let seed = format!("m{k}");
        let mut i = input(&parts, &arch, &fronts, &seed);
        i.culture = "persian";
        let m = massing(&i);
        for v in volumes_of(&m, 0) {
            assert!(v["parapet_m"].as_f64().unwrap() >= 0.5, "{v}");
            let ring = ring_of(&v);
            for f in v["features"].as_array().into_iter().flatten() {
                let p = Point { x: f["x"].as_f64().unwrap(), y: f["y"].as_f64().unwrap() };
                assert!(depth_in(&ring.outer, p) > 1.0, "{f} outside {v}");
                kinds.insert(f["kind"].as_str().unwrap().to_string());
                seen += 1;
            }
        }
    }
    assert!(seen > 0 && kinds.contains("stair") && kinds.contains("windcatcher"), "{kinds:?}");
}

/// Modern styles build in their materials and tint their walls from their
/// palette: a Haussmannian home is cut limestone in its beige range, the
/// towers of a high-rise style vary, a historical culture asks for no tint.
#[test]
fn modern_styles_tint_their_walls_from_their_palette() {
    let parts = [(rect(0.0, 0.0, 16.0, 12.0), "building")];
    let fronts = [[Point { x: 0.0, y: 0.0 }, Point { x: 16.0, y: 0.0 }]];
    let arch = json!({"typology":"apartment-building","roof":"hip","storeys":[5,6],"material":"ashlar"});
    let home = massing(&Input { culture: "haussmannian", ..input(&parts, &arch, &fronts, "paris") });
    let homes = super::super::forms::kit::tints("haussmannian", false).unwrap();
    for p in home.as_array().unwrap() {
        assert_eq!(p["wall"], "ashlar", "{p}");
        assert!(p["tint"].as_str().is_some_and(|t| homes.contains_key(t)), "{p}");
    }
    let tower = [(rect(0.0, 0.0, 30.0, 24.0), "office-block")];
    let glass = json!({"typology":"tower-block","roof":"flat","storeys":[20,40],"material":"glass"});
    let tints: std::collections::BTreeSet<String> = (0..12).map(|k| {
        let seed = format!("tower{k}");
        let m = massing(&Input { culture: "global-high-rise", role: "commerce.office", function: "commerce", ..input(&tower, &glass, &fronts, &seed) });
        assert_eq!(m[0]["wall"], "glass", "{m}");
        m[0]["tint"].as_str().unwrap().to_string()
    }).collect();
    assert!(tints.len() >= 2, "{tints:?}");
    let old = massing(&input(&parts, &json!({"roof":"gable","storeys":[2,3],"material":"stone"}), &fronts, "paris"));
    assert!(old.as_array().unwrap().iter().all(|p| p.get("tint").is_none()), "{old}");
}

    /// A tower style's height ladder: a core lot of a town of 6 000 stays at
    /// four storeys at most (seven at 10 000), the same lot in a city of 100 000 or in a quarter
/// the user set as core rises to a collective block of nine storeys or more.
#[test]
fn modern_heights_climb_the_style_ladder() {
    // A footprint broad enough for a tower (bodies stay under 2.5 × their width).
    let parts = [(rect(0.0, 0.0, 40.0, 40.0), "building")];
    let fronts = [[Point { x: 0.0, y: 0.0 }, Point { x: 40.0, y: 0.0 }]];
    let arch = json!({"typology":"megatower","roof":"flat","storeys":[25,50],"material":"glass"});
    let top = |population: u32, user_core: bool| (0..16).map(|k| {
        let seed = format!("ladder{k}");
        let m = massing(&Input { culture: "cyberpunk", role: "dwelling.house", population, user_core, ..input(&parts, &arch, &fronts, &seed) });
        m.as_array().unwrap().iter().filter_map(|p| p["floors"].as_u64()).max().unwrap()
    }).max().unwrap();
        assert!(top(6_000, false) <= 4, "{}", top(6_000, false));
        assert!(top(10_000, false) <= 7, "{}", top(10_000, false));
    assert!(top(100_000, false) >= TALL_FLOORS as u64, "{}", top(100_000, false));
    assert!(top(10_000, true) >= TALL_FLOORS as u64, "{}", top(10_000, true));
    // A historical tower culture keeps its tradition.
    assert_eq!(super::super::forms::kit::storey_cap("hadhrami-tower", 10_000, false), None);
}

/// Houses of one campaign share walls, cover and storeys; those standing alone
/// do not, and a rebuilt one breaks the row.
#[test]
fn a_campaign_builds_neighbours_alike() {
    let parts = [(rect(0.0, 0.0, 7.0, 7.0), "building")];
    let fronts = [[Point { x: 0.0, y: 0.0 }, Point { x: 7.0, y: 0.0 }]];
    let arch = json!({"roof":"gable","typology":"gabled-row-house","storeys":[2,4],"material":"timber"});
    let alike = |rows: bool| {
        let mut same = 0;
        for row in 0..60 {
            let id = if rows { format!("row-{row}") } else { String::new() };
            let looks: Vec<_> = (0..2).map(|k| {
                let seed = format!("lot-{row}-{k}");
                let m = massing(&Input { campaign: &id, ..input(&parts, &arch, &fronts, &seed) });
                (m[0]["wall"].clone(), m[0]["cover"].clone(), m[0]["floors"].clone(), m[0]["roof"].clone())
            }).collect();
            same += usize::from(looks[0] == looks[1]);
        }
        same
    };
    let (rows, alone) = (alike(true), alike(false));
    assert!(rows >= alone + 10 && rows < 50, "{rows} {alone}");
}

/// A one-storey home keeps its wing under its main eaves; a terrace house may raise one room.
#[test]
fn low_homes_step_their_heights() {
    let parts = [(rect(0.0, 0.0, 10.0, 6.0), "building"), (rect(0.0, 6.0, 4.0, 12.0), "wing")];
    let fronts = [[Point { x: 0.0, y: 0.0 }, Point { x: 10.0, y: 0.0 }]];
    let hall = json!({"roof":"tiled-hip","storeys":[1,1],"material":"brick"});
    let terrace = json!({"roof":"flat","storeys":[1,1],"material":"mud"});
    let mut rooms = 0;
    for k in 0..40 {
        let seed = format!("low-{k}");
        let m = massing(&Input { culture: "chinese", role: "dwelling.house", ..input(&parts, &hall, &fronts, &seed) });
        let bodies: Vec<Value> = volumes_of(&m, 0).into_iter().filter(|v| v["minor"] != true).collect();
        let eave = bodies.iter().map(|v| v["eave_m"].as_f64().unwrap()).fold(0.0, f64::max);
        assert!(m[1]["eave_m"].as_f64().unwrap() < eave - 0.15, "{m}");
        let size = |v: &Value| super::super::geometry::area(&ring_of(v));
        assert!(bodies.iter().all(|v| size(v) <= size(&bodies[0]) + 0.01), "the older body keeps the larger share: {m}");
        let m = massing(&Input { culture: "medina", role: "dwelling.house", ..input(&parts[..1], &terrace, &fronts, &seed) });
        rooms += usize::from(m[0]["floors"] == 2);
        check_volumes(&parts[0].0, &m, 0);
    }
    assert!((8..=32).contains(&rooms), "{rooms} upper rooms in 40 terrace houses");
}

/// A documented house says which of its other walls stand on a street, its wing's too, with the gable each carries.
#[test]
fn a_typed_house_on_a_corner_has_a_second_street_wall() {
    let arch = json!({"roof":"gable","typology":"gabled-row-house","storeys":[2,4],"material":"timber"});
    let home = super::super::forms::house_types::named("european-organic", "jettied-row");
    let parts = [(rect(0.0, 0.0, 7.0, 5.5), "building"), (rect(3.5, 5.5, 7.0, 10.0), "building")];
    let p = |x, y| Point { x, y };
    let fronts = [[p(0.0, 0.0), p(7.0, 0.0)], [p(7.0, 0.0), p(7.0, 10.0)]];
    let house = Some(super::super::forms::house_types::Laid { home, wall: fronts[0], porch: 0.0 });
    let sides = |fronts: &[[Point; 2]]| massing(&Input { culture: "european-organic", house, ..input(&parts, &arch, fronts, "corner") })[0]["front"]["sides"].clone();
    let both = sides(&fronts);
    let both = both.as_array().unwrap();
    assert_eq!(both.len(), 2, "{both:?}");
    assert!(both.iter().all(|s| s["edge"][0] == 7.0 && s["edge"][2] == 7.0));
    assert!(both[0]["rise"].as_f64().unwrap() > 2.0 && both[0]["wing"].is_null() && both[1]["wing"]["floors"].as_u64().unwrap() >= 1);
    assert!(sides(&fronts[..1]).is_null());
}

/// A documented type is raised whole: storeys, heights and roof in its own range, and its street wall described.
#[test]
fn a_typed_house_keeps_the_proportions_of_its_type() {
    let arch = json!({"roof":"gable","typology":"gabled-row-house","storeys":[2,4],"material":"timber"});
    for (id, culture, w, d, floors, eave, rise) in [
        ("jettied-row", "european-organic", 7.0, 5.5, 2..=3, 4.5..=8.0, 2.5..=4.2),
        ("gabled-hall", "european-organic", 6.0, 11.0, 2..=3, 4.5..=8.6, 3.3..=4.8),
        ("giebelhaus", "hanseatic", 8.5, 17.0, 1..=2, 4.4..=8.3, 6.0..=8.0),
        ("schiera", "italian-comune", 5.5, 9.5, 2..=4, 5.5..=13.2, 1.3..=1.9),
        ("portico-house", "italian-comune", 8.0, 12.0, 2..=3, 6.0..=11.0, 1.7..=2.3),
    ] {
        let home = super::super::forms::house_types::named(culture, id);
        let parts = [(rect(0.0, 0.0, w, d), "building")];
        let fronts = [[Point { x: 0.0, y: 0.0 }, Point { x: w, y: 0.0 }]];
        let house = Some(super::super::forms::house_types::Laid { home, wall: fronts[0], porch: 0.0 });
        for k in 0..30 {
            let seed = format!("{id}-{k}");
            let m = massing(&Input { culture, house, pressure: 0.8, ..input(&parts, &arch, &fronts, &seed) });
            let (e, r) = (m[0]["eave_m"].as_f64().unwrap(), m[0]["rise_m"].as_f64().unwrap());
            let front = &m[0]["front"];
            assert!(eave.contains(&e) && rise.contains(&r), "{id}: eave {e} rise {r}");
            assert!(floors.contains(&(front["floors"].as_u64().unwrap() as usize)) && front["type"] == id && m[0]["floors"] == front["floors"]);
            for v in m[0]["volumes"].as_array().unwrap() {
                // Nothing leaves the lot but the thickness of a gable.
                assert!(v["ring"].as_array().unwrap().iter().all(|p| {
                    let (x, y) = (p[0].as_f64().unwrap(), p[1].as_f64().unwrap());
                    (-0.07..=w + 0.07).contains(&x) && (-0.07..=d + 0.07).contains(&y)
                }), "{id}: {v}");
                assert!(v["base_m"].as_f64().unwrap_or(0.0) < v["eave_m"].as_f64().unwrap());
            }
        }
    }
}
