//! Accessible growth by least-cost arrival, including land budgets and crossings.
use super::contours::smooth_growth;
use super::geometry::{distance, dry, rotate, subtract, union};
use super::lattice::{Arrival, Grid, RoadField, ShoreField, fill_holes};
use super::site::{cave_floor_share, slope};
use super::{crossings, sparse, terrain};
use crate::rng::Rng;
use crate::urban::{
    LayoutConfig, Point, Shape, Site, Street, Surface, UrbanCenter, geometry as g, macroplan, neighbours,
    par, probe_cache, routing,
};
use std::collections::BinaryHeap;
use std::sync::Arc;

/// Physical service rules of accessible growth.
#[derive(Clone, Copy)]
pub(super) struct Service {
    /// Steepest grade of a growth move (street grade, or stair grade where allowed).
    pub(super) grade: f64,
    /// Enclosed open land smaller than this (m², about one block) is absorbed.
    pub(super) min_gap: f64,
    /// Half-width of the faubourg ribbons along approach roads; zero disables.
    pub(super) suburb_band: f64,
    /// Urban crossings the town may build over narrow water.
    pub(super) crossing: crossings::Rules,
}

#[allow(clippy::too_many_arguments)]
fn smooth_step(v: f64, lo: f64, hi: f64) -> f64 {
    let t = ((v - lo) / (hi - lo)).clamp(0.0, 1.0);
    t * t * (3.0 - 2.0 * t)
}
/// The growth lattice and the cells it selected, in arrival order.
#[derive(Clone)]
pub(super) struct Taken {
    pub grid: Grid,
    pub cells: Vec<usize>,
}

/// Accessible growth: reserve window, epoch land, built crossings, whether
/// the growth stopped on its housable-land goal (`terrain::Flood`), and the
/// housable shares of the cells it took under `gate`.
pub(super) type Growth = (Vec<Shape>, Vec<Vec<Shape>>, Vec<Street>, bool, Option<(terrain::Survey, Taken)>);
/// Cell inputs shared by every trial on this growth window. Grades, street
/// reach and the housing goal still select a new set of cells on each trial.
struct Cell {
    grade: f64,
    height: f64,
    road_distance: f64,
    cost_factor: f64,
    terminal: f64,
    core_distance: f64,
    wet: bool,
    excluded: bool,
}

pub(super) struct Preparation {
    grid: Grid,
    extent: (f64, f64),
    aspect: f64,
    cells: Vec<Cell>,
    open_space: crate::noise::Noise,
    crossings: crossings::CandidateCache,
    trials: probe_cache::Memo<Arc<Trial>>,
}

/// The inputs read by lattice preparation and the trial itself, after the
/// capacity plan and site adjustments have chosen their actual growth window.
#[allow(clippy::too_many_arguments)]
pub(super) fn window_key(
    seed: &str,
    site: &Site,
    family: &str,
    cfg: &LayoutConfig,
    centers: &[UrbanCenter],
    radius: f64,
    angle: f64,
    roads: &[Street],
    water_affinity: f64,
    crossing: crossings::Rules,
) -> probe_cache::Key {
    let mut k = probe_cache::Key::new("footprint.growth_window/v1");
    // Growth and open-space noise both fork from the footprint seed.
    k.str(seed).usize(site.population as usize).str(family)
        .f64(radius).f64(angle).f64(water_affinity)
        .bool(macroplan::harbour::port_town(cfg));
    let f = &cfg.footprint;
    k.f64(f.aspect).f64(f.anisotropy).f64(f.branch_depth).f64(f.irregularity)
        .f64(f.cohesion).f64(f.satellites).f64(f.gap_size);
    k.f64(crossing.max_span).f64(crossing.grade);
    k.usize(centers.len());
    for c in centers {
        k.usize(c.id).point(c.point).f64(c.weight);
    }
    let add_roads = |k: &mut probe_cache::Key, roads: &[Street]| {
        k.usize(roads.len());
        for road in roads {
            k.str(&road.role).ring(&road.path);
        }
    };
    add_roads(&mut k, roads);
    if !cfg.growth_routes.is_empty() {
        k.str("inherited").usize(cfg.growth_routes.len());
        for &(p, arrival) in cfg.growth_routes.iter() {
            k.point(p).f64(arrival);
        }
    }
    // The blocking mask is derived from the original claimed land, with
    // its fixed margin. Existing edge streets can also make the mask nonempty.
    k.usize(site.neighbours.len());
    for claim in &site.neighbours {
        k.usize(claim.land.len());
        for shape in &claim.land {
            k.shape(shape);
        }
        k.bool(claim.streets.iter().any(|street| {
            street.path.len() >= 2 && street.path.len() == street.widths.len()
        }));
    }
    k
}

