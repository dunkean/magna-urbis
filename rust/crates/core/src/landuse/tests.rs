use super::geom::{area, contains, inside, p, piece, rect, region_area};
use super::*;
fn fixture() -> Value {
    serde_json::from_str(include_str!("../../tests/fixtures/landuse-ts.json")).unwrap()
}
fn floats(v: &Value) -> Vec<f32> {
    arr(v).iter().map(|v| num(v) as f32).collect()
}
fn input(v: &Value) -> Input {
    let n = num(&v["n"]) as usize;
    let total = n * n;
    serde_json::from_value(serde_json::json!({"seed":v["seed"],"w":n,"h":n,"cell":v["cell"],"mapSize":n as f64*num(&v["cell"]),"biome":"temperate","seaLevel":0,"seaFraction":0,"height":v["height"],"slope":v["slope"],"water":vec![0;total],"cost":v["cost"],"hab":vec![12;total],"dWater":vec![300;total],"dSea":vec![1e6;total],"options":{"mapSize":n as f64*num(&v["cell"]),"culture":"frankish","size":"village","relief":"flat"},"geometry":{"roads":[],"settlements":[],"terrain":{"coastline":[],"islands":[],"lakes":[],"rivers":[]},"site":{"center":{"x":320,"y":320},"reserveRadius":50}},"plan":v["plan"]})).unwrap()
}
#[test]
fn ts_vectorizer_and_natural_cover_fixture() {
    let f = fixture();
    let v = &f["vector"];
    let r = vectorize(
        &floats(&v["mask"]),
        num(&v["w"]) as usize,
        num(&v["h"]) as usize,
        num(&v["cell"]),
        num(&v["minArea"]),
        serde_json::from_value(v["win"].clone()).unwrap(),
    );
    let expected = regions(&v["regions"]);
    assert_eq!(r.len(), expected.len());
    for (a, b) in r.iter().zip(&expected) {
        assert_eq!(a.holes.len(), b.holes.len());
        assert_eq!(a.outer.len(), b.outer.len());
        for (a, b) in a.outer.iter().zip(&b.outer) {
            assert!((a.x - b.x).abs() < 1e-10 && (a.y - b.y).abs() < 1e-10);
        }
        assert!((region_area(a) - region_area(b)).abs() < 1e-8);
    }
    // Without settlements the land is wild: only woods, marsh and the floodplain meadow of real rivers are classed
    // (the TS fixture's pasture is now unclassified ground); this fixture has no river geometry, so no meadow.
    let result = generate_natural_cover(&input(&f)).unwrap();
    assert!(result.areas.iter().all(|a| ["forest", "marsh"].contains(&a.kind.as_str())));
    let total: f64 = result
        .areas
        .iter()
        .map(|a| area(&a.poly).abs() - a.holes.iter().map(|h| area(h).abs()).sum::<f64>())
        .sum();
    assert!(total <= num(&f["natural"]["area"]) + 1e-6);
}
#[test]
fn floodplain_meadow_follows_river_size_and_relief() {
    // A plain rising 4 cm per metre away from a straight north-south river in the middle of the map.
    let f = fixture();
    let mut i = input(&f);
    let (w, h, cell) = (i.w, i.h, i.cell);
    let xr = 0.5 * w as f64 * cell;
    for k in 0..w * h {
        let x = ((k % w) as f64 + 0.5) * cell;
        i.height[k] = (8.0 + 0.04 * (x - xr).abs()) as f32;
        i.slope[k] = 0.02;
    }
    let river = |width: f64| {
        serde_json::json!([{ "path": [{ "x": xr, "y": 0.0 }, { "x": xr, "y": h as f64 * cell }], "width": [width, width] }])
    };
    let side = |fl: &[bool], near: bool| {
        (0..w * h).filter(|&k| fl[k] && {
            let d = (((k % w) as f64 + 0.5) * cell - xr).abs();
            if near { d <= 40.0 } else { d > 200.0 }
        }).count()
    };
    // A large desert river keeps a meadow on its valley floor, bounded by its flood stage, not a fixed buffer.
    i.biome = "desert".into();
    i.geometry["terrain"]["rivers"] = river(60.0);
    let fl = floodplain_meadow(&i, w, h, cell);
    assert!(side(&fl, true) > 0);
    assert_eq!(side(&fl, false), 0);
    // A desert wadi keeps none; the same small stream in a temperate climate does.
    i.geometry["terrain"]["rivers"] = river(5.0);
    assert!(floodplain_meadow(&i, w, h, cell).iter().all(|&m| !m));
    i.biome = "temperate".into();
    assert!(side(&floodplain_meadow(&i, w, h, cell), true) > 0);
}
#[test]
fn retained_lakes_exclude_smoothed_landuse() {
    use super::{boolean as bo, geom::*};
    let mut i = input(&fixture());
    let before = generate_rural(&i).unwrap();
    // A sub-cell lake is smaller than the generic vectorizer's hole threshold.
    // Put it in a real field so an empty result cannot make this guard pass.
    let point = (0..i.w * i.h)
        .map(|c| {
            p(
                (c % i.w) as f64 * i.cell + 0.5 * i.cell,
                (c / i.w) as f64 * i.cell + 0.5 * i.cell,
            )
        })
        .find(|&q| {
            before.layer.areas.iter().any(|a| a.kind == "field" && inside(&a.region(), q))
        })
        .expect("fixture must contain a field cell");
    let lake = rect(point.x, point.y, 12.0, 12.0, 0.0);
    i.geometry["terrain"]["lakes"] = serde_json::json!([lake]);
    let c = raster::idx(point, i.w, i.h, i.cell);
    i.water[c] = 2;
    i.d_water[c] = 0.0;
    let lakes = ground::lake_regions(&i);
    assert_eq!(lakes.len(), 1);
    let rural = generate_rural(&i).unwrap().layer;
    let natural = generate_natural_cover(&i).unwrap();
    for layer in [&rural, &natural] {
        assert!(!layer.areas.is_empty());
        for a in &layer.areas {
            let wet = bo::safe(&[a.region()], &lakes, bo::Op::Intersection);
            assert!(
                wet.iter().map(region_area).sum::<f64>() < 0.01,
                "{} overlaps lake", a.kind
            );
            for strip in &a.strips {
                let wet = bo::safe(&[piece(strip.clone())], &lakes, bo::Op::Intersection);
                assert!(
                    wet.iter().map(region_area).sum::<f64>() < 0.01,
                    "field strip overlaps lake"
                );
            }
        }
    }
    // Dry islands remain holes in water for ground clipping and urban placement.
    let island = rect(point.x, point.y, 4.0, 4.0, 0.0);
    i.geometry["terrain"]["lakes"] = serde_json::json!([lake, island]);
    let lakes = ground::lake_regions(&i);
    assert_eq!(lakes.len(), 1);
    assert_eq!(lakes[0].holes.len(), 1);
    assert!(!inside(&lakes[0], point));
}

