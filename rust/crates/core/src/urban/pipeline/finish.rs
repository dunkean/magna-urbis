//! The finish of a formal plan: the regional spans and the water crossings,
//! the street ends, the access summary, the programme and the circuit options,
//! the final trim, the bridges and banks, the harbour and lagoon works, and
//! the water sources.
use super::Town;
use super::plan::Attempt;
use crate::urban::network;
use crate::urban::profile::Lap;
use crate::urban::{
    Layout, Point, Shape, access, composition, deep_blocks, fortification, kinds, lagoon, macroplan, neighbours, programme, springs,
    trim,
};

/// Finish the layout of a quarter pass in place, for the attempt's configuration.
pub(super) fn finish(at: &Attempt<'_, '_>, layout: &mut Layout) -> Result<(), String> {
    let (town, config) = (at.town, at.config);
    let (site, surface, physical) = (town.site, town.surface, town.physical);
    // One lap per call, each with its own duration (`URBAN_PROFILE`).
    let mut laps = Lap::new("tail");
    if let Some(mask) = &town.neighbour_land {
        neighbours::enforce(layout, mask, true);
    }
    keep_regional_spans(layout, town);
    if let Some(ground) = town.stilt {
        ground.walkways(&mut layout.streets, physical);
    }
    network::bridge_water_on_ground(&mut layout.streets, surface, physical, config.max_street_grade);
    laps.lap("bridge_water_on_ground");
    fortification::trace_gates("bridge_water_on_ground", layout);
    let gates: Vec<Point> = layout.enclosures.iter().flat_map(|e| e.gates.iter().copied()).collect();
    if config.polish_road_ends {
        network::polish_ends(&mut layout.streets, &gates, config.road_remnants);
    }
    laps.lap("polish_ends");
    fortification::trace_gates("polish_ends", layout);
    if config.road_mouths {
        network::seat_mouths(&mut layout.streets);
    }
    laps.lap("seat_mouths");
    fortification::trace_gates("seat_mouths", layout);
    if config.deep_block_lanes {
        deep_blocks::run(layout);
    }
    laps.lap("deep_blocks");
    fortification::trace_gates("deep_blocks", layout);
    kinds::precinct::place(layout, &town.original.settlement_form, site.population, surface);
    access::summarize(layout, config);
    laps.lap("access.summarize");
    fortification::trace_gates("access.summarize", layout);
    fortification::prepare_options(layout, config, surface);
    laps.lap("prepare_options");
    fortification::trace_gates("prepare_options", layout);
    programme::prepare_with_terrain(layout, site.population, &config.programme, &town.block_terrain)?;
    laps.lap("programme.prepare.1");
    fortification::trace_gates("programme.prepare.1", layout);
    fortification::finish_options(layout, config, surface);
    laps.lap("finish_options");
    fortification::trace_gates("finish_options", layout);
    kinds::finish(layout, at.kind, town.original);
    laps.lap("kinds.finish");
    fortification::trace_gates("kinds.finish", layout);
    if layout.structure.as_ref().is_some_and(|s| s.mechanism != "legacy") {
        let built = trim::finish(town.seed, layout, physical);
        laps.lap("trim.finish");
        fortification::trace_gates("trim.finish", layout);
        if !built.is_empty() && layout.enclosures.iter().any(|e| e.purpose.is_empty()) {
            refit_built_circuits(at, layout, &built)?;
            laps.lap("fit_enclosures.final");
            fortification::trace_gates("fit_enclosures.final", layout);
        }
    }
    laps.lap("trim.finish");
    fortification::trace_gates("trim.finish", layout);
    if config.street_frontage {
        network::join_bank_networks(layout, physical);
    }
    laps.lap("join_bank_networks");
    fortification::trace_gates("join_bank_networks", layout);
    if config.village_bridge_budget && network::village_crossings(site.population) {
        network::tie_banks_to_road(layout, town.roads, physical, config);
    }
    laps.lap("tie_banks_to_road");
    fortification::trace_gates("tie_banks_to_road", layout);
    network::select_bridges_graded(layout, site.population, physical, town.roads, config.max_street_grade);
    laps.lap("select_bridges_graded");
    fortification::trace_gates("select_bridges_graded", layout);
    if needs_bridgeheads(at, layout) {
        let reserved = network::reserved_streets(layout);
        trim::bridgeheads(town.seed, layout, physical, town.roads);
        network::remap_reservations(layout, &reserved);
    }
    laps.lap("trim.bridgeheads");
    fortification::trace_gates("trim.bridgeheads", layout);
    network::bridge_leads(layout, physical, config);
    laps.lap("bridge_leads");
    fortification::trace_gates("bridge_leads", layout);
    if macroplan::harbour::port_town(config) {
        macroplan::harbour::protect_navigation(layout, physical, town.roads);
    }
    laps.lap("protect_navigation");
    fortification::trace_gates("protect_navigation", layout);
    // A gate that lost its street keeps it where a quarter would be cut off (`connect_pieces`).
    if fortification::derived(layout) {
        fortification::derive_wall_works(layout, town.roads, surface, fortification::Stage::Bridges);
    } else {
        fortification::connect_pieces(layout, town.roads, surface, true);
        laps.lap("connect_pieces");
        fortification::sync_gates(layout, surface);
    }
    laps.lap("sync_gates");
    network::ensure_regional_access(layout, town.roads, physical, config);
    laps.lap("ensure_regional_access");
    trim::footprint(layout);
    laps.lap("trim.footprint");
    network::stop_regional_ends(layout, town.roads);
    laps.lap("stop_regional_ends");
    if let Some(ground) = town.stilt {
        ground.land_links(&mut layout.streets, physical);
    }
    macroplan::harbour::platforms(layout, physical);
    laps.lap("platforms");
    lagoon::apply(layout, config, physical);
    laps.lap("lagoon.apply");
    // Reserve against the final network, after trim and water works.
    // Recompute block indices/environments after the source-site cuts.
    let reserved_sources = springs::reserve(layout, site, physical, config);
    laps.lap("springs.reserve");
    if reserved_sources {
        programme::prepare_with_terrain(layout, site.population, &config.programme, &town.block_terrain)?;
        laps.lap("programme.prepare.2");
    }
    Ok(())
}

