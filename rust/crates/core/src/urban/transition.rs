//! Incremental population changes. The realised town is the immutable
//! prefix of the result. Only new land is planned, then the whole town
//! receives one programme and one ordinary cadastral pass.
mod city;
mod streets;
#[cfg(test)]
mod tests;
mod walls;

use super::{
    GrowthBase, GrowthPhase, GrowthRecord, Layout, LayoutConfig, Point, Shape, Site, Street, Surface, UrbanCenter,
    UrbanEvent, access, composition,
    footprint::{self, capacity},
    geometry as g, kinds, neighbours, parcels, programme, with_tissue,
};
use crate::rng::Rng;
use std::collections::BTreeMap;

fn distance(a: Point, b: Point) -> f64 {
    (a.x - b.x).hypot(a.y - b.y)
}

fn validate(base: &GrowthBase, site: &Site, cfg: &LayoutConfig, surface: Surface<'_>) -> Result<(), String> {
    let l = &base.layout;
    if base.from == 0 || site.population < base.from || site.population > 5_000_000 {
        return Err("Growth needs a non-decreasing population of at most 5,000,000.".into());
    }
    let culture = if cfg.culture == "site" {
        &site.culture
    } else {
        &cfg.culture
    };
    if culture != &l.culture && super::culture::mapping(culture).is_none() {
        return Err(format!("Unknown growth culture '{culture}'."));
    }
    if site.population == base.from && &l.culture == culture && !walls::requested(l, cfg) {
        return Err("At the same population, choose a wall event or a different culture.".into());
    }
    if l.key != site.key
        || l.programme.as_ref().is_some_and(|p| p.population != base.from)
        || l.config
            .as_ref()
            .is_some_and(|c| c.growth_base.is_some() || c.retained_quarter_plan.is_some())
    {
        return Err("The growth source does not match the settlement or population.".into());
    }
    if cfg.scope != "settlement"
        || cfg.programme.intent != "settlement"
        || matches!(l.archetype.as_str(), "single" | "camp" | "ruin" | "farmstead")
        || l.structure
            .as_ref()
            .is_some_and(|s| s.shanty.is_some() || !s.waterways.is_empty())
    {
        return Err("Growth requires a settled town without canals or informal pockets.".into());
    }
    let valid_point = |p: Point| p.x.is_finite() && p.y.is_finite() && p.x.abs().max(p.y.abs()) < surface.width * 4.0;
    let valid_shape =
        |s: &Shape| s.outer.len() >= 3 && s.outer.iter().chain(s.holes.iter().flatten()).all(|p| valid_point(*p));
    if !(0.0..=surface.width).contains(&l.center.x)
        || !(0.0..=surface.width).contains(&l.center.y)
        || l.blocks.is_empty()
        || l.quarters.is_empty()
        || l.streets.is_empty()
        || l.blocks
            .iter()
            .any(|b| b.quarter >= l.quarters.len() || !valid_shape(&b.shape))
        || l.quarters.iter().any(|q| !valid_shape(&q.shape))
        || l.streets.iter().any(|s| {
            s.path.len() < 2
                || !s.path.iter().all(|p| valid_point(*p))
                || s.widths.iter().any(|w| !w.is_finite() || !(0.0..=100.0).contains(w))
        })
        || l.enclosures.iter().any(|e| {
            e.path.len() < 4 || !e.path.iter().all(|p| valid_point(*p)) || e.reserve.iter().any(|s| !valid_shape(s))
        })
    {
        return Err("Incomplete or invalid town plan for growth.".into());
    }
    Ok(())
}

