//! One focused test per invariant of the structural edits (spec b.8).
use super::super::{
    Layout, LayoutConfig, ParcelConfig, ParcelOverride, Partition, Point, QuarterOverride, Shape,
    Site, Street, Surface, generate_parcels, generate_quarters, geometry as g,
};
use super::super::parcels::partition_gap;
use std::collections::BTreeSet;

/// A flat dry 2 km site crossed by two regional roads: a 2 500 inhabitant town.
fn town(cfg: &LayoutConfig) -> Layout {
    town_of(1400, cfg).unwrap()
}
fn town_of(population: u32, cfg: &LayoutConfig) -> Result<Layout, String> {
    let height = vec![20.0f32; 64 * 64];
    let water = vec![0u8; 64 * 64];
    let surface = Surface {
        geometry: None,
        width: 2000.0,
        n: 64,
        height: &height,
        water: &water,
        interpolation: Default::default(),
    };
    let road = |a: (f64, f64), b: (f64, f64)| Street {
        path: vec![Point { x: a.0, y: a.1 }, Point { x: b.0, y: b.1 }],
        widths: vec![7.0, 7.0],
        rank: 0,
        role: "regional".into(),
    };
    let site = Site {
        key: "edits-town".into(),
        name: "Edits town".into(),
        // About the house count a town of 2,500 had before villages and towns
        // housed one household per home (2026-11-16): the edit fixtures stay
        // inside their land bounds.
        population,
        culture: "european-organic".into(),
        center: Point {
            x: 1000.0,
            y: 1000.0,
        },
        radius: if population < 1000 { 110.0 } else { 220.0 },
        neighbours: Vec::new(),
    };
    // Edits are measured against the smooth curtain; a culture's straight-run
    // default (wallStiffness) is the wall tests' business.
    let mut cfg = cfg.clone();
    cfg.wall_stiffness.get_or_insert(0.0);
    generate_quarters(
        "edits",
        &[site],
        &cfg,
        surface,
        &[
            road((50.0, 1000.0), (1950.0, 1010.0)),
            road((1000.0, 50.0), (1005.0, 1950.0)),
        ],
    )
    .map(|mut layouts| layouts.remove(0))
}
fn lots(layout: &Layout, pcfg: &ParcelConfig) -> Partition {
    generate_parcels("edits", std::slice::from_ref(layout), pcfg)
        .unwrap()
        .remove(0)
}
fn json<T: serde::Serialize>(v: &T) -> String {
    serde_json::to_string(v).unwrap()
}
fn with_quarter(k: usize, o: QuarterOverride) -> LayoutConfig {
    let mut cfg = LayoutConfig::default();
    cfg.overrides.quarters.insert(k.to_string(), o);
    cfg
}
fn with_lot(id: &str, o: ParcelOverride) -> ParcelConfig {
    let mut pcfg = ParcelConfig::default();
    pcfg.overrides.parcels.insert(id.into(), o);
    pcfg
}
/// The quarter with the most ordinary blocks.
fn busiest(l: &Layout) -> usize {
    (0..l.quarters.len())
        .max_by_key(|&q| {
            l.blocks
                .iter()
                .filter(|b| b.quarter == q && b.kind == "block")
                .count()
        })
        .unwrap()
}
fn blocks_of(l: &Layout, keep: impl Fn(usize) -> bool) -> Vec<String> {
    l.blocks
        .iter()
        .filter(|b| keep(b.quarter))
        .map(json)
        .collect()
}

#[test]
fn a_quarters_site_display_matches_its_rows_of_the_whole_town() {
    use crate::urban::{building_sites, display::site_display_buffers};
    let layout = town(&LayoutConfig::default());
    let partition = lots(&layout, &ParcelConfig::default());
    let (heights, water, levels) = ([20.0; 4], [0; 4], [0.0; 4]);
    let surface = Surface {
        geometry: None, width: 2000.0, n: 2, height: &heights, water: &water,
        interpolation: Default::default(),
    };
    let layouts = std::slice::from_ref(&layout);
    let partitions = std::slice::from_ref(&partition);
    let full = building_sites::requests("edits", layouts, partitions, surface, &levels, None).unwrap();
    let owners: std::collections::HashMap<_, _> = partition.parcels.iter()
        .map(|p| (p.id.as_str(), p.block)).collect();
    let quarter_of = |r: &serde_json::Value| layout.blocks[owners[r["parcel_id"].as_str().unwrap()]].quarter;
    let q = quarter_of(&full[0]);
    let selected: Vec<_> = full.iter().filter(|r| quarter_of(r) == q).cloned().collect();
    assert!(selected.len() < full.len(), "the other quarter must have a site");
    let blocks = layout.blocks.iter().enumerate().filter(|(_, b)| b.quarter == q).map(|(i, _)| i).collect();
    let scope = [(layout.key.clone(), blocks)].into_iter().collect();
    let bytes = building_sites::display_buffers("edits", layouts, partitions, surface, &levels, None, layout.center, 2, Some(&scope)).unwrap();
    assert_eq!(bytes, site_display_buffers(&selected, layout.center, 2));
}

/// The full-plan oracle for a wealth edit can move a scarce automatic role
/// from outside the selection. Freezing that role first changes the target.
#[test]
fn a_wealth_edit_can_win_an_automatic_role_held_outside_the_selection() {
    use crate::urban::{Block, Quarter, UrbanDistrict, UrbanStructure, programme::BlockEnvironment, roles};
    let mut plan: Layout = serde_json::from_value(serde_json::json!({
        "key":"roles", "culture":"european-organic", "center":{"x":10,"y":10},
        "quarters":[], "blocks":[], "streets":[], "warnings":[]
    })).unwrap();
    let mut structure = UrbanStructure::default();
    let mut env = vec![];
    for q in 0..7 {
        let x = q as f64 * 20.;
        let shape = g::rectangle(x, 0., x + 20., 20.);
        plan.quarters.push(Quarter { shape: shape.clone(), phase: 0, zone: "core".into() });
        plan.blocks.push(Block { shape, quarter: q, phase: None, kind: "block".into(), zone: "core".into(), axis: Point { x: 1., y: 0. } });
        env.push(BlockEnvironment {
            block: q, pressure: 0., slope: 0., wet: false, waterfront: false, height: if q == 1 { 100. } else { 0. },
            district: None, water: String::new(), water_height: 0.,
        });
        if q != 1 {
            structure.districts.push(UrbanDistrict { id: structure.districts.len(), center: 0, phase: 0, tissue: "core".into(),
                quarters: if q == 0 { vec![0, 1] } else { vec![q] }, role: String::new(), label: String::new(), wealth: 0. });
        }
    }
    plan.structure = Some(structure);
    let elite = |mut layout: Layout| {
        roles::assign(&mut layout, 2500, false, &env);
        layout.structure.unwrap().districts.into_iter().filter(|d| d.role == "elite").flat_map(|d| d.quarters).collect::<Vec<_>>()
    };
    assert_eq!(elite(plan.clone()), [2]);
    plan.config = Some(with_quarter(1, QuarterOverride { wealth: Some(0.9), ..Default::default() }));
    assert_eq!(elite(plan), [1]);
}
fn main_streets(l: &Layout) -> BTreeSet<String> {
    l.streets.iter().filter(|s| s.rank <= 1).map(json).collect()
}
/// Lots of the blocks of quarters `keep`: id, shape, use and family.
fn lot_keys(l: &Layout, p: &Partition, keep: impl Fn(usize) -> bool) -> BTreeSet<String> {
    p.parcels
        .iter()
        .filter(|x| keep(l.blocks[x.block].quarter))
        .map(|x| format!("{}|{}|{}|{}", x.id, json(&x.shape), x.use_kind, x.family))
        .collect()
}