#[test]
fn drawn_coast_keeps_islands_dry_without_closed_water_domains() {
    use super::geom::*;
    let mut i = input(&fixture());
    let sea = rect(100.0, 100.0, 100.0, 100.0, 0.0);
    let island = rect(110.0, 110.0, 10.0, 10.0, 0.0);
    let outside = rect(200.0, 200.0, 10.0, 10.0, 0.0);
    i.geometry["terrain"]["coastline"] = serde_json::json!([sea]);
    i.geometry["terrain"]["islands"] = serde_json::json!([island, outside]);

    let sea_regions = ground::water_regions(&i);
    assert_eq!(sea_regions.len(), 1);
    assert_eq!(sea_regions[0].holes.len(), 1);
    assert!(inside(&sea_regions[0], p(100.0, 100.0)));
    assert!(!inside(&sea_regions[0], p(110.0, 110.0)));
    assert!(!inside(&sea_regions[0], p(200.0, 200.0)));

    // An explicit closed-domain payload stays authoritative even when empty.
    i.geometry["terrain"]["water"] = serde_json::json!([]);
    assert!(ground::water_regions(&i).is_empty());
}

#[test]
fn drawn_rivers_cut_every_class() {
    use super::{boolean as bo, geom::*};
    // A drawn river through a field, as the V2 sends it: a closed water domain (`terrain.water`), with no river cell in
    // the water raster (the coarse raster and the drawn river disagree). No class may lie on it, and the land use
    // reaches its banks on both sides.
    let mut i = input(&fixture());
    let before = generate_rural(&i).unwrap();
    let field = before.layer.areas.iter().find(|a| a.kind == "field").expect("fixture must contain a field");
    let c = centroid(&field.poly);
    let bank = ribbon(&[p(c.x - 400.0, c.y - 90.0), p(c.x + 400.0, c.y + 90.0)], 14.0);
    i.geometry["terrain"]["water"] = serde_json::json!([[bank]]);
    let river = ground::water_regions(&i);
    assert_eq!(river.len(), 1);
    let out = generate_rural(&i).unwrap().layer;
    assert!(out.areas.iter().any(|a| a.kind == "field"));
    for a in &out.areas {
        let wet = bo::safe(&[a.region()], &river, bo::Op::Intersection);
        assert!(wet.iter().map(region_area).sum::<f64>() < 0.5, "{} on the river", a.kind);
        for strip in &a.strips {
            let wet = bo::safe(&[piece(strip.clone())], &river, bo::Op::Intersection);
            assert!(wet.iter().map(region_area).sum::<f64>() < 0.5, "field strip on the river");
        }
    }
    // The same river as a centre line with its drawn width (`terrain.rivers`) is the same authority.
    i.geometry["terrain"]["water"] = serde_json::json!([]);
    i.geometry["terrain"]["rivers"] = serde_json::json!([{ "path": [p(c.x - 400.0, c.y - 90.0), p(c.x + 400.0, c.y + 90.0)], "width": [14.0, 14.0] }]);
    let river = ground::water_regions(&i);
    let out = generate_rural(&i).unwrap().layer;
    for a in &out.areas {
        let wet = bo::safe(&[a.region()], &river, bo::Op::Intersection);
        assert!(wet.iter().map(region_area).sum::<f64>() < 0.5, "{} on the river ribbon", a.kind);
    }
}

#[test]
fn dense_wood_claims_cultivated_land() {
    use super::rural::{dense_wood, wood_claims, DENSE_WOOD};
    // A lone dense cell never converts (no salt-and-pepper); a dense block converts its inside only.
    let n = 9;
    let mut stands = vec![0.3_f32; n * n];
    stands[2 * n + 2] = 0.9;
    for y in 4..9 {
        for x in 4..9 {
            stands[y * n + x] = 0.8;
        }
    }
    let dense = dense_wood(&stands, n);
    assert!(!dense[2 * n + 2]);
    assert!(dense[6 * n + 6] && !dense[4 * n + 4]);
    assert!(DENSE_WOOD > 0.22);
    // Holdings are given up whole or kept whole: a field mostly in dense wood goes, one mostly outside stays entire.
    let mut cls = vec![0_u8; n * n];
    for y in 0..9 {
        for x in 0..3 {
            cls[y * n + x] = 1; // a field outside the wood
        }
    }
    for y in 4..9 {
        for x in 5..9 {
            cls[y * n + x] = 5; // an orchard mostly in the wood
        }
    }
    let claimed = wood_claims(&cls, &dense, n);
    assert!((0..n * n).filter(|&i| cls[i] == 1).all(|i| !claimed[i]));
    assert!((0..n * n).filter(|&i| cls[i] == 5).all(|i| claimed[i]));
    // On the fixture: a dense wood over the whole map leaves no field, orchard or garden; light woods keep them.
    let f = fixture();
    let crops = |forest: f32| {
        let mut i = input(&f);
        i.natural_forest = vec![forest; i.w * i.h];
        if let Some(plan) = &mut i.plan {
            plan["farmingIntensity"] = serde_json::json!(0);
        }
        let out = generate_rural(&i).unwrap();
        out.layer
            .areas
            .iter()
            .filter(|a| ["field", "orchard", "garden"].contains(&a.kind.as_str()))
            .map(|a| area(&a.poly).abs() - a.holes.iter().map(|h| area(h).abs()).sum::<f64>())
            .sum::<f64>()
    };
    let (light, dense) = (crops(0.3), crops(0.9));
    assert!(light > 0.0 && dense < 0.5 * light, "crop area {light} -> {dense}");
}

#[test]
fn underdark_rural_land_is_fungus_beds_and_cave_floor() {
    // No surface fields, orchards, meadows, pastures or woods underground: cultivated land is fungus beds
    // (garden, cultivation 'fungal'), the rest the wild cave floor (commons) or cave pools (marsh).
    let f = fixture();
    let mut i = input(&f);
    i.biome = "underdark".into();
    let out = generate_rural(&i).unwrap();
    assert!(!out.layer.areas.is_empty());
    for a in &out.layer.areas {
        assert!(["garden", "commons", "marsh"].contains(&a.kind.as_str()), "{} underground", a.kind);
        if a.kind == "garden" {
            assert_eq!(a.cultivation.as_deref(), Some("fungal"));
        }
    }
    // Farms stand by the cave towns: no roadside farms or farm hamlets, and the farms on unreached floor stay few.
    let (farms, people) = (out.layer.farmsteads.len(), out.stats["field.people"]);
    assert!(farms <= rural::cave_farm_cap(people), "{farms} farms for {people} people");
    let hamlet = |f: &Value| arr(&f["tags"]).iter().any(|t| s(t) == "hamlet");
    assert!(!out.layer.farmsteads.iter().any(hamlet));
    let caps = [0.0, 2600.0, 15000.0, 1e6].map(rural::cave_farm_cap);
    assert_eq!(caps, [0, 6, 30, 40]);
}

