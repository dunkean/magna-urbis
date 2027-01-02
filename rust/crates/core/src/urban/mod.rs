//! The town engine: a settlement's quarters, streets, blocks and walls
//! (`generate_quarters`), then the lots of its blocks (`generate_parcels`).
//! Geometry, cultural parameters and deterministic partitioning run only in Rust.
//!
//! - `types`: the products (`Layout`, `Partition`) and the records they hold;
//! - `config`, `overrides`: the stage configurations and the user edits they carry;
//! - `surface`: the terrain a town is laid on;
//! - `morph`: the urban catalogue and a culture's resolved morphology;
//! - `pipeline`: the ordered stages of both calls;
//! - `profile`: the profiling laps (`URBAN_PROFILE`).
#[allow(dead_code)] // data for later phases, partly consumed
pub(crate) mod activities;
mod access;
pub mod building_sites;
mod house_mix;
pub mod display;
mod pack;
mod pipeline;
pub mod parcel_pack;
mod composition;
mod contributor_cultures;
pub(crate) use contributor_cultures::add_morphologies as add_contributed_cultures;
mod deep_blocks;
// Structural user edits (shape, delete, reroll): urban/edits.rs.
mod edits;
mod enclosure;
mod farmsteads;
pub use edits::quarter_removed;
pub mod culture;
pub mod programme;
pub use culture::{CultureMapping, UrbanAdmissibility};
pub use programme::{ProgrammeContext, UrbanProgramme};
mod footprint;
mod forms;
mod fortification;
mod fringe;
pub mod functions;
mod geography;
mod generation_limits;
mod springs;
mod shanty;
mod lagoon;
mod geometry;
mod growth;
mod transition;
pub use growth::grown_at;
mod harbour_furniture;
mod street_furniture;
mod massing;
pub mod free_plot;
pub use geography::{Geography, VectorGeography};
mod influences;
pub mod kinds;
mod macroplan;
mod network;
pub(crate) mod par;
mod point_index;
mod probe_cache;
mod parcels;
mod profiles;
mod quarters;
#[cfg(test)]
mod culture_pack_tests;
#[cfg(test)]
mod refonte_tests;
#[cfg(test)]
mod stilt_ground_tests;
#[cfg(test)]
mod small_settlement_tests;
#[cfg(test)]
mod village_chain_tests;
#[cfg(test)]
mod site_options_tests;
#[cfg(test)]
mod regression;
#[cfg(test)]
mod panic20k_tests;
#[cfg(test)]
mod reroll_panic_tests;
pub mod roles;
mod routing;
mod trim;
mod slopes;
mod street_graph;
mod widths;
pub(crate) mod warnings;
pub mod neighbours;
mod zone_blend;
mod config;
mod morph;
mod overrides;
mod profile;
mod surface;
mod types;

pub use config::{FootprintConfig, GrowthBase, LayoutConfig, ParcelConfig, StyleSheet};
pub use types::GrowthRecord;
pub use magna_urbis_geom::{Point, Shape};
pub use morph::{culture_of_villages, culture_site_pref, culture_site_weight};
pub use overrides::{
    BlockEdits, BlockOrigin, BlockOverride, OriginalBlock, OriginalQuarter, ParcelOverride, ParcelOverrides, PhaseOverride,
    QuarterEdits, QuarterOverride, QuarterPart, UrbanOverrides,
};
pub use surface::{HeightInterpolation, Surface};
#[doc(hidden)]
pub use surface::PreparedSpline;
/// What the moat rules measure on a circuit (`examples/moat_probe.rs`).
pub use fortification::{MoatAudit, Uncovered, moat_audit, roads_without_gate};
/// Wall and street invariants of a final layout (`examples/wall_roads_probe.rs`).
pub use fortification::{WallAudit, WallCounters, wall_audit};
#[cfg(feature = "street-topology")]
pub use street_graph::{street_topology, StreetTopology};
pub use types::{
    Attached, Block, CapacityPlan, Enclosure, GarrisonSite, GateChange, GateKind, GateOrigin, GateRecord, GateState, Gatehouse, GrowthPhase, Layout, MoatSpec, WallNote, Parcel, ParcelAccess, ParcelContact, Partition,
    PartitionDiagnostics, PortDistrict, PreparedBlocks, Quarter, Site, Street, Tower, UrbanCenter, UrbanDistrict, UrbanEvent,
    UrbanMetrics, UrbanStructure, Work,
};
use morph::{Morph, catalogue, resolve, with_tissue};

