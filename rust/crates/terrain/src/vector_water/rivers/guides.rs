use super::*;

#[derive(Clone, Deserialize, Serialize)]
pub(in super::super) struct DryPlace {
    point: [f64; 2],
    radius: f64,
}

#[derive(Clone, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub(in super::super) struct RiverGuide {
    pub points: Vec<[f64; 2]>,
    pub width: f64,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub host: Option<usize>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub headwater: Option<bool>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub anchors: Vec<usize>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub avoid: Vec<DryPlace>,
}

fn nearest(points: &[[f64; 2]], x: f64, y: f64) -> (usize, f64, [f64; 2]) {
    let mut best = (0, f64::INFINITY, points[0]);
    for (i, pair) in points.windows(2).enumerate() {
        let [a, b] = [pair[0], pair[1]];
        let (dx, dy) = (b[0] - a[0], b[1] - a[1]);
        let d2 = dx * dx + dy * dy;
        let t = if d2 == 0.0 {
            0.0
        } else {
            (((x - a[0]) * dx + (y - a[1]) * dy) / d2).clamp(0.0, 1.0)
        };
        let p = [a[0] + t * dx, a[1] + t * dy];
        let d = (p[0] - x).hypot(p[1] - y);
        if d < best.1 {
            best = (i, d, p);
        }
    }
    best
}

fn sample(height: &[f32], n: usize, width: f64, x: f64, y: f64) -> f64 {
    let gx = (x / width * n as f64 - 0.5).clamp(0.0, n as f64 - 1.000001);
    let gy = (y / width * n as f64 - 0.5).clamp(0.0, n as f64 - 1.000001);
    let (i, j) = (gx as usize, gy as usize);
    let (u, v) = (gx - i as f64, gy - j as f64);
    let at = j * n + i;
    (height[at] as f64 * (1.0 - u) + height[at + 1] as f64 * u) * (1.0 - v)
        + (height[at + n] as f64 * (1.0 - u) + height[at + n + 1] as f64 * u) * v
}

fn same(a: [f64; 2], b: [f64; 2]) -> bool {
    (a[0] - b[0]).hypot(a[1] - b[1]) < 1e-10
}

