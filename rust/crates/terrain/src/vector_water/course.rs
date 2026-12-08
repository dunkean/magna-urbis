use super::{Hydrology, Settings, Water, channel_width, incision, metrics, rivers};
use serde::Deserialize;

#[derive(Clone, Copy, Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub(super) struct Intent {
    pub source_cell: usize,
    /// First standing-water or primary-channel receiver on the source's D8 chain.
    pub terminal_cell: usize,
    /// The physical source of the receiving primary line, stable across edits and replay.
    pub receiver_source_cell: Option<usize>,
}

fn drainage_path(
    h: &Hydrology,
    lake: &[u8],
    intent: Intent,
    blocked: impl Fn(usize) -> bool,
) -> Result<Vec<usize>, String> {
    let n = h.n;
    let total = n * n;
    let is_wet = |c: usize| lake[c] != 0 || h.grids.sea[c] != 0;
    if intent.source_cell >= total
        || intent.terminal_cell >= total
        || is_wet(intent.source_cell)
        || intent.source_cell == intent.terminal_cell
        || is_wet(intent.terminal_cell) == intent.receiver_source_cell.is_some()
    {
        return Err("Choose a dry source and a connected river, lake or sea outlet".into());
    }
    let mut path = Vec::new();
    let mut cell = intent.source_cell;
    let mut level = h.height[cell];
    while cell != intent.terminal_cell && !is_wet(cell) {
        if blocked(cell) {
            return Err("The new course would enter an existing channel".into());
        }
        if path.len() >= total
            || h.grids.accumulation[cell] <= 0.0
            || !h.grids.accumulation[cell].is_finite()
        {
            return Err("The selected course has no continuous runoff".into());
        }
        level = level.min(h.height[cell]);
        if h.height[cell] - level > incision::EXTRA_CUT as f32 {
            return Err("The receiving valley rises beyond the available channel cut".into());
        }
        path.push(cell);
        let next = h.grids.receiver[cell];
        if next < 0 {
            return Err("The source drains to the map edge without reaching water".into());
        }
        let next = next as usize;
        if next >= total
            || (cell % n).abs_diff(next % n) > 1
            || (cell / n).abs_diff(next / n) > 1
            || next == cell
        {
            return Err("The selected course has no connected drainage path".into());
        }
        cell = next;
    }
    if cell != intent.terminal_cell || level < h.grids.filled[cell] {
        return Err("The course cannot drain to the selected outlet".into());
    }
    Ok(path)
}

/// Cells touched by the drawn channel width. Half a cell diagonal pads centre sampling
/// so a narrow oblique crossing cannot pass between samples.
fn channel_cells(
    line: &rivers::Line,
    n: usize,
    cell: f64,
    scale: f64,
    mut visit: impl FnMut(usize),
) {
    for i in 1..line.points.len() / 2 {
        let (x, y) = (line.points[2 * i - 2], line.points[2 * i - 1]);
        let (u, v) = (line.points[2 * i], line.points[2 * i + 1]);
        let reach = cell * std::f64::consts::FRAC_1_SQRT_2
            + 0.5 * channel_width(line.area[i - 1].max(line.area[i]), scale);
        let at = |pos: f64| ((pos / cell).floor() as isize).clamp(0, n as isize - 1) as usize;
        let (dx, dy) = (u - x, v - y);
        let length2 = dx * dx + dy * dy;
        for row in at(y.min(v) - reach)..=at(y.max(v) + reach) {
            for col in at(x.min(u) - reach)..=at(x.max(u) + reach) {
                let (px, py) = ((col as f64 + 0.5) * cell - x, (row as f64 + 0.5) * cell - y);
                let t = if length2 > 0.0 {
                    ((px * dx + py * dy) / length2).clamp(0.0, 1.0)
                } else {
                    0.0
                };
                if (px - t * dx).hypot(py - t * dy) <= reach {
                    visit(row * n + col);
                }
            }
        }
    }
}

