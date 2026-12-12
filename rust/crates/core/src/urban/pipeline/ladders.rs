//! The ladders of a settlement: the same pipeline run again with other
//! settings while a plan houses too few of its households. Each rung is a
//! formal plan (`plan::formal`) or a completed one (`complete::lay`); a rung
//! that errors is a rejected candidate.
use super::Town;
use super::complete::{complete, lay};
use super::plan::{Formal, formal};
use super::probe_parcels;
use crate::urban::{
    LayoutConfig, Layout, Point, ProgrammeContext, access, culture, footprint, fortification, geometry, kinds,
    profiles, programme, roles, slopes, springs, trim, warnings,
};
use std::sync::Weak;

/// The household invariant of the pipeline covers hamlets and villages: from
/// the hamlet floor (a farmstead is one reserved farm) to the town floor (a
/// town's plan is sized by `footprint::capacity`, and its probe costs seconds).
pub(in crate::urban) const HOUSED_FROM: u32 = 15;
const HOUSED_BELOW: u32 = 1000;

/// Try the village on nearby, separately served ground before expanding the
/// usual footprint down each available contour. Credit only households
/// allocated on parcels that the finished network serves.
pub(super) fn hillside_groups(town: &Town<'_>) -> Option<Layout> {
    let (site, cfg) = (town.site, town.config);
    let profile = profiles::settlement_profile(town.culture, site.population, cfg.footprint.epochs);
    if !(HOUSED_FROM..HOUSED_BELOW).contains(&site.population)
        || !matches!(town.kind, kinds::Kind::Camp | kinds::Kind::Hamlet | kinds::Kind::StreetVillage | kinds::Kind::NucleatedVillage)
        || town.original.settlement_form != "auto" || cfg.programme.intent != "settlement"
        || matches!(cfg.programme.state.as_str(), "abandoned" | "ruined")
        || cfg.placement != "center" || cfg.scope != "settlement" || cfg.site_adaptation == 0.0
        || cfg.tissue != "culture" || cfg.footprint.family != "auto" || cfg.footprint.mechanism != "auto"
        || cfg.footprint.budget != "population" || cfg.footprint.gross_density > 0.0
        || town.stilt.is_some() || !cfg.overrides.quarters.is_empty() || cfg.quarter_edits.is_some()
        || footprint::enclosed(cfg, town.culture, site.population)
        || crate::urban::macroplan::harbour::port_town(cfg)
        || profile.stairs || profile.pattern == "terraces"
        || !slopes::village_flank(site, town.surface)
    {
        return None;
    }
    let mut trial = cfg.clone();
    if town.kind != kinds::Kind::Camp || !kinds::native_camp(town.culture, site.population, cfg) {
        trial.settlement_form = kinds::Kind::NucleatedVillage.id().into();
    }
    trial.footprint.epochs = 1;
    trial.programme.slope_relax = trial.programme.slope_relax.max(0.5);
    let needed = footprint::capacity::households(town.culture, site.population, &cfg.programme);
    let mut served_before = 0.0;
    for groups in [1, 3, 4] {
        if groups == 4 && served_before < 0.75 * needed {
            break;
        }
        trial.hillside_groups = groups;
        let Ok(mut layout) = lay(town, &trial) else { continue };
        let Ok(partition) = probe_parcels(town.seed, &layout) else { continue };
        let served: std::collections::HashSet<_> = partition.parcels.iter()
            .filter(|parcel| parcel.access.as_ref().is_some_and(|access| access.street.is_some()))
            .map(|parcel| parcel.id.as_str())
            .collect();
        let housed: f64 = partition.programme.iter().flat_map(|p| &p.allocations)
            .filter(|a| served.contains(a.parcel_id.as_str()))
            .map(|a| a.households)
            .sum();
        #[cfg(not(target_arch = "wasm32"))]
        if std::env::var_os("URBAN_PROFILE").is_some() {
            let components = layout.structure.as_ref().map_or(0, |s| s.metrics.components);
            eprintln!("  hillside.groups: trial {groups}, {components} components, {housed:.0}/{needed:.0} served households");
        }
        if housed + 1e-6 >= needed {
            layout.warnings.push(warnings::hillside_groups());
            return Some(layout);
        }
        served_before = housed;
    }
    None
}

/// The plan the slope relaxation ladder chose, before its completion.
pub(super) struct Relaxed {
    pub layout: Layout,
    pub baseline: Option<Layout>,
    pub retained: Option<Weak<Layout>>,
    /// The configuration of the chosen rung.
    pub chosen: LayoutConfig,
    /// The configuration of the first rung (the relaxation read ahead).
    pub first: LayoutConfig,
    /// The relaxation read from the terrain before the first rung (0 = strict).
    pub ahead: f64,
}

