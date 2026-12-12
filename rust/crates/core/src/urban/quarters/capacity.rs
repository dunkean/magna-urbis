//! Capacity-based replanning, borrowed tissue and the reference quarter probe.

use super::closes::closes;
use super::field::Field;
use super::frames::frame;
use super::pass::generate_once;
use super::street_index::{Bins, RegionalIndex};
use super::subdivision::split_quarter;
use super::vacancy::{drop_vacant_quarters, peel_vacant_edges};
use crate::urban::{
    Block, Layout, LayoutConfig, Morph, Point, Quarter, Shape, Site, Street, edits,
    footprint::{GrowthGround, capacity}, fortification, geometry as g, kinds, macroplan, par, profile::Lap, trim, warnings,
};
use crate::{noise::Noise, rng::Rng};
use std::sync::{Arc, Mutex};

/// The last capacity-corrected drawing of this town's original site. The
/// town supplies the same seed, terrain and roads for its entire lifetime.
#[derive(Default)]
pub(in crate::urban) struct RetryMemo(Mutex<Option<(Vec<u8>, Arc<Layout>)>>);

pub(in crate::urban) struct Drawing {
    pub layout: Layout,
    /// Identity of the retained exact recalibration. No identity after an
    /// enclosure-budget redraw, which can add state specific to that attempt.
    pub retry_source: Option<Arc<Layout>>,
}
impl From<Layout> for Drawing {
    fn from(layout: Layout) -> Self {
        Self { layout, retry_source: None }
    }
}

impl RetryMemo {
    fn draw(
        &self, seed: &str, site: &Site, cfg: &LayoutConfig, morph: &Morph,
        ground: GrowthGround<'_>, roads: &[Street],
    ) -> Result<Drawing, String> {
        // Serde omits the internal capacity settings and the signs of the two
        // optional variations at zero. Keep their original bits in the key.
        let key = serde_json::to_vec(&(
            cfg, &morph.value,
            cfg.capacity_yield.to_bits(), cfg.capacity_floor.to_bits(), cfg.hillside_groups,
            cfg.organic_branch_variation.to_bits(), cfg.ribbon_width_variation.to_bits(),
            cfg.programme.slope_relax.to_bits(),
        )).expect("serialisable quarter configuration");
        let hit = self.0.lock().unwrap_or_else(|e| e.into_inner())
            .as_ref().filter(|(old, _)| old == &key).map(|(_, layout)| Arc::clone(layout));
        if let Some(layout) = hit {
            #[cfg(not(target_arch = "wasm32"))]
            if std::env::var_os("URBAN_PROFILE").is_some() {
                eprintln!("  quarters.capacity_retry.hit");
            }
            return Ok(Drawing { layout: (*layout).clone(), retry_source: Some(layout) });
        }
        let layout = generate_once(seed, site, cfg, morph, ground, roads)?;
        // Retain at most one drawing. Large plans can use the same path
        // without keeping an extra street and block graph in memory.
        let retry_source = if layout.blocks.len() <= 1500 && layout.streets.len() <= 4000 {
            let saved = Arc::new(layout.clone());
            *self.0.lock().unwrap_or_else(|e| e.into_inner()) = Some((key, Arc::clone(&saved)));
            Some(saved)
        } else {
            None
        };
        Ok(Drawing { layout, retry_source })
    }
}


#[cfg(test)]
pub(in crate::urban) fn generate(
    seed: &str,
    site: &Site,
    cfg: &LayoutConfig,
    m: &Morph,
    surface: crate::urban::Surface<'_>,
    roads: &[Street],
    stilt_grounded: bool,
    retry: Option<&RetryMemo>,
) -> Result<Drawing, String> {
    generate_on(seed, site, cfg, m, GrowthGround::Direct(surface), roads, stilt_grounded, retry)
}

