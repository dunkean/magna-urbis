//! The parcel chain of one layout: the lots cut in its blocks, the programme
//! allocated to them, the yards consolidated, the user's lot edits applied,
//! the programme allocated again and the lots reconciled with it; then the
//! enclosures of the lots and the informal pockets of the shanty quarters.
//!
//! A layout with quarter edits keeps the lots of the unaffected blocks: its
//! baseline (the plan before the edits) is cut and allocated alongside, and the
//! lots both plans share keep the baseline's uses (`allocate_cadastre`).
//!
//! `probe_parcels` is the short chain the quarter stages read before the
//! layout is finished (`trim::unbuilt`, `kinds`).
use std::collections::BTreeSet;

use crate::urban::profile::Lap;
use crate::urban::{
    Layout, ParcelConfig, Partition, PreparedBlocks, edits, enclosure, parcels, programme, resolve, roles, shanty, street_furniture, warnings,
};

/// The parcel configuration of a parcel call, or its message.
pub(in crate::urban) fn validate_parcels(config: &ParcelConfig) -> Result<(), String> {
    const OPERATORS: [&str; 10] = [
        "culture",
        "strips",
        "oriented",
        "compact",
        "inherited",
        "courtyard",
        "frontage",
        "compound",
        "wholeBlock",
        "garden",
    ];
    if !OPERATORS.contains(&config.operator.as_str())
        || config
            .zone_operators
            .values()
            .any(|o| !OPERATORS.contains(&o.as_str()))
    {
        return Err("Opérateur de parcelles inconnu".into());
    }
    edits::validate_parcels(config)?;
    if !enclosure::valid(config) {
        return Err("Enceinte des parcelles invalide".into());
    }
    Ok(())
}

/// The cadastre a trim pass reads (`trim::unbuilt`), default parcel options:
/// the lots, one allocation and the yard consolidation. The parcel edits, the
/// second allocation and the final lot reconciliation of `cut_parcels` change
/// neither which blocks hold a building nor the yards they keep.
pub(in crate::urban) fn probe_parcels(seed: &str, layout: &Layout) -> Result<Partition, String> {
    let config = ParcelConfig::default();
    let formal = shanty::formal_layout(layout);
    let layout = formal.as_ref();
    let culture = if config.culture == "site" { &layout.culture } else { &config.culture };
    let morph = resolve(
        culture,
        &config.preset,
        &config.recipe,
        if config.zone == "auto" { "core" } else { &config.zone },
        config.density,
        &config.params,
        "parcels",
    )?;
    let key_seed = format!("{seed}\u{1}settlement:{}", layout.key);
    let mut laps = Lap::new("parcels.probe");
    let mut partition = parcels::generate_probe(&key_seed, layout, &config, &morph)?;
    laps.lap("generate");
    programme::allocate(layout, &mut partition);
    laps.lap("allocate");
    programme::camps::release_unbuilt(layout, &mut partition, false);
    programme::consolidate(&mut partition);
    roles::face_quays(layout, &mut partition);
    laps.lap("consolidate");
    Ok(partition)
}

/// The finished partition of one layout of a parcel call (`validate_parcels`
/// passed).
pub(in crate::urban) fn cut_parcels(seed: &str, input: &Layout, config: &ParcelConfig) -> Result<Partition, String> {
    cut_parcels_inner(seed, input, config, true)
}

/// The slope ladder reads the programme on the finished lots. Run the same
/// cut, edit reconciliation and informal settlement chain, as a
/// probe, and reallocate the owned partition in place.
pub(in crate::urban) fn slope_parcels(seed: &str, input: &Layout) -> Result<Partition, String> {
    let mut partition = cut_parcels_inner(seed, input, &ParcelConfig::default(), false)?;
    programme::reallocate_one(input, &mut partition);
    Ok(partition)
}

/// The complete default partition used for occupied frontages. Trim consumes
/// the lots and their programme; the block cuts stay for the lots stage, which
/// reads the same town next.
pub(in crate::urban) fn trim_parcels(seed: &str, input: &Layout) -> Result<Partition, String> {
    let config = ParcelConfig::default();
    validate_parcels(&config)?;
    cut_parcels_inner(seed, input, &config, true)
}