/// A town whose strict house gates refuse most of its land (a user-placed
/// town on a mountain flank) relaxes its slope gates. The level is read from
/// the terrain before the first pass (`footprint::slope_relax_ahead`): the
/// lowest at which its houses may use half of the land it would take and that
/// land houses its households. Ordinary ground reads 0 and keeps the strict
/// pass, unchanged. A lone farm (or other isolated structure) relaxes the same
/// gates: on a hill flank its single block would otherwise be refused and the
/// place stand empty (`housable_share` reads its reservation).
///
/// The land gate reads only formal blocks, their environment and their
/// capacity: the ladder chooses that land before the completion sites
/// informal housing and the cadastre is measured. Each higher relaxation
/// (`profiles::SLOPE_RELAX_STEPS`) is tried while the housable share stays
/// under its goal, and kept when it leaves fewer households without a home.
pub(super) fn relax_slopes(town: &Town<'_>) -> Result<Relaxed, String> {
    let (site, config, kind) = (town.site, town.config, town.kind);
    let relaxable = config.programme.slope_relax == 0.0
        && (config.programme.intent == "settlement" || roles::is_isolated(&config.programme.intent))
        && site.population > 0;
    let mountain_village = (15..1000).contains(&site.population) && slopes::eligible(site, config, town.surface, kind);
    // The look-ahead reads the quarter grammar: a fixed single structure keeps its own plot (`plan::lay_quarters`).
    let start = if relaxable && (!kind.small() || (town.fixed && !town.single_structure()) || mountain_village) {
        footprint::slope_relax_ahead(&town.key_seed, site, config, town.roads, &town.footprint_growth)
    } else {
        footprint::SlopeStart::Level(0.0)
    };
    // Keep the original setting for the household and slope-ward ladders.
    let ahead = match start {
        footprint::SlopeStart::Level(level) => level,
        footprint::SlopeStart::CheckFirstRung => 0.0,
    };
    #[cfg(not(target_arch = "wasm32"))]
    if ahead > 0.0 && std::env::var("URBAN_PROFILE").is_ok() {
        eprintln!("  slope_relax.ahead: {ahead}");
    }
    let mut first = config.clone();
    if ahead > 0.0 {
        first.programme.slope_relax = ahead;
    }
    let half = profiles::SLOPE_RELAX_STEPS[0];
    let mut trial = None;
    if matches!(start, footprint::SlopeStart::CheckFirstRung) {
        let mut candidate = config.clone();
        candidate.programme.slope_relax = half;
        let result = formal(town, &candidate);
        // Verify the forecast against the actual street-cut block and reserve
        // areas. With no missing households the candidate wins even a tie on
        // capacity when only its relaxed gate reaches the land goal.
        let verified = result.as_ref().is_ok_and(|Formal { layout, .. }| {
            if !footprint::capacity::of(layout).is_some_and(|p| p.shortfall == 0.0) { return false; }
            let [strict, relaxed] = housable_shares(layout, [0.0, half]);
            #[cfg(not(target_arch = "wasm32"))]
            if std::env::var("URBAN_PROFILE").is_ok() {
                eprintln!("  slope_relax.blocks: strict {strict:.3}, half {relaxed:.3}");
            }
            strict < profiles::SLOPE_RELAX_GOAL && relaxed >= profiles::SLOPE_RELAX_GOAL
        });
        if verified {
            let Formal { mut layout, baseline, retained } = result?;
            #[cfg(not(target_arch = "wasm32"))]
            if std::env::var("URBAN_PROFILE").is_ok() {
                eprintln!("  slope_relax.ahead: {half} (verified on blocks)");
            }
            layout.warnings.push(warnings::house_slope_relaxed(half * 100.0));
            return Ok(Relaxed { layout, baseline, retained, chosen: candidate, first, ahead });
        }
        trial = Some(result);
    }
    let mut chosen = first.clone();
    let Formal { mut layout, mut baseline, mut retained } = formal(town, &first)?;
    if relaxable {
        let shortfall = |l: &Layout| footprint::capacity::of(l).map_or(0.0, |p| p.shortfall);
        let mut share = housable_share(&layout);
        let mut missing = shortfall(&layout);
        for relax in profiles::SLOPE_RELAX_STEPS.into_iter().filter(|&relax| relax > ahead) {
            if share >= profiles::SLOPE_RELAX_GOAL {
                break;
            }
            #[cfg(not(target_arch = "wasm32"))]
            if std::env::var("URBAN_PROFILE").is_ok() {
                eprintln!("  slope_relax.fallback: {relax} (housable share {share:.2}, households missing {missing:.0})");
            }
            let mut relaxed = config.clone();
            relaxed.programme.slope_relax = relax;
            let result = trial.take().unwrap_or_else(|| formal(town, &relaxed));
            let Ok(Formal { layout: next, baseline: next_baseline, retained: next_retained }) = result else { continue };
            let (next_share, next_missing) = (housable_share(&next), shortfall(&next));
            if next_missing < missing || (next_missing == missing && next_share > share) {
                (layout, baseline, share, missing, chosen) = (next, next_baseline, next_share, next_missing, relaxed);
                retained = next_retained;
            }
        }
        if chosen.programme.slope_relax > 0.0 {
            layout.warnings.push(warnings::house_slope_relaxed(chosen.programme.slope_relax * 100.0));
        }
    }
    Ok(Relaxed { layout, baseline, retained, chosen, first, ahead })
}