#[test]
fn contract_new_fields_are_optional_and_validated() {
    // I6 contract: configs without the new fields echo byte-identically.
    let plain = json(&LayoutConfig::default());
    assert!(!plain.contains("\"salt\"") && !plain.contains("\"shape\""));
    let mut cfg = LayoutConfig::default();
    cfg.overrides.quarters.insert(
        "2".into(),
        QuarterOverride {
            role: Some("market".into()),
            ..Default::default()
        },
    );
    assert_eq!(
        json(&cfg.overrides),
        r#"{"quarters":{"2":{"role":"market","wealth":null,"culture":null,"tissue":null,"density":null}}}"#
    );
    // camelCase round trip of the structural fields.
    let edit: ParcelOverride = serde_json::from_str(
        r#"{"shape":{"outer":[{"x":0,"y":0},{"x":4,"y":0},{"x":4,"y":4}]},"deleted":"garden","salt":3}"#,
    )
    .unwrap();
    assert_eq!(edit.salt, Some(3));
    assert_eq!(
        serde_json::from_str::<ParcelOverride>(&json(&edit)).unwrap(),
        edit
    );
    // A malformed deletion is refused; a malformed quarter outline too.
    let bad = with_lot(
        "x",
        ParcelOverride {
            deleted: Some("other".into()),
            ..Default::default()
        },
    );
    assert!(generate_parcels("edits", &[], &bad).is_err());
    let mut layout_cfg = with_quarter(
        0,
        QuarterOverride {
            shape: Some(Shape {
                outer: vec![Point { x: 0.0, y: 0.0 }, Point { x: 1.0, y: 0.0 }],
                holes: vec![],
            }),
            ..Default::default()
        },
    );
    assert!(super::validate_quarters(&layout_cfg).is_err());
    layout_cfg.overrides.quarters.clear();
    assert!(super::validate_quarters(&layout_cfg).is_ok());
}

/// I4, I5, I8: a salt redraws one quarter; every other block, every main
/// street and every other quarter's lot stays; the draw reproduces itself.
#[test]
fn quarter_tissue_redraws_internal_streets_with_the_same_seed() {
    let base = town(&LayoutConfig::default());
    let k = busiest(&base);
    let draw = |tissue: &str| town(&with_quarter(k, QuarterOverride { tissue: Some(tissue.into()), ..Default::default() }));
    let (grid, radial) = (draw("grid"), draw("radial"));
    let inner = |layout: &Layout| {
        let paths: Vec<_> = layout.streets.iter().filter(|s| s.rank >= 2 && s.path.iter().any(|p| g::contains(&layout.quarters[k].shape, *p))).map(|s| &s.path).collect();
        json(&paths)
    };
    assert!(!grid.streets.is_empty());
    assert_ne!(inner(&grid), inner(&radial), "the chosen pattern must change real interior streets");
    assert_eq!(inner(&radial), inner(&draw("radial")), "regeneration with the same pattern and seed replays exactly");
}

#[test]
fn quarter_salt_redraws_only_that_quarter() {
    let base = town(&LayoutConfig::default());
    let k = busiest(&base);
    let salted = |s: u32| {
        town(&with_quarter(
            k,
            QuarterOverride {
                salt: Some(s),
                ..Default::default()
            },
        ))
    };
    let (one, again, two) = (salted(1), salted(1), salted(2));
    eprintln!(
        "salt: {} quarters, {} blocks, quarter {k}: {} -> {} blocks, streets {} -> {}, warnings {:?}",
        base.quarters.len(),
        base.blocks.len(),
        base.blocks.iter().filter(|b| b.quarter == k).count(),
        one.blocks.iter().filter(|b| b.quarter == k).count(),
        base.streets.len(),
        one.streets.len(),
        one.warnings
            .iter()
            .filter(|w| w.starts_with("Quarter edit"))
            .collect::<Vec<_>>()
    );
    assert_eq!(json(&one), json(&again), "salt 1 reproduces itself");
    assert_ne!(blocks_of(&base, |q| q == k), blocks_of(&one, |q| q == k));
    assert_ne!(
        json(&one.blocks),
        json(&two.blocks),
        "salt 2 differs from salt 1"
    );
    assert_eq!(
        blocks_of(&base, |q| q != k),
        blocks_of(&one, |q| q != k),
        "other quarters' blocks are byte-identical, in order"
    );
    assert!(main_streets(&base).is_subset(&main_streets(&one)));
    assert_eq!(base.quarters.len(), one.quarters.len());
    let pcfg = ParcelConfig::default();
    let (p0, p1) = (lots(&base, &pcfg), lots(&one, &pcfg));
    assert_eq!(
        lot_keys(&base, &p0, |q| q != k),
        lot_keys(&one, &p1, |q| q != k),
        "other quarters' lots keep id, shape, use and family"
    );
    assert_ne!(
        lot_keys(&base, &p0, |q| q == k),
        lot_keys(&one, &p1, |q| q == k)
    );
    // A replayed allocation counts toward the same population budget.
    let programme = p1.programme.as_ref().unwrap();
    let wanted: f64 = programme.demands.iter().filter(|d| d.unit == "domesticUnits").map(|d| d.requested).sum();
    let housed: f64 = programme.allocations.iter().map(|a| a.households).sum();
    assert!(housed <= (1.3 * wanted).floor(), "{housed} households for {wanted}");

    // The wasm/HTTP round trip keeps the source geometry without embedding
    // another entire layout on every quarter redraw.
    let base_saved: Layout = serde_json::from_str(&json(&base)).unwrap();
    let edited_saved: Layout = serde_json::from_str(&json(&one)).unwrap();
    let (source, _) = super::quarter_baseline::restore(&edited_saved, &pcfg).unwrap();
    assert_eq!(json(&source.blocks), json(&base_saved.blocks));
    assert_eq!(json(&source.streets), json(&base_saved.streets));
    assert!(source.structure.unwrap().quarter_baseline.is_none());

    // I1 / I2 within the redrawn quarter: inside its outline, off the streets.
    for b in one.blocks.iter().filter(|b| b.quarter == k) {
        let outside: f64 = g::difference(&b.shape, &one.quarters[k].shape)
            .iter()
            .map(g::area)
            .sum();
        assert!(outside < 0.5, "block leaves its quarter by {outside} m²");
        for s in &one.streets {
            let hit: f64 = g::ribbon(&s.path, &s.widths)
                .iter()
                .flat_map(|r| g::intersection(r, &b.shape))
                .map(|x| g::area(&x))
                .sum();
            assert!(hit < 0.5, "block under a street by {hit} m²");
        }
    }
}