#[derive(Clone)]
struct Trial {
    reserve: Vec<Shape>,
    phases: Vec<Vec<Shape>>,
    streets: Vec<Street>,
    housed: bool,
    centers: Vec<UrbanCenter>,
    taken: Taken,
    // A corrected flood trial already measured these selected cells.
    block_slopes: Option<Vec<Option<f64>>>,
}

impl Trial {
    fn finish(self, surface: Surface<'_>, gate: Option<terrain::Gate>, flood: Option<terrain::Flood>) -> Growth {
        let land = gate.and_then(|g| {
            let grid = self.taken.grid;
            let cached = self.block_slopes.as_ref().filter(|_| {
                flood.is_some_and(|f| f.gate.reach.to_bits() == g.reach.to_bits())
            });
            let slopes = self.taken.cells.iter().enumerate().map(|(i, &cell)| {
                cached.and_then(|slopes| slopes[i])
                    .unwrap_or_else(|| terrain::block_slope(surface, grid.point(cell), g.reach))
            });
            terrain::tally_slopes(slopes, g)
        });
        (
            self.reserve, self.phases, self.streets, self.housed,
            land.map(|survey| (survey, self.taken)),
        )
    }

    fn fits_memo(&self) -> bool {
        self.reserve.iter().chain(self.phases.iter().flatten())
            .map(|s| s.outer.len() + s.holes.iter().map(Vec::len).sum::<usize>())
            .chain(self.streets.iter().map(|s| s.path.len()))
            .sum::<usize>() <= 40_000
    }
}

#[allow(clippy::too_many_arguments)]
pub(super) fn prepare(
    site_population: u32,
    family: &str,
    cfg: &LayoutConfig,
    centers: &[UrbanCenter],
    radius: f64,
    angle: f64,
    surface: Surface<'_>,
    roads: &[Street],
    rng: &Rng,
    water_affinity: f64,
    neighbours: Option<&neighbours::Mask>,
) -> Preparation {
    // A small settlement is a compact cluster: its growth window and its far-field cost shrink
    // with its population, so a thin buildable strip (a road bench, a contour) is not stretched
    // into a corridor much longer than the village is wide.
    let small = 1.0 - smooth_step(site_population as f64, 600.0, 1200.0);
    let aspect = if matches!(family, "elongated" | "linear") {
        cfg.footprint.aspect.max(2.8)
    } else {
        cfg.footprint.aspect
    };
    let aspect = aspect + (aspect.min(1.4) - aspect) * small;
    let window = radius * 2.65 * aspect.sqrt();
    // Underdark: the town follows the galleries to the next chambers. The window widens with
    // the rock around it (the inverse square root of the open share), up to `CAVE_SPREAD`.
    let window = window * centers.first().and_then(|c| cave_floor_share(surface, c.point, window))
        .map_or(1.0, |share| (1.0 / share.max(1e-3).sqrt()).min(crate::settlements::CAVE_SPREAD));
    let reach = window * (1.0 - 0.35 * small);
    let mut x0 = centers
        .iter()
        .map(|c| c.point.x - window)
        .fold(f64::INFINITY, f64::min)
        .max(0.0);
    let mut y0 = centers
        .iter()
        .map(|c| c.point.y - window)
        .fold(f64::INFINITY, f64::min)
        .max(0.0);
    let x1 = centers
        .iter()
        .map(|c| c.point.x + window)
        .fold(f64::NEG_INFINITY, f64::max)
        .min(surface.width);
    let y1 = centers
        .iter()
        .map(|c| c.point.y + window)
        .fold(f64::NEG_INFINITY, f64::max)
        .min(surface.width);
    let step = ((x1 - x0).max(y1 - y0) / 192.0).max(1.0);
    x0 = (x0 / step).floor() * step;
    y0 = (y0 / step).floor() * step;
    let grid = Grid {
        x0,
        y0,
        step,
        nx: (((x1 - x0) / step).ceil() as usize).clamp(1, 192),
        ny: (((y1 - y0) / step).ceil() as usize).clamp(1, 192),
    };
    let n = grid.nx * grid.ny;
    let field = RoadField::new(roads, &grid, radius * 0.35);
    let shore = ShoreField::new(&grid, surface, macroplan::harbour::port_town(cfg));
    let noise = crate::noise::Noise::new(rng.fork("growth-cost"));
    let porous = sparse::enabled(cfg);
    let strongest = centers.iter().map(|c| c.weight).fold(0.0, f64::max);
    let open_space = crate::noise::Noise::new(rng.fork("growth-open-space"));
    let road_attraction = if family == "linear" {
        0.95
    } else if matches!(family, "fingers" | "dendritic") {
        0.8
    } else {
        0.55
    };
    let cells = par::range(n, |i| {
        let p = grid.point(i);
        let mut grade: f64 = 0.0;
        for (dx, dy) in [
            (0.0, 0.0),
            (0.35, 0.0),
            (-0.35, 0.0),
            (0.0, 0.35),
            (0.0, -0.35),
        ] {
            let (gx, gy) = slope(
                surface,
                Point {
                    x: p.x + dx * step,
                    y: p.y + dy * step,
                },
            );
            grade = grade.max(gx.hypot(gy));
        }
        let wet = surface.wet(p);
        let mut excluded = !wet && neighbours.is_some_and(|m| m.blocked(p));
        let height = surface.height_at(p);
        let rd = field.distance(p);
        let attraction = 1.0
            - cfg.footprint.anisotropy * road_attraction * (-rd / (radius * 0.07).max(step)).exp();
        let branches =
            1.0 - cfg.footprint.branch_depth * 0.85 * (-rd / (radius * 0.06).max(step)).exp();
        let scale = radius.max(1.0);
        let broad = noise.fbm(p.x / (scale * 0.9), p.y / (scale * 0.9), 3);
        let medium = noise.fbm(p.x / (scale * 0.32) + 17.0, p.y / (scale * 0.32) - 11.0, 2);
        let fine = noise.noise(p.x / (scale * 0.12) - 7.0, p.y / (scale * 0.12) + 23.0);
        let variation =
            (cfg.footprint.irregularity.sqrt() * 0.8 * (2.0 * broad + medium + 0.25 * fine)).exp();
        let local_reach = centers
            .iter()
            .map(|c| distance(p, c.point))
            .fold(f64::INFINITY, f64::min)
            / reach;
        // A soft terminal cost, outside the ordinary target, prevents a scarce
        // valley budget from filling the rectangular calculation window.
        let terminal = 1.0 + 18.0 * ((local_reach - 0.72) / 0.28).max(0.0).powi(4);
        let resource = 1.0
            - (0.2 + water_affinity * 0.8).min(0.7)
                * (-shore.distances[i] / (radius * 0.6).max(20.0)).exp();
        // A small satellite protects a smaller core than the main town.
        let core_distance = if porous {
            centers
                .iter()
                .map(|c| distance(p, c.point) / (c.weight / strongest).sqrt().max(0.2))
                .fold(f64::INFINITY, f64::min)
        } else {
            0.0
        };
        if family == "fan" {
            let c = centers[0].point;
            let q = rotate(
                Point {
                    x: p.x - c.x,
                    y: p.y - c.y,
                },
                -angle,
            );
            if q.x < -radius * 0.12 || q.y.abs() > q.x.max(radius * 0.15) * 1.2 {
                excluded = true;
            }
        }
        Cell {
            grade,
            height,
            road_distance: rd,
            cost_factor: attraction * branches * resource * variation,
            terminal,
            core_distance,
            wet,
            excluded,
        }
    });
    Preparation {
        grid,
        extent: (x1, y1),
        aspect,
        cells,
        open_space,
        crossings: crossings::CandidateCache::new(n),
        trials: probe_cache::Memo::new(),
    }
}

