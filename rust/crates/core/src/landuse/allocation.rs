use super::*;
use std::{
    cmp::Reverse,
    collections::{BinaryHeap, VecDeque},
    f64::consts::SQRT_2,
};

const FARM_REACH: f64 = 800.0;
const BASE_HA_PER_HEAD: f64 = 0.7;
const NO_SOURCE: u32 = u32::MAX;
const WALK_UNITS: f64 = 8.0;
const MAX_WALK_STEP: u32 = 32;
const ACCESS_FRINGE: f64 = 0.27;
// The eight-direction grid can overestimate a straight walk by up to 8.3%.
const GRID_REACH_FACTOR: f64 = 1.09;

#[derive(Clone, Copy)]
struct Source {
    at: usize,
    reach: f64,
    quota: usize,
}

#[derive(Clone, Copy)]
struct Access {
    source: u32,
    cost: u32,
}

pub(super) fn adjacent(i: usize, n: usize) -> impl Iterator<Item = usize> {
    [
        (i % n > 0).then(|| i - 1),
        (i >= n).then(|| i - n),
        (i % n + 1 < n).then_some(i + 1),
        (i / n + 1 < n).then_some(i + n),
    ]
    .into_iter()
    .flatten()
}

fn walkable(input: &Input, wet: &[u8], i: usize) -> bool {
    match input.pass.get(i) {
        Some(&0) => false,
        Some(&pass) if wet[i] != 0 => !matches!(input.water[i], 1 | 2) && (pass == 2 || pass == 3),
        _ => wet[i] == 0,
    }
}

fn walking_weights(
    input: &Input,
    wet: &[u8],
    road: &[f32],
    slope: &[f32],
    pattern: impl Fn(usize) -> f64 + Sync,
) -> Vec<u8> {
    let mut weights = vec![0; wet.len()];
    par::for_each(&mut weights, |i, weight| {
        if walkable(input, wet, i) {
            let track = 1.0
                - smooth(
                    f64::from(road[i]),
                    0.8 * input.cell,
                    1.8 * input.cell + 28.0,
                );
            let wood = f64::from(input.natural_forest.get(i).copied().unwrap_or_default());
            let grade = smooth(f64::from(slope[i]), 0.06, 0.45);
            let off_road =
                1.11 + 1.65 * grade + 0.64 * smooth(wood, 0.10, 0.55) - 0.44 * pattern(i);
            let cost = off_road + track * (0.66 + 0.56 * grade - off_road);
            *weight = if wet[i] != 0 {
                17
            } else {
                (cost * WALK_UNITS)
                    .round()
                    .clamp(5.0, f64::from(MAX_WALK_STEP)) as u8
            };
        }
    });
    weights
}

/// A bounded multi-source walk. Costs are in eighths of a cell so a small circular queue
/// can visit cells in cost order without a heap. Diagonals cannot slip through blocked corners.
fn access_field(input: &Input, weights: &[u8], sources: &[Source]) -> Vec<Access> {
    if sources.is_empty() {
        return Vec::new();
    }
    let mut access = vec![
        Access {
            source: NO_SOURCE,
            cost: u32::MAX,
        };
        weights.len()
    ];
    // The longest diagonal step is ceil(sqrt(2) * MAX_WALK_STEP).
    const BUCKETS: usize = 1 + (MAX_WALK_STEP as usize * 142).div_ceil(100);
    let mut buckets: [VecDeque<usize>; BUCKETS] = std::array::from_fn(|_| VecDeque::new());
    let limits: Vec<_> = sources
        .iter()
        .map(|source| {
            (source.reach * (1.0 + ACCESS_FRINGE) * GRID_REACH_FACTOR * WALK_UNITS / input.cell)
                as u32
        })
        .collect();
    let mut queued = 0;
    for (j, source) in sources.iter().enumerate() {
        if weights[source.at] != 0 && access[source.at].source == NO_SOURCE {
            access[source.at] = Access {
                source: j as u32,
                cost: 0,
            };
            buckets[0].push_back(source.at);
            queued += 1;
        }
    }
    let n = input.w;
    let mut distance = 0;
    while queued != 0 {
        let Some(i) = buckets[distance as usize % BUCKETS].pop_front() else {
            distance += 1;
            continue;
        };
        queued -= 1;
        let Access { source, cost } = access[i];
        if cost != distance {
            continue;
        }
        let limit = limits[source as usize];
        let (x, y) = ((i % n) as isize, (i / n) as isize);
        for (k, (dx, dy)) in D8.into_iter().enumerate() {
            let (xx, yy) = (x + dx, y + dy);
            if xx < 0 || yy < 0 || xx >= n as isize || yy >= n as isize {
                continue;
            }
            let j = yy as usize * n + xx as usize;
            if weights[j] == 0 {
                continue;
            }
            let edge = (u32::from(weights[i]) + u32::from(weights[j])).div_ceil(2);
            let step = if k % 2 == 0 {
                edge
            } else {
                if weights[y as usize * n + xx as usize] == 0
                    || weights[yy as usize * n + x as usize] == 0
                {
                    continue;
                }
                (edge * 141 + 50) / 100
            };
            let next = cost.saturating_add(step);
            if next <= limit && next < access[j].cost {
                access[j] = Access { source, cost: next };
                buckets[next as usize % BUCKETS].push_back(j);
                queued += 1;
            }
        }
    }
    access
}

