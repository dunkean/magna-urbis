//! The formal plan of an attempt: the quarter pass, its trim and its circuits,
//! then the finish, within the quarter edits wrapper and the stilt balance.
use super::Town;
use std::sync::{Arc, Mutex, Weak};
use super::finish::finish;
use crate::urban::kinds::{self, Kind};
use crate::urban::network;
use crate::urban::profile::Lap;
use crate::urban::{
    LayoutConfig, Layout, Morph, Point, Site, access, composition, edits, fortification, parcels, quarters, resolve, trim,
    with_tissue,
};

/// One rung of a ladder: the town at one configuration, with the kind that
/// configuration asks for and the street morphology it resolves.
pub(super) struct Attempt<'t, 'a> {
    pub town: &'t Town<'a>,
    pub config: &'t LayoutConfig,
    pub kind: Kind,
    morph: Morph,
}

pub(super) struct Formal {
    pub layout: Layout,
    pub baseline: Option<Layout>,
    /// Identity of the actual retained formal output, when the plain plan
    /// path stored one. A weak reference prevents address reuse without
    /// keeping the whole layout alive.
    pub retained: Option<Weak<Layout>>,
}

impl Formal {
    pub(super) fn shares_retained_layout(&self, normal: Option<&Weak<Layout>>) -> bool {
        normal.zip(self.retained.as_ref()).is_some_and(|(a, b)| a.ptr_eq(b))
    }
}

pub(super) fn growth_drawing(town: &Town<'_>) -> Result<Layout, String> {
    let at = attempt(town, town.config)?;
    let mut layout = quarter_pass(&at, town.config, town.site)?;
    super::finish::streets(&at, &mut layout, &mut Lap::new("tail"));
    network::clear_water(&mut layout, town.site.population, town.physical,
        town.stilt.map(|_| town.surface), town.config.max_street_grade);
    network::uncross_decks(&mut layout, town.physical, town.config);
    Ok(layout)
}

/// The finished formal plan at `config` and, with structural quarter edits,
/// the baseline plan they were spliced from (`edits::with_quarter_edits`):
/// without edits this is the quarter pass then the finish.
pub(super) fn formal(town: &Town<'_>, config: &LayoutConfig) -> Result<Formal, String> {
    let at = attempt(town, config)?;
    // The source identity ties equal recalibrated layouts to equal drawing
    // inputs. In the plain workflow only the internal capacity floor and
    // yield can differ between the attempts that arrive at the same drawing.
    if town.stilt.is_none() && config.overrides.quarters.is_empty()
        && config.quarter_edits.is_none() && crate::urban::probe_cache::enabled()
    {
        edits::validate_quarters(config)?;
        return finish_plain(at);
    }
    edits::with_quarter_edits(config, |c| plan(&at, c), |l| finish(&at, l))
        .map(|(layout, baseline)| Formal { layout, baseline, retained: None })
}

/// The formal continuation of one retained drawing, in the same town.
#[derive(Default)]
pub(super) struct FinishedRetry(Mutex<Option<(Weak<Layout>, Arc<Layout>)>>);

fn finish_plain(at: Attempt<'_, '_>) -> Result<Formal, String> {
    let town = at.town;
    let mut laps = Lap::new("tail");
    let quarters::Drawing { layout, retry_source } = lay_quarters(&at, at.config, town.site)?;
    laps.lap("quarters.generate");
    let Some(source) = retry_source else {
        let mut layout = finish_quarter_pass(&at, at.config, town.site, layout, laps);
        finish(&at, &mut layout)?;
        return Ok(Formal { layout, baseline: None, retained: None });
    };
    let identity = Arc::downgrade(&source);
    let previous = town.finished_retry.0.lock().unwrap_or_else(|e| e.into_inner())
        .as_ref().filter(|(old, _)| old.ptr_eq(&identity)).map(|(_, result)| Arc::clone(result));
    let verify = std::env::var_os("URBAN_VERIFY_MEMO").is_some_and(|v| v == "1");
    if let Some(previous) = previous.as_ref() {
        #[cfg(not(target_arch = "wasm32"))]
        if std::env::var_os("URBAN_PROFILE").is_some() {
            eprintln!("  quarters.formal_retry.hit");
        }
        if !verify {
            return Ok(Formal {
                layout: (**previous).clone(),
                baseline: None,
                retained: Some(Arc::downgrade(previous)),
            });
        }
    }
    // Capacity controls are inputs to drawing. The continuation takes its
    // stable inputs explicitly once the drawing has been chosen.
    let config = LayoutConfig { capacity_floor: 0.0, capacity_yield: 0.0, ..at.config.clone() };
    let at = Attempt { config: &config, ..at };
    let mut layout = finish_quarter_pass(&at, at.config, town.site, layout, laps);
    finish(&at, &mut layout)?;
    if let Some(previous) = previous.as_ref() {
        assert!(
            serde_json::to_vec(previous.as_ref()).expect("serialisable retained layout")
                == serde_json::to_vec(&layout).expect("serialisable recalculated layout"),
            "formal continuation of the same drawing must be identical",
        );
        // Verification already recomputed this continuation. Keep the same
        // identity so its downstream score can be checked too.
        return Ok(Formal { layout, baseline: None, retained: Some(Arc::downgrade(previous)) });
    }
    let retained = if layout.blocks.len() <= 1500 && layout.streets.len() <= 4000 {
        let saved = Arc::new(layout.clone());
        let retained = Arc::downgrade(&saved);
        *town.finished_retry.0.lock().unwrap_or_else(|e| e.into_inner()) = Some((identity, saved));
        Some(retained)
    } else {
        None
    };
    Ok(Formal { layout, baseline: None, retained })
}