#[allow(clippy::too_many_arguments)]
fn trial_key(
    target: f64,
    fractions: &[f64],
    grade_limit: f64,
    service: Service,
    capacity_seed: bool,
    flood: Option<terrain::Flood>,
    fixed_center: bool,
) -> probe_cache::Key {
    let mut k = probe_cache::Key::new("footprint.growth_trial/v1");
    k.f64(target).f64(grade_limit).f64(service.grade).f64(service.min_gap)
        .f64(service.suburb_band).f64(service.crossing.ford).f64(service.crossing.width)
        .bool(capacity_seed).bool(fixed_center).usize(fractions.len());
    for &fraction in fractions {
        k.f64(fraction);
    }
    k.bool(flood.is_some());
    if let Some(f) = flood {
        k.f64(f.goal).f64(f.gate.strict).f64(f.gate.limit).f64(f.gate.reach);
    }
    k
}

/// Reuse a completed expansion while interpreting the land under this draw's
/// house gate. A flood's gate affects traversal and is included in the key.
#[allow(clippy::too_many_arguments)]
pub(super) fn accessible(
    prepared: &Preparation,
    target: f64,
    family: &str,
    cfg: &LayoutConfig,
    centers: &mut Vec<UrbanCenter>,
    radius: f64,
    angle: f64,
    fractions: &[f64],
    surface: Surface<'_>,
    roads: &[Street],
    grade_limit: f64,
    service: Service,
    capacity_seed: bool,
    gate: Option<terrain::Gate>,
    flood: Option<terrain::Flood>,
    neighbours: Option<&neighbours::Mask>,
    fixed_center: bool,
    memoize: bool,
) -> Growth {
    let key = memoize.then(|| trial_key(target, fractions, grade_limit, service, capacity_seed, flood, fixed_center));
    if let Some(hit) = key.as_ref().and_then(|k| prepared.trials.get(k)) {
        #[cfg(not(target_arch = "wasm32"))]
        if std::env::var_os("URBAN_PROFILE").is_some() {
            eprintln!("  terrain.growth_trial.hit");
        }
        centers.clone_from(&hit.centers);
        return (*hit).clone().finish(surface, gate, flood);
    }
    let trial = grow(
        prepared, target, family, cfg, centers, radius, angle, fractions, surface, roads,
        grade_limit, service, capacity_seed, flood, neighbours, fixed_center,
    );
    if let Some(key) = key && trial.fits_memo() {
        prepared.trials.put_bounded(key, Arc::new(trial.clone()), 6, 16_384);
    }
    trial.finish(surface, gate, flood)
}