/// Keep previous infill and select further blocks with useful street
/// frontage. A previous public place or reserved building is never infill.
fn infill(l: &Layout, cfg: &LayoutConfig, from: u32, target: u32) -> (Vec<usize>, BTreeMap<usize, String>, f64) {
    let index = parcels::FrontageIndex::new(l);
    let previous = l.structure.as_ref().and_then(|s| s.growth.as_ref());
    let mut dense = vec![];
    let mut cultures = BTreeMap::new();
    let mut ranked = vec![];
    let mut land = 0.0;
    for (i, b) in l.blocks.iter().enumerate() {
        if b.kind != "block" {
            continue;
        }
        let area = g::area(&b.shape);
        land += area;
        if cfg.overrides.quarters.contains_key(&b.quarter.to_string()) {
            continue;
        }
        let developed = previous.is_some_and(|p| p.dense_blocks.binary_search(&i).is_ok());
        if developed {
            dense.push(i);
        }
        if let Some(culture) = previous.and_then(|p| p.infill_cultures.get(&i)) {
            cultures.insert(i, culture.clone());
            continue;
        }
        let historical = l.phases
            .get(b.phase.unwrap_or(l.quarters[b.quarter].phase))
            .is_some_and(|p| !p.culture.is_empty() && p.culture != l.culture);
        if target == from || area < 180.0 || (developed && !historical) {
            continue;
        }
        let contacts = parcels::block_contacts_indexed(&b.shape, l, &index);
        let frontage = parcels::continuous_frontage(&contacts);
        let p = g::interior_point(&b.shape);
        if frontage >= 12.0 {
            let score = frontage.min(100.0) * area.sqrt().min(80.0) / (100.0 + distance(l.center, p));
            ranked.push((i, area, score, historical));
        }
    }
    ranked.sort_by(|a, b| b.2.total_cmp(&a.2).then(a.0.cmp(&b.0)));
    let share = ((target - from) as f64 / from as f64).clamp(0.05, 1.0);
    let mut changed = 0.0;
    let mut surveyed = 0.0;
    for (i, area, _, historical) in ranked {
        if surveyed >= share * land {
            break;
        }
        surveyed += area;
        if historical {
            // Keep the existing lot module. A later culture may split
            // individual broad frontages, never redraw the whole block.
            cultures.insert(i, l.culture.clone());
            continue;
        }
        dense.push(i);
        changed += area;
    }
    dense.sort_unstable();
    // Only the newly selected blocks earn a modest forecast. The common
    // programme will report what actually fits once parcels are occupied.
    (dense, cultures, 0.12 * changed / land.max(1.0))
}

fn added_area(
    l: &Layout,
    site: &Site,
    cfg: &LayoutConfig,
    from: u32,
    gain: f64,
    zone: &str,
    recipe: &str,
    m: &super::Morph,
) -> (f64, Option<super::CapacityPlan>) {
    let households = |n| capacity::households(&l.culture, n, &cfg.programme);
    let needed = households(site.population);
    let housed: f64 = l
        .programme
        .iter()
        .flat_map(|p| &p.allocations)
        .map(|a| a.households)
        .sum();
    let retained = if housed > 0.0 {
        housed.min(households(from))
    } else {
        households(from)
    };
    let residual = (needed - retained * (1.0 + gain)).max(0.0);
    let density = if cfg.footprint.gross_density > 0.0 {
        cfg.footprint.gross_density
    } else {
        (m.value["density"][zone].as_f64().unwrap_or(80.0) * cfg.density).clamp(5.0, 600.0)
    };
    let nominal = f64::from(site.population) * 10_000.0 / density;
    let epoch = capacity::Epoch {
        zone: zone.into(),
        recipe: recipe.into(),
        share: 1.0,
        pressure: 0.55,
        offset: site.radius,
        steep: 0.0,
        fields: 0.0,
    };
    let plan = capacity::plan(site, cfg, &[epoch], nominal, None);
    let extension = plan.as_ref().map_or(1.0, |p| p.extension);
    (nominal * extension * residual / needed, plan)
}

/// Preserve a reservation's exact site when the same service is still in
/// demand. Replace its new assignment one for one, never duplicating it or
/// displacing another institution.
fn keep_reservations(layout: &mut Layout, prior: &[programme::Reservation]) {
    let Some(p) = layout.programme.as_mut() else { return };
    for old in prior {
        if old.block >= layout.blocks.len()
            || old.street >= layout.streets.len()
            || layout.blocks[old.block].kind != "block"
            || p.reservations.iter().any(|r| r.block == old.block)
        {
            continue;
        }
        let Some(next) = p.reservations.iter_mut().find(|r| {
            r.demand_id == old.demand_id
                && layout.blocks[r.block].kind == "reserve:programme"
                && !prior.iter().any(|prev| prev.block == r.block)
        }) else {
            continue;
        };
        layout.blocks[next.block].kind = "block".into();
        layout.blocks[old.block].kind = "reserve:programme".into();
        *next = old.clone();
    }
}