fn center_at(i: usize, n: usize, cell: f64) -> Point {
    p(
        (i % n) as f64 * cell + 0.5 * cell,
        (i / n) as f64 * cell + 0.5 * cell,
    )
}

fn source_distance(
    input: &Input,
    sources: &[Source],
    access: &[Access],
    i: usize,
) -> Option<(usize, f64)> {
    let a = access.get(i)?;
    let owner = a.source as usize;
    let source = sources.get(owner)?;
    let dx = (i % input.w).abs_diff(source.at % input.w) as f64;
    let dy = (i / input.w).abs_diff(source.at / input.w) as f64;
    let grid_distance = dx.max(dy) + (SQRT_2 - 1.0) * dx.min(dy);
    // Correct the bearing-dependent cost of a direct leg while keeping the route's
    // cost relative to that leg, including detours and changes in ground or access.
    let correction = if grid_distance > 0.0 {
        dx.hypot(dy) / grid_distance
    } else {
        1.0
    };
    Some((
        owner,
        correction * f64::from(a.cost) * input.cell / (WALK_UNITS * source.reach),
    ))
}

#[derive(Clone, Copy, Eq, Ord, PartialEq, PartialOrd)]
struct Candidate {
    score: i32,
    nearer: Reverse<u32>,
    earlier: Reverse<usize>,
}

impl Candidate {
    fn new(i: usize, quality: f32, distance: f64, road: f32, pattern: f64) -> Self {
        let trip = 0.14 * (1.0 - smooth(distance, 0.20, 1.12));
        let path = 0.10 * (1.0 - smooth(f64::from(road), 30.0, 330.0));
        let block = 0.32 * pattern;
        Self {
            score: ((f64::from(quality) + trip + path + block) * 4096.0).round() as i32,
            nearer: Reverse((distance * 4096.0).round() as u32),
            earlier: Reverse(i),
        }
    }

    fn index(self) -> usize {
        self.earlier.0
    }
}

