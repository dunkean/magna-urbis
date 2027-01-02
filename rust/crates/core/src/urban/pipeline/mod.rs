//! The quarter pipeline of one settlement: the ordered stages that turn a site
//! into a finished `Layout`, and the ladders that run them again with other
//! settings when a plan houses too few of its households.
//!
//! `lay_out` runs, for one site:
//! 1. the preparation of the town (`Town`): neighbour cores, relocation, the
//!    roads joined to the neighbours, the site archetype, the kind grammar and
//!    the stilt ground;
//! 2. the slope relaxation ladder (`ladders::relax_slopes`), whose rungs are
//!    formal plans (`plan::formal`): the quarter edits wrapper around the
//!    quarter pass (`plan`, with the stilt balance) and its finish (`finish`);
//! 3. the completion of the chosen plan (`complete::complete`);
//! 4. the slope wards ladder (`ladders::slope_wards`);
//! 5. the household ladder (`ladders::house_households`);
//! 6. the settlement against the neighbours' land (`settle_neighbours`).
//!
//! Every stage reads the town context and mutates the layout in place; the
//! profiling laps (`URBAN_PROFILE`) keep one label per stage.
//!
//! The parcel chain (`parcels`) cuts the lots of a finished layout.
//!
//! A gate edit of the walls does not change the plan: the town is planned without it, the plan is kept
//! between requests (`plan_memo`), and the edit is applied to it (`fortification::edit_gates`).
mod complete;
pub(super) mod early;
mod finish;
mod ladders;
mod parcels;
mod plan;
pub(super) mod plan_memo;
mod validate;

pub(super) use ladders::{HOUSED_FROM, housable_share};
pub(super) use parcels::{cut_parcels, probe_parcels, slope_parcels, trim_parcels, validate_parcels};
pub(super) use validate::{valid_sites, validate};

use std::collections::BTreeMap;

use super::geography::StiltGround;
use super::kinds::{self, Kind};
use super::overrides::WallOverride;
use super::{LayoutConfig, Layout, ParcelConfig, Site, Street, Surface, edits, fortification, geography, neighbours, trim};

/// One settlement as the pipeline plans it, fixed for every stage and every
/// rung of the ladders.
pub(super) struct Town<'a> {
    pub seed: &'a str,
    /// The town's own seed stream (`{seed}\u{1}settlement:{key}`).
    pub key_seed: String,
    /// The site as planned: cored by its neighbours, relocated, and moved
    /// onto its stilt ground when it has one.
    pub site: &'a Site,
    /// Every valid site of the call, for the slope wards' neighbour test.
    pub sites: &'a [Site],
    /// A user-fixed site keeps its centre: the quarter grammar lays it, except a
    /// camp and a single structure (`Town::single_structure`, `plan::lay_quarters`).
    pub fixed: bool,
    /// The user's configuration with the site archetype applied: the kind
    /// stamps and finishes read it (`kinds::stamp`, `kinds::finish`).
    pub original: &'a LayoutConfig,
    /// The configuration the settlement kind resolved (`kinds::effective`).
    pub config: &'a LayoutConfig,
    pub kind: Kind,
    pub culture: &'a str,
    /// The planning ground: the stilt platform's surface when there is one.
    pub surface: Surface<'a>,
    pub block_terrain: super::programme::BlockTerrain<'a>,
    /// The physical terrain.
    pub physical: Surface<'a>,
    /// The occupied-frontage policy shared by all attempts and their baselines.
    pub frontage: trim::Frontage,
    /// The drawn shoreline and growth work shared by the slope survey,
    /// quarter edits and retries. Other stages keep the planning surface.
    pub footprint_growth: super::footprint::TownGrowth<'a>,
    pub quarter_retry: super::quarters::RetryMemo,
    finished_retry: plan::FinishedRetry,
    /// The regional roads, bridged over water and joined to the neighbours.
    pub roads: &'a [Street],
    pub stilt: Option<&'a StiltGround>,
    pub neighbour_land: Option<neighbours::Mask>,
    /// The garrison forts of the town planned without its drawn curtains (`lay_out`).
    pub kept_garrisons: Vec<crate::urban::types::GarrisonSite>,
}

impl Town<'_> {
    /// One structure standing as the whole place (an activity yard, an isolated
    /// farm, mill, inn, tower, shrine or wayside temple: `services.json`
    /// `isolated`). Its small kind's plot is the place itself, laid at the given
    /// centre first (`kinds::homestead`): a fixed site keeps it too, since the
    /// quarter grammar has no plot for it and leaves it without its building.
    pub fn single_structure(&self) -> bool {
        self.kind.small() && super::roles::is_isolated(&self.config.programme.intent)
    }
}