/// Interpret imported lines as valley guides, keeping their outlets, junctions and explicit bank anchors.
/// Only this opt-in operation calls the guide adapter; normal drainage and river generation are unchanged.
pub(in super::super) fn shape_guides(
    height: &[f32],
    n: usize,
    width: f64,
    input: &[RiverGuide],
    seed: &str,
) -> Result<Vec<RiverGuide>, String> {
    if input.len() > 32 {
        return Err("Too many guided rivers".into());
    }
    let mut guides = input.to_vec();
    let mut pins: Vec<Vec<[f64; 2]>> = Vec::new();
    let mut total = 0;
    for (i, guide) in guides.iter().enumerate() {
        total += guide.points.len();
        if guide.points.len() < 2
            || guide.points.len() > 4096
            || total > 16384
            || !guide.width.is_finite()
            || !(1.0..=2000.0).contains(&guide.width)
            || guide
                .points
                .iter()
                .flatten()
                .any(|v| !v.is_finite() || !(0.0..=1.0).contains(v))
            || guide.host.is_some_and(|host| host >= i)
            || guide.anchors.iter().any(|&a| a >= guide.points.len())
            || guide.avoid.iter().any(|place| {
                !place.radius.is_finite()
                    || place.radius < 0.0
                    || place.radius > width
                    || place
                        .point
                        .iter()
                        .any(|v| !v.is_finite() || !(0.0..=1.0).contains(v))
            })
            || guide.points.windows(2).any(|p| same(p[0], p[1]))
        {
            return Err("Invalid guided river".into());
        }
        let mut fixed = vec![guide.points[0], *guide.points.last().unwrap()];
        fixed.extend(guide.anchors.iter().map(|&a| guide.points[a]));
        pins.push(fixed);
    }
    // Install each junction before shaping either participant, so neither simulation can move it away.
    for i in 0..guides.len() {
        if let Some(host) = guides[i].host {
            let last = *guides[i].points.last().unwrap();
            let (segment, gap, junction) = nearest(&guides[host].points, last[0], last[1]);
            if gap * width > (guides[host].width + guides[i].width).max(width * 0.02) {
                return Err("The guided tributary does not reach its receiving river".into());
            }
            *guides[i].points.last_mut().unwrap() = junction;
            let end_pin = &mut pins[i][1];
            *end_pin = junction;
            pins[host].push(junction);
            if !guides[host].points.iter().any(|&p| same(p, junction)) {
                guides[host].points.insert(segment + 1, junction);
            }
        }
    }
    let mut out: Vec<RiverGuide> = Vec::with_capacity(guides.len());
    let root_rng = Rng::new(seed);
    for (i, guide) in guides.iter().enumerate() {
        let fixed: Vec<usize> = guide
            .points
            .iter()
            .enumerate()
            .filter_map(|(j, &p)| pins[i].iter().any(|&pin| same(pin, p)).then_some(j))
            .collect();
        let mut points = Vec::new();
        let mut anchors = Vec::new();
        for (reach, ends) in fixed.windows(2).enumerate() {
            let original: Vec<[f64; 2]> = guide.points[ends[0]..=ends[1]]
                .iter()
                .map(|p| [p[0] * width, p[1] * width])
                .collect();
            let (xs, ys): (Vec<_>, Vec<_>) = original.iter().map(|p| (p[0], p[1])).unzip();
            let resolution = (width / n as f64 / 2.0).max(0.5);
            let (xs, ys) = spline(&xs, &ys, (guide.width / 2.0).max(resolution));
            let axis: Vec<[f64; 2]> = xs.iter().zip(&ys).map(|(&x, &y)| [x, y]).collect();
            let valley = |x: f64, y: f64| sample(height, n, width, x, y);
            let corridor = (6.0 * guide.width).max(4.0 * resolution).min(width * 0.12);
            let mut corridor_index = SegmentIndex::new(corridor.max(resolution));
            corridor_index.add(&axis.iter().flatten().copied().collect::<Vec<_>>(), 0);
            let allowed = |x: f64, y: f64, _: f64| {
                x >= 0.0
                    && y >= 0.0
                    && x <= width
                    && y <= width
                    && corridor_index.nearest(x, y, corridor).is_some()
                    && guide.avoid.iter().all(|place| {
                        (x - place.point[0] * width).hypot(y - place.point[1] * width)
                            >= place.radius + resolution
                    })
            };
            let resistance = |x: f64, y: f64, _: f64| {
                let Some(near) = corridor_index.nearest(x, y, corridor) else {
                    return 0.0;
                };
                let rise = (valley(x, y) - valley(near.x, near.y)).max(0.0);
                1.0 / (1.0 + (rise / (guide.width * 0.15).max(3.0)).powi(2))
            };
            let result = meander::meander(
                &xs,
                &ys,
                guide.width,
                root_rng.fork(&format!("guided:{i}:{reach}")),
                &valley,
                &allowed,
                // The imported survey already establishes the valley's broad turn. Adding
                // a full 1.5 times its length exaggerates small local bends into hairpins.
                &|_, _| 1.2,
                resolution,
                false,
                Some(&resistance),
            );
            let (mut sx, mut sy) =
                spline(&result.xs, &result.ys, resolution.max(guide.width / 5.0));
            let smoothed: Vec<_> = sx.iter().zip(&sy).map(|(&x, &y)| [x, y]).collect();
            if guide.avoid.iter().any(|place| {
                nearest(&smoothed, place.point[0] * width, place.point[1] * width).1 < place.radius
            }) {
                sx = result.xs;
                sy = result.ys;
            }
            // Spline overshoot at a boundary cannot move the public inlet or outlet outside the map.
            for k in 0..sx.len() {
                sx[k] = sx[k].clamp(0.0, width);
                sy[k] = sy[k].clamp(0.0, width);
            }
            sx[0] = original[0][0];
            sy[0] = original[0][1];
            let end = sx.len() - 1;
            sx[end] = original.last().unwrap()[0];
            sy[end] = original.last().unwrap()[1];
            let skip = usize::from(!points.is_empty());
            points.extend(
                sx.into_iter()
                    .zip(sy)
                    .skip(skip)
                    .map(|(x, y)| [x / width, y / width]),
            );
            if ends[1] != *fixed.last().unwrap() {
                anchors.push(points.len() - 1);
            }
        }
        let mut shaped = guide.clone();
        shaped.points = points;
        shaped.anchors = anchors;
        if let Some(host) = shaped.host {
            // The common confluence was an anchor in the already-shaped host.
            let end = *shaped.points.last().unwrap();
            if !out[host].points.iter().any(|&p| same(p, end)) {
                return Err("The shaped tributary lost its confluence".into());
            }
        }
        out.push(shaped);
    }
    Ok(out)
}

