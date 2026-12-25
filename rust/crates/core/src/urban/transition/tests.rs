use super::*;
use crate::urban::{Block, Quarter, UrbanStructure, generate_quarters};
mod evolution;

fn flat() -> Surface<'static> {
    Surface {
        geometry: None,
        width: 4000.0,
        n: 64,
        height: &[10.0; 4096],
        water: &[0; 4096],
        interpolation: Default::default(),
    }
}
fn site(population: u32) -> Site {
    Site {
        key: "history".into(),
        name: String::new(),
        population,
        culture: "european-organic".into(),
        center: Point { x: 2000., y: 2000. },
        radius: crate::settlements::extent_radius(population),
        neighbours: vec![],
    }
}
fn grow_from(old: &Layout, from: u32, to: u32) -> Layout {
    let c = LayoutConfig {
        growth_base: Some(Box::new(GrowthBase {
            from,
            layout: old.clone(),
        })),
        ..Default::default()
    };
    generate_quarters("growth", &[site(to)], &c, flat(), &[])
        .unwrap()
        .remove(0)
}

#[test]
fn village_to_town_to_walls_and_suburbs() {
    let cfg = LayoutConfig {
        fortification: "none".into(),
        settlement_form: "nucleated-village".into(),
        ..Default::default()
    };
    let mut previous = generate_quarters("growth", &[site(500)], &cfg, flat(), &[])
        .unwrap()
        .remove(0);
    assert!(previous.structure.as_ref().unwrap().growth.is_none());
    let mut from = 500;
    for target in [1500, 3200, 6400] {
        let next = grow_from(&previous, from, target);
        assert_eq!(next.center, previous.center);
        assert_eq!(next.programme.as_ref().unwrap().population, target);
        assert!(next.config.as_ref().unwrap().growth_base.is_none());
        let record = next.structure.as_ref().unwrap().growth.as_ref().unwrap();
        assert_eq!(record.from, from);
        assert_eq!(record.origin_population, 500);
        assert_eq!(record.retained_quarters.len(), previous.quarters.len());
        assert_eq!(record.retained_blocks.len(), previous.blocks.len());
        assert!(record.dense_blocks.windows(2).all(|p| p[0] < p[1]));
        if from == 500 {
            assert!(!record.dense_blocks.is_empty());
        }
        for &i in &record.retained_quarters {
            assert_eq!(next.quarters[i].shape, previous.quarters[i].shape);
            assert_eq!(next.quarters[i].phase, previous.quarters[i].phase);
        }
        for &i in &record.retained_blocks {
            assert_eq!(next.blocks[i].shape, previous.blocks[i].shape);
            assert_eq!(next.blocks[i].quarter, previous.blocks[i].quarter);
            assert_eq!(next.blocks[i].phase, previous.blocks[i].phase);
        }
        for (old, new) in previous.streets.iter().zip(&next.streets) {
            assert_eq!(old.role, new.role);
            assert!(old.path.iter().all(|p| new.path.contains(p)));
        }
        let fresh = &next.streets[previous.streets.len()..];
        assert!(!fresh.is_empty());
        for (k, s) in fresh.iter().enumerate() {
            assert!(
                next.streets[..previous.streets.len() + k]
                    .iter()
                    .any(|first| first.path.iter().any(|&p| distance(p, s.path[0]) < 1e-5)),
                "unconnected start {:?}",
                s.path[0]
            );
        }
        assert!(next.blocks.len() > previous.blocks.len());
        let index = parcels::FrontageIndex::new(&next);
        for b in &next.blocks[previous.blocks.len()..] {
            assert!(!parcels::block_contacts_indexed(&b.shape, &next, &index).is_empty());
            for old in &previous.blocks {
                if g::boxes_meet(g::bbox(&b.shape), g::bbox(&old.shape)) {
                    assert!(g::intersection(&b.shape, &old.shape).iter().map(g::area).sum::<f64>() < 0.05);
                }
            }
        }
        if target == 3200 {
            let wall = next.enclosures.iter().find(|e| e.purpose.is_empty()).unwrap();
            let crossings = composition::gates(&wall.path, &next.streets);
            assert!(!crossings.is_empty());
            assert!(
                crossings
                    .iter()
                    .all(|&p| wall.gates.iter().any(|&q| distance(p, q) < 1.0))
            );
        }
        if target == 6400 {
            for (old, new) in previous.enclosures.iter().zip(&next.enclosures) {
                assert_eq!(old.path, new.path);
                assert_eq!(old.gates, new.gates);
            }
            assert!(
                next.quarters[previous.quarters.len()..]
                    .iter()
                    .all(|q| q.zone == "faubourg")
            );
        }
        from = target;
        previous = serde_json::from_slice(&serde_json::to_vec(&next).unwrap()).unwrap();
    }
}