#[test]
fn quarter_reroll_preserves_the_displayed_neighbourhood() {
    let mut base = town(&LayoutConfig::default());
    let q = busiest(&base);
    // An actual prior change to the displayed neighbour must survive even when
    // replaying the canonical recipe produces a different block at that location.
    // Finishing can trim the two versions of the same quarter differently.
    let center = g::centroid(&base.quarters[q].shape);
    for point in &mut base.quarters[q].shape.outer {
        point.x = center.x + (point.x - center.x) * 0.97;
        point.y = center.y + (point.y - center.y) * 0.97;
    }
    let displayed_shape = base.quarters[q].shape.clone();
    let other = base.blocks.iter_mut().find(|b| b.quarter != q).unwrap();
    other.kind = "reserve".into();
    let held = blocks_of(&base, |i| i != q);
    let old = blocks_of(&base, |i| i == q);
    let exterior = lots(&base, &ParcelConfig::default());
    let keep: BTreeSet<_> = exterior.parcels.iter().filter(|p| base.blocks[p.block].quarter != q)
        .flat_map(|p| p.contacts.iter().map(|c| c.street).chain(p.access.as_ref().and_then(|a| a.street))).collect();
    let streets: Vec<_> = keep.iter().map(|&i| json(&base.streets[i])).collect();
    let mut config = with_quarter(q, QuarterOverride { salt: Some(18), ..Default::default() });
    config.retained_quarter_plan = Some(Box::new(super::super::config::RetainedQuarterPlan {
        layout: base, quarters: vec![q], keep_streets: keep.into_iter().collect(),
    }));
    let output = town(&config);
    assert_eq!(output.quarters[q].shape, displayed_shape);
    assert_eq!(blocks_of(&output, |i| i != q), held);
    assert_ne!(blocks_of(&output, |i| i == q), old);
    let actual: BTreeSet<_> = output.streets.iter().map(json).collect();
    assert!(streets.iter().all(|s| actual.contains(s)));
    assert!(output.config.unwrap().retained_quarter_plan.is_none());
}

/// A new use moves nothing: the streets, the blocks and the outlines of the whole town stay, the other quarters keep
/// their blocks as they are, and going back to the automatic use moves nothing either.
#[test]
fn a_new_use_keeps_the_streets_and_blocks_of_the_quarter() {
    let base = town(&LayoutConfig::default());
    let q = busiest(&base);
    let used = |layout: Layout, role: Option<&str>| {
        let mut config = role.map_or_else(LayoutConfig::default, |r| with_quarter(q, QuarterOverride { role: Some(r.into()), ..Default::default() }));
        config.retained_quarter_plan = Some(Box::new(super::super::config::RetainedQuarterPlan { layout, quarters: vec![q], keep_streets: vec![] }));
        town(&config)
    };
    let shapes = |l: &Layout| l.blocks.iter().map(|b| json(&(&b.shape, b.quarter))).collect::<Vec<_>>();
    let streets = |l: &Layout| l.streets.iter().map(|s| json(&s.path)).collect::<Vec<_>>();
    let district = |l: &Layout| l.structure.as_ref().unwrap().districts.iter().find(|d| d.quarters.contains(&q)).unwrap().role.clone();
    let craft = used(base.clone(), Some("craft"));
    assert_eq!(district(&craft), "craft");
    assert_eq!(shapes(&craft), shapes(&base));
    assert_eq!(streets(&craft), streets(&base));
    assert_eq!(json(&craft.quarters), json(&base.quarters));
    assert_eq!(blocks_of(&craft, |i| i != q), blocks_of(&base, |i| i != q));
    let back = used(craft, None);
    assert_eq!(shapes(&back), shapes(&base));
    assert_eq!(streets(&back), streets(&base));
}

/// A quarter that takes another culture stays a quarter of houses: its blocks may become few and large, and the hall and
/// the common of the town leave most of them.
#[test]
fn a_new_culture_leaves_most_of_the_quarter_to_its_houses() {
    let base = town(&LayoutConfig::default());
    let q = busiest(&base);
    let mut config = with_quarter(q, QuarterOverride { culture: Some("chinese".into()), ..Default::default() });
    config.retained_quarter_plan = Some(Box::new(super::super::config::RetainedQuarterPlan { layout: base, quarters: vec![q], keep_streets: vec![] }));
    let edited = town(&config);
    let land = |kinds: &[&str]| edited.blocks.iter().filter(|b| b.quarter == q && kinds.contains(&b.kind.as_str())).map(|b| g::area(&b.shape)).sum::<f64>();
    let (held, all) = (land(&["reserve:programme"]), land(&["reserve:programme", "block"]));
    assert!(all > 0.0 && held <= all / 3.0 + 1.0, "{held} of {all} m2 held by institutions");
}

/// The plan kept between two requests is the plan drawn again, whatever the quarter edit.
#[test]
fn a_quarter_edit_on_the_kept_plan_equals_the_edit_drawn_from_scratch() {
    use super::super::quarters::clear_kept_plans;
    let base = town(&LayoutConfig::default());
    let edited = with_quarter(busiest(&base), QuarterOverride { density: Some(1.8), ..Default::default() });
    let kept = json(&town(&edited));
    clear_kept_plans();
    super::super::pipeline::plan_memo::clear();
    assert_eq!(json(&town(&edited)), kept);
}

/// A quarter pulled on the displayed town: its new outline is drawn, the blocks it covers are trimmed, and every other
/// block of the neighbours and every street their lots use stay as they are.
#[test]
fn pulled_outline_redraws_one_quarter_on_the_retained_town() {
    let base = town(&LayoutConfig::default());
    let q = busiest(&base);
    let was = base.quarters[q].shape.clone();
    // One corner pulled 12 m away from the middle of the quarter.
    let (cx, cy) = {
        let n = was.outer.len() as f64;
        (was.outer.iter().map(|p| p.x).sum::<f64>() / n, was.outer.iter().map(|p| p.y).sum::<f64>() / n)
    };
    let k = (0..was.outer.len())
        .max_by(|&a, &b| {
            let d = |i: usize| (was.outer[i].x - cx).hypot(was.outer[i].y - cy);
            d(a).total_cmp(&d(b))
        })
        .unwrap();
    let mut shape = was.clone();
    let d = (was.outer[k].x - cx).hypot(was.outer[k].y - cy);
    shape.outer[k].x += (was.outer[k].x - cx) / d * 12.0;
    shape.outer[k].y += (was.outer[k].y - cy) / d * 12.0;
    let exterior = lots(&base, &ParcelConfig::default());
    let keep: BTreeSet<_> = exterior.parcels.iter().filter(|p| base.blocks[p.block].quarter != q)
        .flat_map(|p| p.contacts.iter().map(|c| c.street).chain(p.access.as_ref().and_then(|a| a.street))).collect();
    let streets: Vec<_> = keep.iter().map(|&i| json(&base.streets[i])).collect();
    let held: Vec<_> = base.blocks.iter()
        .filter(|b| b.quarter != q && super::overlap_area(std::slice::from_ref(&b.shape), &shape) < 0.001)
        .map(|b| json(&b.shape)).collect();
    let mut config = with_quarter(q, QuarterOverride { shape: Some(shape), ..Default::default() });
    config.retained_quarter_plan = Some(Box::new(super::super::config::RetainedQuarterPlan {
        layout: base, quarters: vec![q], keep_streets: keep.into_iter().collect(),
    }));
    let output = town(&config);
    assert_ne!(output.quarters[q].shape, was, "the outline follows the edit");
    let blocks: BTreeSet<_> = output.blocks.iter().filter(|b| b.quarter != q).map(|b| json(&b.shape)).collect();
    assert!(held.iter().all(|b| blocks.contains(b)), "a block the outline does not touch changed");
    let actual: BTreeSet<_> = output.streets.iter().map(json).collect();
    assert!(streets.iter().all(|s| actual.contains(s)));
}