fn rural_study() -> Input {
    let (n, cell) = (64, 25.0);
    let total = n * n;
    let center = p(450.0, 800.0);
    let footprint = piece(rect(center.x, center.y, 100.0, 100.0, 0.0));
    let mut study: Input = serde_json::from_value(serde_json::json!({
        "seed": "rural-terrain-study", "w": n, "h": n, "cell": cell, "mapSize": n as f64 * cell,
        "biome": "temperate", "height": vec![30.0; total], "slope": vec![0.025; total],
        "water": vec![0; total], "hab": vec![10.0; total],
        "dWater": vec![500.0; total], "dSea": vec![1e6; total],
        "soil": vec![0.70; total],
        "soilContext": { "w": n, "h": n, "cell": cell, "x0": 0.0, "y0": 0.0 },
        "options": { "culture": "frankish", "relief": "hills", "climate": "temperate", "mapSize": n as f64 * cell },
        "geometry": {
            "site": { "center": center, "reserveRadius": 70.0 },
            "roads": [], "terrain": { "rivers": [] },
            "settlements": [{ "main": true, "key": "west", "center": center, "population": 120 }]
        },
        "plan": { "footprint": [footprint], "population": 120, "cropSurplus": 0.2, "farmsteads": false }
    })).unwrap();
    study.pass = vec![1; total];
    let start = (center.y / cell) as usize * n + (center.x / cell) as usize;
    study.travel_from = Some(start);
    study.cost = crate::site::travel_cost(n, cell, start, &study.pass, &study.height);
    study
}

fn agricultural_overlap(layer: &Layer, sample: &Region) -> f64 {
    layer
        .areas
        .iter()
        .filter(|a| ["field", "orchard", "garden"].contains(&a.kind.as_str()))
        .flat_map(|a| boolean::safe(&[a.region()], std::slice::from_ref(sample), boolean::Op::Intersection))
        .map(|r| region_area(&r))
        .sum()
}

#[test]
fn the_strip_between_two_villages_reaches_both_real_lot_edges() {
    // At 6 m per cell, the former setback consumed two of six columns.
    let mut study = rural_study();
    let cell = 6.0;
    study.cell = cell;
    study.map_size = study.w as f64 * cell;
    study.soil_context["cell"] = serde_json::json!(cell);
    study.options["mapSize"] = serde_json::json!(study.map_size);
    study.options["landuseDiversity"] = serde_json::json!(false);
    study.soil.fill(0.94);
    let west = p(114.0, 192.0);
    let east = p(270.0, 192.0);
    let left = piece(rect(west.x, west.y, 120.0, 180.0, 0.0));
    let right = piece(rect(east.x, east.y, 120.0, 180.0, 0.0));
    study.geometry = serde_json::json!({
        "site": { "center": west, "reserveRadius": 80.0 },
        "roads": [], "terrain": { "rivers": [] },
        "settlements": [
            {"main":true, "center":west, "population":450, "key":"west"},
            {"main":false, "center":east, "population":450, "key":"east"}
        ]
    });
    study.plan = Some(serde_json::json!({
        "population":450, "farmsteads":false, "farmingIntensity":100,
        "footprint":[left, right], "settlementFootprints":{"west":[left],"east":[right]}
    }));
    let start = raster::idx(west, study.w, study.h, cell);
    study.travel_from = Some(start);
    study.cost = crate::site::travel_cost(study.w, cell, start, &study.pass, &study.height);
    let layer = generate_rural(&study).unwrap().layer;
    for lot in [&left, &right] {
        assert!(agricultural_overlap(&layer, lot) < 0.1);
    }
    for x in [176.0, 208.0] {
        let edge = piece(rect(x, 192.0, 4.0, 150.0, 0.0));
        let cropped = agricultural_overlap(&layer, &edge);
        assert!(cropped > 300.0, "edge {x} cultivated {cropped} m² / 600");
    }
}

#[test]
fn productive_land_shared_by_two_villages_keeps_uncultivated_gaps() {
    let mut study = rural_study();
    let cell = 75.0;
    let extent = study.w as f64 * cell;
    let west = p(1250.0, 2350.0);
    let east = p(3500.0, 2450.0);
    let west_footprint = piece(rect(west.x, west.y, 160.0, 120.0, 0.0));
    let east_footprint = piece(rect(east.x, east.y, 160.0, 120.0, 0.0));
    study.seed = "fertile-shared-countryside".into();
    study.cell = cell;
    study.map_size = extent;
    study.options["mapSize"] = serde_json::json!(extent);
    study.soil.fill(0.90);
    study.soil_context["cell"] = serde_json::json!(cell);
    study.geometry = serde_json::json!({
        "site": { "center": west, "reserveRadius": 100.0 },
        "roads": [{ "path": [p(0.0, 1950.0), west, east, p(extent, 2850.0)], "width": 8.0 }],
        "terrain": { "rivers": [] },
        "settlements": [
            { "main": true, "key": "west", "center": west, "population": 3400 },
            { "main": false, "key": "east", "center": east, "population": 3400, "extent": east_footprint.outer }
        ]
    });
    study.plan = Some(serde_json::json!({
        "footprint": [west_footprint], "settlementFootprints": { "east": [east_footprint] },
        "population": 3400, "cropSurplus": 0.5, "farmsteads": false, "farmingIntensity": 0
    }));
    let start = raster::idx(west, study.w, study.h, cell);
    study.travel_from = Some(start);
    study.cost = crate::site::travel_cost(study.w, cell, start, &study.pass, &study.height);
    let result = generate_rural(&study).unwrap();
    let map_ha = extent * extent / 1e4;
    let coverage = result.stats["field.selectedHa"] / map_ha;
    assert!((0.3..=0.76).contains(&coverage), "cultivated share {:.1}%", coverage * 100.0);
    assert!(result.stats["field.marginHa"] > 0.10 * map_ha);
    assert!(result.layer.areas.iter().any(|area| area.kind == "field"));
    assert!(result.layer.areas.iter().any(|area| area.kind == "pasture"));

    study.plan.as_mut().unwrap()["farmingIntensity"] = serde_json::json!(100);
    let agricultural = generate_rural(&study).unwrap();
    assert_eq!(agricultural.stats["field.marginHa"], 0.0);
    assert!(agricultural.stats["field.selectedHa"] > result.stats["field.selectedHa"]);
    assert!(
        agricultural.stats["field.largestBlockHa"] > result.stats["field.largestBlockHa"] * 1.2,
        "largest area in hectares: scattered {}, continuous {}",
        result.stats["field.largestBlockHa"], agricultural.stats["field.largestBlockHa"]
    );

    study.natural_forest = vec![0.8; study.w * study.h];
    let opened = generate_rural(&study).unwrap();
    study.plan.as_mut().unwrap()["farmingIntensity"] = serde_json::json!(0);
    let wooded = generate_rural(&study).unwrap();
    let forest_area = |out: &RuralOutput| {
        out.layer.areas.iter().filter(|a| a.kind == "forest").map(|a| region_area(&a.region())).sum::<f64>()
    };
    assert!(opened.stats["field.selectedHa"] > 0.2 * map_ha);
    assert_eq!(wooded.stats["field.selectedHa"], 0.0);
    assert!(forest_area(&opened) > 0.0 && forest_area(&opened) < 0.8 * forest_area(&wooded));
}

