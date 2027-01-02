//! Street-fronting cadastral partitions, in metres. Every cut retains the
//! parent's frame and every unclaimed piece remains explicit back land.
//!
//! Town-wide preparation feeds independent block cuts and their probe memo.
//! Cutters share the same contact, clipping and lot identity primitives.

use super::{Layout, Morph, ParcelConfig, Partition};
use crate::rng::Rng;
use block_cut::cut_block;
use block_preparation::Preparation;
use wall_lots::lean_to_lots;

mod admission;
mod bisect;
mod block_cut;
mod block_preparation;
#[cfg(test)]
mod cadastral_tests;
mod cadastre;
mod camp;
mod consolidation;
mod contacts;
mod court_pairs;
mod courts;
mod cut_geometry;
#[cfg(test)]
mod cutting_tests;
mod depth;
mod families;
mod fields;
mod historical;
mod identity;
mod landmark;
mod lot_envelopes;
#[cfg(test)]
mod min_frontage_tests;
mod monuments;
mod neighbour_repair;
mod occupation;
mod organic;
mod oriented;
mod pressure;
mod qualification;
pub(super) mod ruins;
mod seams;
#[cfg(test)]
mod shared_predicate_tests;
#[cfg(test)]
mod stage_tests;
pub(super) mod standalone;
mod strip_layout;
mod strip_placement;
mod tidy;
mod wall_lots;
pub(super) use admission::{compact_fallback, witnessed_by};
pub(super) use historical::INFILL;
pub(super) use contacts::{
    Front, FrontageIndex, access_fronts, block_contacts, block_contacts_indexed,
    continuous_frontage, network_contacts,
};
pub(super) use lot_envelopes::{
    EnvelopeMemo, contact_envelope, envelope_fronts, envelope_memo, has_parcel_envelope,
    has_parcel_envelope_with, parcel_envelope, parcel_envelope_with,
};
#[cfg(test)]
pub(super) use pressure::occupation_pressures;
pub(super) use pressure::{block_land, pressures_and_contacts};

/// Monument family of an architecture pack (`landmark::family`).
pub(super) fn monument_family(pack: &str) -> &'static str {
    landmark::family(pack)
}
pub(super) use occupation::{
    Kind as OccupationKind, Occupancy, empty_reason as occupation_empty_reason, kind as occupation_kind,
    preview_parts as occupation_preview, preview_parts_resolved as occupation_preview_resolved, preview_house as occupation_house, house_of, surely_built,
};
#[cfg(test)]
pub(super) use occupation::prayer_space as occupation_prayer_space;

pub(super) fn generate(
    seed: &str,
    layout: &Layout,
    cfg: &ParcelConfig,
    morph: &Morph,
) -> Result<Partition, String> {
    generate_cut(seed, layout, cfg, morph, true)
}
/// `generate` for a probe: the same cut, not kept for the next run of the town
/// (`PublishedCuts`).
pub(super) fn generate_probe(
    seed: &str,
    layout: &Layout,
    cfg: &ParcelConfig,
    morph: &Morph,
) -> Result<Partition, String> {
    generate_cut(seed, layout, cfg, morph, false)
}
fn generate_cut(
    seed: &str,
    layout: &Layout,
    cfg: &ParcelConfig,
    morph: &Morph,
    published: bool,
) -> Result<Partition, String> {
    let mut result = Partition {
        config: Some(cfg.clone()),
        programme: None,
        key: layout.key.clone(),
        parcels: Vec::new(),
        warnings: Vec::new(),
        diagnostics: None,
        enclosure: None,
        prepared: None,
    };
    let mut diagnostics = super::PartitionDiagnostics::default();
    let root = Rng::new(seed).fork(&format!("parcels:{}", layout.key));
    let mut laps = super::profile::Lap::new("parcels.cut");
    let network = pressure::network_facts(layout, &|_| {});
    laps.lap("network-facts");
    let pressures = pressure::pressures_with_walls(layout, &network.pressure);
    let preparation = Preparation::new(layout, cfg, morph, pressures, &root)?;
    laps.lap("prepare");
    // Each block forks from its geometric identity. Merge the cuts in block order.
    let published = published.then(|| cadastre::PublishedCuts::open(layout)).flatten();
    let blocks = super::par::map(&layout.blocks, |bi, block| {
        cut_block(seed, &preparation, &network.fronts[bi], &root, bi, block, published.as_ref())
    });
    if let Some(published) = published {
        published.close();
    }
    laps.lap("blocks");
    if std::env::var("URBAN_PROFILE").is_ok() {
        cadastre::profile_memo();
        cut_geometry::profile_half();
    }
    for cut in blocks {
        result.parcels.extend(cut.parcels);
        result.warnings.extend(cut.warnings);
        diagnostics.unserved_area += cut.diagnostics.unserved_area;
    }
    laps.lap("merge");
    result.parcels.extend(lean_to_lots(layout));
    laps.lap("lean-to");
    result.diagnostics = Some(diagnostics);
    Ok(result)
}

/// Block land the lots leave, exceed or cover twice (m²).
#[cfg(test)]
pub(super) fn partition_gap(layout: &Layout, partition: &Partition) -> f64 {
    use super::geometry::{area, intersection, union};
    layout.blocks.iter().enumerate().map(|(bi, block)| {
        let lots: Vec<_> = partition.parcels.iter().filter(|p| p.block == bi).map(|p| p.shape.clone()).collect();
        let merged = union(&lots);
        let total: f64 = merged.iter().map(area).sum();
        let inside: f64 = merged.iter().flat_map(|s| intersection(&block.shape, s)).map(|s| area(&s)).sum();
        (area(&block.shape) - inside).max(0.0) + (total - inside).max(0.0) + (lots.iter().map(area).sum::<f64>() - total).max(0.0)
    }).sum()
}

pub(super) fn clear_probe_cache() {
    cadastre::clear_block_cache();
    camp::clear_probe_cache();
    lot_envelopes::clear_probe_cache();
    pressure::clear_probe_cache();
}