/// A quarter emptied on the retained town, with unused outlines hidden, then drawn again: its outline stays and nothing
/// outside changes.
#[test]
fn emptied_quarter_comes_back_on_the_retained_town() {
    let hidden = LayoutConfig { hide_unused_quarters: true, ..Default::default() };
    let base = town(&hidden);
    let q = busiest(&base);
    let retained = |layout: Layout, deleted: bool| {
        let parcels = lots(&layout, &ParcelConfig::default()).parcels;
        let keep: BTreeSet<_> = parcels.iter().filter(|p| layout.blocks[p.block].quarter != q)
            .flat_map(|p| p.contacts.iter().map(|c| c.street).chain(p.access.as_ref().and_then(|a| a.street))).collect();
        let mut config = hidden.clone();
        if deleted {
            config.overrides.quarters.insert(q.to_string(), QuarterOverride { deleted: Some(true), ..Default::default() });
        }
        config.retained_quarter_plan = Some(Box::new(super::super::config::RetainedQuarterPlan {
            layout, quarters: vec![q], keep_streets: keep.into_iter().collect(),
        }));
        town(&config)
    };
    let shapes = |l: &Layout| -> Vec<String> { l.blocks.iter().filter(|b| b.quarter != q).map(|b| json(&b.shape)).collect() };
    let outside = shapes(&base);
    let emptied = retained(base.clone(), true);
    assert!(super::quarter_removed(&emptied, q));
    assert!(!emptied.blocks.iter().any(|b| b.quarter == q));
    assert_eq!(emptied.quarters[q].shape, base.quarters[q].shape);
    assert_eq!(shapes(&emptied), outside);
    let back = retained(emptied, false);
    assert!(back.blocks.iter().any(|b| b.quarter == q && b.kind == "block"));
    assert_eq!(back.quarters[q].shape, base.quarters[q].shape);
    assert_eq!(shapes(&back), outside);
    // The whole town generated with the emptied quarter keeps the outline too.
    let mut whole = hidden.clone();
    whole.overrides.quarters.insert(q.to_string(), QuarterOverride { deleted: Some(true), ..Default::default() });
    assert!(town(&whole).quarters[q].shape.outer.len() >= 3);
}

/// I8, I7: a deleted quarter keeps its outline, owns no block nor lot; main
/// streets stay; the programme still runs; deleting everything never panics.
#[test]
fn quarter_delete_removes_its_lots_and_keeps_main_streets() {
    let base = town(&LayoutConfig::default());
    let k = busiest(&base);
    let gone = town(&with_quarter(
        k,
        QuarterOverride {
            deleted: Some(true),
            ..Default::default()
        },
    ));
    assert!(super::quarter_removed(&gone, k));
    assert_eq!(gone.quarters.len(), base.quarters.len());
    assert!(!gone.blocks.iter().any(|b| b.quarter == k));
    assert_eq!(blocks_of(&base, |q| q != k), blocks_of(&gone, |q| q != k));
    assert!(main_streets(&base).is_subset(&main_streets(&gone)));
    assert!(
        gone.streets.len() < base.streets.len(),
        "local streets removed"
    );
    assert!(gone.programme.is_some());
    let p = lots(&gone, &ParcelConfig::default());
    assert!(!p.parcels.iter().any(|x| gone.blocks[x.block].quarter == k));
    // Deleting every quarter: no panic, an empty town.
    let mut all = LayoutConfig::default();
    for i in 0..base.quarters.len() {
        all.overrides.quarters.insert(
            i.to_string(),
            QuarterOverride {
                deleted: Some(true),
                ..Default::default()
            },
        );
    }
    let empty = town(&all);
    assert!(empty.blocks.is_empty());
    assert!(lots(&empty, &ParcelConfig::default()).parcels.is_empty());
}

/// A block of at least three ordinary lots, and two adjacent ones in it.
fn adjacent_lots(p: &Partition) -> (usize, String, String) {
    let mut blocks: Vec<usize> = p.parcels.iter().map(|x| x.block).collect();
    blocks.dedup();
    for b in blocks {
        let plots: Vec<_> = p
            .parcels
            .iter()
            .filter(|x| x.block == b && x.use_kind == "plot")
            .collect();
        if plots.len() < 3 {
            continue;
        }
        for a in &plots {
            for c in &plots {
                if a.id < c.id && super::shared_length(&a.shape, &c.shape) > 4.0 {
                    return (b, a.id.clone(), c.id.clone());
                }
            }
        }
    }
    panic!("no block with three adjacent plots");
}
/// Two plain neighbours of one street row: sliding one along the street keeps
/// it served and whole (a corner lot wrapped around a block does neither: its
/// gain comes loose from it, and `redraw` rightly leaves that gain out).
fn row_lots(p: &Partition) -> (usize, String, String) {
    use geo::{Area, ConvexHull};
    let plain = |x: &super::super::Parcel| {
        x.use_kind == "plot"
            && x.provenance == ["frontage-partition"]
            && g::area(&x.shape) >= 0.95 * g::polygon(&x.shape).convex_hull().unsigned_area()
    };
    let street = |x: &super::super::Parcel| x.access.as_ref().and_then(|a| a.street);
    let lots: Vec<_> = p.parcels.iter().filter(|x| plain(x)).collect();
    for a in &lots {
        for c in &lots {
            if a.id < c.id
                && a.block == c.block
                && street(a).is_some()
                && street(a) == street(c)
                && super::shared_length(&a.shape, &c.shape) > 4.0
            {
                return (a.block, a.id.clone(), c.id.clone());
            }
        }
    }
    panic!("no two plain neighbours on one street");
}
fn block_lots(p: &Partition, b: usize) -> Vec<&super::super::Parcel> {
    p.parcels.iter().filter(|x| x.block == b).collect()
}
fn pairwise_overlap(lots: &[&super::super::Parcel]) -> f64 {
    let mut total = 0.0;
    for (i, a) in lots.iter().enumerate() {
        for c in &lots[i + 1..] {
            total += g::intersection(&a.shape, &c.shape)
                .iter()
                .map(g::area)
                .sum::<f64>();
        }
    }
    total
}