/// `flood` (a site the strict house gate refuses, `terrain`): cells are priced
/// up by their block-scale slope class, so flat land is taken first, and the
/// growth stops as soon as its housable land reaches the goal; the area
/// target stays the upper bound. Without it the growth is area-bounded only.
#[allow(clippy::too_many_arguments)]
fn grow(
    prepared: &Preparation,
    target: f64,
    family: &str,
    cfg: &LayoutConfig,
    centers: &mut Vec<UrbanCenter>,
    radius: f64,
    angle: f64,
    fractions: &[f64],
    surface: Surface<'_>,
    roads: &[Street],
    grade_limit: f64,
    service: Service,
    capacity_seed: bool,
    flood: Option<terrain::Flood>,
    neighbours: Option<&neighbours::Mask>,
    fixed_center: bool,
) -> Trial {
    let grid = prepared.grid;
    let (x0, y0, step) = (grid.x0, grid.y0, grid.step);
    let (x1, y1) = prepared.extent;
    let aspect = prepared.aspect;
    let n = prepared.cells.len();
    let porous = sparse::enabled(cfg);
    let strongest = centers.iter().map(|c| c.weight).fold(0.0, f64::max);
    let mut dry_mask = vec![false; n];
    let mut costs = vec![0.0; n];
    let mut occupied = vec![true; n];
    let mut housable = vec![false; n];
    let mut heights = Vec::with_capacity(n);
    for (i, cell) in prepared.cells.iter().enumerate() {
        let dry = !cell.wet && cell.grade <= grade_limit && !cell.excluded;
        dry_mask[i] = dry;
        let terrain = 1.0
            + (0.35 + cfg.footprint.anisotropy * 0.65)
                * (cell.grade * 2.5 + (cell.grade / grade_limit).powi(2) * 4.0);
        costs[i] = cell.cost_factor * terrain * cell.terminal;
        heights.push(cell.height);
        if porous {
            occupied[i] = sparse::occupied(
                cfg,
                &prepared.open_space,
                grid.point(i),
                radius,
                step,
                cell.core_distance,
                cell.grade / grade_limit,
            );
        }
    }
    // Only the housing correction measures block-scale slope across the whole
    // dry window. Its final survey can reuse those same readings.
    let block_slopes = flood.map(|f| {
        let slopes = par::map(&dry_mask, |i, &dry| dry.then(|| {
            terrain::block_slope(surface, grid.point(i), f.gate.reach)
        }));
        for (i, &value) in slopes.iter().enumerate() {
            if let Some(s) = value {
                housable[i] = s <= f.gate.limit;
                costs[i] *= f.gate.premium(s);
            }
        }
        slopes
    });
    if porous {
        sparse::resolve_gaps(&mut occupied, &dry_mask, &grid, cfg.footprint.gap_size);
    }
    // Water stays a barrier except along existing regional crossings: a town
    // spans its river through the bridge, ford or causeway it was founded on,
    // and never invents one. Each crossing joins the nearest buildable cells of
    // its two ends; the span costs more than the same length of open land, so
    // the far bank receives a bridgehead quarter rather than an equal share.
    let mut crossings: Vec<Vec<(usize, f64, usize)>> = vec![vec![]; n];
    let landing = |p: Point| {
        if p.x < grid.x0 || p.y < grid.y0 {
            return None;
        }
        let (cx, cy) = ((p.x - grid.x0) / step, (p.y - grid.y0) / step);
        if cx >= grid.nx as f64 + 2.0 || cy >= grid.ny as f64 + 2.0 {
            return None;
        }
        let (cx, cy) = (cx.floor() as isize, cy.floor() as isize);
        (cy - 3..=cy + 3)
            .flat_map(|y| (cx - 3..=cx + 3).map(move |x| (x, y)))
            .filter(|&(x, y)| x >= 0 && y >= 0 && x < grid.nx as isize && y < grid.ny as isize)
            .map(|(x, y)| y as usize * grid.nx + x as usize)
            .filter(|&i| dry_mask[i])
            .map(|i| (i, distance(grid.point(i), p)))
            .filter(|&(_, d)| d <= step * 3.0)
            .min_by(|a, b| a.1.total_cmp(&b.1))
            .map(|(i, _)| i)
    };
    for road in roads {
        let penalty = match road.role.as_str() {
            "bridge" => 2.5,
            "causeway" => 3.0,
            "ford" => 4.0,
            _ => continue,
        };
        let (Some(&a), Some(&b)) = (road.path.first(), road.path.last()) else {
            continue;
        };
        let (Some(i), Some(j)) = (landing(a), landing(b)) else {
            continue;
        };
        if i == j {
            continue;
        }
        let span = road
            .path
            .windows(2)
            .map(|w| distance(w[0], w[1]))
            .sum::<f64>()
            + distance(grid.point(i), a)
            + distance(grid.point(j), b);
        crossings[i].push((j, span * penalty, usize::MAX));
        crossings[j].push((i, span * penalty, usize::MAX));
    }
    // Where no regional crossing serves a bank, the town may build its own
    // over water narrower than its builders' span, at the narrow points.
    let fixed = roads
        .iter()
        .filter(|r| matches!(r.role.as_str(), "bridge" | "ford" | "causeway"))
        .filter_map(|r| Some((*r.path.first()?, *r.path.last()?)))
        .collect::<Vec<_>>();
    // Automatic watercourse bridges must not close a sea harbour. Imported
    // regional crossings keep their own evidence and are preserved above.
    let urban: Vec<_> = crossings::candidates(
        &grid, &dry_mask, |i| prepared.cells[i].wet, surface, &service.crossing, &fixed,
        &prepared.crossings,
    )
    .into_iter()
    .filter(|c| !macroplan::harbour::port_town(cfg) || !macroplan::harbour::crosses_sea(surface, c.entry, c.exit))
    .collect();
    for (id, c) in urban.iter().enumerate() {
        let cost = c.cost(&grid);
        crossings[c.from].push((c.to, cost, id));
        crossings[c.to].push((c.from, cost, id));
    }
    let mut via = vec![usize::MAX; n];
    let mut bridged = vec![false; n];
    let mut arrivals = vec![f64::INFINITY; n];
    let mut parents = vec![usize::MAX; n];
    let mut heap = BinaryHeap::new();
    // A terrace nucleus needs usable land around it. The nearest dry cell can
    // be a one-cell ledge enclosed by cliffs, even beside a broad buildable
    // flank. Label physical components only for slope-adapted growth; ordinary
    // sites retain their exact seed and arithmetic.
    let mut components = vec![usize::MAX; n];
    let mut component_sizes = vec![];
    if capacity_seed {
        for root in 0..n {
            if !dry_mask[root] || components[root] != usize::MAX { continue; }
            let id = component_sizes.len();
            components[root] = id;
            let mut queue = vec![root];
            let mut cursor = 0;
            while cursor < queue.len() {
                let i = queue[cursor];
                cursor += 1;
                let (x, y) = (i % grid.nx, i / grid.nx);
                for (dx, dy) in [(1isize, 0isize), (-1, 0), (0, 1), (0, -1)] {
                    let (nx, ny) = (x as isize + dx, y as isize + dy);
                    if nx < 0 || ny < 0 || nx >= grid.nx as isize || ny >= grid.ny as isize { continue; }
                    let j = ny as usize * grid.nx + nx as usize;
                    if dry_mask[j] && components[j] == usize::MAX
                        && routing::segment_clear(surface, grid.point(i), grid.point(j), service.grade) {
                        components[j] = id;
                        queue.push(j);
                    }
                }
            }
            component_sizes.push(queue.len());
        }
    }
    let mut active_centers = vec![];
    for c in centers.iter_mut() {
        let nominal = grid.nearest(c.point);
        if fixed_center && c.id == 0 && !surface.wet(c.point) && neighbours.is_none_or(|m| !m.blocked(c.point)) {
            let (gx, gy) = slope(surface, c.point);
            if gx.hypot(gy) <= grade_limit {
                dry_mask[nominal] = true;
                heights[nominal] = surface.height_at(c.point);
            }
        }
        let candidates = || (0..n).filter(|&i| dry_mask[i]);
        let needed = if capacity_seed && !fixed_center {
            let available = candidates()
                .filter(|&i| distance(grid.point(i), c.point) < radius * 0.7)
                .map(|i| component_sizes[components[i]]).max().unwrap_or(0);
            available.min((target * 0.25 / step.powi(2)).ceil() as usize)
        } else { 0 };
        let seed = candidates()
            .filter(|&i| (!fixed_center || c.id != 0 || i == nominal)
                && (!capacity_seed || fixed_center || component_sizes[components[i]] >= needed))
            .map(|i| (i, distance(grid.point(i), c.point)))
            .min_by(|a, b| a.1.total_cmp(&b.1))
            .map(|(i, _)| i);
        if let Some(i) =
            seed.filter(|&i| distance(grid.point(i), grid.point(nominal)) < radius * 0.7)
        {
            if c.id != 0 || !fixed_center {
                c.point = grid.point(i);
            }
            active_centers.push(c.id);
            occupied[i] = true;
            if arrivals[i] > 0.0 {
                let cost = if porous {
                    (1.0 - c.weight / strongest) * radius * 0.8
                } else {
                    0.0
                };
                arrivals[i] = cost;
                heap.push(Arrival { cost, cell: i });
            }
        }
    }
    centers.retain(|c| active_centers.contains(&c.id));
    // Historical roads already connect these sites to the occupied core.
    // Access to their frontage still pays for the ground between road and
    // cell. Never seed a cell across water or outside the active window.
    for &(p, travel) in cfg.growth_routes.iter() {
        let i = grid.nearest(p);
        let q = grid.point(i);
        let gap = distance(p, q);
        let cost = travel + gap * costs[i];
        if dry_mask[i] && gap <= step && cost < arrivals[i]
            && !surface.wet(p) && routing::segment_clear(surface, p, q, service.grade)
        {
            arrivals[i] = cost;
            occupied[i] = true;
            heap.push(Arrival { cost, cell: i });
        }
    }
    for (i, c) in centers.iter_mut().enumerate() {
        c.id = i;
    }
    const DIRS: [(isize, isize); 16] = [
        (1, 0),
        (2, 1),
        (1, 1),
        (1, 2),
        (0, 1),
        (-1, 2),
        (-1, 1),
        (-2, 1),
        (-1, 0),
        (-2, -1),
        (-1, -1),
        (-1, -2),
        (0, -1),
        (1, -2),
        (1, -1),
        (2, -1),
    ];
    let aspect_root = aspect.sqrt();
    let directions = DIRS.map(|(dx, dy)| {
        let length = (dx as f64).hypot(dy as f64);
        let stretch = if matches!(family, "elongated" | "linear") {
            let v = rotate(Point { x: dx as f64, y: dy as f64 }, -angle);
            ((v.x / aspect_root).powi(2) + (v.y * aspect_root).powi(2)).sqrt()
        } else {
            length
        };
        (dx, dy, step * length, step * stretch)
    });
    let mut order = vec![];
    let mut finalized = vec![false; n];
    let mut selected = vec![false; n];
    let budget = (target / step.powi(2)).ceil() as usize;
    // Faubourgs: once the walled (or older) epochs are complete, the last
    // epoch restarts from the whole town with a cost that rises away from the
    // approach roads, so it grows as ribbons out of the gates.
    let suburb_start = match (service.suburb_band, fractions.len()) {
        (band, epochs) if band > 0.0 && epochs >= 2 => {
            (budget as f64 * fractions[epochs - 2]).ceil() as usize
        }
        _ => usize::MAX,
    };
    let mut suburban = false;
    // Housable land gathered (m²) and whether it reached the flood's goal.
    let mut gathered = 0.0;
    let mut housed = false;
    while let Some(Arrival { cost, cell }) = heap.pop() {
        if cost > arrivals[cell] + 1e-9 || finalized[cell] {
            continue;
        }
        finalized[cell] = true;
        let connection = if parents[cell] == usize::MAX || bridged[cell] {
            vec![cell]
        } else {
            grid.move_cells(parents[cell], cell, &costs)
        };
        for i in connection {
            if !selected[i] && occupied[i] {
                selected[i] = true;
                order.push(i);
                if housable[i] {
                    gathered += step * step;
                }
            }
        }
        if let Some(f) = flood
            && gathered >= f.goal
        {
            housed = true;
            break;
        }
        if order.len() >= budget {
            break;
        }
        if !suburban && order.len() >= suburb_start {
            suburban = true;
            let band = service.suburb_band;
            for i in 0..n {
                costs[i] *= 1.0 + 8.0 * ((prepared.cells[i].road_distance - band) / band).clamp(0.0, 1.0);
                finalized[i] = false;
                arrivals[i] = if selected[i] { 0.0 } else { f64::INFINITY };
            }
            heap.clear();
            heap.extend(order.iter().map(|&cell| Arrival { cost: 0.0, cell }));
            continue;
        }
        let (x, y) = (cell % grid.nx, cell / grid.nx);
        for (dx, dy, run, stretched_run) in directions {
            let (nx, ny) = (x as isize + dx, y as isize + dy);
            if nx < 0 || ny < 0 || nx >= grid.nx as isize || ny >= grid.ny as isize {
                continue;
            }
            let next = ny as usize * grid.nx + nx as usize;
            if !dry_mask[next] {
                continue;
            }
            // Four-connected land is authoritative; a diagonal cannot slip
            // between touching water corners and join two separate dry masses.
            if dx.abs() <= 1
                && dy.abs() <= 1
                && dx != 0
                && dy != 0
                && (!dry_mask[y * grid.nx + nx as usize] || !dry_mask[ny as usize * grid.nx + x])
            {
                continue;
            }
            let p = grid.point(cell);
            let q = grid.point(next);
            let samples = dx.abs().max(dy.abs()) * 2;
            if (1..samples).any(|j| {
                let t = j as f64 / samples as f64;
                !dry_mask[grid.nearest(Point {
                    x: p.x + (q.x - p.x) * t,
                    y: p.y + (q.y - p.y) * t,
                })]
            }) {
                continue;
            }
            let grade = (heights[next] - heights[cell]).abs() / run;
            let terrain =
                1.0 + cfg.footprint.anisotropy * (grade * 6.0 + grade.powi(2) * 35.0).min(15.0);
            let quadrature = dx.abs().max(dy.abs()) * 4;
            let local_cost = (0..quadrature)
                .map(|j| {
                    let t = (j as f64 + 0.5) / quadrature as f64;
                    costs[grid.nearest(Point {
                        x: p.x + (q.x - p.x) * t,
                        y: p.y + (q.y - p.y) * t,
                    })]
                })
                .sum::<f64>()
                / quadrature as f64;
            let next_cost = cost + stretched_run * terrain * local_cost;
            // The physical street test only affects a move that can improve
            // the arrival. It still traces the same directed segment.
            if next_cost + 1e-9 < arrivals[next]
                && routing::segment_clear(surface, p, q, service.grade)
            {
                arrivals[next] = next_cost;
                parents[next] = cell;
                bridged[next] = false;
                via[next] = usize::MAX;
                heap.push(Arrival {
                    cost: next_cost,
                    cell: next,
                });
            }
        }
        for &(next, span, id) in &crossings[cell] {
            let next_cost = cost + span * costs[next];
            if !finalized[next] && next_cost + 1e-9 < arrivals[next] {
                arrivals[next] = next_cost;
                parents[next] = cell;
                bridged[next] = true;
                via[next] = id;
                heap.push(Arrival {
                    cost: next_cost,
                    cell: next,
                });
            }
        }
    }
    // A bank reached only over a crossing has no centre of its own yet.
    let landings = (0..n)
        .filter(|&i| bridged[i] && selected[i])
        .map(|i| grid.point(i))
        .collect::<Vec<_>>();
    let reserve = vec![g::rectangle(x0, y0, x1, y1)];
    let land = |mask: &[bool]| {
        dry(surface, &grid.contours(mask))
            .into_iter()
            .filter(|s| {
                porous
                    || centers.iter().any(|c| g::contains(s, c.point))
                    || landings.iter().any(|&p| g::contains(s, p))
            })
            .collect::<Vec<_>>()
    };
    let fill = (service.min_gap / step.powi(2)).ceil() as usize;
    // Smoothing each snapshot depends only on its growth prefix. Preserve
    // epoch order for the clipping and subtraction of the finished outlines.
    let mut outlines = par::map(fractions, |epoch, &fraction| {
        let take = if epoch + 1 == fractions.len() {
            order.len()
        } else {
            ((order.len() as f64 * fraction).round() as usize).min(order.len())
        };
        let mut mask = vec![false; n];
        for &i in &order[..take] {
            mask[i] = true;
        }
        fill_holes(&mut mask, &grid, fill);
        let mut anchors = grid.boundary_centers(&mask);
        anchors.extend(centers.iter().map(|c| c.point));
        smooth_growth(&land(&mask), step, surface, &anchors)
    });
    let final_land = outlines.pop();
    let mut phases = Vec::with_capacity(fractions.len());
    let mut previous: Vec<Shape> = vec![];
    if let Some(final_land) = final_land {
        let final_boxes = final_land.iter().map(g::bbox).collect::<Vec<_>>();
        for connected in outlines {
            // Pairs with disjoint boxes intersect in nothing.
            let clipped = connected
                .iter()
                .flat_map(|s| {
                    let a = g::bbox(s);
                    final_land.iter().zip(&final_boxes).flat_map(move |(f, b)| {
                        if a.2 < b.0 || b.2 < a.0 || a.3 < b.1 || b.3 < a.1 {
                            Vec::new()
                        } else {
                            g::intersection(s, f)
                        }
                    })
                })
                .collect::<Vec<_>>();
            let grown = union(&[previous.clone(), clipped].concat());
            phases.push(subtract(&grown, &previous));
            previous = grown;
        }
        phases.push(subtract(&final_land, &previous));
    }
    // A built crossing joins two selected banks; it becomes a street.
    let mut built = (0..n)
        .filter(|&i| selected[i] && via[i] != usize::MAX && selected[parents[i]])
        .map(|i| via[i])
        .collect::<Vec<_>>();
    built.sort_unstable();
    built.dedup();
    let streets = built
        .into_iter()
        .flat_map(|id| urban[id].streets(&grid, &service.crossing))
        .collect();
    let block_slopes = block_slopes.map(|slopes| order.iter().map(|&i| slopes[i]).collect());
    Trial {
        reserve,
        phases,
        streets,
        housed,
        centers: centers.clone(),
        taken: Taken { grid, cells: order },
        block_slopes,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn reused_growth_window_matches_fresh_scalar_terrain_trials() {
        let n = 24;
        let height: Vec<_> = (0..n * n)
            .map(|i| 20.0 + ((i % n) as f32 - 9.0).max(0.0) * (i / n) as f32 * 0.15)
            .collect();
        let water: Vec<_> = (0..n * n).map(|i| if i % n == 12 { 3 } else { 0 }).collect();
        let raster = Surface {
            geometry: None,
            width: 240.0,
            n,
            height: &height,
            water: &water,
            interpolation: Default::default(),
        };
        let shoreline = crate::urban::geography::raster_shoreline(&raster).unwrap();
        let surface = shoreline.surface(raster);
        let mut cfg = LayoutConfig::default();
        cfg.footprint.cohesion = 0.78;
        let centers = [
            UrbanCenter { id: 0, point: Point { x: 93.7, y: 107.2 }, weight: 0.7 },
            UrbanCenter { id: 1, point: Point { x: 148.6, y: 137.7 }, weight: 0.3 },
        ];
        let roads = [Street {
            path: vec![Point { x: 20.0, y: 109.0 }, Point { x: 114.0, y: 107.0 }],
            widths: vec![5.0, 5.0],
            rank: 1,
            role: "street".into(),
        }];
        let sample = || {
            prepare(1500, "elongated", &cfg, &centers, 38.0, 0.35, surface, &roads,
                &Rng::new("reused-growth-window"), 0.65, None)
        };
        let gate = terrain::Gate { strict: 0.12, limit: 0.22, reach: 14.0 };
        let trials = [
            (0.15, 0.17, 4500.0, None, false, gate),
            (0.40, 0.39, 4500.0, None, true, gate),
            (0.40, 0.39, 5200.0, Some(terrain::Flood { gate, goal: 2600.0 }), true, gate),
            // A different final survey reads the same completed expansion.
            (0.15, 0.17, 4500.0, None, false, terrain::Gate { limit: 0.05, reach: 24.0, ..gate }),
            (0.40, 0.39, 5200.0, Some(terrain::Flood { gate, goal: 2600.0 }), true, gate),
        ];
        let service = |street_grade| Service {
                grade: street_grade,
                min_gap: 8.0,
                suburb_band: 25.0,
                crossing: crossings::Rules { max_span: 12.0, ford: 0.0, width: 5.0, grade: 0.17 },
        };
        let fractions = [0.30, 0.65, 1.0];
        let run = |p: &Preparation, trial: usize, memoize| {
            let (grade, street_grade, target, flood, fixed, gate) = trials[trial];
            let mut centers = centers.to_vec();
            let (reserve, phases, streets, housed, survey) = accessible(
                p, target, "elongated", &cfg, &mut centers, 38.0, 0.35, &fractions,
                surface, &roads, grade, service(street_grade), true, Some(gate), flood, None, fixed, memoize,
            );
            let (survey, taken) = survey.expect("a dry settlement seed");
            (
                serde_json::to_vec(&(reserve, phases, streets, housed, centers)).unwrap(),
                survey.levels.map(f64::to_bits),
                survey.level.to_bits(),
                taken.cells,
            )
        };
        let _scope = probe_cache::Scope::open();
        let scalar = par::with_threads(1, || {
            (0..trials.len()).map(|i| run(&sample(), i, false)).collect::<Vec<_>>()
        });
        let reused = par::with_threads(4, || {
            let cache = sample();
            (0..trials.len()).map(|i| {
                let (grade, street_grade, target, flood, fixed, _) = trials[i];
                // Check the two real hits before exercising their restoration.
                let key = trial_key(target, &fractions, grade, service(street_grade), true, flood, fixed);
                if cache.trials.get(&key).is_some() {
                    assert!(i >= 3);
                }
                run(&cache, i, true)
            }).collect::<Vec<_>>()
        });
        assert_eq!(scalar, reused);
    }
}