/// The finished layout of one site; `sites` are every valid site of the call, `ground` the digest of
/// the request's ground for the plan memo (`plan_memo::ground`).
pub(super) fn lay_out(
    seed: &str,
    site: &Site,
    sites: &[Site],
    config: &LayoutConfig,
    surface: Surface<'_>,
    roads: &[Street],
    ground: Option<u64>,
) -> Result<Layout, String> {
    // The town is planned without its gate edits, then they are applied to the plan.
    let unedited;
    let (gate_edits, config) = if config.overrides.walls.values().any(fortification::edits_gates) {
        unedited = fortification::without_gate_edits(config);
        (Some(&config.overrides.walls), &unedited)
    } else {
        (None, config)
    };
    let key = plan_memo::key(ground, seed, site, sites, config, roads);
    // A drawn curtain plans the town again: the garrison forts of the town without drawn curtains stand where
    // they stood, with their keys (`kinds::urban_garrison::finish`).
    let kept_garrisons = match fortification::without_drawn_curtains(config) {
        Some(undrawn) => lay_out(seed, site, sites, &undrawn, surface, roads, ground)?.enclosures.into_iter().filter_map(|e| e.urban_garrison).collect(),
        None => vec![],
    };
    with_town(seed, site, sites, config, surface, roads, ground, kept_garrisons, |town| {
        let mut layout = match key.as_deref().and_then(plan_memo::get) {
            Some(layout) => layout,
            None => {
                let layout = plan_town(town)?;
                // A plan drawn for a local redraw lacks the works standing elsewhere (`LayoutConfig::redrawn`).
                if let Some(key) = key.filter(|_| config.redrawn.is_empty()) {
                    plan_memo::put(key, &layout);
                }
                layout
            }
        };
        if let Some(walls) = gate_edits {
            edit_gates(town, &mut layout, walls);
        }
        Ok(layout)
    })
}

/// Use the ordinary seeded drawing and circuit fitting, stopping before
/// the programme. The historical town supplies its own retained blocks.
pub(super) fn growth_drawing(
    seed: &str, site: &Site, config: &LayoutConfig, surface: Surface<'_>, roads: &[Street],
) -> Result<Layout, String> {
    let mut roads = roads.to_vec();
    super::network::bridge_water(&mut roads, surface, config.max_street_grade);
    with_town(seed, site, std::slice::from_ref(site), config, surface, &roads, None, vec![], plan::growth_drawing)
}

