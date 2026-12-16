use super::*;

#[test]
fn village_to_3200_keeps_the_direct_plan_beyond_the_old_neighbourhood() {
    let draw = |population| {
        generate_quarters("growth", &[site(population)], &LayoutConfig::default(), flat(), &[])
            .unwrap()
            .remove(0)
    };
    let village = draw(500);
    let town = grow_from(&village, 500, 3200);
    let direct = draw(3200);
    assert_eq!(town.center, village.center);
    assert!(town.blocks.len() > village.blocks.len());
    for (old, next) in village.blocks.iter().zip(&town.blocks) {
        assert_eq!(old.shape, next.shape);
        assert_eq!(old.quarter, next.quarter);
    }
    for (old, next) in village.streets.iter().zip(&town.streets) {
        assert!(old.path.iter().all(|p| next.path.contains(p)));
    }
    // A clipped through road still counts along the surviving portion.
    // Junctions need not occur at exactly the same sampling points.
    let mut matched = 0.;
    let mut length = 0.;
    for segment in direct.streets.iter().flat_map(|s| s.path.windows(2)) {
        let run = distance(segment[0], segment[1]);
        let p = Point {
            x: (segment[0].x + segment[1].x) * 0.5,
            y: (segment[0].y + segment[1].y) * 0.5,
        };
        if village.quarters.iter().any(|q| g::contains(&q.shape, p)) {
            continue;
        }
        length += run;
        if town.streets.iter().flat_map(|s| s.path.windows(2)).any(|w| {
            let dot =
                (w[1].x - w[0].x) * (segment[1].x - segment[0].x) + (w[1].y - w[0].y) * (segment[1].y - segment[0].y);
            dot.abs() >= 0.96 * run * distance(w[0], w[1]) && g::distance(p, w[0], w[1]).0 < 1.
        }) {
            matched += run;
        }
    }
    eprintln!("Direct street length outside the village, matched {matched:.0} m of {length:.0} m");
    assert!(matched > length * 0.5);
    let circuit = town
        .enclosures
        .iter()
        .find(|e| e.purpose.is_empty())
        .expect("first town wall");
    assert!(!circuit.gates.is_empty());
    let suburbs = grow_from(&town, 3200, 6400);
    let retained = suburbs
        .enclosures
        .iter()
        .find(|e| e.edit_key == circuit.edit_key)
        .unwrap();
    assert_eq!(retained.path, circuit.path);
    assert_eq!(retained.gates, circuit.gates);
    assert!(
        suburbs.quarters[town.quarters.len()..]
            .iter()
            .all(|q| q.zone == "faubourg")
    );
    let changes = |l: &Layout| {
        l.structure
            .as_ref()
            .unwrap()
            .growth
            .as_ref()
            .unwrap()
            .adjusted_lanes
            .clone()
    };
    assert!(changes(&town).is_subset(&changes(&suburbs)));
    for i in changes(&town) {
        assert_eq!(town.streets[i].role, suburbs.streets[i].role);
        assert!(town.streets[i].path.iter().all(|p| suburbs.streets[i].path.contains(p)));
    }
}

fn adjust(l: &mut Layout, cfg: &LayoutConfig, sites: &[programme::Reservation]) {
    let travel = crate::urban::street_graph::growth::Travel::new(l, flat());
    let prefix = l.streets.len();
    streets::adjust(
        l,
        &travel,
        prefix,
        cfg,
        flat(),
        None,
        &[],
        &[0],
        sites,
        &mut Default::default(),
    );
}