/// A relaxed footprint can meet the land goal and still lack homes: an
/// eligible slope town counts its formal parcel allocations and adds slope
/// wards (`slopes::complete`). Informal pockets can cover a remaining deficit
/// on the household ladder.
pub(super) fn slope_wards(
    town: &Town<'_>, layout: Layout, chosen: &LayoutConfig, ahead: f64, retained: Option<&Weak<Layout>>,
) -> Layout {
    let (site, config) = (town.site, town.config);
    if !(slopes::eligible(site, config, town.surface, town.kind)
        && (slopes::short(&layout)
            || site.population < 1000
            || chosen.programme.slope_relax > ahead
                && housed_households(town.seed, &layout) < footprint::capacity::households(town.culture, site.population, &config.programme)))
    {
        return layout;
    }
    // After a ward is added to a finished layout: access and programme for
    // each trial; the rest of the finish once, on the adopted layout (`last`).
    // `trim::finish` is not rerun: its door-based pass releases the new fringe
    // wards to the fields.
    let retail = |layout: &mut Layout, context: &ProgrammeContext, last: bool| -> Result<(), String> {
        if !last {
            access::summarize(layout, config);
            return programme::prepare_with_terrain(layout, site.population, context, &town.block_terrain);
        }
        // The streets of the new wards were cut at the curtains: the quarters left off the network take
        // a gate or a path, and the gates settle once more.
        if fortification::derived(layout) {
            // The adopted layout is final: the whole derivation, as at the end of `complete`.
            fortification::derive_wall_works(layout, town.roads, town.surface, fortification::Stage::Final);
        } else {
            fortification::sync_gates(layout, town.surface);
            if fortification::connect_pieces(layout, town.roads, town.surface, true) {
                fortification::sync_gates(layout, town.surface);
                fortification::connect_pieces(layout, town.roads, town.surface, false);
            }
        }
        trim::footprint(layout);
        if springs::reserve(layout, site, town.physical, config) {
            programme::prepare_with_terrain(layout, site.population, context, &town.block_terrain)?;
        }
        Ok(())
    };
    let others: Vec<Point> = town.sites.iter().filter(|s| s.key != site.key).map(|s| s.center).collect();
    let densify = |c: &LayoutConfig| {
        let candidate = formal(town, c).ok()?;
        // This rung changes only the internal capacity floor. The formal
        // result is the same stored drawing, and the slope warning appended
        // to the accepted layout is diagnostic only. Completion and the
        // parcel score read the same geometry, config and programme.
        let same = candidate.shares_retained_layout(retained);
        let verify = std::env::var_os("URBAN_VERIFY_MEMO").is_some_and(|v| v == "1");
        if same && !verify {
            #[cfg(not(target_arch = "wasm32"))]
            if std::env::var_os("URBAN_PROFILE").is_some() {
                eprintln!("  slope_wards.densify.same_drawing");
            }
            return None;
        }
        Some((complete(town, candidate.layout, candidate.baseline, c), same))
    };
    match slopes::complete(town.seed, site, chosen, town.surface, town.roads, &others, layout, densify, |c| lay(town, c), retail) {
        Ok(done) | Err(done) => done,
    }
}