// Primary D8 ownership and drawn clearance serve different purposes. A meander, side
// channel or pruned reach can occupy a cell without being its physical receiving river.
const CLEAR: i32 = -1;
const OBSTRUCTED: i32 = -2;

struct Channels {
    physical: Vec<i32>,
    occupied: Vec<i32>,
}
impl Channels {
    fn new(total: usize) -> Self {
        Self {
            physical: vec![CLEAR; total],
            occupied: vec![CLEAR; total],
        }
    }

    fn register(&mut self, h: &Hydrology, scale: f64, line: &rivers::Line, owner: i32) {
        let mark = |slot: &mut i32| {
            if *slot == CLEAR {
                *slot = owner;
            } else if *slot != owner {
                *slot = OBSTRUCTED;
            }
        };
        channel_cells(line, h.n, h.width / h.n as f64, scale, |c| {
            mark(&mut self.occupied[c])
        });
        if let (Some(&start), Some(&end)) = (line.reach_cells.first(), line.reach_cells.last()) {
            let mut at = start;
            for _ in 0..self.physical.len() {
                // A tributary's last cell belongs to its receiver.
                if at == end && line.joins.is_some_and(|j| j >= 0) {
                    break;
                }
                mark(&mut self.physical[at]);
                mark(&mut self.occupied[at]);
                if at == end || h.grids.receiver[at] < 0 {
                    break;
                }
                at = h.grids.receiver[at] as usize;
            }
        }
    }
}

struct Junction {
    owner: usize,
    segment: usize,
    fraction: f64,
    point: (f64, f64),
}

fn junction(
    h: &Hydrology,
    network: &rivers::Network,
    channels: &Channels,
    intent: Intent,
) -> Result<Option<Junction>, String> {
    let Some(source) = intent.receiver_source_cell else {
        return Ok(None);
    };
    let owner = channels
        .physical
        .get(intent.terminal_cell)
        .copied()
        .unwrap_or(CLEAR);
    let line = usize::try_from(owner)
        .ok()
        .and_then(|i| network.rivers.get(i))
        .filter(|line| line.id.is_some() && line.reach_cells.first() == Some(&source))
        .ok_or("The selected junction no longer drains into the same river")?;
    let cell = h.width / h.n as f64;
    let (col, row) = (intent.terminal_cell % h.n, intent.terminal_cell / h.n);
    let (x, y) = ((col as f64 + 0.5) * cell, (row as f64 + 0.5) * cell);
    let mut best = None;
    let mut distance = f64::INFINITY;
    for (i, p) in line.points.windows(4).step_by(2).enumerate() {
        let (dx, dy) = (p[2] - p[0], p[3] - p[1]);
        let length2 = dx * dx + dy * dy;
        if length2 == 0.0 {
            continue;
        }
        // Clip the segment before projecting. On a bend it can cross the corner of
        // the cell even when its unrestricted nearest point is outside.
        let (mut enter, mut leave) = (0.0_f64, 1.0_f64);
        for (start, delta, centre) in [(p[0], dx, x), (p[1], dy, y)] {
            let (low, high) = (centre - cell / 2.0, centre + cell / 2.0);
            if delta == 0.0 {
                if start < low || start > high {
                    leave = -1.0;
                }
            } else {
                let (a, b) = ((low - start) / delta, (high - start) / delta);
                enter = enter.max(a.min(b));
                leave = leave.min(a.max(b));
            }
        }
        if enter > leave {
            continue;
        }
        let t = (((x - p[0]) * dx + (y - p[1]) * dy) / length2).clamp(enter, leave);
        let (px, py) = (p[0] + t * dx, p[1] + t * dy);
        let d = (px - x).hypot(py - y);
        if d < distance {
            best = Some(Junction {
                owner: owner as usize,
                segment: i,
                fraction: t,
                point: (px, py),
            });
            distance = d;
        }
    }
    best.map(Some)
        .ok_or_else(|| "The receiving river bends outside its drainage cell here".into())
}