/// Quarters of one site. Closed loop of the adaptive capacity: when the
/// measure of the real blocks falls short of the plan by more than 5 % (10 %
/// for a town walled along water; the probe over-predicted the tissue), the
/// site is drawn once more with the
/// probed yields scaled by measured / predicted, so the footprint, the
/// densification and any borrowing are sized on the measured yield. The
/// better of the two drawings is kept; the shortfall stays explicit.
pub(in crate::urban) fn generate_on(
    seed: &str,
    site: &Site,
    cfg: &LayoutConfig,
    m: &Morph,
    ground: GrowthGround<'_>,
    roads: &[Street],
    stilt_grounded: bool,
    retry: Option<&RetryMemo>,
) -> Result<Drawing, String> {
    let mut laps = Lap::new("quarters");
    let Drawing { mut layout, mut retry_source } =
        generate_planned(seed, site, cfg, m, ground, roads, stilt_grounded, retry)?;
    laps.lap("planned");
    // A minimum of one household per enclosed block must fit the +30 %
    // programme. Replan the land budget; wall tracing remains unchanged.
    let culture = if cfg.culture == "site" { &site.culture } else { &cfg.culture };
    let limit = (1.3 * site.population as f64 / cfg.programme.occupancy(culture, site.population).household_size).floor().max(1.0);
    // Rings indexed once, blocks tested in parallel (same arithmetic as `g::contains`).
    let enclosed_blocks = |l: &Layout| {
        let rings: Vec<g::ContainmentIndex> = l.enclosures.iter().map(|e| g::ContainmentIndex::new(&Shape { outer: e.path.clone(), holes: vec![] })).collect();
        if rings.is_empty() { return 0; }
        par::map(&l.blocks, |_, b| b.kind == "block" && { let p = g::interior_point(&b.shape); rings.iter().any(|r| r.contains(p)) })
            .into_iter().filter(|&inside| inside).count()
    };
    let mut count = enclosed_blocks(&layout);
    for _ in 0..3 {
        if count as f64 <= limit || cfg.footprint.mechanism == "legacy" { break; }
        let Some(structure) = &layout.structure else { break };
        let target = structure.metrics.target_area * (limit / count as f64) * 0.9;
        if target <= 0.0 { break; }
        let mut smaller = cfg.clone();
        smaller.footprint.budget = "population".into();
        smaller.footprint.gross_density = site.population as f64 * 10_000.0 / target;
        let mut next = generate_planned(seed, site, &smaller, m, ground, roads, stilt_grounded, retry)?.layout;
        let next_count = enclosed_blocks(&next);
        if next_count >= count { break; }
        next.warnings.push(warnings::walled_land_reduced());
        layout = next;
        retry_source = None;
        count = next_count;
    }
    laps.lap("enclosed");
    let mut dropped = drop_vacant_quarters(&mut layout);
    let peeled = peel_vacant_edges(&mut layout);
    // Growth quarters the peeling emptied go too.
    dropped += drop_vacant_quarters(&mut layout);
    laps.lap("vacant");
    if dropped + peeled > 0 {
        layout.warnings.push(warnings::vacant_land_released(dropped, peeled));
    }
    Ok(Drawing { layout, retry_source })
}
/// Households a drawing misses with its streets at their laid widths: a place
/// under 5 000 chooses and sizes its plan as laid (`CapacityPlan::narrowed_share`).
fn laid_shortfall(p: &crate::urban::CapacityPlan) -> f64 {
    if p.narrowed_share == 0.0 { p.shortfall } else { (p.required - p.predicted * (1.0 - p.narrowed_share)).max(0.0) }
}