#[test]
fn farming_intensity_changes_the_cultivated_area_on_retained_maps() {
    // Measure final polygons (fields including closes, gardens and orchards, minus holes)
    // and report the earlier cell selection separately. The denominator includes the lake.
    let measure = |study: &mut Input, intensity: u32, factor: f64| {
        study.plan.as_mut().unwrap()["farmingIntensity"] = serde_json::json!(intensity);
        let out = generate_rural(study).unwrap();
        let ha = study.map_size.powi(2) / 1e4;
        let selected = out.stats["field.selectedHa"];
        let cultivated = out.stats["field.geometricHa"];
        let share = 100.0 * cultivated / ha;
        println!(
            "farming: {} at {intensity}%: {cultivated:.2}/{ha:.2} ha ({share:.2}%), {selected:.2} ha selected",
            study.seed,
        );
        assert_eq!(out.stats["field.intensityFactor"], factor);
        assert!(selected <= out.stats["field.budgetHa"]);
        assert!(selected <= out.stats["field.labourHa"]);
        assert!(cultivated > 0.0 && cultivated <= ha);
        share
    };
    let mut plain = rural_study();
    assert_eq!(generate_rural(&plain).unwrap().stats["field.intensityFactor"], 1.0);
    let low = measure(&mut plain, 0, 0.5);
    let middle = measure(&mut plain, 50, 1.0);
    let high = measure(&mut plain, 100, 2.0);
    assert!(low < middle && middle < high, "cultivated shares {low}, {middle}, {high}");

    let mut wooded = rural_study();
    wooded.seed = "wooded-hamlet".into();
    wooded.natural_forest = (0..wooded.w * wooded.h)
        .map(|i| if i % wooded.w >= wooded.w / 2 { 0.8 } else { 0.0 })
        .collect();
    measure(&mut wooded, 100, 2.0);

    let mut lake = rural_study();
    lake.seed = "lakeside-village".into();
    lake.plan.as_mut().unwrap()["population"] = serde_json::json!(450);
    lake.geometry["settlements"][0]["population"] = serde_json::json!(450);
    let shore = piece(rect(950.0, 800.0, 400.0, 500.0, 0.0));
    lake.geometry["terrain"]["lakes"] = serde_json::json!([shore.outer]);
    for i in 0..lake.w * lake.h {
        let x = (i % lake.w) as f64 * lake.cell + lake.cell / 2.0;
        let y = (i / lake.w) as f64 * lake.cell + lake.cell / 2.0;
        lake.d_water[i] = ((x - 950.0).abs() - 200.0).max(0.0).hypot(((y - 800.0).abs() - 250.0).max(0.0)) as f32;
        if inside(&shore, p(x, y)) {
            lake.water[i] = 2;
            lake.pass[i] = 0;
        }
    }
    lake.cost = crate::site::travel_cost(lake.w, lake.cell, lake.travel_from.unwrap(), &lake.pass, &lake.height);
    assert!(measure(&mut lake, 100, 2.0) <= 100.0 * (1.0 - region_area(&shore) / lake.map_size.powi(2)));
}

#[test]
fn farmland_share_scales_the_cultivated_area() {
    let kind_area = |layer: &Layer, kind: &str| layer.areas.iter().filter(|a| a.kind == kind).map(|a| region_area(&a.region())).sum::<f64>();
    let today = generate_rural(&rural_study()).unwrap();
    let mut whole = rural_study();
    whole.plan.as_mut().unwrap()["farmlandShare"] = serde_json::json!(1.0);
    let explicit = generate_rural(&whole).unwrap();
    assert_eq!(serde_json::to_value(&today.layer.areas).unwrap(), serde_json::to_value(&explicit.layer.areas).unwrap());
    assert_eq!(serde_json::to_value(&today.layer.farmsteads).unwrap(), serde_json::to_value(&explicit.layer.farmsteads).unwrap());
    assert_eq!(today.stats["field.selectedHa"], explicit.stats["field.selectedHa"]);
    assert_eq!(today.stats["field.envelopeHa"], explicit.stats["field.envelopeHa"]);
    assert_eq!(today.stats["field.budgetHa"], explicit.stats["field.budgetHa"]);

    let mut cropped = rural_study();
    cropped.plan.as_mut().unwrap()["farmlandShare"] = serde_json::json!(0.4);
    let less = generate_rural(&cropped).unwrap();
    assert_eq!(less.stats["field.farmlandShare"], 0.4);
    assert!(less.stats["field.envelopeHa"] < today.stats["field.envelopeHa"]);
    assert!(less.stats["field.budgetHa"] < today.stats["field.budgetHa"]);
    let (fields, fewer) = (kind_area(&today.layer, "field"), kind_area(&less.layer, "field"));
    assert!(today.stats["field.selectedHa"] > 0.0 && fields > 0.0);
    assert!(less.stats["field.selectedHa"] < today.stats["field.selectedHa"], "{} ha vs {} ha selected", less.stats["field.selectedHa"], today.stats["field.selectedHa"]);
    assert!(fewer < fields, "{fewer} m² of fields at 0.4 vs {fields} m² at 1");
    // The town's garden belt is laid before the allocation and keeps its size.
    let gardens = kind_area(&today.layer, "garden");
    assert!(kind_area(&less.layer, "garden") >= 0.9 * gardens, "gardens {} m² vs {gardens} m²", kind_area(&less.layer, "garden"));
}

#[test]
fn temperate_farmland_keeps_orchards() {
    // A temperate village on well-drained loam, 500 m from any river: its orchards are rainfed and ring the village.
    // The climate table alone: the culture's mix (vineyards, a smaller crop budget) is not what this checks.
    let mut study = rural_study();
    study.options["landuseDiversity"] = false.into();
    let out = generate_rural(&study).unwrap();
    let kind_area = |kind: &str| out.layer.areas.iter().filter(|a| a.kind == kind).map(|a| region_area(&a.region())).sum::<f64>();
    let (orchards, fields) = (kind_area("orchard"), kind_area("field"));
    let farmland = orchards + fields + kind_area("garden");
    assert!(out.stats.get("n.orchard").copied().unwrap_or(0.0) > 0.0, "no orchard region");
    assert!(orchards >= 0.02 * farmland, "orchards {orchards} m² of {farmland} m² farmland");
    assert!(orchards < fields, "orchards {orchards} m² outgrow fields {fields} m²");
}

#[test]
fn farmland_share_reads_the_plan_within_bounds() {
    let share = |v: Value| rural::farmland_share(&serde_json::json!({ "farmlandShare": v }));
    assert_eq!(rural::farmland_share(&Value::Null), 1.0);
    assert_eq!(rural::farmland_share(&serde_json::json!({})), 1.0);
    assert_eq!(share(serde_json::json!(0.4)), 0.4);
    assert_eq!(share(serde_json::json!(0.0)), 0.05);
    assert_eq!(share(serde_json::json!(3.0)), 1.0);
    assert_eq!(share(serde_json::json!("half")), 1.0);
}

#[test]
fn fertile_terrace_can_outweigh_settlement_distance() {
    let mut study = rural_study();
    for (i, soil) in study.soil.iter_mut().enumerate() {
        *soil = if i % study.w < 29 { -0.95 } else { 0.85 };
    }
    let result = generate_rural(&study).unwrap();
    let near = piece(rect(400.0, 800.0, 550.0, 1300.0, 0.0));
    let terrace = piece(rect(1000.0, 800.0, 450.0, 1300.0, 0.0));
    let near_area = agricultural_overlap(&result.layer, &near);
    let terrace_area = agricultural_overlap(&result.layer, &terrace);
    assert!(near_area < 1.0, "{near_area} m² cultivated on sterile ground");
    assert!(terrace_area >= 10_000.0, "only {terrace_area} m² on the fertile terrace");
    let repeated = generate_rural(&study).unwrap();
    assert_eq!(
        serde_json::to_value(&result.layer.areas).unwrap(),
        serde_json::to_value(&repeated.layer.areas).unwrap()
    );
}