fn cut_parcels_inner(seed: &str, input: &Layout, config: &ParcelConfig, published: bool) -> Result<Partition, String> {
    let source_config = config;
    // Structural block edits reshape the actual blocks once, before the cut;
    // the settings are then keyed by prepared index.
    let prepared = edits::blocks::prepare(input, config);
    let config = prepared.config.as_ref();
    // Cut the formal cadastre first; informal pockets use its remaining budget.
    let full_layout = prepared.layout.as_ref();
    let formal = shanty::formal_layout(full_layout);
    let layout = formal.as_ref();
    let culture = if config.culture == "site" {
        &layout.culture
    } else {
        &config.culture
    };
    let morph = resolve(
        culture,
        &config.preset,
        &config.recipe,
        if config.zone == "auto" {
            "core"
        } else {
            &config.zone
        },
        config.density,
        &config.params,
        "parcels",
    )?;
    let key_seed = format!("{seed}\u{1}settlement:{}", layout.key);
    let generate = if published { parcels::generate } else { parcels::generate_probe };
    // One lap per call, each with its own duration (`URBAN_PROFILE`).
    let mut laps = Lap::new("parcels");
    let (mut baseline, mut partition) = if input.structure.as_ref().is_some_and(|s| s.quarter_baseline.is_some())
        && let Some((original, original_cfg)) = edits::quarter_baseline::restore(input, source_config)
    {
        // The two plans share most of their block cuts. The exact cut key
        // includes frontage and morphology, and replays block/street indices.
        let _cuts = super::super::probe_cache::Scope::open();
        let prepared = edits::blocks::prepare(&original, &original_cfg);
        let original = prepared.layout.into_owned();
        let lots = generate(&key_seed, &original, &prepared.config, &morph)?;
        (Some((original, lots)), generate(&key_seed, layout, config, &morph)?)
    } else {
        (None, generate(&key_seed, layout, config, &morph)?)
    };
    laps.lap("generate");
    let kept = allocate_cadastre(layout, &mut partition, baseline.as_mut());
    laps.lap("allocate.1");
    programme::camps::release_unbuilt(layout, &mut partition, false);
    laps.lap("release_unbuilt.1");
    programme::consolidate_cadastre(&mut partition, &kept);
    laps.lap("consolidate");
    // Edits address the occupied properties, including their merged yards.
    edits::apply_parcel_edits(layout, &mut partition);
    laps.lap("apply_parcel_edits");
    if let Some((original_layout, original)) = &mut baseline {
        programme::camps::release_unbuilt(original_layout, original, false);
        programme::consolidate(original);
        edits::apply_parcel_edits(original_layout, original);
    }
    let kept = allocate_cadastre(layout, &mut partition, baseline.as_mut());
    laps.lap("allocate.2");
    programme::camps::release_unbuilt(layout, &mut partition, true);
    laps.lap("release_unbuilt.2");
    programme::finish_cadastre(layout, &mut partition, &kept);
    laps.lap("finish_lots");
    roles::face_quays(layout, &mut partition);
    laps.lap("face_quays");
    // A populated place never ends without a dwelling silently. A dwelling is a house lot,
    // or a household housed on reserved land: an isolated farm stands on its whole reserved
    // block (use `reserve`, role `dwelling.farm`) and is no empty place.
    let housed = partition.programme.as_ref().is_some_and(|p| p.allocations.iter().any(|a| a.households > 0.0));
    if layout.programme.as_ref().is_some_and(|p| p.population > 0) && !housed
        && !partition.parcels.iter().any(|p| matches!(p.use_kind.as_str(), "plot" | "compound")) {
        partition.warnings.push(warnings::no_housing());
    }
    partition.enclosure = Some(enclosure::resolve(culture, layout.programme.as_ref().map(|p| p.population), config));
    shanty::allocate(full_layout, &mut partition);
    laps.lap("enclosure+shanty");
    if let std::borrow::Cow::Owned(l) = &prepared.layout {
        partition.prepared = Some(PreparedBlocks {
            blocks: l.blocks.clone(),
            edits: l.config.as_ref().and_then(|c| c.block_edits.clone()),
            furniture: street_furniture::with_edited_blocks(&key_seed, l, &prepared.config),
        });
    }
    partition.warnings.extend(prepared.warnings.iter().cloned());
    Ok(partition)
}