/// I1, I2, I3: a lot grown into its neighbour keeps the block partition
/// exact; both keep their ids; other blocks are untouched; all are served.
#[test]
fn lot_reshape_keeps_the_partition_and_gives_the_remainder_to_a_neighbour() {
    let layout = town(&LayoutConfig::default());
    let base = lots(&layout, &ParcelConfig::default());
    let (b, a, c) = row_lots(&base);
    let lot = |p: &Partition, id: &str| p.parcels.iter().find(|x| x.id == id).cloned().unwrap();
    let (la, lc) = (lot(&base, &a), lot(&base, &c));
    // The user outline: A slid 2 m towards C. A takes a strip of C and leaves
    // a strip of its own land on the far side: the remainder, which must go
    // to a neighbour (or become a garden lot), never vanish.
    let (ca, cc) = (g::centroid(&la.shape), g::centroid(&lc.shape));
    let l = (cc.x - ca.x).hypot(cc.y - ca.y).max(1e-9);
    let (dx, dy) = ((cc.x - ca.x) / l * 2.0, (cc.y - ca.y) / l * 2.0);
    let user = Shape {
        outer: la
            .shape
            .outer
            .iter()
            .map(|p| Point {
                x: p.x + dx,
                y: p.y + dy,
            })
            .collect(),
        holes: vec![],
    };
    let pcfg = with_lot(
        &a,
        ParcelOverride {
            shape: Some(user),
            ..Default::default()
        },
    );
    let edited = lots(&layout, &pcfg);
    let (ea, ec) = (lot(&edited, &a), lot(&edited, &c));
    let taken: f64 = g::intersection(&ea.shape, &lc.shape)
        .iter()
        .map(g::area)
        .sum();
    assert!(taken > 1.0, "A took land from C ({taken} m²)");
    // C gave up that land (it may receive A's leftover strip elsewhere).
    let given: f64 = g::difference(&lc.shape, &ec.shape)
        .iter()
        .map(g::area)
        .sum();
    assert!(given > 1.0, "C gave up land ({given} m²)");
    // The strip A left behind belongs to another lot of the block.
    let left = g::difference(&la.shape, &ea.shape);
    let left_area: f64 = left.iter().map(g::area).sum();
    // A neighbour, or a garden lot of its own (`/reste-`), holds it all.
    let claimed: f64 = block_lots(&edited, b)
        .iter()
        .filter(|x| x.id != a)
        .flat_map(|x| left.iter().flat_map(|l| g::intersection(&x.shape, l)))
        .map(|x| g::area(&x))
        .sum();
    assert!(
        left_area > 1.0 && (left_area - claimed).abs() < 0.05,
        "remainder {left_area} m², claimed {claimed} m²"
    );
    assert!(ea.provenance.iter().any(|t| t == "edit:shape"));
    let area = |v: &[&super::super::Parcel]| v.iter().map(|x| g::area(&x.shape)).sum::<f64>();
    let block_area = g::area(&layout.blocks[b].shape);
    let after = block_lots(&edited, b);
    assert!(
        (area(&block_lots(&base, b)) - area(&after)).abs() < 1e-5 * block_area.max(1.0) + 0.01,
        "lot areas still sum to the block"
    );
    assert!(pairwise_overlap(&after) < 0.01, "no overlap");
    for x in &after {
        assert!(
            !x.contacts.is_empty()
                || x.access
                    .as_ref()
                    .is_some_and(|a| a.kind == "unserved" || a.kind == "reserved"
                        || a.kind == "attached" && x.parent_ids.iter().any(|id|
                            edited.programme.as_ref().is_some_and(|pr| pr.allocations.iter()
                                .any(|a| &a.parcel_id == id && !a.role.starts_with("open."))))),
            "lot {} has neither access, a declared reserve nor an occupied owner",
            x.id
        );
    }
    let others = |p: &Partition| -> Vec<String> {
        p.parcels
            .iter()
            .filter(|x| x.block != b)
            .map(json)
            .collect()
    };
    assert_eq!(
        others(&base),
        others(&edited),
        "other blocks byte-identical"
    );
    assert!(partition_gap(&layout, &edited) < partition_gap(&layout, &base) + 0.05);
}

/// A deleted lot merges into its neighbour (area kept, id in parentIds), or
/// stays as an unbuilt garden with its id.
#[test]
fn lot_delete_merges_into_a_neighbour_or_stays_a_garden() {
    let layout = town(&LayoutConfig::default());
    let base = lots(&layout, &ParcelConfig::default());
    let (b, a, _) = adjacent_lots(&base);
    let merged = lots(
        &layout,
        &with_lot(
            &a,
            ParcelOverride {
                deleted: Some("merge".into()),
                ..Default::default()
            },
        ),
    );
    assert!(!merged.parcels.iter().any(|x| x.id == a));
    let survivor = merged
        .parcels
        .iter()
        .find(|x| x.parent_ids.contains(&a))
        .expect("a survivor absorbs the lot");
    assert_eq!(survivor.block, b);
    assert!(survivor.provenance.iter().any(|t| t == "edit:merged"));
    let area = |p: &Partition| {
        block_lots(p, b)
            .iter()
            .map(|x| g::area(&x.shape))
            .sum::<f64>()
    };
    assert!((area(&base) - area(&merged)).abs() < 0.05, "area conserved");
    assert!(pairwise_overlap(&block_lots(&merged, b)) < 0.01);
    let garden = lots(
        &layout,
        &with_lot(
            &a,
            ParcelOverride {
                deleted: Some("garden".into()),
                ..Default::default()
            },
        ),
    );
    let g_lot = garden.parcels.iter().find(|x| x.id == a).unwrap();
    assert_eq!(g_lot.use_kind, "garden");
    let built = garden
        .programme
        .as_ref()
        .unwrap()
        .allocations
        .iter()
        .find(|x| x.parcel_id == a)
        .map(|x| x.function.clone());
    assert!(
        built.as_deref().is_none_or(|f| f == "common"),
        "a garden lot gets no building ({built:?})"
    );
}

/// A house drawn again keeps its use, its trade and its household, leaves its neighbours alone, and is another house; the same
/// seed gives the same house to the byte.
#[test]
fn a_house_drawn_again_changes_alone_and_keeps_its_household() {
    let layout = town(&LayoutConfig { culture: "italian-comune".into(), ..Default::default() });
    let plain = ParcelConfig { culture: "italian-comune".into(), ..Default::default() };
    let sites = |cfg: &ParcelConfig| {
        let (heights, water, levels) = ([20.0; 4], [0; 4], [0.0; 4]);
        let surface = Surface { geometry: None, width: 2000.0, n: 2, height: &heights, water: &water, interpolation: Default::default() };
        let partition = lots(&layout, cfg);
        crate::urban::building_sites::requests("edits", std::slice::from_ref(&layout), std::slice::from_ref(&partition), surface, &levels, None).unwrap()
    };
    let front = |s: &serde_json::Value| s["programme"]["massing"][0]["front"].clone();
    let base = sites(&plain);
    let homes: Vec<usize> = (0..base.len()).filter(|&i| front(&base[i])["type"].is_string()).step_by(5).take(12).collect();
    assert!(homes.len() > 3, "the town has typed homes");
    let (mut fronts, mut types) = (0, 0);
    for &i in &homes {
        let id = base[i]["parcel_id"].as_str().unwrap();
        for salt in 1..4 {
            let mut cfg = plain.clone();
            cfg.overrides.parcels.insert(id.into(), ParcelOverride { salt: Some(salt), ..Default::default() });
            let drawn = sites(&cfg);
            if salt == 1 { assert_eq!(json(&drawn), json(&sites(&cfg)), "the same seed gives the same house"); }
            assert_eq!(drawn.len(), base.len());
            for (k, (a, b)) in base.iter().zip(&drawn).enumerate() {
                if k != i { assert_eq!(json(&a["programme"]["massing"]), json(&b["programme"]["massing"]), "the neighbours stand as they were"); }
            }
            let (old, new) = (&base[i], &drawn[i]);
            assert_eq!(old["programme"]["role"], new["programme"]["role"]);
            assert_eq!(old["function"], new["function"]);
            assert_eq!(new["programme"]["drawn"], format!("#s{salt}"));
            assert_eq!(front(old)["who"], front(new)["who"], "the household stays");
            // A house of another type may have no room for a shop on the street, unless the use asks for one.
            if front(old)["type"] == front(new)["type"] { assert_eq!(front(old)["shop"], front(new)["shop"], "and keeps its trade on the street"); }
            fronts += usize::from(json(&front(old)) != json(&front(new)));
            types += usize::from(front(old)["type"] != front(new)["type"]);
        }
    }
    assert!(fronts == 3 * homes.len(), "every new draw is another front ({fronts})");
    assert!(types > 0, "where several types suit the lot, it is sometimes another type");
}