#[test]
fn isolated_bank_needs_its_own_workers() {
    let mut study = rural_study();
    let river = piece(rect(800.0, 800.0, 50.0, 1600.0, 0.0));
    study.geometry["terrain"]["water"] = serde_json::json!([[river.outer]]);
    for i in 0..study.water.len() {
        if (31..=32).contains(&(i % study.w)) {
            study.water[i] = 3;
            study.pass[i] = 0;
        }
    }
    study.cost = crate::site::travel_cost(
        study.w, study.cell, study.travel_from.unwrap(), &study.pass, &study.height,
    );
    let bank = piece(rect(1160.0, 800.0, 500.0, 1300.0, 0.0));
    let isolated = generate_rural(&study).unwrap();
    assert!(agricultural_overlap(&isolated.layer, &bank) < 1.0);

    let center = p(1090.0, 810.0);
    let footprint = piece(rect(center.x, center.y, 100.0, 100.0, 0.0));
    study.geometry["settlements"].as_array_mut().unwrap().push(serde_json::json!({
        "main": false, "key": "east", "center": center, "population": 120, "extent": footprint.outer
    }));
    study.plan.as_mut().unwrap()["settlementFootprints"] = serde_json::json!({ "east": [footprint] });
    let settled = generate_rural(&study).unwrap();
    assert!(agricultural_overlap(&settled.layer, &bank) >= 10_000.0);
}

#[test]
fn small_excavation_cuts_cultivated_polygons_exactly() {
    let mut study = rural_study();
    let initial = generate_rural(&study).unwrap();
    let crops: Vec<_> = initial.layer.areas.iter()
        .filter(|a| ["field", "orchard", "garden"].contains(&a.kind.as_str()))
        .map(Area::region)
        .collect();
    let footprint = (0..study.w * study.h)
        .map(|i| p((i % study.w) as f64 * study.cell + 6.0, (i / study.w) as f64 * study.cell + 6.0))
        .map(|q| piece(rect(q.x, q.y, 7.0, 7.0, 0.0)))
        .find(|r| crops.iter().any(|crop| r.outer.iter().all(|&q| inside(crop, q))))
        .expect("a sub-cell excavation should fit inside a cultivated polygon");
    study.plan.as_mut().unwrap()["activityReserve"] = serde_json::json!([footprint]);
    let excavated = generate_rural(&study).unwrap();
    assert!(agricultural_overlap(&excavated.layer, &footprint) < 0.01);
    assert!(excavated.layer.reserve.contains(&footprint.outer));
    assert!(excavated.layer.areas.iter().any(|a| a.kind == "field"));
}

#[test]
fn arid_cultivation_requires_dependable_freshwater() {
    let mut study = rural_study();
    study.biome = "desert".into();
    study.options["climate"] = serde_json::json!("desert");
    let path = [p(770.0, 0.0), p(770.0, 1600.0)];
    for i in 0..study.water.len() {
        let x = (i % study.w) as f64 * study.cell + 0.5 * study.cell;
        let d = (x - 770.0).abs();
        study.d_water[i] = d as f32;
        study.hab[i] = if d < 22.0 { 0.0 } else { 5.0 };
        study.height[i] = study.hab[i];
        if d < 22.0 {
            study.water[i] = 3;
            study.pass[i] = 0;
        }
    }
    study.geometry["terrain"]["rivers"] = serde_json::json!([
        { "path": path, "width": [44.0, 44.0], "seasonal": true }
    ]);
    let map = piece(rect(800.0, 800.0, 1600.0, 1600.0, 0.0));
    let dry = generate_rural(&study).unwrap();
    assert!(agricultural_overlap(&dry.layer, &map) < 1.0);
    study.geometry["terrain"]["rivers"][0]["seasonal"] = serde_json::json!(false);
    let watered = generate_rural(&study).unwrap();
    assert!(agricultural_overlap(&watered.layer, &map) >= 5_000.0);
    assert!(watered.layer.areas.iter().any(|a| ["garden", "orchard"].contains(&a.kind.as_str())));

    study.geometry["terrain"]["rivers"] = serde_json::json!([]);
    for water in &mut study.water {
        if *water == 3 {
            *water = 1;
        }
    }
    let shore = generate_rural(&study).unwrap();
    assert!(agricultural_overlap(&shore.layer, &map) < 1.0);
}

#[test]
fn draining_lake_supports_a_compact_oasis() {
    let mut study = rural_study();
    let outlet = p(700.0, 800.0);
    let lake_cell = raster::idx(outlet, study.w, study.h, study.cell);
    let shore_cell = raster::idx(p(520.0, 800.0), study.w, study.h, study.cell);
    study.water[lake_cell] = 2;
    study.height[lake_cell] = 25.0;
    study.geometry["terrain"]["rivers"] = serde_json::json!([{
        "path": [outlet, p(950.0, 800.0)], "width": [14.0, 14.0], "perennial": true, "source": "lake"
    }]);
    assert_eq!(suitability::fresh_supply(&study)[shore_cell], 2);
    study.geometry["terrain"]["rivers"][0]["source"] = serde_json::json!("edge");
    assert_eq!(suitability::fresh_supply(&study)[shore_cell], 0);
}

#[test]
fn traced_shallow_limits_lose_their_cell_staircase() {
    // A straight field limit 6 degrees off the grid, traced from the class raster as `vectorize` does on a large map:
    // flat runs of about ten cells joined by one-cell steps. Straightened, it stays within a third of a cell of a
    // straight line; the ring stays simple, keeps its area and moves no vertex beyond the 0.6-cell cap.
    let (n, cell) = (160_usize, 25.0);
    let (a, half_u, half_v) = (6.0_f64.to_radians(), 50.0 * cell, 18.0 * cell);
    let (ca, sa, cx, cy) = (a.cos(), a.sin(), 80.3 * cell, 79.7 * cell);
    let local = |q: Point| {
        let (dx, dy) = (q.x - cx, q.y - cy);
        (dx * ca + dy * sa, -dx * sa + dy * ca)
    };
    let mask: Vec<f32> = (0..n * n)
        .map(|i| {
            let (u, v) = local(p((i % n) as f64 * cell + 0.5 * cell, (i / n) as f64 * cell + 0.5 * cell));
            if u.abs() < half_u && v.abs() < half_v { 1.0 } else { 0.0 }
        })
        .collect();
    let win = Window { x0: 0, y0: 0, x1: n as isize - 1, y1: n as isize - 1 };
    let traced = vectorize(&mask, n, n, cell, 1200.0, win);
    assert_eq!(traced.len(), 1);
    let ring = &traced[0].outer;
    // Peak-to-peak distance, in cells, of the vertices along the middle of the lower long side to its true line.
    let staircase = |ring: &[Point]| {
        let d: Vec<f64> = ring
            .iter()
            .map(|&q| local(q))
            .filter(|&(u, v)| u.abs() < 0.6 * half_u && v < 0.0)
            .map(|(_, v)| (v + half_v) / cell)
            .collect();
        assert!(d.len() > 20, "too few vertices on the measured side: {}", d.len());
        d.iter().cloned().fold(f64::MIN, f64::max) - d.iter().cloned().fold(f64::MAX, f64::min)
    };
    let straight = raster::straighten_traced(ring, cell);
    let (before, after) = (staircase(ring), staircase(&straight));
    assert!(before > 0.45, "the traced limit should show the cell staircase: {before:.2} cell");
    assert!(after < 0.3, "straightened limit still stepped: {after:.2} cell (traced {before:.2})");
    assert_eq!(straight.len(), ring.len());
    assert!(!raster::crosses_itself(&straight, cell));
    assert!((area(&straight).abs() / area(ring).abs() - 1.0).abs() < 0.01);
    assert!(ring.iter().zip(&straight).all(|(a, b)| (a.x - b.x).hypot(a.y - b.y) <= 0.6 * cell + 1e-9));
}