/// A simple inhabited roadside block with an edited, off-centre position.
fn single_block() -> Layout {
    let shape = g::rectangle(2060., 2002., 2150., 2050.);
    Layout {
        key: "history".into(),
        center: Point { x: 2100., y: 2000. },
        culture: "european-organic".into(),
        archetype: "nucleated-village".into(),
        programme: None,
        config: Some(LayoutConfig::default()),
        blocks: vec![Block {
            shape: shape.clone(),
            quarter: 0,
            kind: "block".into(),
            zone: "village".into(),
            phase: Some(0),
            axis: Point { x: 1., y: 0. },
        }],
        quarters: vec![Quarter {
            shape: shape.clone(),
            phase: 0,
            zone: "village".into(),
        }],
        streets: vec![Street {
            path: vec![Point { x: 2030., y: 2000. }, Point { x: 2180., y: 2000. }],
            widths: vec![4., 4.],
            rank: 1,
            role: "street".into(),
        }],
        phases: vec![GrowthPhase {
            culture: "european-organic".into(),
            kind: "village".into(),
            zone: "village".into(),
            recipe: "village".into(),
            population: 500.,
            target_area: g::area(&shape),
            shapes: vec![shape],
        }],
        structure: Some(UrbanStructure::default()),
        warnings: vec![],
        enclosures: vec![],
        claim: Default::default(),
    }
}

#[test]
fn small_infill_keeps_the_footprint_and_the_realised_centre() {
    let source = single_block();
    let c = LayoutConfig {
        fortification: "none".into(),
        growth_base: Some(Box::new(GrowthBase {
            from: 500,
            layout: source.clone(),
        })),
        ..Default::default()
    };
    let next = generate_quarters("growth", &[site(501)], &c, flat(), &[])
        .unwrap()
        .remove(0);
    assert_eq!(next.center, source.center);
    assert_eq!(next.streets.len(), 1);
    assert_eq!(next.quarters.len(), 1);
    assert_eq!(next.blocks.len(), 1);
    assert_eq!(next.phases.len(), 1);
    assert_eq!(next.structure.unwrap().growth.unwrap().retained_blocks, vec![0]);
}

#[test]
fn dated_culture_changes_only_future_quarters_and_their_lots() {
    let mut origin = single_block();
    origin.phases[0].culture.clear(); // Older saves inherited the site culture.
    let mut cfg = LayoutConfig {
        culture: "medina".into(),
        fortification: "none".into(),
        growth_base: Some(Box::new(GrowthBase {
            from: 500,
            layout: origin.clone(),
        })),
        ..Default::default()
    };
    let changed = generate_quarters("growth", &[site(500)], &cfg, flat(), &[])
        .unwrap()
        .remove(0);
    assert_eq!(changed.culture, "medina");
    assert_eq!(changed.phases[0].culture, origin.culture);
    assert_eq!(changed.blocks.len(), 1);
    assert_eq!(changed.streets.len(), 1);
    cfg.growth_base.as_mut().unwrap().layout = changed;
    let town = generate_quarters("growth", &[site(1500)], &cfg, flat(), &[])
        .unwrap()
        .remove(0);
    assert_eq!(town.blocks[0].shape, origin.blocks[0].shape);
    assert_eq!(town.blocks[0].zone, "village");
    assert!(town.quarters.len() > 1);
    assert!(
        town.quarters[1..]
            .iter()
            .all(|q| town.phases[q.phase].culture == "medina")
    );
    let pc = crate::urban::ParcelConfig {
        culture: "medina".into(),
        ..Default::default()
    };
    let partition = crate::urban::generate_parcels("growth", &[town], &pc)
        .unwrap()
        .remove(0);
    let programme = partition.programme.as_ref().unwrap();
    for (old, culture) in [(true, "european-organic"), (false, "medina")] {
        assert!(programme.cultures.iter().any(|c| c.culture == culture));
        assert!(partition.parcels.iter().any(|p| {
            (p.block == 0) == old
                && programme
                    .allocations
                    .iter()
                    .any(|a| a.parcel_id == p.id && a.culture == culture)
        }));
    }
}