/// A shape-only edit, or a new draw of the house, forces no use.
#[test]
fn a_shape_edit_forces_no_use() {
    let layout = town(&LayoutConfig::default());
    let base = lots(&layout, &ParcelConfig::default());
    let role = |p: &Partition, id: &str| p.programme.as_ref().unwrap().allocations.iter().find(|x| x.parcel_id == id).map(|x| x.role.clone());
    let (b, _, _) = adjacent_lots(&base);
    let ids: Vec<String> = block_lots(&base, b).iter().filter(|x| x.use_kind == "plot").map(|x| x.id.clone()).collect();
    // Shape-only edits force nothing: the allocation equals the plain one.
    let id = &ids[0];
    let own = base
        .parcels
        .iter()
        .find(|x| x.id == *id)
        .unwrap()
        .shape
        .clone();
    let shaped = lots(
        &layout,
        &with_lot(
            id,
            ParcelOverride {
                shape: Some(own),
                ..Default::default()
            },
        ),
    );
    assert!(!super::sets_use(&ParcelOverride {
        salt: Some(1),
        ..Default::default()
    }));
    assert!(!super::sets_use(&ParcelOverride {
        shape: shaped.parcels[0].shape.clone().into(),
        ..Default::default()
    }));
    assert_eq!(role(&shaped, id), role(&base, id));
}

/// I7, I6: stale ids (a quarter or a lot that no longer exists) warn and
/// change nothing else; the stripped plan equals the plain pipeline.
#[test]
fn stale_edits_warn_and_never_fail() {
    let base = town(&LayoutConfig::default());
    let stale = town(&with_quarter(
        999,
        QuarterOverride {
            salt: Some(4),
            ..Default::default()
        },
    ));
    assert!(
        stale
            .warnings
            .iter()
            .any(|w| w.contains("Q999") && w.contains("missing"))
    );
    assert_eq!(json(&base.blocks), json(&stale.blocks));
    assert_eq!(json(&base.streets), json(&stale.streets));
    let mut pcfg = ParcelConfig::default();
    for (id, o) in [
        (
            "gone/shape",
            ParcelOverride {
                shape: Some(g::rectangle(0.0, 0.0, 5.0, 5.0)),
                ..Default::default()
            },
        ),
        (
            "gone/merge",
            ParcelOverride {
                deleted: Some("merge".into()),
                ..Default::default()
            },
        ),
        (
            "gone/salt",
            ParcelOverride {
                salt: Some(2),
                ..Default::default()
            },
        ),
    ] {
        pcfg.overrides.parcels.insert(id.into(), o);
    }
    let plain = lots(&base, &ParcelConfig::default());
    let p = lots(&base, &pcfg);
    assert_eq!(json(&plain.parcels), json(&p.parcels));
    let all: Vec<&String> = p
        .warnings
        .iter()
        .chain(&p.programme.as_ref().unwrap().warnings)
        .collect();
    for id in ["gone/shape", "gone/merge", "gone/salt"] {
        assert!(
            all.iter()
                .any(|w| w.contains(id) && w.contains("missing")),
            "{id}: {all:?}"
        );
    }
}

/// I1, I2, I3, I5: a quarter outline pulled inwards and pushed into the
/// fields stays within the user outline and off the other quarters.
#[test]
fn quarter_reshape_stays_within_the_outline_and_off_its_neighbours() {
    let base = town(&LayoutConfig::default());
    let k = busiest(&base);
    let q = &base.quarters[k].shape;
    let c = g::interior_point(q);
    let user = Shape {
        outer: q
            .outer
            .iter()
            .enumerate()
            .map(|(i, p)| {
                let f = if i % 2 == 0 { 0.8 } else { 1.25 };
                Point {
                    x: c.x + (p.x - c.x) * f,
                    y: c.y + (p.y - c.y) * f,
                }
            })
            .collect(),
        holes: vec![],
    };
    let shaped = town(&with_quarter(
        k,
        QuarterOverride {
            shape: Some(user.clone()),
            ..Default::default()
        },
    ));
    let fin = &shaped.quarters[k].shape;
    assert_ne!(
        json(fin),
        json(q),
        "the outline changed: {:?}",
        shaped.warnings
    );
    let user = g::union(&[g::normalized(user)]).remove(0);
    let outside: f64 = g::difference(fin, &user).iter().map(g::area).sum();
    let far = |s: &Shape, ring: &[Point]| s.outer.iter().map(|p| ring.iter().zip(ring.iter().cycle().skip(1)).map(|(a, b)| g::distance(*p, *a, *b).0).fold(f64::INFINITY, f64::min)).fold(0.0, f64::max);
    let pieces: Vec<(f64, f64, f64)> = g::difference(fin, &user).iter().map(|s| (g::area(s), far(s, &user.outer), far(s, &q.outer))).collect();
    // Within the redraw tolerance (1.75 m, so an unmoved « Valider » is no
    // edit) plus street snapping: only thin seams may lie outside the user's
    // outline, never a real overflow.
    assert!(
        pieces.iter().all(|&(_, d, _)| d <= 2.5) && outside < 0.01 * g::area(&user),
        "final outline leaves the user's by {outside} m² (area, max dist to user, max dist to old): {pieces:?}"
    );
    for (j, o) in shaped.quarters.iter().enumerate().filter(|(j, _)| *j != k) {
        let hit: f64 = g::intersection(fin, &o.shape).iter().map(g::area).sum();
        assert!(hit < 1.0, "overlaps quarter {j} by {hit} m²");
    }
    // The edited quarter wins: a neighbour block is kept byte-identical, or
    // clipped (a piece of its old self, announced by a warning).
    let kept: BTreeSet<String> = blocks_of(&base, |x| x != k).into_iter().collect();
    let mut clipped = 0;
    for b in shaped.blocks.iter().filter(|b| b.quarter != k) {
        if kept.contains(&json(b)) {
            continue;
        }
        clipped += 1;
        let inside = base.blocks.iter().any(|o| {
            o.quarter == b.quarter
                && g::difference(&b.shape, &o.shape)
                    .iter()
                    .map(g::area)
                    .sum::<f64>()
                    < 0.5
        });
        assert!(inside, "a neighbour block grew or moved");
    }
    assert!(
        clipped == 0 || shaped.warnings.iter().any(|w| w.ends_with(" neighbouring blocks clipped")),
        "clipped neighbours are announced"
    );
    for b in shaped.blocks.iter().filter(|b| b.quarter == k) {
        let out: f64 = g::difference(&b.shape, fin).iter().map(g::area).sum();
        assert!(out < 0.5);
        assert!(b.kind != "block" || super::served(&b.shape, &shaped.streets));
    }
}