/// The rural study on a uniform terrain with `cell` (m) and a raster-only lake south of a shore 6 degrees off the grid
/// (no drawn water: the limit is traced from the cells); also the line's start and direction.
fn shore_study(cell: f64) -> (Input, Point, Point) {
    let mut study = rural_study();
    let (n, extent) = (study.w, study.w as f64 * cell);
    let (origin, along) = (p(0.0, 1050.0), p(6.0_f64.to_radians().cos(), 6.0_f64.to_radians().sin()));
    study.cell = cell;
    study.map_size = extent;
    study.options["mapSize"] = serde_json::json!(extent);
    study.soil_context["cell"] = serde_json::json!(cell);
    for i in 0..n * n {
        let q = p((i % n) as f64 * cell + 0.5 * cell, (i / n) as f64 * cell + 0.5 * cell);
        if (q.x - origin.x) * along.y - (q.y - origin.y) * along.x < 0.0 {
            study.water[i] = 2;
            study.d_water[i] = 0.0;
        }
    }
    let center: Point = serde_json::from_value(study.geometry["site"]["center"].clone()).unwrap();
    let start = raster::idx(center, n, n, cell);
    study.travel_from = Some(start);
    study.cost = crate::site::travel_cost(n, cell, start, &study.pass, &study.height);
    (study, origin, along)
}

#[test]
fn raster_water_limits_lose_their_staircase_at_every_cell_size() {
    // Beside a water cell of the raster alone, class limits kept the cell staircase: flat runs exactly on the grid axes
    // joined by one-cell steps, one per 1 / sin(6 deg) = 9.6 cells. Straightened like every other limit, the shore of
    // every class follows the 6-degree line: axis-parallel runs a cell long stay rare, at both cell sizes.
    for cell in [25.0, 50.0] {
        let (study, origin, along) = shore_study(cell);
        let extent = study.w as f64 * cell;
        let out = generate_rural(&study).unwrap();
        let offset = |q: Point| (q.x - origin.x) * along.y - (q.y - origin.y) * along.x;
        let near_shore = |q: Point| offset(q).abs() < 1.2 * cell && q.x > 2.0 * cell && q.x < extent - 2.0 * cell;
        let (mut shore, mut steps) = (0.0, 0);
        for a in &out.layer.areas {
            for ring in std::iter::once(&a.poly).chain(&a.holes) {
                let mut run = 0.0;
                for k in 0..ring.len() {
                    let (u, v) = (ring[k], ring[(k + 1) % ring.len()]);
                    let (dx, dy, len) = (v.x - u.x, v.y - u.y, (v.x - u.x).hypot(v.y - u.y));
                    let on_shore = len > 0.0 && near_shore(u) && near_shore(v) && (dx * along.x + dy * along.y).abs() > 0.9 * len;
                    if on_shore {
                        shore += len;
                    }
                    if on_shore && (dx.abs() < 0.009 * len || dy.abs() < 0.009 * len) {
                        run += len;
                        continue;
                    }
                    steps += usize::from(run >= cell);
                    run = 0.0;
                }
                steps += usize::from(run >= cell);
            }
        }
        assert!(shore > 20.0 * cell, "cell {cell} m: only {shore:.0} m of class limit along the shore");
        // A straight 6° shore still has a few honest axis-parallel stretches; a staircase has one per cell.
        assert!(steps as f64 <= (shore / 400.0).ceil(), "cell {cell} m: {steps} axis-parallel runs along {shore:.0} m of shore");
    }
}

#[test]
fn fields_never_spill_over_a_farm_lot() {
    // The farms leave the class raster with a rim; the fields traced, straightened and warped next to them are cut by
    // the exact lots and drives, so no field reaches into a lot.
    let mut study = rural_study();
    let extent = study.w as f64 * study.cell;
    // Roadside farms (rural_farms.rs): a village base count, tripled by the dense smallholdings, on two roads that run
    // through the working ring of the village (0.025 to 0.42 of its cultivation scale) inside the map margins.
    study.geometry["roads"] = serde_json::json!([
        { "path": [p(0.0, 780.0), p(extent, 840.0)], "width": 6.0 },
        { "path": [p(450.0, 0.0), p(470.0, extent)], "width": 6.0 }
    ]);
    study.geometry["settlements"][0]["population"] = serde_json::json!(600);
    study.options["size"] = serde_json::json!("village");
    let plan = study.plan.as_mut().unwrap();
    plan["population"] = serde_json::json!(600);
    plan["farmsteads"] = serde_json::json!(true);
    plan["denserSmallholdings"] = serde_json::json!(true);
    let out = generate_rural(&study).unwrap();
    assert!(!out.layer.farmsteads.is_empty(), "the study should hold farms");
    let fields: Vec<Region> = out.layer.areas.iter().filter(|a| a.kind == "field").map(Area::region).collect();
    assert!(!fields.is_empty());
    for farm in &out.layer.farmsteads {
        let lot = piece(poly(&farm["lot"]));
        let spilled: f64 = boolean::safe(&fields, std::slice::from_ref(&lot), boolean::Op::Intersection).iter().map(region_area).sum();
        assert!(spilled < 1.0, "{spilled:.1} m² of field inside the lot of a farm at {}", farm["pos"]);
    }
}

