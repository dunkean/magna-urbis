use super::*;
use std::{
    cmp::Reverse,
    collections::{BinaryHeap, VecDeque},
    f64::consts::SQRT_2,
};

const FARM_REACH: f64 = 800.0;
const BASE_HA_PER_HEAD: f64 = 0.7;
const NO_SOURCE: u32 = u32::MAX;

#[derive(Clone, Copy)]
struct Source {
    at: usize,
    reach: f64,
    quota: usize,
}

#[derive(Clone, Copy)]
struct Access {
    source: u32,
    steps: u32,
}

fn adjacent(i: usize, n: usize) -> impl Iterator<Item = usize> {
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

/// One bounded wave per source group. A four-connected walk cannot slip diagonally between
/// blocked cells. Separate waves keep nearby farmsteads from masking residential access.
fn access_field(input: &Input, wet: &[u8], sources: &[Source]) -> Vec<Access> {
    if sources.is_empty() {
        return Vec::new();
    }
    let mut access = vec![
        Access {
            source: NO_SOURCE,
            steps: 0
        };
        wet.len()
    ];
    let mut queue = VecDeque::new();
    for (j, source) in sources.iter().enumerate() {
        if walkable(input, wet, source.at) && access[source.at].source == NO_SOURCE {
            access[source.at].source = j as u32;
            queue.push_back(source.at);
        }
    }
    while let Some(i) = queue.pop_front() {
        let Access { source, steps } = access[i];
        let limit = sources[source as usize].reach;
        if (steps as f64 + 1.0) * input.cell > limit * SQRT_2 {
            continue;
        }
        for j in adjacent(i, input.w) {
            if access[j].source == NO_SOURCE && walkable(input, wet, j) {
                access[j] = Access {
                    source,
                    steps: steps + 1,
                };
                queue.push_back(j);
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
    let dx = (i % input.w).abs_diff(source.at % input.w);
    let dy = (i / input.w).abs_diff(source.at / input.w);
    let detour = (a.steps as usize).saturating_sub(dx + dy);
    let walk = ((dx as f64).hypot(dy as f64) + detour as f64) * input.cell;
    // The working reach is in walking metres, including the detour around barriers.
    Some((owner, walk / source.reach))
}

#[derive(Clone, Copy, Eq, Ord, PartialEq, PartialOrd)]
struct Candidate {
    score: i32,
    nearer: Reverse<u32>,
    earlier: Reverse<usize>,
}

impl Candidate {
    fn new(i: usize, quality: f32, distance: f64, road: f32) -> Self {
        let trip = 0.12 * (1.0 - smooth(distance, 0.0, 1.0));
        let path = 0.06 * (1.0 - smooth(road as f64, 15.0, 240.0));
        Self {
            score: ((quality as f64 + trip + path) * 4096.0).round() as i32,
            nearer: Reverse((distance * 4096.0).round() as u32),
            earlier: Reverse(i),
        }
    }

    fn index(self) -> usize {
        self.earlier.0
    }
}

fn best(candidates: &mut Vec<Candidate>, keep: usize) {
    if keep == 0 {
        candidates.clear();
    } else if keep < candidates.len() {
        candidates.select_nth_unstable_by(keep, |a, b| b.cmp(a));
        candidates.truncate(keep);
    }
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

fn remove_islands(cls: &mut [u8], fallback: &[u8], n: usize) -> usize {
    let mut seen = vec![false; cls.len()];
    let mut patch = Vec::new();
    let mut dropped = 0;
    for start in 0..cls.len() {
        if seen[start] || !cultivated(cls[start]) {
            continue;
        }
        patch.clear();
        patch.push(start);
        seen[start] = true;
        let mut cursor = 0;
        while cursor < patch.len() {
            for j in adjacent(patch[cursor], n) {
                if !seen[j] && cultivated(cls[j]) {
                    seen[j] = true;
                    patch.push(j);
                }
            }
            cursor += 1;
        }
        if patch.len() == 1 || patch.len() == 2 && patch.iter().all(|&i| matches!(cls[i], 1 | 9)) {
            for &i in &patch {
                cls[i] = fallback[i];
                dropped += 1;
            }
        }
    }
    dropped
}

pub(super) struct Surface<'a> {
    pub input: &'a Input,
    pub quality: &'a [f32],
    pub fallback: &'a [u8],
    pub wet: &'a [u8],
    pub road: &'a [f32],
    pub farm_reserve: &'a [u8],
    pub market: &'a [f32],
    pub soils: &'a Soil<'a>,
    pub roads: &'a [Road],
    pub slope: &'a [f32],
    pub ring: f64,
    pub envelope: usize,
    /// Share of a full map's fields this map holds (rural.rs `farmland_share`); `envelope` is already scaled.
    pub farmland_share: f64,
    pub main_pop: f64,
    pub secondary: &'a [&'a Value],
}

impl Surface<'_> {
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
        let holding = (holding_ha(&input.biome, s(&input.options["climate"])) / ha)
            .round()
            .max(1.0) as usize;
        let labour = (households * holding as f64).ceil() as usize;
        let budget = (people * BASE_HA_PER_HEAD * (1.0 + crop_surplus) * self.farmland_share / ha).ceil() as usize;
        let cap = self.envelope.min(budget).min(labour);
        stats.insert("field.people".into(), people.round());
        stats.insert("field.cropSurplus".into(), crop_surplus);
        stats.insert("field.farmlandShare".into(), self.farmland_share);
        stats.insert("field.households".into(), households.round());
        stats.insert("field.holdingHa".into(), holding as f64 * ha);
        stats.insert("field.labourHa".into(), labour as f64 * ha);
        stats.insert("field.budgetHa".into(), budget as f64 * ha);
        stats.insert("field.envelopeHa".into(), self.envelope as f64 * ha);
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
        let market = access_field(input, self.wet, &residents);
        let farm_access = access_field(input, self.wet, &farm_sources);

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
            let local = village.filter(|&(_, d)| d <= 1.0);
            if let Some((j, d)) =
                farm.filter(|&(_, d)| d <= 1.0 && local.is_none_or(|(_, v)| d < v))
            {
                by_farm[j].push(Candidate::new(i, self.quality[i], d, self.road[i]));
            } else if let Some((j, d)) = local {
                by_village[j].push(Candidate::new(i, self.quality[i], d, self.road[i]));
            } else if may_add {
                state[i] = 1;
            } else {
                unreachable += 1;
            }
        }
        for (source, mut candidates) in farm_sources.iter().zip(by_farm) {
            let quota = source.quota.min(cap);
            if candidates.len() > quota {
                candidates.select_nth_unstable_by(quota, |a, b| b.cmp(a));
                for candidate in candidates.drain(quota..) {
                    let i = candidate.index();
                    if let Some((j, d)) =
                        source_distance(input, &residents, &market, i).filter(|&(_, d)| d <= 1.0)
                    {
                        by_village[j].push(Candidate::new(i, self.quality[i], d, self.road[i]));
                    }
                }
            }
            selected.extend(candidates);
        }
        for (source, mut candidates) in residents.iter().zip(by_village) {
            best(&mut candidates, source.quota.min(cap));
            selected.extend(candidates);
        }
        best(&mut selected, cap);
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
                        Candidate::new(i, self.quality[i], market / (2.0 * FARM_REACH), self.road[i])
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
        let islands = remove_islands(cls, self.fallback, n);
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
        assert_eq!(
            access_field(&input, &wet, &[source])[bank].source,
            NO_SOURCE
        );
        input.pass[2 * n + 3] = 3;
        assert_eq!(access_field(&input, &wet, &[source])[bank].steps, 2);
    }
}