fn generate_planned(
    seed: &str,
    site: &Site,
    cfg: &LayoutConfig,
    m: &Morph,
    ground: GrowthGround<'_>,
    roads: &[Street],
    stilt_grounded: bool,
    retry: Option<&RetryMemo>,
) -> Result<Drawing, String> {
    let surface = ground.surface();
    // `quarters.planned` holds every drawing of this function: the first (with its landing
    // alternative) and the capacity redraw, each a whole `generate_once` with its own laps.
    let mut laps = Lap::new("quarters.planned");
    let original_site = site;
    // The common entry already owns the stilt site/surface. Preserve the
    // existing priority of that shore over a second harbour relocation.
    // A ring camp (tents, huts round a byre) has no quay: it keeps its own ground.
    let culture = if cfg.culture == "site" { &site.culture } else { &cfg.culture };
    let camp = kinds::ring_camp(culture, site.population, cfg);
    let harboured = (!stilt_grounded && !cfg.fixed_sites.contains(&site.key) && site.population < 3000 && !camp)
        .then(|| macroplan::harbour::sited(site, cfg, surface))
        .flatten();
    // The landing is a move for the better only: a relocation that leaves no
    // block (a bank no street reaches) keeps the settlement on its own site.
    let (first, site) = match &harboured {
        Some(moved) => {
            let there = generate_once(seed, moved, cfg, m, ground, roads)?;
            // Households the plan can lodge (blocks when no capacity plan).
            let housed = |l: &Layout| if l.blocks.is_empty() { 0.0 } else { capacity::of(l).map_or(1.0, |p| p.predicted) };
            let poor = there.blocks.is_empty() || capacity::of(&there).is_some_and(|p| p.predicted < 0.25 * p.required);
            let here = if poor { Some(generate_once(seed, site, cfg, m, ground, roads)?) } else { None };
            match here {
                Some(mut here) if housed(&here) > housed(&there) => {
                    here.warnings.push(warnings::landing_abandoned());
                    (here, site)
                }
                _ => (there, moved),
            }
        }
        None => (generate_once(seed, site, cfg, m, ground, roads)?, site),
    };
    laps.lap("first");
    // Villages move to their landing; towns retain their nucleus and grow a
    // connected waterfront nucleus (footprint), with the same total demand.
    let Some(p) = capacity::of(&first) else {
        return Ok(first.into());
    };
    // A town whose wall stands along water keeps its drawing up to 10 % short (the capacity
    // warning says so): its circuit stands back from the bank, and a trace moved by a few metres
    // must not buy a second plan of the whole town.
    let share = if fortification::walled_on_water(&first, surface) { 0.10 } else { 0.05 };
    let tolerance = (share * p.required).max(if cfg.small_place_capacity { 8.0 } else { 0.0 });
    // Measured as laid: the households a place under 5 000 gained from its
    // narrower streets do not shrink its land (`CapacityPlan::narrowed_share`).
    let laid = 1.0 - p.narrowed_share;
    if cfg.capacity_yield > 0.0 || p.forecast <= 0.0 || p.measured_plan <= 0.0 {
        return Ok(first.into());
    }
    // Open villages give surplus blocks back to the fields (leave_fringe_fields).
    // A sample of the original blocks can overstate what remains after that
    // cut, squares and reservations. Check the real allocation before accepting.
    let housed = |layout: &Layout| {
        let part = trim::village_parcels(seed, layout, cfg, site.population, surface)?;
        Some(part.programme?.allocations.iter().map(|a| a.households).sum::<f64>())
    };
    let shortfall = laid_shortfall(p);
    let actual = if shortfall <= tolerance {
        if site.population >= 1200 || !first.enclosures.is_empty() || !cfg.road_width_by_size
            || cfg.programme.intent != "settlement" || matches!(cfg.programme.state.as_str(), "abandoned" | "ruined")
        {
            return Ok(first.into());
        }
        let Some(homes) = housed(&first) else { return Ok(first.into()) };
        if homes >= p.households || p.required - homes <= tolerance { return Ok(first.into()); }
        Some(homes)
    } else {
        None
    };
    // Probe and measure at the same densification: the lots as finally
    // densified on the real blocks, against the probed forecast at that level.
    let planned = p.network_densify.clamp(0.0, 1.0);
    let t = p.densify.clamp(planned, 1.0);
    let at = if planned < 1.0 {
        p.forecast + (p.forecast_dense - p.forecast) * (t - planned) / (1.0 - planned)
    } else {
        p.forecast
    };
    // Only extrapolated yields need the land adjustment. The allocation
    // already counted the households on the retained plots.
    let measured = actual.unwrap_or(laid * if t > planned { p.predicted } else { p.measured_plan });
    // On a fully extended, fully densified plan, a sample within the planning
    // tolerance confirms the forecast. Recalibrate only for a new deficit or
    // when the measured blocks cannot accommodate the households themselves.
    if planned == 1.0 && p.extension >= capacity::EXTENSION
        && measured >= p.households && measured >= at - tolerance {
        return Ok(first.into());
    }
    let ratio = (measured / at.max(1e-9)).clamp(0.3, 0.99);
    let again = LayoutConfig {
        capacity_yield: ratio,
        capacity_floor: t,
        ..cfg.clone()
    };
    let second = if let Some(retry) = retry
        && std::ptr::eq(site, original_site)
        && crate::urban::probe_cache::enabled()
    {
        retry.draw(seed, site, &again, m, ground, roads)?
    } else {
        generate_once(seed, site, &again, m, ground, roads)?.into()
    };
    laps.lap("redraw");
    let better = match actual {
        Some(homes) => housed(&second.layout).is_some_and(|next| next > homes),
        None => capacity::of(&second.layout).is_some_and(|next| laid_shortfall(next) < shortfall),
    };
    Ok(if better {
        second
    } else {
        first.into()
    })
}