#[test]
fn dated_wall_then_boulevard_preserves_the_town() {
    let origin = single_block();
    let mut cfg = LayoutConfig {
        fortification: "wall".into(),
        growth_base: Some(Box::new(GrowthBase {
            from: 500,
            layout: origin.clone(),
        })),
        ..Default::default()
    };
    let walled = generate_quarters("growth", &[site(500)], &cfg, flat(), &[])
        .unwrap()
        .remove(0);
    let wall = walled.enclosures.iter().find(|e| e.purpose.is_empty()).unwrap();
    let gates = wall.gates.clone();
    assert!(!gates.is_empty());
    cfg.overrides.walls.entry(wall.edit_key.clone()).or_default().present = Some(false);
    cfg.fortification = "none".into();
    cfg.growth_base.as_mut().unwrap().layout = walled;
    let town = generate_quarters("growth", &[site(500)], &cfg, flat(), &[])
        .unwrap()
        .remove(0);
    assert!(town.enclosures.is_empty());
    assert_eq!(town.blocks[0].shape, origin.blocks[0].shape);
    let ring = town.streets.iter().find(|s| s.role == "ring").unwrap();
    assert!(gates.iter().all(|&p| ring.path.iter().any(|&q| distance(p, q) < 0.01)));
}

#[test]
fn drawn_wall_has_one_date_and_an_exact_trace() {
    let origin = single_block();
    let first = g::rectangle(2010., 1965., 2195., 2095.).outer;
    let build = |layout: Layout, path| {
        let cfg = LayoutConfig {
            fortification: "wall".into(),
            growth_circuit: Some(path),
            growth_base: Some(Box::new(GrowthBase { from: 500, layout })),
            ..Default::default()
        };
        generate_quarters("growth", &[site(500)], &cfg, flat(), &[]).map(|mut plans| plans.remove(0))
    };
    let walled = build(origin.clone(), first.clone()).unwrap();
    let inner = &walled.enclosures[0];
    assert_eq!(inner.path[..first.len()], first[..]);
    assert!(!inner.gates.is_empty());
    assert!(walled.config.as_ref().unwrap().growth_circuit.is_none());
    let second = g::rectangle(1970., 1925., 2235., 2135.).outer;
    let town = build(walled.clone(), second.clone()).unwrap();
    assert_eq!(town.enclosures.len(), 2);
    assert_eq!(town.enclosures[0].path, inner.path);
    assert_eq!(town.enclosures[1].path[..second.len()], second[..]);
    assert_eq!(town.blocks[0].shape, origin.blocks[0].shape);
    assert!(build(walled, first.clone()).is_err());
    let mut crossed = first;
    crossed.swap(1, 2);
    assert!(build(origin.clone(), crossed).is_err());
    assert!(build(origin, g::rectangle(2062., 1990., 2170., 2052.).outer).is_err());
}

#[test]
fn drawn_wall_checks_regional_gates_without_copying_world_roads() {
    let source = single_block();
    let cfg = LayoutConfig {
        fortification: "wall".into(),
        growth_circuit: Some(g::rectangle(2010., 1940., 2195., 2095.).outer),
        growth_base: Some(Box::new(GrowthBase { from: 500, layout: source })),
        ..Default::default()
    };
    let road = Street {
        role: "regional".into(),
        path: vec![Point { x: 2100., y: 1800. }, Point { x: 2100., y: 2000. }],
        widths: vec![5.; 2],
        rank: 1,
    };
    let run = |roads: &[Street]| generate_quarters("growth", &[site(500)], &cfg, flat(), roads).unwrap().remove(0);
    let with = run(std::slice::from_ref(&road));
    let crossing = Point { x: 2100., y: 1940. };
    let opens = |l: &Layout| l.enclosures[0].gates.iter().any(|&p| distance(p, crossing) < 0.01);
    assert!(opens(&with));
    assert!(with.streets.iter().all(|s| s.path != road.path));
    assert!(!opens(&run(&[])), "a different road network cannot reuse the same plan");
    assert!(opens(&run(&[road])));
}

#[test]
fn street_arrival_follows_the_spine_and_ignores_islands() {
    let mut l = single_block();
    let point = |x, y| Point { x, y };
    let street = |a, b| Street {
        role: "regional".into(),
        rank: 1,
        path: vec![a, b],
        widths: vec![4.; 2],
    };
    let far = point(2180., 2100.);
    l.streets.push(street(point(2180., 2000.), far));
    l.streets.push(street(point(2100., 2030.), point(2120., 2030.)));
    let travel = crate::urban::street_graph::growth::Travel::new(&l, flat());
    assert!((travel.at(1, far).unwrap() - (80. * 0.52 + 100. * 0.34)).abs() < 0.01);
    assert!(travel.at(2, point(2100., 2030.)).is_none());
    assert!(travel.spines(&l).iter().all(|(p, _)| p.x == 2180.));
}