/// The quarter pass at `config` (the attempt's, or a quarter edits variant of
/// it); on stilt ground, balanced between land and water (`StiltGround::balance`).
fn plan(at: &Attempt<'_, '_>, config: &LayoutConfig) -> Result<Layout, String> {
    let town = at.town;
    let layout = quarter_pass(at, config, town.site)?;
    match town.stilt {
        Some(ground) if !at.kind.small() => {
            ground.balance(town.seed, layout, town.physical, |s| quarter_pass(at, config, s), |l| finish(at, l))
        }
        _ => Ok(layout),
    }
}

/// One quarter pass on `site` (the town's, or a site the stilt balance moved):
/// the quarters, their access, the trim of unbuilt blocks and the circuits
/// fitted to the lots built.
fn quarter_pass(at: &Attempt<'_, '_>, config: &LayoutConfig, site: &Site) -> Result<Layout, String> {
    let mut laps = Lap::new("tail");
    let layout = lay_quarters(at, config, site)?.layout;
    laps.lap("quarters.generate");
    Ok(finish_quarter_pass(at, config, site, layout, laps))
}

fn finish_quarter_pass(
    at: &Attempt<'_, '_>,
    config: &LayoutConfig,
    site: &Site,
    mut layout: Layout,
    mut laps: Lap,
) -> Layout {
    let town = at.town;
    kinds::stamp(&mut layout, at.kind, town.original);
    trim::prepare(&mut layout);
    laps.lap("trim.prepare");
    access::refine(&mut layout, config, &at.morph, town.surface);
    laps.lap("access.refine");
    fortification::trace_gates("access.refine", &mut layout);
    // Every kind (including the stilt balance and both edit plans) reaches this
    // boundary with the provisional circuits and the culture's own hierarchy.
    super::super::street_graph::service::prepare(&mut layout);
    laps.lap("service.backbone");
    stop_streets_at_walls(&mut layout, config, town);
    laps.lap("derive_wall_works.plan");
    fortification::trace_gates("derive_wall_works.plan", &mut layout);
    // Blocks nobody builds on go back to the fields, with their streets.
    let trims = layout.structure.as_ref().is_some_and(|s| s.mechanism != "legacy");
    // The lots of the trim's allocation: town circuits are fitted to the built ones.
    let trimmed = if trims {
        let drawn = parcels::block_land(&layout);
        if let Some(s) = layout.structure.as_mut() {
            s.metrics.block_area = drawn;
        }
        let lots = trim::first_run(town.seed, &mut layout, config, town.original, site.population, &town.block_terrain);
        laps.lap("trim.run");
        fortification::trace_gates("trim.run", &mut layout);
        lots
    } else {
        None
    };
    // The one revision of the wall plan: the circuits drawn back to the lots built, as far as they
    // stay credible; a join that would stand on a neighbour's land is not made.
    let refused = town.neighbour_land.as_ref().map(|mask| move |path: &[Point]| mask.refuses(path));
    composition::revise_walls(&mut layout, site.population, town.surface, trimmed.as_ref().map(|t| t.built.as_slice()), refused.as_ref().map(|f| f as &dyn Fn(&[Point]) -> bool));
    laps.lap("revise_walls");
    fortification::trace_gates("revise_walls", &mut layout);
    // A revised circuit takes its works and its gates are decided again on the streets (the same
    // records); the streets are held at the walls from the network before any wall cut.
    fortification::settle(&mut layout, town.surface);
    laps.lap("fortification.settle");
    fortification::trace_gates("fortification.settle", &mut layout);
    // A street piece the revised curtains left serving no lot goes.
    if let Some(trimmed) = &trimmed {
        trim::after_revision(&mut layout, trimmed);
        laps.lap("trim.after_revision");
        fortification::trace_gates("trim.after_revision", &mut layout);
    }
    layout
}