pub(super) fn apply(
    water: &mut Water,
    s: &Settings,
    seed: &str,
    intents: &[Intent],
) -> Result<(), String> {
    let h = &water.hydro;
    let network = water
        .rivers
        .as_mut()
        .ok_or("River creation requires a vector water network")?;
    let n = h.n;
    let cell = h.width / n as f64;
    let threshold = s.river_area * 1e6;
    let mut channels = Channels::new(n * n);
    for (i, line) in network.rivers.iter().enumerate() {
        channels.register(h, s.width_scale, line, i as i32);
    }
    for line in network
        .braids
        .iter()
        .chain(&network.distributaries)
        .chain(&network.oxbows)
        .chain(&network.lake_links)
    {
        channels.register(h, s.width_scale, line, OBSTRUCTED);
    }
    let mut authored = vec![false; n * n];
    let mut next_id = network
        .rivers
        .iter()
        .filter_map(|r| r.id)
        .max()
        .map_or(0, |id| id + 1);
    // Draw a single brook along its drainage valley. The ordinary network is retained verbatim;
    // inserting a source into its tracing order would reseed other lines and renumber their joins.
    let mut brook = s.clone();
    brook.headwaters = 0.0;
    brook.sinuosity = 0.0;
    brook.braiding = 0.0;
    brook.avulsions = false;
    brook.deltas = false;
    brook.anabranching = false;
    brook.density = 1.0;
    for &intent in intents {
        let join = junction(h, network, &channels, intent)?;
        let target = intent.terminal_cell;
        // Only the intended host can touch the final bank approach. A side channel,
        // a different primary line or a threshold reach outside that cell stays protected.
        let local_host = |c: usize| {
            join.as_ref().is_some_and(|j| {
                channels.occupied[c] == j.owner as i32
                    && (channels.physical[c] == j.owner as i32
                        || (h.grids.accumulation[c] as f64) < threshold)
                    && (c % n).abs_diff(target % n) <= 1
                    && (c / n).abs_diff(target / n) <= 1
            })
        };
        let mut cells = drainage_path(h, &water.lake, intent, |c| {
            channels.physical[c] != CLEAR
                || h.grids.accumulation[c] as f64 >= threshold
                || (channels.occupied[c] != CLEAR && (c == intent.source_cell || !local_host(c)))
        })?;
        let mut controls = std::collections::BTreeMap::new();
        if let Some(j) = &join {
            controls.insert(target, j.point);
        }
        cells.push(target);
        // The confluence is an explicit edit. Keep a resolvable tributary even when the
        // automatic length filter used to select the original map would prune it.
        brook.min_river_length = if join.is_some() {
            cell
        } else {
            s.min_river_length
        };
        let drawn = rivers::vector_rivers_with_controls(
            h,
            &water.lake,
            &water.field,
            &brook,
            seed,
            water.runoff.aridity,
            if s.balance {
                water.runoff.r0 / 300.0
            } else {
                1.0
            },
            water.confluence_angle,
            &controls,
            Some(&cells),
        );
        let [mut line]: [rivers::Line; 1] = drawn
            .rivers
            .try_into()
            .map_err(|_| "The course is too short or disconnected at its outlet")?;
        if line.reach_cells.as_slice() != [intent.source_cell, target] || line.joins != Some(-1) {
            return Err("The traced course does not reach the selected outlet".into());
        }
        let mut overlaps = false;
        channel_cells(&line, n, cell, s.width_scale, |c| {
            overlaps |= !local_host(c)
                && (channels.occupied[c] != CLEAR || h.grids.accumulation[c] as f64 >= threshold);
        });
        if overlaps {
            return Err("The traced bed would intersect an existing channel".into());
        }
        if let Some(j) = join {
            let parent = &network.rivers[j.owner];
            if rivers::crosses_before_mouth(&line, parent, cell) {
                return Err(
                    "The tributary crosses its receiver before the selected junction".into(),
                );
            }
            line.joins = parent.id.map(|id| id as i32);
            line.authored_join = Some((j.owner, j.segment, j.fraction));
            *line.kind.last_mut().unwrap() = 2.0;
        }
        for &c in &cells[..cells.len() - 1] {
            authored[c] = true;
        }
        line.id = Some(next_id);
        next_id += 1;
        channels.register(h, s.width_scale, &line, network.rivers.len() as i32);
        network.rivers.push(line);
        network.length_km += drawn.length_km;
    }
    water.river_cells += authored.iter().filter(|&&marked| marked).count();
    water.metrics = metrics::river_metrics_with_authored(
        h,
        &water.lake,
        Some(network),
        s.river_area,
        s.width_scale,
        &authored,
    );
    Ok(())
}
#[cfg(test)]
mod tests {
    use super::*;
    use crate::vector_water::{Climate, Conditioning, conditioned_edits};