#[test]
fn open_a_public_dead_end_only_through_unoccupied_land() {
    let mut l = single_block();
    let p = |x, y| Point { x, y };
    let end = p(2075., 1950.);
    let seat = p(2075., 1930.);
    l.streets.push(Street {
        role: "lane".into(),
        rank: 3,
        path: vec![p(2075., 2000.), end],
        widths: vec![3.; 2],
    });
    l.streets.push(Street {
        role: "street".into(),
        rank: 2,
        path: vec![p(2040., 2000.), p(2040., 1930.), p(2110., 1930.)],
        widths: vec![4.; 3],
    });
    let travel = crate::urban::street_graph::growth::Travel::new(&l, flat());
    let try_link = |l: &mut Layout| streets::open_lanes(l, &travel, 3, &LayoutConfig::default(), flat(), None, &[]);
    let mut blocked = l.clone();
    blocked.blocks.push(Block {
        shape: g::rectangle(2069., 1935., 2080., 1944.),
        ..l.blocks[0].clone()
    });
    try_link(&mut blocked);
    assert_eq!(blocked.streets.len(), 3);
    try_link(&mut l);
    assert_eq!(l.streets.len(), 4);
    assert_eq!(l.streets[3].path.first(), Some(&end));
    assert_eq!(l.streets[3].path.last(), Some(&seat));
    assert!(l.streets[2].path.contains(&seat));
}

#[test]
fn released_wall_strip_requires_a_free_street_frontage() {
    let mut l = single_block();
    let old = l.blocks[0].shape.clone();
    let strip = vec![
        g::rectangle(2060., 1975., 2150., 2010.),
        g::rectangle(2100., 1900., 2150., 1930.),
    ];
    city::recover(&mut l, &strip, 0, &site(1500), flat(), &[]);
    assert!(l.blocks.len() > 1);
    assert_eq!(l.blocks[0].shape, old);
    assert!(l.blocks[1..].iter().all(|b| {
        let (_, y, _, bottom) = g::bbox(&b.shape);
        y >= 1974.9 && bottom <= 1998.1
    }));
}

#[test]
fn invalid_or_landlocked_source_is_never_rebuilt() {
    let mut cfg = LayoutConfig {
        growth_base: Some(Box::new(GrowthBase {
            from: 500,
            layout: single_block(),
        })),
        ..Default::default()
    };
    let run = |cfg: &LayoutConfig, n, s| generate_quarters("growth", &[site(n)], cfg, s, &[]);
    assert!(run(&cfg, 500, flat()).is_err());
    assert!(run(&cfg, 400, flat()).is_err());
    assert!(
        run(
            &cfg,
            1500,
            Surface {
                water: &[1; 4096],
                ..flat()
            }
        )
        .is_err()
    );
    cfg.growth_base.as_mut().unwrap().layout.key = "other".into();
    assert!(run(&cfg, 1500, flat()).is_err());
}

#[test]
fn city_scale_growth_inherits_the_direct_street_plan() {
    let draw = |pop| {
        generate_quarters("growth", &[site(pop)], &LayoutConfig::default(), flat(), &[])
            .unwrap()
            .remove(0)
    };
    let village = draw(500);
    let city = grow_from(&village, 500, 21000);
    let direct = draw(21000);
    assert_eq!(city.programme.as_ref().unwrap().population, 21000);
    assert!(city.blocks[..village.blocks.len()].iter().any(|b| b.zone == "core"));
    for (a, b) in village.blocks.iter().zip(&city.blocks) {
        assert_eq!(a.shape, b.shape);
        assert_eq!(a.quarter, b.quarter);
    }
    let old = streets::Obstacles::new(village.blocks.iter().map(|b| b.shape.clone()).collect());
    assert!(
        city.blocks[village.blocks.len()..]
            .iter()
            .all(|b| !old.overlaps(&b.shape))
    );
    let common = direct
        .streets
        .iter()
        .filter(|s| city.streets.iter().any(|t| s.path == t.path))
        .count();
    eprintln!(
        "direct streets {}, historical {}, identical {common}",
        direct.streets.len(),
        city.streets.len()
    );
    assert!(common * 2 > direct.streets.len());
    let lots = |l: &Layout| {
        let partition = crate::urban::generate_parcels("growth", std::slice::from_ref(l), &Default::default())
            .unwrap()
            .remove(0);
        partition
            .parcels
            .iter()
            .filter(|p| p.block < village.blocks.len() && p.use_kind == "plot")
            .count()
    };
    let (before, after) = (lots(&village), lots(&city));
    eprintln!("plots on the same village blocks {before} -> {after}");
    assert!(after > before);
    assert!(
        city.blocks
            .iter()
            .all(|b| b.quarter < city.quarters.len() && b.phase.is_none_or(|i| i < city.phases.len()))
    );
}