/// The programme allocated to the lots; with a quarter-edit baseline, the
/// baseline is allocated too and the lots both plans share keep its uses.
/// Returns the ids of those kept lots.
fn allocate_cadastre(
    layout: &Layout,
    partition: &mut Partition,
    baseline: Option<&mut (Layout, Partition)>,
) -> BTreeSet<String> {
    let Some((original_layout, original)) = baseline else {
        programme::allocate(layout, partition);
        return BTreeSet::new();
    };
    let keep = edits::quarter_baseline::retained_lots(layout, &partition.parcels, original_layout, original);
    programme::allocate(original_layout, original);
    let reference = original.programme.as_ref().map(|pr| (pr, &keep));
    programme::allocate_from_reference(layout, partition, reference);
    if !keep.is_empty() {
        // The allocator itself can release unbuilt village land to gardens.
        let previous: std::collections::BTreeMap<_, _> = original.parcels.iter()
            .map(|p| (p.id.as_str(), (&p.use_kind, &p.reason))).collect();
        for p in &mut partition.parcels {
            if keep.contains(&p.id) && let Some(&(use_kind, reason)) = previous.get(p.id.as_str()) {
                p.use_kind.clone_from(use_kind);
                p.reason.clone_from(reason);
            }
        }
    }
    keep
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::urban::{BlockEdits, LayoutConfig, Point, Surface, generate_parcels, geometry::rectangle};
    use serde_json::json;

    #[test]
    fn slope_parcels_retains_the_published_cadastre_and_reallocation_inputs() {
        let n = 32;
        let height: Vec<f32> = (0..n * n).map(|i| (i % n) as f32 * 2.0).collect();
        let water = vec![0; n * n];
        let surface = Surface { geometry: None, width: 1000.0, n, height: &height, water: &water,
            interpolation: Default::default() };
        let landscape = |culture: &str| -> Layout {
            serde_json::from_value(json!({
                "key": "slope-cadastre", "culture": culture, "center": {"x": 130.0, "y": 130.0},
                "quarters": [], "enclosures": [], "warnings": [], "structure": {},
                "blocks": [
                    {"shape": rectangle(110.0, 110.0, 150.0, 160.0), "quarter": 0, "kind": "block", "zone": "core", "axis": Point { x: 1.0, y: 0.0 }},
                    {"shape": rectangle(150.0, 110.0, 190.0, 160.0), "quarter": 0, "kind": "block", "zone": "core", "axis": Point { x: 1.0, y: 0.0 }}
                ],
                "streets": [{"path": [{"x": 100.0, "y": 105.0}, {"x": 200.0, "y": 105.0}],
                    "widths": [10.0, 10.0], "rank": 1, "role": "street"}]
            })).unwrap()
        };
        let config = LayoutConfig::default();
        let mut roman = landscape("roman-core");
        roman.config = Some(config.clone());
        programme::prepare(&mut roman, 300, &config.programme, surface).unwrap();
        let mut edited = roman.clone();
        edited.blocks[1].shape = rectangle(150.0, 110.0, 180.0, 160.0);
        programme::prepare(&mut edited, 300, &config.programme, surface).unwrap();
        edits::quarter_baseline::retain(&mut edited, roman.clone());
        assert!(edited.structure.as_ref().unwrap().quarter_baseline.is_some());
        edited.config.as_mut().unwrap().block_edits = Some(BlockEdits::default());

        let mut camp = landscape("mongol-ordu");
        programme::prepare(&mut camp, 300, &config.programme, surface).unwrap();
        for layout in [roman, edited, camp] {
            let layouts = std::slice::from_ref(&layout);
            let cut = generate_parcels("slope-test", layouts, &ParcelConfig::default()).unwrap();
            let published = programme::reallocate(layouts, &cut).unwrap().pop().unwrap();
            let slope = slope_parcels("slope-test", &layout).unwrap();
            let equivalent = |p: Partition| serde_json::to_vec(&(p.key, p.parcels, p.programme, p.prepared)).unwrap();
            assert!(equivalent(slope) == equivalent(published), "{}", layout.culture);
        }
    }
}