/// Put the chosen cells first, leaving the excess available to other workers.
fn rank(
    candidates: &mut [Candidate],
    keep: usize,
    n: usize,
    extension_bonus: i32,
    slots: &mut [u32],
) {
    if keep == 0 || keep >= candidates.len() {
        return;
    }
    if extension_bonus == 0 {
        candidates.select_nth_unstable_by(keep, |a, b| b.cmp(a));
        return;
    }

    // A neighbouring cell gets a bonus for extending an existing field. A much
    // better seed can still start a separate block. All cells already passed access checks.
    const CHOSEN: u32 = u32::MAX;
    candidates.sort_unstable_by(|a, b| b.cmp(a));
    for (slot, &candidate) in candidates.iter().enumerate() {
        slots[candidate.index()] = (slot + 1) as u32;
    }
    let mut seeds = candidates.iter().copied().peekable();
    let mut frontier = BinaryHeap::<Candidate>::new();
    for _ in 0..keep {
        while seeds
            .peek()
            .is_some_and(|seed| matches!(slots[seed.index()], 0 | CHOSEN))
        {
            seeds.next();
        }
        let from_frontier = frontier.peek().is_some_and(|next| {
            seeds
                .peek()
                .is_none_or(|seed| next.score + extension_bonus >= seed.score)
        });
        let next = if from_frontier {
            frontier.pop()
        } else {
            seeds.next()
        };
        let Some(next) = next else { break };
        let i = next.index();
        slots[i] = CHOSEN;
        for j in adjacent(i, n) {
            let slot = slots[j];
            if !matches!(slot, 0 | CHOSEN) {
                frontier.push(candidates[(slot - 1) as usize]);
                slots[j] = 0;
            }
        }
    }

    let mut write = 0;
    for read in 0..candidates.len() {
        let slot = &mut slots[candidates[read].index()];
        if *slot == CHOSEN {
            candidates.swap(read, write);
            write += 1;
        }
        *slot = 0;
    }
    debug_assert_eq!(write, keep);
}

/// A broad seeded preference connects nearby cells into workable groups. Sample noise on
/// a coarse lattice and interpolate it on the raster used by allocation and access.
fn field_pattern(input: &Input, rr: &Rng) -> Vec<f32> {
    let noise = Noise::new(rr.fork("field-landscape"));
    let spacing = (input.cell * 2.0).max(56.0);
    let fine = 0.35 * (1.0 - smooth(spacing, 80.0, 170.0));
    let size = (input.w as f64 * input.cell / spacing).ceil() as usize + 1;
    let mut coarse = vec![0.0; size * size];
    for (i, value) in coarse.iter_mut().enumerate() {
        let q = center_at(i, size, spacing);
        *value = ((1.0 - fine) * noise.noise(q.x / 680.0, q.y / 680.0)
            + fine * noise.noise(q.x / 250.0 + 29.0, q.y / 250.0 - 13.0)) as f32;
    }
    let mut pattern = vec![0.0; input.w * input.w];
    par::for_each(&mut pattern, |i, value| {
        let q = center_at(i, input.w, input.cell);
        *value = sample(&coarse, size, size, spacing, q.x, q.y) as f32;
    });
    pattern
}

/// Grow a holding on contiguous suitable cells. Expansion ends at the tenure size and cannot
/// cross water, excluded or previously worked land, even if a field is close across the river.
fn claim(state: &mut [u8], input: &Input, wet: &[u8], start: usize, cap: usize) -> Vec<usize> {
    let mut cells = vec![(start, 0)];
    let mut cursor = 0;
    state[start] = 2;
    let reach = (FARM_REACH / input.cell).floor() as usize;
    while cursor < cells.len() && cells.len() < cap {
        let (i, steps) = cells[cursor];
        cursor += 1;
        if steps == reach {
            continue;
        }
        for j in adjacent(i, input.w) {
            if state[j] == 1 && walkable(input, wet, j) {
                cells.push((j, steps + 1));
                state[j] = 2;
                if cells.len() == cap {
                    break;
                }
            }
        }
    }
    cells.into_iter().map(|(i, _)| i).collect()
}