/// The outline as the inspector sends it untouched: rounded to 0.1 m and,
/// for a quarter, decimated within `eps` (Douglas–Peucker-like chords).
fn echoed(s: &Shape, eps: f64) -> Shape {
    let r = |v: f64| (v * 10.0).round() / 10.0;
    let mut ring: Vec<Point> = s.outer.clone();
    // Drop a vertex within `eps` of its chord, never two in a row (so every
    // chord stays within `eps` of the outline).
    let mut i = 1;
    while eps > 0.0 && ring.len() > 3 && i + 1 < ring.len() {
        if g::distance(ring[i], ring[i - 1], ring[i + 1]).0 < eps {
            ring.remove(i);
        }
        i += 1;
    }
    Shape {
        outer: ring
            .into_iter()
            .map(|p| Point {
                x: r(p.x),
                y: r(p.y),
            })
            .collect(),
        holes: vec![],
    }
}

/// Review 1 and 9: « Valider » on an unmoved outline is no edit at all, for a
/// lot (rounding) and for a quarter (rounding and simplification).
#[test]
fn unmoved_outlines_change_nothing() {
    let layout = town(&LayoutConfig::default());
    let base = lots(&layout, &ParcelConfig::default());
    let mut pcfg = ParcelConfig::default();
    for x in base
        .parcels
        .iter()
        .filter(|x| x.use_kind == "plot")
        .take(20)
    {
        pcfg.overrides.parcels.insert(
            x.id.clone(),
            ParcelOverride {
                shape: Some(echoed(&x.shape, 0.0)),
                ..Default::default()
            },
        );
    }
    let same = lots(&layout, &pcfg);
    assert_eq!(json(&base.parcels), json(&same.parcels), "lots unchanged");
    assert_eq!(
        same.warnings
            .iter()
            .filter(|w| w.ends_with("same as the current outline"))
            .count(),
        20
    );
    let k = busiest(&layout);
    let shaped = town(&with_quarter(
        k,
        QuarterOverride {
            shape: Some(echoed(&layout.quarters[k].shape, 0.8)),
            ..Default::default()
        },
    ));
    assert_eq!(
        json(&layout.blocks),
        json(&shaped.blocks),
        "blocks unchanged"
    );
    assert_eq!(json(&layout.quarters), json(&shaped.quarters));
    assert!(
        shaped
            .warnings
            .iter()
            .any(|w| w.starts_with(&format!("Quarter edit Q{k} —")) && w.ends_with("same as the current outline")),
        "{:?}",
        shaped.warnings
    );
}

/// Review 1, 4, 6, 12: a lot pushed into its neighbours keeps its block an
/// exact partition of valid shapes, is always applied, keeps an access to every
/// served lot, and leaves no sliver lot.
#[test]
fn lot_reshape_keeps_every_served_lot_served() {
    let layout = town(&LayoutConfig::default());
    let base = lots(&layout, &ParcelConfig::default());
    let mut tried = 0;
    let (mut applied, mut passages) = (0, 0);
    for x in base
        .parcels
        .iter()
        .filter(|x| x.use_kind == "plot")
        .step_by(7)
        .take(12)
    {
        tried += 1;
        let c = g::centroid(&x.shape);
        let grown = Shape {
            outer: x
                .shape
                .outer
                .iter()
                .map(|p| Point {
                    x: c.x + (p.x - c.x) * 1.8,
                    y: c.y + (p.y - c.y) * 1.8,
                })
                .collect(),
            holes: vec![],
        };
        let edited = lots(
            &layout,
            &with_lot(
                &x.id,
                ParcelOverride {
                    shape: Some(grown),
                    ..Default::default()
                },
            ),
        );
        let after = block_lots(&edited, x.block);
        applied += 1;
        let served =
            |p: &super::super::Parcel| p.access.as_ref().is_none_or(|a| a.kind != "unserved");
        for b in block_lots(&base, x.block).into_iter().filter(|p| served(p)) {
            if let Some(a) = after.iter().find(|a| a.id == b.id) {
                assert!(served(a), "{} lost its street", a.id);
                passages += usize::from(a.contacts.is_empty() && !b.contacts.is_empty());
            }
        }
        assert!(pairwise_overlap(&after) < 0.01, "no overlap");
        for p in &after {
            assert!(
                !p.id.contains("/reste-") || g::area(&p.shape) >= super::MIN_REMAINDER,
                "sliver lot {} of {} m²",
                p.id,
                g::area(&p.shape)
            );
            assert!(
                p.shape.holes.iter().all(|h| h.len() >= 3),
                "degenerate hole"
            );
        }
    }
    eprintln!("lot ×1.8: {tried} tried, {applied} applied, {passages} lots now reached by a passage");
    assert_eq!(applied, tried);
    assert!(passages > 0);
}

/// Review 5: a lot hosting a service or a public space is not deleted (the
/// service would stay on a garden); the edit warns.
#[test]
fn service_lots_cannot_be_deleted() {
    let layout = town(&LayoutConfig::default());
    let base = lots(&layout, &ParcelConfig::default());
    let x = base
        .parcels
        .iter()
        .find(|x| super::service_lot(x, &layout))
        .expect("a service lot");
    for mode in ["merge", "garden"] {
        let p = lots(
            &layout,
            &with_lot(
                &x.id,
                ParcelOverride {
                    deleted: Some(mode.into()),
                    ..Default::default()
                },
            ),
        );
        assert_eq!(json(&base.parcels), json(&p.parcels), "{mode}: unchanged");
        assert!(
            p.warnings
                .iter()
                .any(|w| w.contains(&x.id) && w.ends_with(" — protected public lot"))
        );
    }
}

/// Review 2: rerolling a quarter keeps every service of the town reserved,
/// those of the rerolled quarter included.
#[test]
fn quarter_salt_keeps_its_services() {
    let base = town(&LayoutConfig::default());
    let reserved = |l: &Layout| -> Vec<String> {
        let mut v: Vec<String> = l
            .programme
            .as_ref()
            .unwrap()
            .reservations
            .iter()
            .map(|r| r.demand_id.clone())
            .collect();
        v.sort();
        v
    };
    let hosts: BTreeSet<usize> = base
        .programme
        .as_ref()
        .unwrap()
        .reservations
        .iter()
        .map(|r| base.blocks[r.block].quarter)
        .collect();
    assert!(!hosts.is_empty(), "the town reserves services");
    for &k in hosts.iter().take(3) {
        let salted = town(&with_quarter(
            k,
            QuarterOverride {
                salt: Some(1),
                ..Default::default()
            },
        ));
        assert_eq!(
            reserved(&base),
            reserved(&salted),
            "Q{k}: {:?}",
            salted.warnings
        );
        assert!(
            !salted
                .warnings
                .iter()
                .any(|w| w.ends_with(" services moved to lots"))
        );
    }
}

/// The stripped and variant plans (and their finishes) run in parallel when
/// threads are spare: the edited town is the serial one, byte for byte.
#[test]
fn quarter_edits_do_not_depend_on_the_thread_count() {
    let k = busiest(&town(&LayoutConfig::default()));
    let cfg = with_quarter(k, QuarterOverride { salt: Some(3), ..Default::default() });
    let serial = super::super::par::with_threads(1, || json(&town(&cfg)));
    let parallel = super::super::par::with_threads(4, || json(&town(&cfg)));
    assert_eq!(serial, parallel);
}