/// Reference blocks of a tissue for the capacity probe (`footprint::capacity`):
/// one square quarter on flat open ground, framed by four main streets, cut by
/// the culture's own recursive streets and closes (`split_quarter`, `closes`),
/// then carved by its street ribbons like any city. `offset` is the quarter's
/// distance to the town centre. Returns the blocks, all streets and the gross
/// land of the quarter.
pub(in crate::urban) fn probe_quarter(
    morph: &Morph,
    cfg: &LayoutConfig,
    zone: &str,
    population: u32,
    offset: f64,
    seed: &str,
) -> (Vec<Block>, Vec<Street>, f64) {
    let street = |rank: usize| {
        morph.value["widthByRank"][rank].as_f64().unwrap_or(4.5)
            * morph.number_or("widthScale", 1.0).max(0.1)
    };
    let (w, h) = if !morph.text("campLayout").is_empty() {
        // A camp is a whole figure, not ten urban blocks capped at 25 ha.
        // Measure its own household cut at the requested demographic scale.
        let density = morph.value["density"][zone].as_f64().unwrap_or(100.0).max(1.0);
        let side = (population.max(1) as f64 * 10_000.0 / density).sqrt();
        (side, side)
    } else if morph.text("streetOp") == "grid" {
        let lanes = morph.pair("laneSpacing");
        let sp = if lanes[0] > 0.0 && lanes[1] > 0.0 {
            lanes
        } else {
            morph.pair("gridSpacing")
        };
        (3.0 * sp[0].max(20.0), 3.0 * sp[1].max(20.0))
    } else {
        let [lo, hi] = morph.block_size(zone);
        let (lo, hi) = (lo.max(300.0), hi.max(lo.max(300.0)));
        let mean = if hi > lo * 1.001 {
            (hi - lo) / (hi / lo).ln()
        } else {
            lo
        };
        let side = (10.0 * mean).clamp(10_000.0, 250_000.0).sqrt();
        (side, side)
    };
    // Flat open ground; the quarter lies `offset` east of the centre.
    let width = 4.0 * (offset + w + h + 1000.0);
    let heights = [0.0_f32; 4];
    let water = [0_u8; 4];
    let surface = crate::urban::Surface {
        geometry: None,
        width,
        n: 2,
        height: &heights,
        water: &water,
        interpolation: Default::default(),
    };
    let center = Point {
        x: width * 0.5,
        y: width * 0.5,
    };
    let (x0, y0) = (center.x + offset, center.y - h * 0.5);
    let corners = [
        Point { x: x0, y: y0 },
        Point { x: x0 + w, y: y0 },
        Point {
            x: x0 + w,
            y: y0 + h,
        },
        Point { x: x0, y: y0 + h },
    ];
    let main = street(1);
    let base: Vec<Street> = (0..4)
        .map(|i| {
            let (a, b) = (corners[i], corners[(i + 1) % 4]);
            let path = (0..=8)
                .map(|k| Point {
                    x: a.x + (b.x - a.x) * k as f64 / 8.0,
                    y: a.y + (b.y - a.y) * k as f64 / 8.0,
                })
                .collect::<Vec<_>>();
            Street {
                widths: vec![main; path.len()],
                path,
                rank: 1,
                role: "street".into(),
            }
        })
        .collect();
    let mut base_bins = Bins::new(20.0, usize::MAX);
    base_bins.sync(&base);
    let mut major = Bins::new(50.0, 1);
    major.sync(&base);
    let bins = std::sync::Mutex::new(Bins::new(20.0, usize::MAX));
    let regional = RegionalIndex::new(&[], 100.0);
    let rng = Rng::new(seed).fork("capacity-probe-quarter");
    let field = Field {
        regional: &regional,
        align_regional: false,
        adaptation: 0.0,
        p: morph,
        center,
        angle: 0.0,
        terrain: 0.0,
        water: 0.0,
        surface,
        noise: Noise::new(rng.fork("field")),
        radius: (offset + w).max(200.0),
        population,
        radial: false,
        phases: &[],
        phase_morphs: &[],
        phase_index: &[],
        base: &base,
        base_bins: &base_bins,
        others: &[],
        bins: &bins,
        reads: None,
        major: &major,
        frame: (morph.text("streetOp") == "grid").then_some(0.0),
        blend: None,
    };
    let quarter = Quarter {
        shape: Shape {
            outer: corners.to_vec(),
            holes: vec![],
        },
        phase: 0,
        zone: zone.into(),
    };
    let local = LayoutConfig {
        zone: zone.into(),
        ..cfg.clone()
    };
    let mut own = vec![];
    let mut qr = rng.fork("split");
    let pieces = split_quarter(&quarter, &field, &local, &mut own, &mut qr);
    if cfg.access_mode != "none" {
        closes(&pieces, &mut own, &field, &local, &mut rng.fork("closes"));
    }
    let streets: Vec<Street> = base.iter().cloned().chain(own).collect();
    let ribbons: Vec<_> = streets
        .iter()
        .flat_map(|s| g::ribbon(&s.path, &s.widths))
        .collect();
    let mut blocks = vec![];
    for pc in pieces {
        let mut polys = vec![pc.shape.clone()];
        for r in &ribbons {
            polys = polys
                .into_iter()
                .flat_map(|p| g::difference(&p, r))
                .collect();
        }
        for shape in polys.into_iter().filter(|p| g::area(p) > 1.0) {
            let f = frame(&shape);
            blocks.push(Block {
                shape,
                quarter: 0,
                kind: pc.kind.clone(),
                axis: f.u,
                zone: zone.into(),
                phase: Some(0),
            });
        }
    }
    (blocks, streets, w * h)
}

/// Quarters cut with the borrowed tissue: the youngest growth first, then the
/// outermost, until their land reaches the plan's share. User-edited quarters
/// keep their own edit.
pub(super) fn borrowed_quarters(
    quarters: &[Quarter],
    center: Point,
    share: f64,
    cfg: &LayoutConfig,
) -> Vec<usize> {
    let total: f64 = quarters.iter().map(|q| g::area(&q.shape)).sum();
    let mut order: Vec<(usize, usize, f64, f64)> = quarters
        .iter()
        .enumerate()
        .filter(|(i, _)| !edits::keeps_own_tissue(cfg, *i))
        .map(|(i, q)| {
            let c = g::interior_point(&q.shape);
            (
                i,
                q.phase,
                (c.x - center.x).hypot(c.y - center.y),
                g::area(&q.shape),
            )
        })
        .collect();
    order.sort_by(|a, b| b.1.cmp(&a.1).then(b.2.total_cmp(&a.2)).then(a.0.cmp(&b.0)));
    let mut taken = 0.0;
    let mut out = vec![];
    for (i, _, _, a) in order {
        if taken >= share * total {
            break;
        }
        taken += a;
        out.push(i);
    }
    out.sort_unstable();
    out
}