#[test]
fn medina_keeps_its_village_gates_inside_the_new_city_wall() {
    let medina = |n| Site {
        culture: "medina".into(),
        ..site(n)
    };
    let mut cfg = LayoutConfig {
        fortification: crate::urban::profiles::profile("medina").fortification.into(),
        ..Default::default()
    };
    let village = generate_quarters("growth", &[medina(700)], &cfg, flat(), &[])
        .unwrap()
        .remove(0);
    let inner = village
        .enclosures
        .iter()
        .find(|e| e.purpose.is_empty())
        .expect("village wall")
        .clone();
    cfg.growth_base = Some(Box::new(GrowthBase {
        from: 700,
        layout: village,
    }));
    let city = generate_quarters("growth", &[medina(40000)], &cfg, flat(), &[])
        .unwrap()
        .remove(0);
    let audit = crate::urban::wall_audit(&city, &[], 40000, Some(flat()));
    let islands: Vec<_> = audit.pieces.iter().filter(|p| p.built).collect();
    assert!(islands.is_empty(), "isolated neighbourhoods: {islands:?}");
    let mut walls = city.enclosures.iter().filter(|e| e.purpose.is_empty());
    let retained = walls.next().unwrap();
    assert_eq!(inner.path, retained.path);
    assert!(retained.gates.starts_with(&inner.gates));
    assert!(!retained.gates.is_empty(), "the old town needs a way out");
    let served = composition::gates(&retained.path, &city.streets);
    for &gate in &retained.gates {
        assert!(served.iter().any(|&p| distance(p, gate) < 1.0));
    }
    assert!(retained.moat.as_ref().is_some_and(|m| !m.crossings.is_empty()));
    let outer = walls
        .next()
        .unwrap_or_else(|| panic!("missing city circuit: {:?}", city.warnings));
    let area = g::normalized(Shape {
        outer: outer.path.clone(),
        holes: vec![],
    });
    assert!(inner.path.iter().all(|&p| g::contains(&area, p)));
    let crossings = composition::gates(&outer.path, &city.streets);
    assert!(!crossings.is_empty());
    assert!(
        crossings
            .iter()
            .all(|&p| outer.gates.iter().any(|&q| distance(p, q) < 1.0))
    );
}

/// The dates of a town's history each start again from its village: a wall that stands at one census cannot be
/// missing at the next, whether the town grew all round or on one side (two adjoining circuits).
#[test]
fn a_walled_town_keeps_an_outer_wall_at_every_later_census() {
    let town = |n| Site {
        culture: "european-organic".into(),
        ..site(n)
    };
    let mut cfg = LayoutConfig {
        fortification: "wall".into(),
        ..Default::default()
    };
    let village = generate_quarters("growth", &[town(300)], &cfg, flat(), &[]).unwrap().remove(0);
    let inherited = village.enclosures.iter().filter(|e| e.purpose.is_empty()).count();
    assert!(inherited > 0);
    cfg.growth_base = Some(Box::new(GrowthBase { from: 300, layout: village }));
    for n in [9000, 13000, 18000] {
        let city = generate_quarters("growth", &[town(n)], &cfg, flat(), &[]).unwrap().remove(0);
        let walls: Vec<_> = city.enclosures.iter().filter(|e| e.purpose.is_empty()).collect();
        assert!(walls.len() > inherited, "no outer wall at {n}: {:?}", city.warnings);
        let gates: Vec<_> = walls.iter().flat_map(|e| &e.gates).collect();
        for wall in &walls {
            for p in composition::gates(&wall.path, &city.streets) {
                assert!(gates.iter().any(|&&q| distance(p, q) < 2.0), "a street runs through the wall at {n}, {p:?}");
            }
        }
    }
}

#[test]
fn a_refused_circuit_never_cuts_the_destination_into_wall_lanes() {
    let cfg = LayoutConfig {
        fortification: "wall".into(),
        growth_clearance: Some(Box::new(g::rectangle(20.0, 20.0, 55.0, 55.0))),
        ..Default::default()
    };
    let medina = Site {
        culture: "medina".into(),
        ..site(40000)
    };
    let plan = crate::urban::pipeline::growth_drawing("growth", &medina, &cfg, flat(), &[]).unwrap();
    assert!(plan.warnings.iter().any(|w| w.contains("no outer wall")));
    assert!(plan.enclosures.iter().all(|e| !e.purpose.is_empty()));
    assert!(plan.streets.iter().all(|s| s.role != "wall-lane"));
    assert!(!plan.blocks.is_empty());
}