fn remove_islands(
    cls: &mut [u8],
    fallback: &[u8],
    road: &[f32],
    farm: &[f32],
    n: usize,
    cell: f64,
) -> (usize, usize) {
    let mut seen = vec![false; cls.len()];
    let mut patch = Vec::new();
    let mut dropped = 0;
    let mut largest = 0;
    for start in 0..cls.len() {
        if seen[start] || !cultivated(cls[start]) {
            continue;
        }
        patch.clear();
        patch.push(start);
        seen[start] = true;
        let mut cursor = 0;
        let mut edges = 0;
        let mut wood_edges = 0;
        let mut access = f32::INFINITY;
        let (mut xmin, mut xmax, mut ymin, mut ymax) = (n, 0, n, 0);
        let mut fields_only = true;
        while cursor < patch.len() {
            let i = patch[cursor];
            let (x, y) = (i % n, i / n);
            xmin = xmin.min(x);
            xmax = xmax.max(x);
            ymin = ymin.min(y);
            ymax = ymax.max(y);
            access = access.min(road[i]).min(farm[i]);
            fields_only &= matches!(cls[i], 1 | 9);
            for j in adjacent(i, n) {
                if cultivated(cls[j]) {
                    if !seen[j] {
                        seen[j] = true;
                        patch.push(j);
                    }
                } else {
                    edges += 1;
                    wood_edges += usize::from(cls[j] == 4);
                }
            }
            cursor += 1;
        }
        let area = patch.len() as f64 * cell * cell;
        let length = (1 + (xmax - xmin).max(ymax - ymin)) as f64 * cell;
        let woodland = edges > 0 && wood_edges * 2 >= edges;
        let unserved = f64::from(access) > (115.0 + cell * 0.5);
        if fields_only
            && (patch.len() <= 2
                || area < 3_200.0
                || (woodland && unserved && (area < 24_000.0 || area / length < 32.0)))
        {
            for &i in &patch {
                cls[i] = fallback[i];
                dropped += 1;
            }
        } else {
            largest = largest.max(patch.len());
        }
    }
    (dropped, largest)
}

pub(super) struct Surface<'a> {
    pub input: &'a Input,
    pub quality: &'a [f32],
    pub fallback: &'a [u8],
    pub wet: &'a [u8],
    pub road: &'a [f32],
    pub farm: &'a [f32],
    pub farm_reserve: &'a [u8],
    pub market: &'a [f32],
    pub soils: &'a Soil<'a>,
    pub roads: &'a [Road],
    pub slope: &'a [f32],
    pub ring: f64,
    pub envelope: usize,
    /// Share of a full map's fields this map holds (rural.rs `farmland_share`); `envelope` is already scaled.
    pub farmland_share: f64,
    pub intensity: f64,
    pub main_pop: f64,
    pub secondary: &'a [&'a Value],
    /// Household holding (ha) of the biome (`biomes.json`).
    pub holding_ha: f64,
    /// Share of the food-crop budget the culture's agricultural model keeps as crops (`farming.json` models).
    pub crop_share: f64,
}