/// Invariant (no empty settlement): a hamlet or a village whose finished plan
/// houses less than half of its households on the real cut (a camp lattice on
/// the wedges between the roads of a junction, a string with no ground) is
/// laid out again from the first rung's configuration: a directly laid kind
/// gathers into the clustered plan, then the same grammar takes more land
/// (half, a quarter, an eighth of its gross density). The first plan housing
/// its households is kept, else the one that houses the most; a place still
/// without a home keeps the cadastre's notice.
pub(super) fn house_households(town: &Town<'_>, mut layout: Layout, first: &LayoutConfig) -> Layout {
    let (site, config) = (town.site, town.config);
    if !(config.programme.intent == "settlement"
        && config.scope == "settlement"
        && config.footprint.mechanism != "legacy"
        && config.footprint.budget == "population"
        && !matches!(config.programme.state.as_str(), "abandoned" | "ruined")
        && (HOUSED_FROM..HOUSED_BELOW).contains(&site.population))
    {
        return layout;
    }
    let need = footprint::capacity::households(town.culture, site.population, &config.programme);
    let mut homes = housed_households(town.seed, &layout);
    if homes >= 0.5 * need {
        return layout;
    }
    let density_of = |l: &Layout| l.structure.as_ref().map_or(0.0, |s| s.metrics.gross_density);
    let direct = layout.structure.as_ref().is_some_and(|s| s.mechanism == "kind");
    let mut density = if direct { 0.0 } else { density_of(&layout) };
    let mut attempt = first.clone();
    let mut steps = vec![];
    if direct && config.footprint.gross_density <= 0.0 {
        steps.push(None);
    }
    steps.extend([Some(0.5), Some(0.25), Some(0.125)]);
    let (was, mut gathered, mut land) = (homes, false, 1.0);
    for step in steps {
        match step {
            None => attempt.settlement_form = kinds::Kind::NucleatedVillage.id().into(),
            Some(share) if density > 0.0 => attempt.footprint.gross_density = density * share,
            Some(_) => break,
        }
        let Ok(next) = lay(town, &attempt) else { continue };
        if step.is_none() {
            density = density_of(&next);
        }
        let next_homes = housed_households(town.seed, &next);
        if next_homes > homes {
            (layout, homes) = (next, next_homes);
            gathered = attempt.settlement_form == kinds::Kind::NucleatedVillage.id() && direct;
            land = step.map_or(1.0, |share| 1.0 / share);
        }
        if homes >= 0.95 * need {
            break;
        }
    }
    if homes > was && gathered {
        layout.warnings.push(warnings::farms_clustered(was, need, homes));
    }
    if homes > was && land > 1.0 {
        layout.warnings.push(warnings::footprint_expanded(was, need, land, homes));
    }
    layout
}

/// Households a finished layout houses on its real cut: the trim's probe cadastre
/// (`probe_parcels`) and its allocation, the lots the published parcels give.
fn housed_households(seed: &str, layout: &Layout) -> f64 {
    probe_parcels(seed, layout).map_or(0.0, |part| part.programme.iter().flat_map(|p| &p.allocations).map(|a| a.households).sum())
}

/// Share of a town's land (its ordinary blocks and the blocks released to the
/// fields) that its houses may use: dry blocks within the house slope gate of
/// the layout's programme, relaxation included. 1 for a layout without land.
pub(in crate::urban) fn housable_share(layout: &Layout) -> f64 {
    housable_shares(layout, [layout.programme.as_ref().map_or(0.0, |pr| pr.context.slope_relax)])[0]
}

fn housable_shares<const N: usize>(layout: &Layout, levels: [f64; N]) -> [f64; N] {
    let Some(pr) = &layout.programme else { return [0.0; N] };
    // An isolated site is one structure on one reserved block: housable once
    // that block is reserved (its own isolated admission, not the town's).
    if roles::is_isolated(&pr.context.intent) {
        return [if pr.reservations.is_empty() { 0.0 } else { 1.0 }; N];
    }
    let max_slope = culture::mapping_for(&layout.culture, &pr.context.period)
        .map_or([f64::INFINITY; N], |m| levels.map(|r| profiles::house_slope(&layout.culture, m.admissibility.max_slope, r)));
    let mut environment = vec![None; layout.blocks.len()];
    for e in &pr.environment {
        if let Some(slot) = environment.get_mut(e.block) {
            *slot = Some(e);
        }
    }
    let (mut total, mut housable) = (0.0, [0.0; N]);
    for (b, e) in layout.blocks.iter().zip(&environment) {
        if !matches!(b.kind.as_str(), "block" | "reserve") {
            continue;
        }
        let area = geometry::area(&b.shape);
        total += area;
        if let Some(e) = e.filter(|e| !e.wet) {
            for (sum, limit) in housable.iter_mut().zip(max_slope) {
                if e.slope <= limit { *sum += area; }
            }
        }
    }
    housable.map(|a| if total <= 0.0 { 1.0 } else { a / total })
}