#[test]
fn ts_rural_and_farm_fixture() {
    let f = fixture();
    let result = generate_rural(&input(&f)).unwrap();
    let total: f64 = result
        .layer
        .areas
        .iter()
        .map(|a| area(&a.poly).abs() - a.holes.iter().map(|h| area(h).abs()).sum::<f64>())
        .sum();
    // The historical TS plan covered almost the whole raster. A dry gap may now be
    // unclassified, but its area must come from the margins reserved by the allocator.
    // Keep the 1% tracing allowance on top of that budget.
    let expected = num(&f["rural"]["area"]);
    let reserved_m2 = result.stats["field.marginHa"] * 10_000.0;
    let bounds = (0.99 * expected - reserved_m2)..=1.01 * expected;
    assert!(bounds.contains(&total), "rural area {total}, TS reference {expected}, reserved {reserved_m2}");
    assert!(result.layer.areas.iter().any(|area| area.kind == "field"));
    assert!(result.stats["strips"] > 0.0);
    fn near(actual: &Value, expected: &Value) {
        match (expected, actual) {
            (Value::Number(a), Value::Number(b)) => {
                assert!((a.as_f64().unwrap() - b.as_f64().unwrap()).abs() < 1e-9)
            }
            (Value::Array(a), Value::Array(b)) => {
                assert_eq!(a.len(), b.len());
                for (a, b) in a.iter().zip(b) {
                    near(b, a);
                }
            }
            (Value::Object(a), Value::Object(b)) => {
                assert_eq!(a.len(), b.len());
                for (k, v) in a {
                    near(&b[k], v);
                }
            }
            _ => assert_eq!(actual, expected),
        }
    }
    // Fields the farm gained after the TS reference was frozen are not in the fixture.
    fn without_later_fields(v: &mut Value) {
        match v {
            Value::Object(m) => {
                m.remove("enclosure");
                m.remove("heightM");
                m.values_mut().for_each(without_later_fields);
            }
            Value::Array(a) => a.iter_mut().for_each(without_later_fields),
            _ => {}
        }
    }
    for farm in arr(&f["farms"]) {
        let mut actual: Value =
            serde_json::from_str(&farm_geometry(&serde_json::to_string(farm).unwrap()).unwrap())
                .unwrap();
        without_later_fields(&mut actual);
        near(&actual, &farm["expected"]);
    }
}

#[test]
fn binary_geometry_preserves_regions_and_tool_coordinate_shapes() {
    let expected = vec![Region {
        outer: vec![
            Point {
                x: -0.0,
                y: 1.0 / 3.0,
            },
            Point { x: 12.5, y: -2.0 },
            Point { x: 0.0, y: 9.0 },
        ],
        holes: vec![vec![Point { x: 1.0, y: 2.0 }; 3]],
    }];
    let bytes = wire::encode(&expected).unwrap();
    let actual: Vec<Region> = serde_json::from_value(wire::decode_reply(&bytes).unwrap()).unwrap();
    assert_eq!(actual[0].outer, expected[0].outer);
    assert_eq!(
        actual[0].outer[0].x.to_bits(),
        expected[0].outer[0].x.to_bits()
    );
    assert_eq!(actual[0].holes, expected[0].holes);
    // Both point objects and local-farm coordinate tuples retain their JS shape.
    let value = serde_json::json!({"world":expected,"local":[[1.25,2.5],[3.5,4.5]]});
    assert_eq!(
        wire::decode_reply(&wire::encode_value(&value).unwrap()).unwrap(),
        value
    );
    let v = wire::decode_header(
        "{\"path\":{\"$xy\":[0,3]}}",
        &bytes[4 + u32::from_le_bytes(bytes[..4].try_into().unwrap()) as usize..],
    )
    .unwrap();
    assert_eq!(poly(&v["path"]), expected[0].outer);
    assert!(wire::decode_header("{\"$xy\":[0,100]}", &[0; 16]).is_err());
}

#[test]
fn overlay_sanitizes_degenerate_rings_and_keeps_horticulture_seed() {
    use super::{boolean as bo, geom::*};
    let f: Value = serde_json::from_str(include_str!("horticulture-ts.json")).unwrap();
    let mut source = regions(&f["source"]);
    source[0].holes = vec![
        vec![p(1.0, 2.0)],
        vec![p(0.0, 0.0); 3],
        vec![p(f64::NAN, 0.0); 3],
    ];
    source.push(piece(vec![p(f64::INFINITY, 0.0); 3]));
    source.push(piece(vec![p(0.0, 0.0), p(1.0, 1.0), p(2.0, 2.0)]));
    let actual = bo::safe(&source, &regions(&f["cuts"]), bo::Op::Difference);
    let expected = regions(&f["regions"]);
    assert_eq!(actual.len(), expected.len());
    assert_eq!(actual[0].outer, expected[0].outer);
    let rr = Rng::new("horticulture-fixture").fork("rural");
    let noise = Noise::new(rr.fork("angle"));
    let noise_fn = |x, y| noise.noise(x, y);
    let ctx = fields::Context {
        dir: &|_, _| 0.2,
        slope: &|_, _| 0.01,
        closed: true,
        noise: &noise_fn,
        regular: true,
        access: true,
        min_area: Some(100.0),
        strips_at: None,
        shape: fields::Shape::default(),
    };
    let mut net = fields::Net::default();
    for r in actual {
        let mut rng = rr.fork(&format!("horticulture:{}:{}", r.outer[0].x, r.outer[0].y));
        fields::partition(&r, &ctx, &mut rng, &mut net);
    }
    let expected = arr(&f["net"]["furlongs"]);
    assert_eq!(net.furlongs.len(), expected.len());
    for (a, b) in net.furlongs.iter().zip(expected) {
        assert!((a.row_angle - num(&b["angle"])).abs() < 1e-8);
        let ring = poly(&b["outer"]);
        assert_eq!(a.region.outer.len(), ring.len());
        for (a, b) in a.region.outer.iter().zip(ring) {
            assert!(dist(*a, b) < 0.002);
        }
    }
}

#[test]
fn seed_one_thin_reserves_stay_unpainted_in_layer_and_landscape_ground() {
    // Original seed-1 main-city back-land snapshots. Area and interior probes come
    // from an independent planar difference on the unrounded polygons.
    let cases: Value =
        serde_json::from_str(include_str!("../../tests/fixtures/landuse-thin-reserves.json")).unwrap();
    for case in arr(&cases) {
        let mut i = input(&fixture());
        i.geometry["urban"] = serde_json::json!({
            "blocks": [case["block"]],
            "blockInfo": [{"kind":"block"}],
            "backLand": case["reserves"],
        });
        let layer = ground::operation(
            &i,
            &serde_json::json!({"operation": "layer-ground", "urban": i.geometry["urban"]}),
        )
        .unwrap();
        let landscape = urban_landscape_ground(&i, false);
        // The render cache dries an already-cut layer, or cuts a macro quarter directly.
        let cached_layer = ground::dry_ground(&serde_json::json!({
            "source": layer, "protection": [], "water": [],
        }));
        let cached_quarter = ground::dry_ground(&serde_json::json!({
            "source": [{"outer": case["block"], "holes": []}],
            "protection": case["reserves"], "water": [],
        }));
        let ground_point = serde_json::from_value::<Point>(case["groundPoint"].clone()).unwrap();
        let reserve_point = serde_json::from_value::<Point>(case["reservePoint"].clone()).unwrap();
        let painted = |regions: &[Region], point| {
            regions.iter().any(|region| {
                contains(&region.outer, point)
                    && !region.holes.iter().any(|hole| contains(hole, point))
            })
        };
        for result in [&layer, &landscape, &cached_layer, &cached_quarter] {
            assert!(!painted(result, reserve_point), "reserve {}", case["target"]);
            assert!(painted(result, ground_point), "dry ground beside {}", case["target"]);
            let painted_area: f64 = result.iter().map(region_area).sum();
            let expected = num(&case["expectedArea"]);
            assert!(
                (painted_area - expected).abs() < 0.01,
                "reserve {} painted {painted_area} m², expected {expected} m²",
                case["target"]
            );
        }
        let roof = [
            p(ground_point.x - 0.5, ground_point.y - 0.5),
            p(ground_point.x + 0.5, ground_point.y - 0.5),
            p(ground_point.x + 0.5, ground_point.y + 0.5),
            p(ground_point.x - 0.5, ground_point.y + 0.5),
        ];
        i.geometry["urban"]["buildings"] = serde_json::json!([{"poly": roof}]);
        let covered = landscape_cover_ground(&i, &landscape);
        assert!(!painted(&covered, reserve_point));
        assert!(!painted(&covered, ground_point));
        let covered_area: f64 = covered.iter().map(region_area).sum();
        assert!((covered_area - (num(&case["expectedArea"]) - 1.0)).abs() < 0.01);
    }
}

