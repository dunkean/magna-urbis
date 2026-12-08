use super::{Hydrology, Settings, Water, incision, metrics, rivers};
use serde::Deserialize;
use std::collections::{BTreeMap, HashSet};

#[derive(Deserialize, Clone, Copy, Debug)]
pub(super) struct Point {
    pub x: f64,
    pub y: f64,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub(super) struct Edit {
    pub reach_cells: Vec<usize>,
    pub reach_index: usize,
    pub waypoints: Vec<Point>,
}

type Corridor = Vec<(usize, (f64, f64))>;

/// Sample the metre polyline finely enough to enumerate consecutive eight-neighbours.
fn corridor(
    n: usize,
    width: f64,
    from: usize,
    to: usize,
    waypoints: &[Point],
) -> Result<Corridor, String> {
    let cell = width / n as f64;
    let centre = |i: usize| Point {
        x: (i % n) as f64 * cell + 0.5 * cell,
        y: (i / n) as f64 * cell + 0.5 * cell,
    };
    let index = |p: Point| (p.y / cell).floor() as usize * n + (p.x / cell).floor() as usize;
    if waypoints.is_empty()
        || waypoints.len() > 64
        || waypoints.iter().any(|p| {
            !p.x.is_finite()
                || !p.y.is_finite()
                || p.x < 0.0
                || p.y < 0.0
                || p.x >= width
                || p.y >= width
        })
    {
        return Err("River waypoints must be inside the map".into());
    }
    let mut controls = vec![centre(from)];
    controls.extend_from_slice(waypoints);
    controls.push(centre(to));
    let mut vertices = HashSet::new();
    if !controls.iter().all(|&p| vertices.insert(index(p))) {
        return Err("Place river waypoints in distinct drainage cells".into());
    }
    let mut route: Corridor = vec![(from, (controls[0].x, controls[0].y))];
    let mut visited = HashSet::from([from]);
    for leg in controls.windows(2) {
        let (a, b) = (leg[0], leg[1]);
        let steps = (3.0 * (b.x - a.x).hypot(b.y - a.y) / cell).ceil().max(1.0) as usize;
        for k in 1..=steps {
            let t = k as f64 / steps as f64;
            let p = if k == steps {
                b
            } else {
                Point {
                    x: a.x + (b.x - a.x) * t,
                    y: a.y + (b.y - a.y) * t,
                }
            };
            let c = index(p);
            if route.last().unwrap().0 == c {
                if k == steps {
                    route.last_mut().unwrap().1 = (p.x, p.y);
                }
            } else {
                if !visited.insert(c) {
                    return Err("The river route crosses itself".into());
                }
                route.push((c, (p.x, p.y)));
            }
        }
    }
    Ok(route)
}

/// Preserve the established stream above and below each bend. The joins on the old talweg
/// stand two lateral displacements away (at least three drainage cells). Nearby controls
/// share a bend; distant ones leave the intervening valley and its tributaries in place.
fn bends(h: &Hydrology, from: usize, to: usize, points: &[Point]) -> Result<Vec<Corridor>, String> {
    if points.is_empty() || points.len() > 64 {
        return Err("Invalid river waypoint count".into());
    }
    let cell = h.width / h.n as f64;
    let mut chain = vec![from];
    while *chain.last().unwrap() != to {
        let next = h.grids.receiver[*chain.last().unwrap()];
        if next < 0 || chain.len() >= h.grids.receiver.len() {
            return Err("The physical reach has changed".into());
        }
        chain.push(next as usize);
    }
    let mut arc = vec![0.0; chain.len()];
    for i in 1..chain.len() {
        let (a, b) = (chain[i - 1], chain[i]);
        arc[i] = arc[i - 1]
            + cell
                * if a % h.n != b % h.n && a / h.n != b / h.n {
                    std::f64::consts::SQRT_2
                } else {
                    1.0
                };
    }
    let mut groups: Vec<(usize, usize, Vec<Point>)> = vec![];
    let mut last = None;
    for &p in points {
        if !(0.0..h.width).contains(&p.x) || !(0.0..h.width).contains(&p.y) {
            return Err("River waypoints must be inside the map".into());
        }
        let distance = |c: usize| {
            (p.x - (c % h.n) as f64 * cell - 0.5 * cell)
                .hypot(p.y - (c / h.n) as f64 * cell - 0.5 * cell)
        };
        let (i, lateral) = chain
            .iter()
            .enumerate()
            .map(|(i, &c)| (i, distance(c)))
            .min_by(|a, b| a.1.total_cmp(&b.1))
            .unwrap();
        if last.is_some_and(|previous| i < previous) {
            return Err("Arrange river waypoints in downstream order".into());
        }
        last = Some(i);
        let span = (2.0 * lateral).max(3.0 * cell);
        let lo = arc
            .partition_point(|&v| v < arc[i] - span)
            .saturating_sub(1);
        let hi = arc
            .partition_point(|&v| v < arc[i] + span)
            .min(chain.len() - 1);
        if let Some((_, end, waypoints)) = groups.last_mut().filter(|(_, end, _)| lo <= *end) {
            *end = (*end).max(hi);
            waypoints.push(p);
        } else {
            groups.push((lo, hi, vec![p]));
        }
    }
    groups
        .into_iter()
        .map(|(lo, hi, points)| corridor(h.n, h.width, chain[lo], chain[hi], &points))
        .collect()
}

/// Redirect the reach without capturing a neighbouring basin, crossing another stream or
/// disconnecting a tributary. Signed changes to discharge preserve the retained climate
/// weighting and lake losses. Only cells upstream of the same fixed outlet can move.
fn redirect(
    h: &mut Hydrology,
    lake: &[u8],
    route: &Corridor,
    protected: &HashSet<usize>,
    river_area: f64,
) -> Result<(), String> {
    let from = route[0].0;
    let to = route.last().unwrap().0;
    let g = &mut h.grids;
    let total = g.receiver.len();
    let mut old = HashSet::new();
    let mut current = from;
    while current != to {
        if !old.insert(current) || g.receiver[current] < 0 {
            return Err("The drainage reach has changed".into());
        }
        current = g.receiver[current] as usize;
    }
    let mut upstream = vec![false; total];
    for &i in &g.order {
        let c = i as usize;
        upstream[c] = c == to || (g.receiver[c] >= 0 && upstream[g.receiver[c] as usize]);
    }
    let mut level = g.filled[from];
    for &(c, _) in &route[1..route.len() - 1] {
        if !upstream[c]
            || lake[c] != 0
            || g.sea[c] != 0
            || protected.contains(&c)
            || (!old.contains(&c) && g.accumulation[c] as f64 >= river_area)
        {
            return Err(
                "Keep the reach inside its catchment and clear of lakes and other channels".into(),
            );
        }
        level = level.min(g.filled[c]);
        if level < g.filled[to] || h.height[c] as f64 - level as f64 > incision::EXTRA_CUT {
            return Err(
                "The river cannot drain through that waypoint at the available grade".into(),
            );
        }
        g.filled[c] = level;
    }
    let mut delta = vec![0.0f64; total];
    for pair in route.windows(2) {
        let (c, next) = (pair[0].0, pair[1].0);
        if g.receiver[c] != next as i32 {
            let previous = g.receiver[c];
            if previous < 0 {
                return Err("The route would move an outlet".into());
            }
            let flow = g.accumulation[c] as f64;
            delta[previous as usize] -= flow;
            delta[next] += flow;
            g.receiver[c] = next as i32;
        }
    }
    // Repair the old flood order in-place order of preference. Ties on entirely unrelated
    // headwaters keep the original donor ordering during the ensuing vector trace.
    let mut seen = vec![0u8; total];
    let mut order = Vec::with_capacity(total);
    let mut stack = vec![];
    for &start in &g.order {
        let mut at = start;
        while at >= 0 && seen[at as usize] == 0 {
            seen[at as usize] = 1;
            stack.push(at);
            at = g.receiver[at as usize];
        }
        if at >= 0 && seen[at as usize] == 1 {
            return Err("The river route would create a drainage cycle".into());
        }
        while let Some(c) = stack.pop() {
            seen[c as usize] = 2;
            order.push(c);
        }
    }
    for &cc in order.iter().rev() {
        let c = cc as usize;
        let old = g.accumulation[c] as f64;
        let flow = (old + delta[c]).max(0.0);
        g.accumulation[c] = flow as f32;
        let next = g.receiver[c];
        if next >= 0 {
            delta[next as usize] += flow - old;
        }
    }
    g.order = order;
    Ok(())
}

pub(super) fn apply(
    water: &mut Water,
    settings: &Settings,
    seed: &str,
    edits: &[Edit],
) -> Result<(), String> {
    let original = water
        .rivers
        .as_ref()
        .ok_or("River waypoints require vector channels")?;
    let protected: HashSet<_> = original
        .rivers
        .iter()
        .flat_map(|r| r.reach_cells.iter().copied())
        .collect();
    let mut controls = BTreeMap::new();
    for edit in edits {
        let anchors = &edit.reach_cells;
        if edit.reach_index >= anchors.len().saturating_sub(1)
            || !original.rivers.iter().any(|r| &r.reach_cells == anchors)
        {
            return Err("The selected physical river reach is no longer present".into());
        }
        let from = anchors[edit.reach_index];
        let to = anchors[edit.reach_index + 1];
        for route in bends(&water.hydro, from, to, &edit.waypoints)? {
            redirect(
                &mut water.hydro,
                &water.lake,
                &route,
                &protected,
                settings.river_area * 1e6,
            )?;
            for &(cell, point) in &route[1..route.len() - 1] {
                if controls.insert(cell, point).is_some() {
                    return Err("Two edited reaches overlap".into());
                }
            }
        }
    }
    let h = &water.hydro;
    let mut rivers = rivers::vector_rivers_with_controls(
        h,
        &water.lake,
        &water.field,
        settings,
        seed,
        water.runoff.aridity,
        if settings.balance {
            water.runoff.r0 / 300.0
        } else {
            1.0
        },
        water.confluence_angle,
        &controls,
        None,
    );
    // Reject an early confluence, a displaced source, or a waylaid waypoint before publishing
    // any output. The request operates on a fresh reconstruction of the saved original terrain.
    for edit in edits {
        let index = rivers
            .rivers
            .iter()
            .position(|r| r.reach_cells == edit.reach_cells)
            .ok_or("The route changes a source or tributary junction")?;
        let old = original
            .rivers
            .iter()
            .find(|r| r.reach_cells == edit.reach_cells)
            .ok_or("The selected physical river reach is no longer present")?;
        if let Some(host) = old.joins.filter(|&id| id >= 0) {
            if rivers.rivers[index].joins != Some(host) {
                return Err("The route changes a source or tributary junction".into());
            }
            let parent_index = rivers
                .rivers
                .iter()
                .position(|r| r.id == Some(host as usize))
                .ok_or("The route changes a source or tributary junction")?;
            let [line, parent] = rivers
                .rivers
                .get_disjoint_mut([index, parent_index])
                .map_err(|_| "The route changes a source or tributary junction")?;
            rivers::keep_confluence(line, old, parent, h.width / h.n as f64)?;
        }
        let line = &rivers.rivers[index];
        if !edit.waypoints.iter().all(|p| {
            line.points
                .chunks_exact(2)
                .any(|v| (v[0] - p.x).hypot(v[1] - p.y) < 1e-4)
        }) {
            return Err("The route meets another channel or shore before its waypoint".into());
        }
    }
    water.river_cells = (0..h.n * h.n)
        .filter(|&c| {
            h.grids.sea[c] == 0
                && water.lake[c] == 0
                && h.grids.accumulation[c] as f64 >= settings.river_area * 1e6
        })
        .count();
    water.metrics = metrics::river_metrics(
        h,
        &water.lake,
        Some(&rivers),
        settings.river_area,
        settings.width_scale,
    );
    water.rivers = Some(rivers);
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::super::{Climate, Conditioning, conditioned_edits};
    use super::*;

    #[test]
    fn a_retraced_tributary_keeps_its_original_join_on_the_host() {
        let line = |points: &[f64]| rivers::Line {
            points: points.to_vec(),
            ..Default::default()
        };
        let receiver = line(&[10.0, 0.0, 10.0, 40.0]);
        let before = line(&[0.0, 4.0, 5.0, 7.0, 10.0, 12.0]);
        let mut moved = line(&[0.0, 4.0, 4.0, 15.0, 10.0, 17.0]);
        rivers::keep_confluence(&mut moved, &before, &receiver, 16.0).unwrap();
        assert_eq!(moved.points, [0.0, 4.0, 4.0, 15.0, 10.0, 12.0]);
        let mut crossed = line(&[0.0, 4.0, 12.0, 6.0, 10.0, 17.0]);
        assert!(rivers::keep_confluence(&mut crossed, &before, &receiver, 16.0).is_err());
    }

    #[test]
    fn a_waypoint_rebuilds_the_receivers_channel_and_bed_from_relief() {
        let n: usize = 64;
        let cell = 20.0;
        let width = n as f64 * cell;
        let relief: Vec<f32> = (0..n * n)
            .map(|i| 100.0 + (n - i / n) as f32 * 0.2 + (i % n).abs_diff(n / 2) as f32 * 0.8)
            .collect();
        let fixture: serde_json::Value = serde_json::from_str(include_str!(
            "../../tests/fixtures/vector-water/unbalanced.json"
        ))
        .unwrap();
        let mut settings: Settings = serde_json::from_value(fixture["settings"].clone()).unwrap();
        settings.river_area = 0.19;
        settings.sinuosity = 1.0;
        settings.braiding = 0.0;
        settings.anabranching = false;
        settings.avulsions = false;
        settings.deltas = false;
        settings.min_river_length = 40.0;
        let conditioning = Conditioning {
            mode: "none".into(),
            ..Conditioning::default()
        };
        let climate = Climate {
            temperature: 11.0,
            precipitation: 800.0,
        };
        let build = |edits: &[Edit]| {
            conditioned_edits(
                &relief,
                n,
                width,
                &conditioning,
                &settings,
                climate,
                "waypoint",
                false,
                &|| 0.0,
                edits,
                &[],
            )
        };
        let (base_surface, base, _) = build(&[]).unwrap();
        let line = base
            .rivers
            .as_ref()
            .unwrap()
            .rivers
            .iter()
            .max_by_key(|r| r.points.len())
            .expect("a stream in the central valley");
        let (start, stop) = (line.reach_cells[0], line.reach_cells[1]);
        let mut chain = vec![start];
        while *chain.last().unwrap() != stop {
            chain.push(base.hydro.grids.receiver[*chain.last().unwrap()] as usize);
        }
        assert!(chain.len() > 8);
        let mid = chain[chain.len() / 2];
        let waypoint = Point {
            x: ((mid % n) as f64 + 1.75) * cell,
            y: ((mid / n) as f64 + 0.5) * cell,
        };
        let edit = Edit {
            reach_cells: line.reach_cells.clone(),
            reach_index: 0,
            waypoints: vec![waypoint],
        };
        let edits = [edit];
        let (moved_surface, moved, _) = build(&edits).expect("a low, adjacent river bend");
        assert_ne!(base.hydro.grids.receiver, moved.hydro.grids.receiver);
        assert_ne!(base_surface.height, moved_surface.height);
        assert!(
            base_surface
                .height
                .iter()
                .zip(&moved_surface.height)
                .any(|(a, b)| b > a)
        );
        assert!(moved.rivers.as_ref().unwrap().rivers.iter().any(|r| {
            r.reach_cells == line.reach_cells
                && r.points
                    .chunks_exact(2)
                    .any(|p| (p[0] - waypoint.x).hypot(p[1] - waypoint.y) < 1e-5)
        }));
        assert!(
            (moved.hydro.grids.accumulation[stop] - base.hydro.grids.accumulation[stop]).abs()
                < 1.0
        );
        let (reopened, again, _) = build(&edits).unwrap();
        assert_eq!(moved_surface.height, reopened.height);
        assert_eq!(moved.hydro.grids.receiver, again.hydro.grids.receiver);
        assert_eq!(base_surface.height, build(&[]).unwrap().0.height);
        let high = Edit {
            reach_cells: line.reach_cells.clone(),
            reach_index: 0,
            waypoints: vec![Point {
                x: cell * 3.5,
                y: waypoint.y,
            }],
        };
        assert!(build(&[high]).is_err());
    }
}