#[test]
fn densifying_a_lane_bends_its_axis_in_the_old_right_of_way() {
    let mut l = single_block();
    l.streets[0].role = "lane".into();
    l.streets[0].rank = 3;
    let original = l.streets[0].clone();
    let front = |l: &Layout| {
        parcels::continuous_frontage(&parcels::block_contacts_indexed(
            &l.blocks[0].shape,
            l,
            &parcels::FrontageIndex::new(l),
        ))
    };
    let before = front(&l);
    let cfg = LayoutConfig::default();
    let mut adjusted = std::collections::BTreeSet::new();
    let travel = crate::urban::street_graph::growth::Travel::new(&l, flat());
    streets::adjust(&mut l, &travel, 1, &cfg, flat(), None, &[], &[0], &[], &mut adjusted);
    assert_eq!(adjusted, std::collections::BTreeSet::from([0]));
    let after = &l.streets[0];
    assert_eq!(after.path.first(), original.path.first());
    assert_eq!(after.path.last(), original.path.last());
    assert_eq!(after.path.len(), after.widths.len());
    let offset = after.path.iter().map(|p| (p.y - 2000.).abs()).fold(0., f64::max);
    assert!((0.1..=0.301).contains(&offset));
    assert!(before > 89. && (front(&l) - before).abs() < 0.001);
    for (p, w) in after.path.iter().zip(&after.widths) {
        assert!((p.y - 2000.).abs() + w * 0.5 <= 2.001);
    }
    let once = after.clone();
    let travel = crate::urban::street_graph::growth::Travel::new(&l, flat());
    streets::adjust(&mut l, &travel, 1, &cfg, flat(), None, &[], &[0], &[], &mut adjusted);
    assert_eq!(once.path, l.streets[0].path);
    assert_eq!(once.widths, l.streets[0].widths);
}

#[test]
fn densification_never_moves_junctions_reservations_or_marginal_frontage() {
    let mut lane = single_block();
    lane.streets[0].role = "lane".into();
    lane.streets[0].rank = 3;
    let cfg = LayoutConfig::default();
    let mut crossed = lane.clone();
    crossed.streets.push(Street {
        role: "street".into(),
        rank: 2,
        widths: vec![4., 4.],
        path: vec![Point { x: 2105., y: 1970. }, Point { x: 2105., y: 2030. }],
    });
    adjust(&mut crossed, &cfg, &[]);
    assert_eq!(crossed.streets[0].path, lane.streets[0].path);

    let mut protected = lane.clone();
    let reservation = programme::Reservation {
        block: 0,
        street: 0,
        shape: lane.blocks[0].shape.clone(),
        frontage: 90.,
        demand_id: "service".into(),
        id: "held".into(),
    };
    adjust(&mut protected, &cfg, &[reservation]);
    assert_eq!(protected.streets[0].path, lane.streets[0].path);
    let mut edited = cfg.clone();
    edited.overrides.quarters.insert("0".into(), Default::default());
    adjust(&mut protected, &edited, &[]);
    assert_eq!(protected.streets[0].path, lane.streets[0].path);

    // Its opposite frontage is barely within the contact tolerance. The
    // bend would sever it, so the complete edit must roll back.
    let mut marginal = lane.clone();
    marginal.blocks.push(Block {
        shape: g::rectangle(2060., 1970., 2150., 1997.3),
        ..lane.blocks[0].clone()
    });
    adjust(&mut marginal, &cfg, &[]);
    assert_eq!(marginal.streets[0].path, lane.streets[0].path);
    assert_eq!(marginal.streets[0].widths, lane.streets[0].widths);
}

#[test]
fn new_culture_is_recorded_on_growth_only_and_survives_later_events() {
    let mut l = single_block();
    l.culture = "medina".into();
    let cfg = LayoutConfig::default();
    let (_, unchanged, _) = infill(&l, &cfg, 500, 500);
    assert!(unchanged.is_empty());
    let (dense, infill_cultures, _) = infill(&l, &cfg, 500, 1500);
    assert!(dense.is_empty(), "the original lot module stays unchanged");
    assert_eq!(infill_cultures[&0], "medina");
    let history = GrowthRecord {
        from: 500,
        origin_population: 500,
        origin_densify: 0.,
        retained_blocks: vec![0],
        retained_quarters: vec![0],
        dense_blocks: dense,
        infill_cultures,
        adjusted_lanes: Default::default(),
    };
    let bytes = serde_json::to_vec(&history).unwrap();
    l.structure.as_mut().unwrap().growth = Some(serde_json::from_slice(&bytes).unwrap());
    l.culture = "bastide".into();
    let (_, carried, _) = infill(&l, &cfg, 1500, 3200);
    assert_eq!(carried[&0], "medina");
}