#[test]
fn dry_ground_wire_clips_water_polygons_and_protected_land() {
    let strip = |left: i32, right: i32| serde_json::json!({
        "outer": [{"x":left,"y":0},{"x":right,"y":0},{"x":right,"y":10},{"x":left,"y":10}],
        "holes": []
    });
    let header = serde_json::json!({
        "operation": "dry-ground", "seed":"", "w":2, "h":2, "cell":8,
        "source":[strip(0,10)], "protection":[strip(0,1)], "water":[strip(6,12)]
    });
    let reply = wire::execute(&header.to_string(), &[]).unwrap();
    let clipped = regions(&wire::decode_reply(&reply).unwrap());
    assert_eq!(clipped.len(), 1);
    assert!((region_area(&clipped[0]) - 50.0).abs() < 1e-6);
    assert!(clipped[0].outer.iter().all(|p| (1.0..=6.0).contains(&p.x)));
}

#[test]
fn numeric_planes_and_bad_river_widths_return_errors() {
    let bytes: Vec<_> = [1.0_f64 / 3.0, 2.5]
        .iter()
        .flat_map(|n| n.to_le_bytes())
        .collect();
    let decoded = wire::decode_header(r#"{"width":{"$f64":[0,2]}}"#, &bytes).unwrap();
    assert_eq!(
        num(&decoded["width"][0]).to_bits(),
        (1.0_f64 / 3.0).to_bits()
    );
    assert!(wire::decode_header(r#"{"$f64":[18446744073709551615,2]}"#, &bytes).is_err());
    let mut i = input(&fixture());
    i.geometry["terrain"]["rivers"] =
        serde_json::json!([{ "path": [{"x":0,"y":0},{"x":10,"y":10}], "width": [2] }]);
    assert!(ground::water_ground(&i).is_err());
    let v = serde_json::json!({"operation":"water-ground"});
    assert!(ground::operation(&i, &v).is_err());
    // An invalid layer cannot discard an independent, valid layer.
    i.geometry["terrain"]["rivers"] = serde_json::json!([]);
    i.geometry["urban"] = serde_json::json!({"blocks":[[{"x":0,"y":0},{"x":10,"y":0},{"x":10,"y":10},{"x":0,"y":10}]],"blockInfo":[{"kind":"block"}]});
    i.geometry["settlements"] =
        serde_json::json!([{ "main":false,"urban":{"blocks":[[{"x":null,"y":0}]]} }]);
    assert!(!urban_landscape_ground(&i, false).is_empty());
}
#[test]
fn tile_water_halving_matches_tile_by_tile_cuts() {
    // A wavy sea 12.4 x 6.7 km with an island: thousands of vertices over 13 x 8 tiles.
    let n = 2000;
    let mut outer: Vec<_> = (0..=n).map(|k| {
        let x = 300.0 + 12_400.0 * k as f64 / n as f64;
        p(x, 2_000.0 + 400.0 * (x / 170.0).sin())
    }).collect();
    outer.extend([p(12_700.0, 8_700.0), p(300.0, 8_700.0)]);
    let island: Vec<_> = (0..40).map(|k| {
        let a = k as f64 * std::f64::consts::TAU / 40.0;
        p(6_100.0 + 900.0 * a.cos(), 5_300.0 + 700.0 * a.sin())
    }).collect();
    let sea = Region { outer, holes: vec![island] };
    let focus = geom::bbox(&[p(0.0, 0.0), p(20_000.0, 20_000.0)]);
    let tiled = ground::tile_water(&[sea.clone()], focus);
    // Reference: the sea cut by each 1 km tile square, one after the other.
    let mut expected = vec![];
    for j in 1..9 {
        for i in 0..13 {
            let (x, y) = (i as f64 * 1000.0, j as f64 * 1000.0);
            expected.extend(boolean::safe(&[sea.clone()], &[piece(vec![p(x, y), p(x + 1000.0, y), p(x + 1000.0, y + 1000.0), p(x, y + 1000.0)])], boolean::Op::Intersection));
        }
    }
    assert_eq!(tiled.len(), expected.len());
    let total = |v: &[Region]| v.iter().map(region_area).sum::<f64>();
    assert!((total(&tiled) - total(&expected)).abs() < 1.0, "{} vs {}", total(&tiled), total(&expected));
    assert!((total(&tiled) - region_area(&sea)).abs() < 1.0);
    for (a, b) in tiled.iter().zip(&expected) {
        assert!((region_area(a) - region_area(b)).abs() < 0.01);
    }
}
#[test]
fn landuse_tables_and_class_contract_agree() {
    use super::profile::{Biome, Culture, classes, cultures, farming};
    let contract = classes();
    for k in KINDS.iter().filter(|k| !k.is_empty()) {
        assert!(contract.contains_key(*k), "raster kind {k} missing from classes.json");
    }
    for (k, c) in contract {
        if let Some(p) = &c.parent {
            assert!(contract[p].parent.is_none(), "{k}: parent {p} is not a base class");
        }
    }
    let t = farming();
    let catalogue = crate::data::doc("catalogue");
    assert_eq!(cultures().len(), catalogue["cultures"].as_object().unwrap().len(), "every culture has a landuse entry");
    for (name, f) in cultures() {
        let c = Culture::of(name);
        assert!(std::ptr::eq(c.farming, f));
        assert!(["hedge", "wall", "fence", "none"].contains(&f.enclosure.as_str()), "{name}: enclosure {}", f.enclosure);
        assert!(!f.field_systems.is_empty() && f.field_systems.keys().all(|s| t.field_systems.contains_key(s)), "{name}: field systems");
        assert!(f.special.keys().all(|k| contract.contains_key(k)), "{name}: special classes");
        assert!(f.strip.width[0] > 0.0 && f.strip.width[0] <= f.strip.width[1] && f.strip.length[0] <= f.strip.length[1], "{name}: strip");
    }
    for s in t.field_systems.values() {
        assert!(s.class.as_ref().is_none_or(|k| contract.contains_key(k)));
    }
    let zones: Value = serde_json::from_str(include_str!("biomes.json")).unwrap();
    for (zone, allowed) in zones["zones"].as_object().unwrap() {
        assert!(allowed.as_object().unwrap().keys().all(|k| contract.contains_key(k)), "zone {zone}");
    }
    // The climate tables keep the former branches: desert irrigated, steppe and cold ground commons on steep land.
    assert!(Biome::of("steppe", "arid").climate.irrigated_only);
    assert_eq!(Biome::of("forest", "nordic").climate.crop_preference, 0.52);
    assert_eq!(Biome::of("temperate", "").climate.steep_class, 4);
    assert!(Biome::of("underdark-caverns", "").underground);
}