/// The quarters of the pass: a small kind's own plan (`kinds::lay_out`), else
/// the quarter grammar (`quarters::generate`). A user-fixed site takes the quarter
/// grammar, which keeps its exact centre, except where the small plan is the place
/// itself: a camp laid round its centre, and a single structure
/// (`Town::single_structure`); under the quarter grammar an activity reserves no
/// block and an isolated building no plot of its own, and both stand empty.
fn lay_quarters(at: &Attempt<'_, '_>, config: &LayoutConfig, site: &Site) -> Result<quarters::Drawing, String> {
    let town = at.town;
    let own_plan = !town.fixed || at.kind.centred() || town.single_structure();
    let small = (at.kind.small() && own_plan && config.footprint.mechanism != "legacy" && config.hillside_groups == 0)
        .then(|| kinds::lay_out(&town.key_seed, site, config, at.kind, &at.morph, town.surface, town.roads))
        .flatten();
    match small {
        Some(layout) => {
            // Special settlements have their own plan instead of a quarter cut.
            if !layout.blocks.is_empty() && !layout.streets.is_empty() {
                super::early::draft(&site.key, || layout.clone());
            }
            Ok(layout.into())
        }
        None => {
            let ground = crate::urban::footprint::GrowthGround::Town(&town.footprint_growth);
            let retry = std::ptr::eq(site, town.site).then_some(&town.quarter_retry);
            quarters::generate_on(&town.key_seed, site, config, &at.morph, ground, town.roads, town.stilt.is_some(), retry)
        },
    }
}

/// The gates were decided with the circuits: a street the quarters drew across a
/// curtain elsewhere ends at the wall, before the allocation reads the plan.
fn stop_streets_at_walls(layout: &mut Layout, config: &LayoutConfig, town: &Town<'_>) {
    fortification::derive_wall_works(layout, town.roads, town.surface, fortification::Stage::Plan);
    // The loose nubs left past a junction (a gate street that stops a few metres
    // beyond the wall, a street cut at a curtain) go now, as the finish would take
    // them: the trim must not count a lot as served by a stub that a later pass removes.
    if config.polish_road_ends && !layout.enclosures.is_empty() {
        let gates: Vec<Point> = layout.enclosures.iter().flat_map(|e| e.gates.iter().copied()).collect();
        network::polish_ends(&mut layout.streets, &gates, config.road_remnants);
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn equal_densification_draw_requires_the_same_retained_formal_result() {
        let layout: Layout = serde_json::from_value(serde_json::json!({
            "key": "same-formal-result",
            "culture": "european-organic",
            "center": { "x": 100.0, "y": 100.0 },
            "quarters": [], "streets": [], "blocks": [], "warnings": [],
        })).unwrap();
        let saved = Arc::new(layout.clone());
        let unrelated = Arc::new(layout.clone());
        let normal = Arc::downgrade(&saved);
        let replay = Formal {
            layout: layout.clone(), baseline: None, retained: Some(Arc::downgrade(&saved)),
        };
        // A later drawing can replace the stored result. The old token still
        // identifies only its old allocation, even after the layout is freed.
        drop(saved);
        let drawn_again = Formal {
            layout: layout.clone(), baseline: None, retained: Some(Arc::downgrade(&unrelated)),
        };
        let uncached = Formal { layout, baseline: None, retained: None };
        assert!(replay.shares_retained_layout(Some(&normal)));
        assert!(!drawn_again.shares_retained_layout(Some(&normal)));
        assert!(!uncached.shares_retained_layout(Some(&normal)));
        assert!(!replay.shares_retained_layout(None));
    }
}

fn attempt<'t, 'a>(town: &'t Town<'a>, config: &'t LayoutConfig) -> Result<Attempt<'t, 'a>, String> {
    // The kind the attempt asks for: `effective` wrote the resolved kind to
    // `settlement_form`; the household ladder may gather a hamlet or a string
    // that found no ground into a clustered plan.
    let kind = Kind::from_id(&config.settlement_form).unwrap_or(town.kind);
    // The tissue is resolved for each attempt: the capacity ladder starts with
    // the culture's normal streets and only later tries contour terraces.
    let zone = if config.zone == "auto" { "core" } else { &config.zone };
    let morph = resolve(town.culture, &config.preset, &config.recipe, zone, config.density, &config.params, "quarters")?;
    Ok(Attempt { town, config, kind, morph: with_tissue(morph, &config.tissue) })
}