impl Surface<'_> {
    /// Keep some open ground where arable land would form a continuous blanket.
    /// Overlapping, tapered neighbourhoods give adjacent cells the same gradual
    /// change in pressure, so the gaps follow the landscape preference.
    fn reserve_margins(&self, cls: &mut [u8], pattern: &[f32]) -> usize {
        if self.intensity == 1.0 {
            return 0;
        }
        let margin_weight = 1.0 - smooth(self.intensity, 0.20, 1.0);
        let (n, cell) = (self.input.w, self.input.cell);
        let radius = (260.0 / cell).round().max(1.0) as usize;
        let eligible: Vec<_> = (0..cls.len())
            .map(|i| {
                if self.wet[i] == 0 && self.farm_reserve[i] == 0 {
                    1.0
                } else {
                    0.0
                }
            })
            .collect();
        let crops: Vec<_> = cls
            .iter()
            .zip(&eligible)
            .map(|(&class, &land)| if cultivated(class) { land } else { 0.0 })
            .collect();
        let country = blur(&eligible, n, n, radius, 2);
        let arable = blur(&crops, n, n, radius, 2);
        let mut reserved = 0;
        for (i, class) in cls.iter_mut().enumerate() {
            if !matches!(*class, 1 | 9) || eligible[i] == 0.0 {
                continue;
            }
            let share = f64::from(arable[i] / country[i]);
            let pressure = smooth(share, 0.62, 0.98);
            if pressure == 0.0 {
                continue;
            }
            let roadside = 1.0 - smooth(f64::from(self.road[i]), 45.0, 250.0);
            let wood = if self.fallback[i] == 4 { 0.18 } else { 0.0 };
            let score = f64::from(pattern[i])
                + 0.28 * (f64::from(self.quality[i]) - 0.65)
                + 0.24 * roadside
                - wood;
            if score < -0.8 + 0.65 * pressure * margin_weight - 0.28 * (1.0 - margin_weight) {
                *class = self.fallback[i];
                reserved += 1;
            }
        }
        reserved
    }

    pub(super) fn allocate(
        &self,
        cls: &mut [u8],
        rr: &Rng,
        farms: &mut Vec<Value>,
        stats: &mut BTreeMap<String, f64>,
    ) {
        let start = timing::Clock::new();
        let input = self.input;
        let (n, cell) = (input.w, input.cell);
        let ha = cell * cell / 1e4;
        let plan = plan(input);
        let crop_surplus = plan["cropSurplus"].as_f64().unwrap_or(0.2).clamp(0.0, 3.0);
        let people = self.main_pop
            + self
                .secondary
                .iter()
                .map(|st| num(&st["population"]))
                .sum::<f64>();
        let households = rural_households(
            std::iter::once(self.main_pop)
                .chain(self.secondary.iter().map(|st| num(&st["population"]))),
        );
        // A manual setting changes the target area as well as the gaps between fields. Scale
        // both limits so the slider also works where households, rather than demand, limit crops.
        // Keep the seed's original budget in Auto. The manual curve passes through ½, 1 and 2.
        let area_factor = if plan["farmingIntensity"].is_number() {
            0.5 + self.intensity * (0.5 + self.intensity)
        } else {
            1.0
        };
        let holding = (self.holding_ha * area_factor / ha)
            .round()
            .max(1.0) as usize;
        let labour = (households * holding as f64).ceil() as usize;
        let budget = (people * BASE_HA_PER_HEAD * (1.0 + crop_surplus) * self.farmland_share * self.crop_share * area_factor / ha)
            .ceil() as usize;
        let continuity = smooth(self.intensity, 0.20, 1.0);
        // The old ring is an area limit, not a physical boundary. In a farming
        // district, workers can use their budget on suitable land further out.
        let window_limit = (cls.len() as f64 * self.farmland_share).floor() as usize;
        let envelope = self.envelope
            + (window_limit.saturating_sub(self.envelope) as f64 * continuity).round() as usize;
        let cap = envelope.min(budget).min(labour);
        stats.insert("field.people".into(), people.round());
        stats.insert("field.cropSurplus".into(), crop_surplus);
        stats.insert("field.farmingIntensity".into(), self.intensity * 100.0);
        stats.insert("field.intensityFactor".into(), area_factor);
        stats.insert("field.farmlandShare".into(), self.farmland_share);
        stats.insert("field.households".into(), households.round());
        stats.insert("field.holdingHa".into(), holding as f64 * ha);
        stats.insert("field.labourHa".into(), labour as f64 * ha);
        stats.insert("field.budgetHa".into(), budget as f64 * ha);
        stats.insert("field.envelopeHa".into(), envelope as f64 * ha);
        // On a map holding part of a full map's fields, the garden and orchard belt round the town stays whole:
        // only the fields share the reduced ceiling.
        let fringe_kept = self.farmland_share < 1.0;
        if (cap == 0 && !fringe_kept) || !cls.iter().copied().any(cultivated) {
            for (i, k) in cls.iter_mut().enumerate() {
                if cultivated(*k) {
                    *k = self.fallback[i];
                }
            }
            stats.insert("field.selectedHa".into(), 0.0);
            stats.insert("field.largestBlockHa".into(), 0.0);
            stats.insert("ms.lu.selection".into(), start.ms());
            return;
        }

        let g = &input.geometry;
        let point = |v: &Value| <Point as serde::Deserialize>::deserialize(v).ok();
        let mut residents = Vec::new();
        if self.main_pop > 0.0 {
            let center = point(&g["site"]["center"])
                .or_else(|| {
                    arr(&g["settlements"])
                        .iter()
                        .find(|st| yes(&st["main"]))
                        .and_then(|st| point(&st["center"]))
                })
                .or_else(|| point(&g["urban"]["center"]));
            if let Some(at) = input
                .travel_from
                .filter(|&at| at < cls.len() && walkable(input, self.wet, at))
                .or_else(|| center.map(|q| idx(q, n, n, cell)))
            {
                residents.push(Source {
                    at,
                    reach: working_reach(self.main_pop),
                    quota: (rural_households([self.main_pop]) * holding as f64).ceil() as usize,
                });
            }
        }
        for st in self.secondary {
            let pop = num(&st["population"]);
            if pop <= 0.0 || s(&st["detail"]) == "farmstead" {
                continue;
            }
            if let Some(q) = point(&st["center"]) {
                residents.push(Source {
                    at: idx(q, n, n, cell),
                    reach: working_reach(pop),
                    quota: (rural_households([pop]) * holding as f64).ceil() as usize,
                });
            }
        }
        let farm_sources: Vec<_> = farms
            .iter()
            .filter_map(|fm| point(&fm["pos"]))
            .map(|q| Source {
                at: idx(q, n, n, cell),
                reach: FARM_REACH,
                quota: holding,
            })
            .collect();
        // Even a non-agricultural city needs farmers. The farmstead option controls
        // preplanned farms; unused labour can still settle suitable land near a road.
        let may_add = households >= farms.len() as f64 + 1.0;
        let mosaic_clock = timing::Clock::new();
        let pattern = field_pattern(input, rr);
        let margins = self.reserve_margins(cls, &pattern);
        stats.insert("field.marginHa".into(), margins as f64 * ha);
        stats.insert("ms.lu.fieldMargins".into(), mosaic_clock.ms());

        let walk_clock = timing::Clock::new();
        let variation = |i: usize| f64::from(pattern[i]) * (1.0 - 0.85 * continuity);
        let weights = walking_weights(input, self.wet, self.road, self.slope, variation);
        let market = access_field(input, &weights, &residents);
        let farm_access = access_field(input, &weights, &farm_sources);
        stats.insert("ms.lu.fieldAccess".into(), walk_clock.ms());
        let local_reach = |i: usize| 1.0 + 0.10 * continuity + ACCESS_FRINGE * variation(i);
        let candidate = |i: usize, distance: f64| {
            Candidate::new(i, self.quality[i], distance, self.road[i], variation(i))
        };
        let extension_bonus = (0.25 * 4096.0 * continuity).round() as i32;
        let mut slots = if extension_bonus > 0 {
            vec![0; cls.len()]
        } else {
            Vec::new()
        };
        let mut rank = |candidates: &mut [Candidate], keep| {
            rank(candidates, keep, n, extension_bonus, &mut slots);
        };

        let mut by_farm = vec![Vec::new(); farm_sources.len()];
        let mut by_village = vec![Vec::new(); residents.len()];
        let mut selected = Vec::new();
        let mut unreachable = 0;
        let mut fringe = Vec::new();
        // State 1 is accessible, suitable distant land for a new holding; state 2 is claimed.
        let mut state = if may_add {
            vec![0_u8; cls.len()]
        } else {
            Vec::new()
        };
        for (i, &k) in cls.iter().enumerate() {
            if !cultivated(k) || self.quality[i] < 0.0 {
                continue;
            }
            if fringe_kept && matches!(k, 5 | 6) {
                fringe.push(i);
                continue;
            }
            let village = source_distance(input, &residents, &market, i);
            let farm = source_distance(input, &farm_sources, &farm_access, i);
            let reach = local_reach(i);
            let local = village.filter(|&(_, d)| d <= reach);
            if let Some((j, d)) =
                farm.filter(|&(_, d)| d <= reach && local.is_none_or(|(_, v)| d < v))
            {
                by_farm[j].push(candidate(i, d));
            } else if let Some((j, d)) = local {
                by_village[j].push(candidate(i, d));
            } else if may_add {
                state[i] = 1;
            } else {
                unreachable += 1;
            }
        }
        for (source, mut candidates) in farm_sources.iter().zip(by_farm) {
            let quota = source.quota.min(cap);
            if candidates.len() > quota {
                rank(&mut candidates, quota);
                for surplus in candidates.drain(quota..) {
                    let i = surplus.index();
                    if let Some((j, d)) = source_distance(input, &residents, &market, i)
                        .filter(|&(_, d)| d <= local_reach(i))
                    {
                        by_village[j].push(candidate(i, d));
                    }
                }
            }
            selected.extend(candidates);
        }
        for (source, mut candidates) in residents.iter().zip(by_village) {
            let quota = source.quota.min(cap);
            rank(&mut candidates, quota);
            candidates.truncate(quota);
            selected.extend(candidates);
        }
        rank(&mut selected, cap);
        selected.truncate(cap);
        let keep = selected.len();
        let remaining_households =
            (households - (keep as f64 / holding as f64).ceil()).max(0.0) as usize;
        let max_farms = remaining_households.saturating_sub(farms.len());
        let mut remaining = cap - keep;
        // A farm lot and track need enough adjoining ground to work after the yard is cut out.
        let min_holding = holding.div_ceil(4);
        let mut claims = Vec::new();
        if may_add && remaining > 0 && max_farms > 0 {
            let mut candidates = BinaryHeap::from(
                state
                    .iter()
                    .enumerate()
                    .filter(|&(i, &k)| {
                        k == 1
                            && self.quality[i] >= 0.42
                            && input.water[i] == 0
                            && input.d_water[i] >= 40.0
                            && input.hab[i] >= 0.8
                            && self.road[i] < 1500.0
                    })
                    .map(|(i, _)| {
                        let market = f64::from(self.market[i]).min(2.0 * FARM_REACH);
                        candidate(i, market / (2.0 * FARM_REACH))
                    })
                    .collect::<Vec<_>>(),
            );
            while remaining >= min_holding && claims.len() < max_farms {
                let Some(candidate) = candidates.pop() else {
                    break;
                };
                let i = candidate.index();
                if state[i] == 1 {
                    let cells = claim(&mut state, input, self.wet, i, holding.min(remaining));
                    if cells.len() < min_holding {
                        continue;
                    }
                    remaining -= cells.len();
                    claims.push((i, cells));
                }
            }
        }
        stats.insert("ms.lu.selection".into(), start.ms());
        let mut retained_cells = Vec::new();
        let mut added = Vec::new();
        let mut orphan = 0;
        if !claims.is_empty() {
            let sites: Vec<_> = claims.iter().map(|&(i, _)| center_at(i, n, cell)).collect();
            let (built_farms, built) = super::super::rural_farms::add_for_demand(
                input,
                rr,
                self.soils,
                self.roads,
                self.slope,
                self.farm_reserve,
                self.market,
                self.ring,
                farms,
                &sites,
            );
            added = built_farms;
            for ((_, cells), accepted) in claims.iter().zip(built) {
                if accepted {
                    retained_cells.extend(cells.iter().copied());
                } else {
                    orphan += cells.len();
                }
            }
        }

        let mut retained = vec![false; cls.len()];
        for i in retained_cells
            .into_iter()
            .chain(selected.into_iter().map(Candidate::index))
            .chain(fringe)
        {
            retained[i] = true;
        }
        let mut surplus = 0;
        for (i, k) in cls.iter_mut().enumerate() {
            if cultivated(*k) && !retained[i] {
                *k = self.fallback[i];
                surplus += 1;
            }
        }
        clear_added_farms(cls, &added, n, cell);
        let (islands, largest) = remove_islands(cls, self.fallback, self.road, self.farm, n, cell);
        stats.insert("field.largestBlockHa".into(), largest as f64 * ha);
        stats.insert(
            "field.selectedHa".into(),
            cls.iter().filter(|&&k| cultivated(k)).count() as f64 * ha,
        );
        stats.insert("field.islandHa".into(), islands as f64 * ha);
        stats.insert("field.unreachedHa".into(), unreachable as f64 * ha);
        stats.insert("field.surplusHa".into(), surplus as f64 * ha);
        stats.insert("field.demandSites".into(), claims.len() as f64);
        stats.insert("field.demandFarms".into(), added.len() as f64);
        stats.insert("field.orphanHa".into(), orphan as f64 * ha);
        farms.extend(added);
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn matched_passage_connects_an_otherwise_split_access_field() {
        let n = 7;
        let mut input: Input = serde_json::from_value(serde_json::json!({
            "seed": "crossing", "w": n, "h": n, "cell": 25.0,
            "water": vec![0_u8; n * n],
        }))
        .unwrap();
        input.pass = vec![1; n * n];
        let mut wet = vec![0; n * n];
        for i in (3..n * n).step_by(n) {
            wet[i] = 1;
            input.water[i] = 3;
            input.pass[i] = 0;
        }
        let source = Source {
            at: 2 * n + 2,
            reach: 500.0,
            quota: 4,
        };
        let bank = 2 * n + 4;
        let road = vec![100.0; n * n];
        let flat = vec![0.0; n * n];
        let weights = walking_weights(&input, &wet, &road, &flat, |_| 0.0);
        assert_eq!(
            access_field(&input, &weights, &[source])[bank].source,
            NO_SOURCE
        );
        input.pass[2 * n + 3] = 3;
        let weights = walking_weights(&input, &wet, &road, &flat, |_| 0.0);
        assert_eq!(access_field(&input, &weights, &[source])[bank].source, 0);
    }

    #[test]
    fn a_track_reaches_further_than_equal_distance_through_rough_woods() {
        let (n, cell) = (56, 25.0);
        let total = n * n;
        let mut input: Input = serde_json::from_value(serde_json::json!({
            "seed": "track", "w": n, "h": n, "cell": cell,
            "water": vec![0_u8; total],
        }))
        .unwrap();
        let center = n / 2;
        let road: Vec<_> = (0..total)
            .map(|i| (i / n).abs_diff(center) as f32 * cell as f32)
            .collect();
        let slope: Vec<_> = road
            .iter()
            .map(|&d| if d > 120.0 { 0.17 } else { 0.01 })
            .collect();
        input.natural_forest = road
            .iter()
            .map(|&d| if d > 130.0 { 0.55 } else { 0.0 })
            .collect();
        let weights = walking_weights(&input, &vec![0; total], &road, &slope, |_| 0.0);
        let sources = [Source {
            at: center * n + center,
            reach: 550.0,
            quota: 100,
        }];
        let access = access_field(&input, &weights, &sources);
        let along = center * n + center + 22;
        let uphill = (center + 22) * n + center;
        assert!(source_distance(&input, &sources, &access, along).unwrap().1 < 0.7);
        assert_eq!(access[uphill].source, NO_SOURCE);
    }

    #[test]
    fn open_ground_cost_is_consistent_across_bearings() {
        let n = 64;
        let cell = 25.0;
        let input: Input = serde_json::from_value(serde_json::json!({
            "seed": "open-ground", "w": n, "h": n, "cell": cell,
            "water": vec![0_u8; n * n],
        }))
        .unwrap();
        let sources = [Source {
            at: n + 1,
            reach: 625.0,
            quota: 100,
        }];
        let access = access_field(&input, &vec![WALK_UNITS as u8; n * n], &sources);
        let axial = source_distance(&input, &sources, &access, n + 27)
            .unwrap()
            .1;
        let oblique = source_distance(&input, &sources, &access, 11 * n + 25)
            .unwrap()
            .1;
        assert!((axial - oblique).abs() < 0.02, "{axial} vs {oblique}");
    }

    #[test]
    fn small_forest_clearings_need_access_but_gardens_keep_their_own_scale() {
        let n = 27;
        let mut cls = vec![4; n * n];
        let wood = cls.clone();
        let mut road = vec![1000.0; n * n];
        for y in 4..8 {
            for x in 4..8 {
                cls[y * n + x] = 1;
                cls[y * n + x + 12] = 1;
                road[y * n + x + 12] = 65.0;
            }
        }
        let garden = 15 * n + 15;
        cls[garden] = 6;
        assert_eq!(
            remove_islands(&mut cls, &wood, &road, &vec![1000.0; n * n], n, 25.0),
            (16, 16)
        );
        assert_eq!(cls[5 * n + 5], 4);
        assert_eq!(cls[5 * n + 17], 1);
        assert_eq!(cls[garden], 6);
    }
}