/// Regional spans just outside the built land still belong to the visible
/// transport network: the layout keeps their corrected decks and ramps.
fn keep_regional_spans(layout: &mut Layout, town: &Town<'_>) {
    let site = town.site;
    let spans = town.roads.iter().filter(|s| {
        matches!(s.role.as_str(), "bridge" | "causeway" | "approach")
            && s.path.first().zip(s.path.last()).is_some_and(|(&a, &b)| {
                ((a.x + b.x) * 0.5 - site.center.x).hypot((a.y + b.y) * 0.5 - site.center.y) <= site.radius * 1.6
            })
    });
    fortification::add_regional_spans(&layout.enclosures, &mut layout.streets, spans);
}

/// The lots that show a building are known on the final cadastre: a circuit
/// that still holds a big empty piece (houses the slope refused, lanes pruned
/// with them) gives it back and is rebuilt; the services are sited again on
/// the blocks the works left.
fn refit_built_circuits(at: &Attempt<'_, '_>, layout: &mut Layout, built: &[Shape]) -> Result<(), String> {
    let (town, config) = (at.town, at.config);
    let before: Vec<_> = layout.enclosures.iter().map(|e| e.path.clone()).collect();
    composition::fit_built_circuits(layout, town.site.population, town.surface, built);
    if layout.enclosures.iter().map(|e| &e.path).ne(before.iter()) {
        fortification::settle(layout, town.surface);
        access::summarize(layout, config);
        programme::prepare_with_terrain(layout, town.site.population, &config.programme, &town.block_terrain)?;
    }
    Ok(())
}

/// `roadNetworkPrune`: a village whose bank crossings were budgeted, or any
/// place whose bank keeps a loose street end, cuts its bridgeheads.
fn needs_bridgeheads(at: &Attempt<'_, '_>, layout: &Layout) -> bool {
    let (config, physical) = (at.config, at.town.physical);
    (config.village_bridge_budget
        && network::village_crossings(at.town.site.population)
        && layout.streets.iter().any(|s| matches!(s.role.as_str(), "bridge" | "approach"))
        || config.road_network_prune && network::bank_dead_ends(&layout.streets, physical))
        && layout.structure.as_ref().is_some_and(|s| s.mechanism != "legacy")
}