#[cfg(test)]
mod tests {
    use super::*;
    fn line(points: &[[f64; 2]], width: f64, host: Option<usize>) -> RiverGuide {
        RiverGuide {
            points: points.to_vec(),
            width,
            host,
            headwater: None,
            anchors: Vec::new(),
            avoid: Vec::new(),
        }
    }

    #[test]
    fn an_imported_straight_reach_uses_native_meanders_and_keeps_its_borders() {
        let n = 64;
        let width = 4000.0;
        let height: Vec<f32> = (0..n * n).map(|i| 30.0 - (i % n) as f32 * 0.01).collect();
        let input = [line(&[[0.0, 0.5], [1.0, 0.5]], 35.0, None)];
        let a = shape_guides(&height, n, width, &input, "guided-plain").unwrap();
        let b = shape_guides(&height, n, width, &input, "guided-plain").unwrap();
        assert_eq!(a[0].points, b[0].points);
        assert_eq!(a[0].points.first(), input[0].points.first());
        assert_eq!(a[0].points.last(), input[0].points.last());
        assert!(a[0].points.len() > 20);
        let length: f64 = a[0]
            .points
            .windows(2)
            .map(|p| (p[1][0] - p[0][0]).hypot(p[1][1] - p[0][1]))
            .sum();
        assert!(length > 1.05, "native guide sinuosity {length}");
        assert!(length < 1.4, "imported guide should not grow exaggerated loops: {length}");
        assert!(
            a[0].points
                .iter()
                .any(|p| (p[1] - 0.5).abs() * width > 10.0)
        );
        assert!(
            a[0].points
                .iter()
                .flatten()
                .all(|v| (0.0..=1.0).contains(v))
        );
        let other = shape_guides(&height, n, width, &input, "another-town").unwrap();
        assert_ne!(a[0].points, other[0].points);
    }

    #[test]
    fn the_host_tributary_and_burg_bank_share_fixed_native_anchors() {
        let n = 32;
        let height = vec![30.0; n * n];
        let mut main = line(&[[0.0, 0.6], [0.5, 0.6], [1.0, 0.6]], 40.0, None);
        main.anchors = vec![1];
        let input = [main, line(&[[0.7, 0.0], [0.7, 0.59]], 15.0, Some(0))];
        let out = shape_guides(&height, n, 4000.0, &input, "town-confluence").unwrap();
        assert!(out[0].points.contains(&[0.5, 0.6]));
        assert!(out[0].points.contains(out[1].points.last().unwrap()));
        assert_eq!(*out[1].points.last().unwrap(), [0.7, 0.6]);
        assert_eq!(out[1].host, Some(0));
        assert_eq!(out[0].points[0], input[0].points[0]);
        assert_eq!(
            *out[0].points.last().unwrap(),
            *input[0].points.last().unwrap()
        );
    }

    #[test]
    fn invalid_or_cyclic_guides_are_rejected_before_simulation() {
        let height = vec![10.0; 16];
        let mut guide = line(&[[0.0, 0.5], [1.0, 0.5]], 20.0, Some(0));
        assert!(shape_guides(&height, 4, 1000.0, &[guide.clone()], "x").is_err());
        guide.host = None;
        guide.points[1][0] = f64::NAN;
        assert!(shape_guides(&height, 4, 1000.0, &[guide], "x").is_err());
    }

    #[test]
    fn a_river_bend_keeps_the_burg_bank_dry() {
        let n = 64;
        let width = 4000.0;
        let height = vec![30.0; n * n];
        let mut guide = line(&[[0.0, 0.51], [0.5, 0.51], [1.0, 0.51]], 30.0, None);
        guide.anchors = vec![1];
        guide.avoid = vec![DryPlace {
            point: [0.5, 0.5],
            radius: 27.0,
        }];
        let out = shape_guides(&height, n, width, &[guide], "river-bank-town").unwrap();
        assert!(out[0].points.contains(&[0.5, 0.51]));
        let gap = nearest(&out[0].points, 0.5, 0.5).1 * width;
        assert!(gap >= 27.0 - 1e-8, "the burg's dry bank shrank to {gap} m");
    }
}