/// Land (m²) the town plan budgets for a place of this culture and population (default layout
/// settings); `None` when the culture's morph does not resolve. Read by settlement placement.
pub fn planned_land(culture: &str, population: u32) -> Option<f64> {
    footprint::planned_land(culture, population)
}

/// Start the town's reference-quarter probes while the city iframe computes its
/// terrain. These only populate the normal yield cache. The actual site still
/// has to be surveyed and every probe goes through the full key comparison.
pub fn prepare_preview_capacity(population: u32, config: &LayoutConfig) {
    if population == 0 || config.culture == "site" || config.footprint.mechanism == "legacy"
        || config.footprint.epochs > 4 || !footprint::capacity::enabled(config)
    {
        return;
    }
    let site = Site {
        key: "main".into(), name: String::new(), population,
        culture: config.culture.clone(), center: Point { x: 0.0, y: 0.0 },
        radius: crate::settlements::extent_radius(population), neighbours: Vec::new(),
    };
    let (mut cfg, kind) = kinds::effective(&site, config, &[]);
    if kind.small() || !footprint::capacity::enabled(&cfg) {
        return;
    }
    cfg.allow_stairs = profiles::stairs_allowed(&cfg, &site.culture);
    let zone = if cfg.zone == "auto" { "core" } else { &cfg.zone };
    let Ok(morph) = resolve(&site.culture, &cfg.preset, &cfg.recipe, zone, cfg.density, &cfg.params, "quarters") else {
        return;
    };
    footprint::prepare_capacity(&site, &cfg, &with_tissue(morph, &cfg.tissue));
}

/// Offers one drawing during a call of `generate_quarters`. The main town can show its
/// first street cuts before capacity retries, wall fitting and allocation. This is
/// drawing geometry only. Only the return value of `run` is a usable final plan.
pub fn with_early_plan<R>(receiver: impl FnOnce(&Layout) + 'static, run: impl FnOnce() -> R) -> R {
    pipeline::early::with_receiver(receiver, run)
}

/// The finished layout of each site, in input order, laid on `surface` along
/// the regional `roads`.
pub fn generate_quarters(
    seed: &str,
    sites: &[Site],
    config: &LayoutConfig,
    surface: Surface<'_>,
    roads: &[Street],
) -> Result<Vec<Layout>, String> {
    let mut layouts = plan_quarters(seed, sites, config, surface, roads)?;
    // Last, on every path (plan, growth, quarter redraw, gate edit): the street furniture of the finished plan.
    // It only adds to `structure.furniture` and is laid again whole, so a kept plan is furnished as a new one.
    for layout in &mut layouts {
        let site = sites.iter().find(|s| s.key == layout.key);
        street_furniture::furnish(seed, layout, site, surface, roads);
    }
    Ok(layouts)
}