    #[test]
    fn promotes_a_coastal_receiver_chain_without_moving_water_or_renumbering_the_old_valley() {
        let n = 64;
        let width = 3200.0;
        // A converging valley in the west and parallel subthreshold coastal rills in the east.
        let height: Vec<f32> = (0..n * n)
            .map(|i| {
                let x = (i % n) as f32;
                let row = (i / n) as f32;
                (54.5 - row) * 1.5
                    + if x < 32.0 {
                        (x - 14.0).abs() * 2.0
                    } else {
                        0.0
                    }
            })
            .collect();
        let fixture: serde_json::Value = serde_json::from_str(include_str!(
            "../../tests/fixtures/vector-water/unbalanced.json"
        ))
        .unwrap();
        let mut settings: Settings = serde_json::from_value(fixture["settings"].clone()).unwrap();
        settings.river_area = 0.18;
        settings.balance = false;
        settings.headwaters = 0.0;
        settings.min_river_length = 100.0;
        settings.density = 1.0;
        let condition = Conditioning {
            mode: "none".into(),
            ..Conditioning::default()
        };
        let climate = Climate {
            temperature: 11.0,
            precipitation: 800.0,
        };
        let run = |courses: &[Intent]| {
            conditioned_edits(
                &height,
                n,
                width,
                &condition,
                &settings,
                climate,
                "coastal-course",
                false,
                &|| 0.0,
                &[],
                courses,
            )
        };
        let (surface, base, _) = run(&[]).unwrap();
        let natural = &base.rivers.as_ref().unwrap().rivers;
        assert!(!natural.is_empty());
        let source = 10 * n + 49;
        let mut terminal = source;
        while base.hydro.grids.sea[terminal] == 0 {
            let next = base.hydro.grids.receiver[terminal];
            assert!(next >= 0 && next as usize != terminal);
            terminal = next as usize;
        }
        // A side slope in the west drains into the retained main valley before the coast.
        let side = 16 * n + 26;
        let mut channels = Channels::new(n * n);
        for (i, line) in natural.iter().enumerate() {
            channels.register(&base.hydro, settings.width_scale, line, i as i32);
        }
        let mut confluence = side;
        while channels.physical[confluence] == CLEAR {
            let next = base.hydro.grids.receiver[confluence];
            assert!(next >= 0 && base.hydro.grids.sea[confluence] == 0);
            confluence = next as usize;
        }
        assert_ne!(confluence, side);
        let host = &natural[channels.physical[confluence] as usize];
        let tributary = Intent {
            source_cell: side,
            terminal_cell: confluence,
            receiver_source_cell: Some(host.reach_cells[0]),
        };
        let (incised, edited, _) = run(&[tributary]).unwrap();
        let original_network = base.rivers.as_ref().unwrap();
        let edited_network = edited.rivers.as_ref().unwrap();
        let attached = |net: &rivers::Network| {
            serde_json::to_value((
                &net.braids,
                &net.oxbows,
                &net.distributaries,
                &net.lake_links,
            ))
            .unwrap()
        };
        assert_eq!(attached(original_network), attached(edited_network));
        let changed = &edited_network.rivers;
        assert_eq!(
            serde_json::to_value(&changed[..natural.len()]).unwrap(),
            serde_json::to_value(natural).unwrap()
        );
        let branch = changed.last().unwrap();
        assert_eq!(branch.joins, host.id.map(|id| id as i32));
        assert_eq!(branch.reach_cells, [side, confluence]);
        let (receiver, segment, t) = branch.authored_join.unwrap();
        let receiving = &changed[receiver];
        for axis in 0..2 {
            let a = receiving.points[2 * segment + axis];
            let b = receiving.points[2 * segment + 2 + axis];
            assert!(
                (branch.points[branch.points.len() - 2 + axis] - (a + t * (b - a))).abs() < 1e-5
            );
        }
        let a = receiving.level[segment];
        assert!(
            (branch.level.last().unwrap() - (a + t * (receiving.level[segment + 1] - a))).abs()
                < 1e-6
        );
        assert_eq!(base.hydro.grids.receiver, edited.hydro.grids.receiver);
        assert_eq!(
            base.hydro.grids.accumulation,
            edited.hydro.grids.accumulation
        );
        assert_ne!(surface.height, incised.height);
        assert_eq!(run(&[tributary]).unwrap().0.height, incised.height);
        assert_eq!(run(&[]).unwrap().0.height, surface.height);
        assert!(
            run(&[Intent {
                receiver_source_cell: Some(side),
                ..tributary
            }])
            .is_err()
        );

        let intent = Intent {
            source_cell: source,
            terminal_cell: terminal,
            receiver_source_cell: None,
        };
        let (carved, created, _) = run(&[intent]).unwrap();
        let lines = &created.rivers.as_ref().unwrap().rivers;
        assert_eq!(lines.len(), natural.len() + 1);
        assert_eq!(
            serde_json::to_value(&lines[..natural.len()]).unwrap(),
            serde_json::to_value(natural).unwrap()
        );
        assert_eq!(lines.last().unwrap().reach_cells, [source, terminal]);
        assert!(created.river_cells > base.river_cells);
        assert_eq!(created.hydro.grids.receiver, base.hydro.grids.receiver);
        assert_eq!(
            created.hydro.grids.accumulation,
            base.hydro.grids.accumulation
        );
        assert_ne!(carved.height, surface.height);
        assert_eq!(carved.height, created.hydro.height);
        let (replayed, replay_water, _) = run(&[intent]).unwrap();
        assert_eq!(replayed.height, carved.height);
        assert_eq!(
            serde_json::to_value(replay_water.rivers.unwrap().rivers).unwrap(),
            serde_json::to_value(lines).unwrap()
        );

        assert!(run(&[intent, intent]).is_err());
        assert!(
            run(&[Intent {
                source_cell: terminal,
                ..intent
            }])
            .is_err()
        );
        assert!(
            run(&[Intent {
                terminal_cell: terminal + 1,
                ..intent
            }])
            .is_err()
        );
        assert!(
            run(&[Intent {
                source_cell: natural[0].reach_cells[0],
                ..intent
            }])
            .is_err()
        );
        assert!(
            run(&[Intent {
                source_cell: n * n,
                ..intent
            }])
            .is_err()
        );
        let mut broken = base.hydro;
        let downstream = broken.grids.receiver[source] as usize;
        broken.grids.receiver[source] = -1;
        assert!(
            drainage_path(&broken, &base.lake, intent, |_| false)
                .unwrap_err()
                .contains("map edge")
        );
        broken.grids.receiver[source] = downstream as i32;
        broken.height[downstream] = broken.height[source] + 20.0;
        assert!(
            drainage_path(&broken, &base.lake, intent, |_| false)
                .unwrap_err()
                .contains("channel cut")
        );
    }
}