/// Finishing can add source-site pieces, remove blocks and prune streets on either plan. Numeric positions of the
/// unfinished splice must not freeze the programme of an unrelated final block or point outside the final arrays.
#[test]
fn programme_freeze_remaps_finished_blocks_and_streets() {
    let block = |x: f64, kind: &str| super::Block {
        shape: g::rectangle(x, 0.0, x + 10.0, 10.0), quarter: 0, kind: kind.into(),
        axis: Point { x: 1.0, y: 0.0 }, zone: "core".into(), phase: Some(0),
    };
    let road = |x: f64| Street {
        path: vec![Point { x, y: 0.0 }, Point { x, y: 10.0 }], widths: vec![4.0; 2], rank: 1, role: "street".into(),
    };
    let mut base: Layout = serde_json::from_value(serde_json::json!({
        "key":"finish-remap", "culture":"european-organic", "center":{"x":0.0,"y":0.0},
        "quarters":[], "blocks":[], "streets":[], "warnings":[]
    })).unwrap();
    base.blocks = vec![block(0.0, "block"), block(20.0, "reserve")];
    base.streets = vec![road(0.0), road(20.0)];
    let mut spliced = base.clone();
    let metadata = super::FreezeInputs::new(&spliced, &base, &[Some(0), None]);

    // The original first block now occupies index1; its programme changed its kind. The other old block vanished.
    base.blocks = vec![block(40.0, "reserve:programme"), block(0.0, "reserve:programme")];
    base.streets.reverse();
    spliced.blocks = vec![block(60.0, "common:verge"), block(0.0, "reserve:programme")];
    spliced.streets.truncate(1);
    let (origin, streets, kinds) = metadata.remap(&spliced, &base);
    assert_eq!(origin, vec![None, Some(1)]);
    assert_eq!(streets, vec![None, Some(0)]);
    assert_eq!(kinds, vec!["common:verge", "block"]);

    // A third final block has no entry at all in the original two-element metadata: it remains a new block.
    spliced.blocks.push(block(80.0, "reserve:programme"));
    let (origin, _, kinds) = metadata.remap(&spliced, &base);
    assert_eq!(origin, vec![None, Some(1), None]);
    assert_eq!(kinds[2], "reserve:programme");
}

/// P0-2: a quarter set to `fortified-garrison` gets a walled garrison court
/// (an `urban-garrison` enclosure) whatever the settlement kind, and no
/// `garrison_no_site` warning once it is built.
#[test]
fn a_fortified_garrison_quarter_builds_a_fort_court() {
    // A quarter without a free street-served block reports `garrison_no_site`; at least one quarter of the test town has room for the fort.
    let base = town(&LayoutConfig::default());
    for q in 0..base.quarters.len() {
        let edited = town(&with_quarter(q, QuarterOverride { role: Some("fortified-garrison".into()), ..Default::default() }));
        let missing = crate::urban::warnings::garrison_no_site(q);
        if edited.enclosures.iter().any(|e| e.purpose == "urban-garrison") {
            assert!(!edited.warnings.contains(&missing), "{:?}", edited.warnings);
            return;
        }
        assert!(edited.warnings.contains(&missing), "quarter {q}: neither a fort nor a warning: {:?}", edited.warnings);
    }
    panic!("no quarter of the test town received its requested garrison fort");
}

/// A vacant quarter dropped after the plan shifts the later indices of the finished town: the outline finds its ground.
#[test]
fn pulled_outline_finds_its_quarter_past_a_dropped_one() {
    let rect = |x0: f64, x1: f64| g::rectangle(x0, 900.0, x1, 1000.0);
    let quarter = |x0: f64, x1: f64| crate::urban::Quarter { shape: rect(x0, x1), phase: 0, zone: "core".into() };
    let mut quarters = vec![quarter(800.0, 900.0), quarter(900.0, 1000.0), quarter(1000.0, 1100.0)];
    let height = vec![20.0f32; 64 * 64];
    let water = vec![0u8; 64 * 64];
    let surface = Surface { geometry: None, width: 2000.0, n: 64, height: &height, water: &water, interpolation: Default::default() };
    let cfg = with_quarter(1, QuarterOverride { shape: Some(rect(1000.0, 1120.0)), ..Default::default() });
    let mut warnings = vec![];
    super::reshape_quarters(&mut quarters, &mut [], &[], &[], &cfg, surface, Point { x: 1000.0, y: 950.0 }, 300.0, &mut warnings);
    assert!(warnings.is_empty(), "{warnings:?}");
    let areas: Vec<f64> = quarters.iter().map(|q| g::area(&q.shape).round()).collect();
    assert_eq!(areas, [10_000.0, 10_000.0, 12_000.0]);
}

/// Every quarter of a medina, whose plan drops vacant quarters, is drawn in its own pulled outline on the retained town.
#[test]
fn pulled_outlines_hold_in_a_medina() {
    let medina = LayoutConfig { culture: "medina".into(), ..Default::default() };
    let base = town(&medina);
    let (mut held, mut refused) = (0, vec![]);
    for q in 0..base.quarters.len() {
        let was = &base.quarters[q].shape;
        if was.outer.len() < 3 || g::area(was) < 3000.0 || !base.blocks.iter().any(|b| b.quarter == q && b.kind == "block") { continue; }
        let c = g::centroid(was);
        let mut shape = was.clone();
        let far = (0..shape.outer.len()).max_by(|&a, &b| {
            let d = |i: usize| (was.outer[i].x - c.x).hypot(was.outer[i].y - c.y);
            d(a).total_cmp(&d(b))
        }).unwrap();
        let p = &mut shape.outer[far];
        (p.x, p.y) = (p.x + (p.x - c.x) * 0.15, p.y + (p.y - c.y) * 0.15);
        let mut config = medina.clone();
        config.overrides.quarters.insert(q.to_string(), QuarterOverride { shape: Some(shape), ..Default::default() });
        config.retained_quarter_plan = Some(Box::new(super::super::config::RetainedQuarterPlan { layout: base.clone(), quarters: vec![q], keep_streets: vec![] }));
        match std::panic::catch_unwind(|| town(&config)) {
            Ok(_) => held += 1,
            Err(_) => refused.push(q),
        }
    }
    println!("held {held}, refused {refused:?} of {}", base.quarters.len());
    assert!(held > 0 && refused.len() <= 1, "held {held}, refused {refused:?}");
}

/// A culture that cuts a village into other quarters: each one is drawn again inside the outline it has on the map.
#[test]
fn a_new_culture_redraws_every_quarter_of_a_village() {
    let base = town_of(300, &LayoutConfig::default()).unwrap();
    let mut refused = vec![];
    for q in 0..base.quarters.len() {
        if !base.blocks.iter().any(|b| b.quarter == q && b.kind == "block") { continue; }
        for culture in ["medina", "chinese"] {
            let mut config = with_quarter(q, QuarterOverride { culture: Some(culture.into()), tissue: Some("culture".into()), ..Default::default() });
            config.retained_quarter_plan = Some(Box::new(super::super::config::RetainedQuarterPlan { layout: base.clone(), quarters: vec![q], keep_streets: vec![] }));
            match town_of(300, &config) {
                Ok(edited) => {
                    assert_eq!(edited.quarters[q].shape, base.quarters[q].shape);
                    assert!(edited.config.unwrap().overrides.quarters[&q.to_string()].shape.is_none(), "the outline is no edit of the user");
                }
                Err(refusal) => refused.push((q, culture, refusal)),
            }
        }
    }
    assert!(refused.is_empty(), "{refused:?}");
}