fn plan_quarters(
    seed: &str,
    sites: &[Site],
    config: &LayoutConfig,
    surface: Surface<'_>,
    roads: &[Street],
) -> Result<Vec<Layout>, String> {
    // A historical plan depends on its complete realised source. Only
    // cache the final transition, never its intermediate drawing.
    if config.growth_circuit.is_some() && config.growth_base.is_none() {
        return Err("A dated wall needs a historical source layout.".into());
    }
    if config.growth_base.is_some() {
        pipeline::validate(config, surface, roads, sites)?;
        let [site] = sites else { return Err("Growth requires one settlement.".into()) };
        if pipeline::valid_sites(sites, surface) != 1 || config.retained_quarter_plan.is_some() {
            return Err("Invalid growth site or simultaneous quarter redraw.".into());
        }
        let layout = pipeline::plan_memo::transition(seed, site, config, &surface, roads, || {
            let _probe_scope = probe_cache::Scope::open();
            let ground = surface.town_ground();
            transition::grow(seed, site, config, ground.surface(surface), roads)
        })?;
        return Ok(vec![layout]);
    }
    // The digest of the ground the plans of the request are kept under (`pipeline::plan_memo`).
    let planned_on = pipeline::plan_memo::ground(&surface);
    // The request's own sampled shore ground (`surface::TownGround`), shared by every site and dropped at the end.
    let ground = surface.town_ground();
    let surface = ground.surface(surface);
    if let Some(retained) = &config.retained_quarter_plan {
        let [site] = sites else { return Err("A local quarter edit requires one settlement.".into()) };
        if site.key != retained.layout.key || retained.quarters.is_empty() {
            return Err("The selected quarters do not belong to the retained settlement.".into());
        }
        let config = LayoutConfig { retained_quarter_plan: None, ..config.clone() };
        // Only an edit of the streets and blocks draws the town again; a new use or wealth keeps them.
        let redraw = |config: &LayoutConfig| -> Result<Layout, String> {
            let variant = match edits::redrawn_outlines(retained, config) {
                outlines if outlines.is_empty() => {
                    pipeline::validate(config, surface, roads, sites)?;
                    edits::validate_quarters(config)?;
                    None
                }
                outlines => {
                    let drawn = LayoutConfig { redrawn: std::sync::Arc::new(outlines), ..config.clone() };
                    Some(plan_quarters(seed, sites, &drawn, surface, roads)?.remove(0))
                }
            };
            edits::redraw_retained(retained, variant, config, site.population, surface)
        };
        let layout = match redraw(&config) {
            // The edited plan cuts this town into other quarters: it is drawn again inside the outline on the map.
            Err(refusal) if retained.quarters.iter().any(|&q| refusal == edits::quarter_lost(q)) => {
                let mut layout = redraw(&edits::in_present_outlines(retained, &config)).map_err(|_| refusal)?;
                layout.config.get_or_insert_with(Default::default).overrides = config.overrides.clone();
                layout
            }
            drawn => drawn?,
        };
        return Ok(vec![layout]);
    }
    pipeline::validate(config, surface, roads, sites)?;
    // Repeated programme/cadastre probes share exact sub-results (`probe_cache`).
    let _probe_scope = probe_cache::Scope::open();
    let mut crossing_roads = roads.to_vec();
    network::bridge_water(&mut crossing_roads, surface, config.max_street_grade);
    let roads = crossing_roads.as_slice();
    // Sites are laid out independently (each from its own seeded streams), in
    // parallel, and returned in input order. As in a serial loop, the first
    // error in that order wins and an invalid site stops the sites after it.
    let valid = &sites[..pipeline::valid_sites(sites, surface)];
    let laid = par::map(valid, |_, site| pipeline::lay_out(seed, site, valid, config, surface, roads, planned_on));
    let out = laid.into_iter().collect::<Result<Vec<_>, _>>()?;
    if valid.len() < sites.len() {
        return Err("Settlement urbain invalide".into());
    }
    Ok(out)
}

/// The partition of each layout into lots, with its programme allocated.
pub fn generate_parcels(seed: &str, layouts: &[Layout], config: &ParcelConfig) -> Result<Vec<Partition>, String> {
    pipeline::validate_parcels(config)?;
    // Layouts are cut independently, in parallel; the first error in input
    // order wins, as in a serial loop.
    par::map(layouts, |_, input| pipeline::cut_parcels(seed, input, config)).into_iter().collect()
}

/// The layout a partition's lots index: `layout` with the partition's prepared
/// blocks (structural block edits), as every later stage must read it.
pub fn partition_layout(layout: &Layout, partition: &Partition) -> Layout {
    let mut l = layout.clone();
    if let Some(p) = &partition.prepared {
        l.blocks = p.blocks.clone();
        if let (Some(structure), Some(furniture)) = (l.structure.as_mut(), &p.furniture) {
            structure.furniture = furniture.clone();
        }
        if p.edits.is_some() || l.config.as_ref().is_some_and(|c| c.block_edits.is_some()) {
            l.config.get_or_insert_with(Default::default).block_edits = p.edits.clone();
        }
    }
    l
}