fn with_town(
    seed: &str, site: &Site, sites: &[Site], config: &LayoutConfig, surface: Surface<'_>, roads: &[Street],
    ground: Option<u64>,
    kept_garrisons: Vec<crate::urban::types::GarrisonSite>,
    draw: impl FnOnce(&Town<'_>) -> Result<Layout, String>,
) -> Result<Layout, String> {
    // A town with neighbours starts from free ground, and its roads stop at
    // their land and lead on into their edge streets (`neighbours`). Later
    // places it reserves become cores of land it flows around.
    let cored = neighbours::reserve_cores(seed, site, config, surface, roads);
    let site = cored.as_ref().unwrap_or(site);
    let fixed = config.fixed_sites.contains(&site.key);
    let relocated = if fixed { None } else { neighbours::relocate(site, surface) };
    let site = relocated.as_ref().unwrap_or(site);
    let joined_roads = neighbours::roads(site, roads);
    let roads = joined_roads.as_deref().unwrap_or(roads);
    let site_config;
    let original = if let Some(archetype) = config.site_archetypes.get(&site.key) {
        let mut c = config.clone();
        c.site_archetype = archetype.clone();
        c.site_archetypes.clear();
        site_config = c;
        &site_config
    } else {
        config
    };
    // The settlement kind sets the macro grammar; the layout keeps the
    // user's configuration (`kinds::finish`).
    let (effective, kind) = kinds::effective(site, original, roads);
    let culture = if effective.culture == "site" { &site.culture } else { &effective.culture };
    // Resolve the effective shore once for every plan/finish path, including
    // small kinds and quarter edits. The programme must see the same ground.
    let stilt = geography::stilt_ground(site, culture, surface).map(|mut ground| {
        if fixed {
            ground.site.center = site.center;
        }
        ground
    });
    let (planned, planning) = stilt.as_ref().map_or((site, surface), |ground| (&ground.site, ground.surface(surface)));
    let town = Town {
        seed,
        key_seed: format!("{seed}\u{1}settlement:{}", planned.key),
        site: planned,
        sites,
        fixed,
        original,
        config: &effective,
        kind,
        culture,
        surface: planning,
        block_terrain: super::programme::BlockTerrain::new(planning),
        physical: surface,
        frontage: trim::Frontage::for_town(&effective, surface),
        footprint_growth: super::footprint::TownGrowth::new(planning).kept(ground.map(|g| (g, stilt.is_some()))),
        quarter_retry: super::quarters::RetryMemo::default(),
        finished_retry: plan::FinishedRetry::default(),
        roads,
        stilt: stilt.as_ref(),
        neighbour_land: neighbours::Mask::of(planned),
        kept_garrisons,
    };
    draw(&town)
}

/// The plan of the town: the ladders, the completion and the settlement against the neighbours.
fn plan_town(town: &Town<'_>) -> Result<Layout, String> {
    if let Some(layout) = ladders::hillside_groups(town) {
        return Ok(settle_neighbours(town, layout));
    }
    let relaxed = ladders::relax_slopes(town)?;
    let layout = complete::complete(town, relaxed.layout, relaxed.baseline, &relaxed.chosen);
    let layout = ladders::slope_wards(town, layout, &relaxed.chosen, relaxed.ahead, relaxed.retained.as_ref());
    let layout = ladders::house_households(town, layout, &relaxed.first);
    Ok(settle_neighbours(town, layout))
}

/// The gate edits of `walls` on the planned town, and on the baseline its quarter edits keep (as
/// `settle_neighbours` does), then its land claim again.
fn edit_gates(town: &Town<'_>, layout: &mut Layout, walls: &BTreeMap<String, WallOverride>) {
    let baseline = edits::quarter_baseline::restore(layout, &ParcelConfig::default()).map(|(layout, _)| layout);
    fortification::edit_gates(layout, walls, town.roads, town.surface);
    if let Some(mut baseline) = baseline {
        fortification::edit_gates(&mut baseline, walls, town.roads, town.surface);
        edits::quarter_baseline::retain(layout, baseline);
    }
    layout.claim = neighbours::claim(layout);
}

/// A fort takes a block of the finished town and its homes are shared out again: a street its homes left
/// is a path, as the last trim makes it.
fn paths_round_a_fort(town: &Town<'_>, layout: &mut Layout) {
    if layout.enclosures.iter().any(|e| e.urban_garrison.is_some()) {
        trim::Frontage::Paths.finish(town.seed, layout, town.physical);
    }
}

/// The town's lots against its neighbours' land (`neighbours::settle`), on the
/// layout and on the baseline its quarter edits keep, then its land claim.
fn settle_neighbours(town: &Town<'_>, mut layout: Layout) -> Layout {
    let can_place_garrison = matches!(
        town.kind,
        kinds::Kind::MarketTown | kinds::Kind::WalledTown | kinds::Kind::City | kinds::Kind::Metropolis
    );
    let baseline = if can_place_garrison || !town.site.neighbours.is_empty() {
        edits::quarter_baseline::restore(&layout, &ParcelConfig::default()).map(|(layout, _)| layout)
    } else {
        None
    };
    neighbours::settle(town.seed, &mut layout, town.site, town.surface);
    // A fort asked for a quarter is built in any settlement; a drawn one only in a town.
    kinds::urban_garrison::finish(&mut layout, &town.key_seed, town.physical, can_place_garrison, &town.kept_garrisons);
    if let Some(mut baseline) = baseline {
        neighbours::settle(town.seed, &mut baseline, town.site, town.surface);
        if can_place_garrison {
            kinds::urban_garrison::finish(&mut baseline, &town.key_seed, town.physical, true, &town.kept_garrisons);
        }
        fortification::derive_wall_works(&mut baseline, town.roads, town.surface, fortification::Stage::Final);
        paths_round_a_fort(town, &mut baseline);
        edits::quarter_baseline::retain(&mut layout, baseline);
    }
    // The wall works follow what the neighbours' land and a city garrison changed (the derivation
    // returns at once when they changed nothing). A garrison fort's own works come after: its plan is
    // designed, not derived.
    fortification::derive_wall_works(&mut layout, town.roads, town.surface, fortification::Stage::Final);
    paths_round_a_fort(town, &mut layout);
    kinds::finish_garrison(&mut layout, &town.key_seed, town.surface);
    layout.claim = neighbours::claim(&layout);
    layout
}