pub(super) fn grow(
    seed: &str,
    site: &Site,
    input: &LayoutConfig,
    surface: Surface<'_>,
    roads: &[Street],
) -> Result<Layout, String> {
    validate(input.growth_base.as_deref().unwrap(), site, input, surface)?;
    // One clone of the input, then move its town out before any config is
    // handed to a probe, returned to the user or used as a cache key.
    let mut original = input.clone();
    let GrowthBase { from, mut layout } = *original.growth_base.take().unwrap();
    let circuit = original.growth_circuit.take();
    if circuit.is_some() && (site.population != from || original.fortification != "wall") {
        return Err("Draw the wall at the current stage before expanding the town.".into());
    }
    let requested = site;
    let mut site = site.clone();
    site.center = layout.center;
    let culture = if original.culture == "site" {
        &site.culture
    } else {
        &original.culture
    };
    if &layout.culture != culture {
        // Empty phase cultures used to mean "the site's culture". Resolve
        // those defaults while the source still owns its old name.
        if layout.quarters.iter().any(|q| q.phase >= layout.phases.len())
            || layout
                .blocks
                .iter()
                .any(|b| b.phase.is_some_and(|i| i >= layout.phases.len()))
        {
            return Err("Changing culture requires the original phase of every neighbourhood.".into());
        }
        for phase in &mut layout.phases {
            if phase.culture.is_empty() {
                phase.culture.clone_from(&layout.culture);
            }
        }
        layout.culture.clone_from(culture);
    }
    let (mut cfg, kind) = kinds::effective(&site, &original, roads);
    if walls::retire(&mut layout, &cfg, surface)? {
        // A demolished circuit must not be automatically rebuilt at this date.
        cfg.fortification = "none".into();
        original.fortification = "none".into();
    }
    if site.population > from {
        city::promote(&mut layout, &cfg, site.population);
    }
    let (mut dense, mut infill_cultures, gain) = infill(&layout, &cfg, from, site.population);
    let held = layout.blocks.len();
    let quarters = layout.quarters.len();
    let old_area: f64 = layout.quarters.iter().map(|q| g::area(&q.shape)).sum();
    let existing_walls = layout.enclosures.iter().any(|e| e.purpose.is_empty());
    let prior = layout.programme.take().map(|p| p.reservations).unwrap_or_default();
    if let Some(previous) = layout.config.take() {
        original.quarter_edits = previous.quarter_edits;
        original.block_edits = previous.block_edits;
    }
    layout.config = Some(original);
    layout.warnings.clear();
    kinds::stamp(&mut layout, kind, &cfg);
    let st = layout.structure.get_or_insert_with(Default::default);
    st.wall_source = None;
    st.backbone = None;
    st.quarter_baseline = None;
    if st.centers.is_empty() {
        st.centers.push(UrbanCenter {
            id: 0,
            point: layout.center,
            weight: 1.0,
        });
    }
    let (origin_population, origin_densify) = st.growth.as_ref().map_or_else(
        || (from, st.metrics.capacity.as_ref().map_or(0.0, |p| p.densify)),
        |r| (r.origin_population, r.origin_densify),
    );
    let mut adjusted_lanes = st.growth.as_ref().map(|r| r.adjusted_lanes.clone()).unwrap_or_default();
    adjusted_lanes.retain(|&id| id < layout.streets.len());
    let mask = neighbours::Mask::of(&site);
    let travel = crate::urban::street_graph::growth::Travel::new(&layout, surface);
    let old_streets = layout.streets.len();
    let town = crate::settlements::demographics::floor("town");
    let city_scale = site.population - from >= 4 * town;
    // At least two thirds of a town drawn straight from an open village
    // is new ground. Give it the destination's districts and street plan
    // in the same single drawing. A sequence of smaller gains, including
    // suburbs beyond earlier gates, still grows from the occupied edge.
    let village_to_town = !existing_walls && from < town && site.population >= 3 * town;
    if city_scale || village_to_town {
        city::extend(seed, &mut layout, &travel, requested, &cfg, surface, roads, from)?;
    } else if site.population > from {
        let (zone, recipe_name) = if existing_walls {
            ("faubourg", "faubourg")
        } else {
            footprint::epoch_zone(&cfg, &layout.culture, site.population, 1)
        };
        let recipe = composition::recipe(&layout.culture, site.population, recipe_name);
        let m = with_tissue(
            composition::phase_morph(
                &layout.culture,
                &recipe,
                zone,
                &cfg.preset,
                &cfg.recipe,
                cfg.density,
                &cfg.params,
                "quarters",
            )?,
            &cfg.tissue,
        );
        let (area, plan) = added_area(&layout, &site, &cfg, from, gain, zone, &recipe, &m);
        let m = capacity::adapt(
            m,
            plan.as_ref(),
            None,
            &recipe,
            zone,
            site.population,
            cfg.density,
            "quarters",
        );
        let st = layout.structure.as_mut().unwrap();
        st.metrics.capacity = plan;
        st.metrics.planned_population = site.population as f64;
        st.metrics.target_area = old_area + area;
        st.metrics.gross_density = site.population as f64 * 10_000.0 / st.metrics.target_area.max(1.0);
        let rng = Rng::new(&format!("{seed}\u{1}growth:{}:{from}:{}", site.key, site.population));
        if area > 0.0 {
            let phase = layout.phases.len();
            let shapes = streets::extend(
                &mut layout,
                &travel,
                &cfg,
                &m,
                zone,
                area,
                surface,
                mask.as_ref(),
                roads,
                &mut rng.fork("streets"),
            )?;
            let achieved: f64 = shapes.iter().map(g::area).sum();
            let st = layout.structure.as_mut().unwrap();
            st.reserve.extend(shapes.iter().cloned());
            st.history.push(UrbanEvent {
                epoch: phase,
                kind: "growth".into(),
                center: 0,
                area: achieved,
            });
            if achieved < 0.8 * area {
                layout.warnings.push(format!(
                    "Growth found {:.0} m² of the planned {:.0} m² of new land.",
                    achieved, area
                ));
            }
            layout.phases.push(GrowthPhase {
                culture: layout.culture.clone(),
                kind: "growth".into(),
                zone: zone.into(),
                recipe,
                population: (site.population - from) as f64,
                target_area: area,
                shapes,
            });
        }
    }
    if site.population > from && (!dense.is_empty() || !infill_cultures.is_empty()) {
        let mut active = dense.clone();
        active.extend(infill_cultures.keys().copied());
        active.sort_unstable();
        active.dedup();
        streets::adjust(
            &mut layout, &travel, old_streets, &cfg, surface, mask.as_ref(), roads, &active, &prior, &mut adjusted_lanes,
        );
        streets::open_lanes(&mut layout, &travel, old_streets, &cfg, surface, mask.as_ref(), roads);
    }
    let forced = matches!(cfg.fortification.as_str(), "wall" | "hedge" | "palisade");
    let first_wall = !existing_walls
        && !layout.enclosures.iter().any(|e| e.purpose.is_empty())
        && (forced
            || (site.population > from && !city_scale && footprint::enclosed(&cfg, &layout.culture, site.population)));
    if circuit.is_some() || first_wall {
        let rng = Rng::new(&format!("{seed}\u{1}growth:{}:{from}:{}", site.key, site.population));
        walls::fortify(
            &mut layout,
            &site,
            &cfg,
            surface,
            mask.as_ref(),
            roads,
            &rng.fork("wall"),
            circuit,
        )?;
    }
    // The gradient reaches over the grown town, not the land first drawn.
    if let Some(s) = layout.structure.as_mut() {
        s.metrics.block_area = 0.0;
    }
    access::summarize(&mut layout, &cfg);
    programme::prepare_retained(&mut layout, site.population, &cfg.programme, surface, false, &Default::default())?;
    keep_reservations(&mut layout, &prior);
    dense.retain(|&i| layout.blocks[i].kind == "block");
    infill_cultures.retain(|&i, _| layout.blocks[i].kind == "block");
    let st = layout.structure.as_mut().unwrap();
    st.metrics.reserved_area = layout
        .blocks
        .iter()
        .filter(|b| b.kind != "block")
        .map(|b| g::area(&b.shape))
        .sum();
    st.growth = Some(GrowthRecord {
        from,
        origin_population,
        origin_densify,
        retained_blocks: (0..held).collect(),
        retained_quarters: (0..quarters).collect(),
        dense_blocks: dense,
        infill_cultures,
        adjusted_lanes,
    });
    layout.claim = neighbours::claim(&layout);
    Ok(layout)
}
