//! Short inhabited patches on a hillside, reached across the open ground by lanes.
use super::geometry::distance;
use super::terrain::{Gate, block_slope};
use crate::rng::Rng;
use crate::urban::{
    LayoutConfig, Point, Shape, Site, Street, Surface, UrbanCenter, geometry as g, macroplan,
    neighbours, routing,
};
use std::f64::consts::{PI, TAU};

const DIRECTIONS: usize = 16;
const OPEN_GAP: f64 = 12.0;
const GRADE_MAX: f64 = 0.60;
const PATH_WIDTH: f64 = 2.4;

pub(super) struct Groups {
    pub land: Vec<Shape>,
    pub centers: Vec<UrbanCenter>,
    pub links: Vec<Street>,
}

fn offset(p: Point, angle: f64, distance: f64) -> Point {
    Point {
        x: p.x + distance * angle.cos(),
        y: p.y + distance * angle.sin(),
    }
}

/// Each radial cut stops at the first ground the group cannot use. The length
/// is capped even when a contour would allow the settlement to keep growing.
fn outline(
    center: Point,
    radius: f64,
    angle: f64,
    limit: f64,
    surface: Surface<'_>,
    free: &impl Fn(Point) -> bool,
    rng: &mut Rng,
) -> Option<Shape> {
    let outer: Vec<_> = (0..DIRECTIONS)
        .map(|i| {
            let a = angle + TAU * i as f64 / DIRECTIONS as f64;
            let length = radius * rng.range(0.90, 1.09);
            let steps = (length / 6.0).ceil() as usize;
            let mut end = offset(center, a, 3.0);
            for step in 1..=steps {
                let p = offset(center, a, length * step as f64 / steps as f64);
                if !free(p) || block_slope(surface, p, 8.0) > limit {
                    break;
                }
                end = p;
            }
            end
        })
        .collect();
    let shape = g::normalized(Shape {
        outer,
        holes: vec![],
    });
    g::dry_clip(&surface, &shape)
        .into_iter()
        .find(|s| g::contains(s, center) && g::area(s) >= PI * radius * radius * 0.48)
}

fn access_points(
    center: Point,
    roads: &[Street],
    laid: &[Street],
    centers: &[UrbanCenter],
) -> Vec<Point> {
    let mut points: Vec<_> = roads
        .iter()
        .chain(laid)
        .flat_map(|road| {
            road.path
                .windows(2)
                .map(|w| g::distance(center, w[0], w[1]).2)
        })
        .chain(centers.iter().map(|c| c.point))
        .collect();
    points.sort_by(|&a, &b| distance(center, a).total_cmp(&distance(center, b)));
    let mut targets = Vec::new();
    for p in points {
        if targets.iter().all(|&q| distance(p, q) >= 12.0) {
            targets.push(p);
            if targets.len() == 5 {
                break;
            }
        }
    }
    targets
}

pub(super) fn groups(
    site: &Site,
    cfg: &LayoutConfig,
    surface: Surface<'_>,
    roads: &[Street],
    neighbours: Option<&neighbours::Mask>,
    target: f64,
    rng: &Rng,
) -> Option<Groups> {
    // When the three-group trial was close to holding the village, look for
    // more ground in small patches while keeping a larger founding group.
    let (shares, spread, max_radius): (&[f64], f64, f64) = match cfg.hillside_groups {
        1 => (&[1.0], 1.18, 115.0),
        3 => (&[0.52, 0.29, 0.19], 1.18, 115.0),
        _ => (&[0.40, 0.26, 0.20, 0.14], 1.48, 130.0),
    };
    let limit = Gate::new(site, cfg, 1600.0)
        .map_or(0.50, |gate| gate.limit)
        .min(GRADE_MAX);
    let radius = (target / PI).sqrt();
    let extended = cfg.hillside_groups == 4;
    let reach = (radius * 2.4 * (spread / 1.18)).clamp(100.0, if extended { 440.0 } else { 390.0 });
    let roads: Vec<_> = roads
        .iter()
        .filter(|s| {
            !matches!(s.role.as_str(), "bridge" | "ford" | "causeway")
                && s.path
                    .windows(2)
                    .any(|w| g::distance(site.center, w[0], w[1]).0 < reach)
        })
        .cloned()
        .collect();
    let free = |p: Point| {
        p.x > 0.0
            && p.y > 0.0
            && p.x < surface.width
            && p.y < surface.width
            && !surface.wet(p)
            && neighbours.is_none_or(|mask| !mask.blocked(p))
    };
    let step = (radius / 7.0).clamp(7.0, 19.0);
    let search = (reach / step).ceil() as i32;
    let mut spots = vec![];
    for y in -search..=search {
        for x in -search..=search {
            let p = Point {
                x: site.center.x + x as f64 * step,
                y: site.center.y + y as f64 * step,
            };
            if distance(p, site.center) <= reach && free(p) && block_slope(surface, p, 8.0) <= limit
            {
                spots.push(p);
            }
        }
    }
    if extended {
        // A winding trail can reach a bench through a gap smaller than the
        // survey spacing. Include land directly on the existing approach.
        for road in &roads {
            let mut last = None;
            for &p in &road.path {
                if last.is_none_or(|q| distance(p, q) >= step)
                    && distance(p, site.center) <= reach
                    && free(p)
                    && block_slope(surface, p, 8.0) <= limit
                {
                    last = Some(p);
                    spots.push(p);
                }
            }
        }
    }
    let window = (
        site.center.x - reach,
        site.center.y - reach,
        site.center.x + reach,
        site.center.y + reach,
    );
    let mut router = routing::RoutePlanner::new(surface, window);
    let mut result = Groups {
        land: Vec::new(),
        centers: Vec::new(),
        links: Vec::new(),
    };
    let mut extents = Vec::new();
    let mut shore = rng.fork("hillside-groups");
    let angle = shore.range(0.0, TAU);
    for (group, &share) in shares.iter().enumerate() {
        let size = (radius * share.sqrt() * spread).clamp(15.0, max_radius);
        let mut candidates: Vec<_> = spots
            .iter()
            .copied()
            .filter(|&p| {
                (group != 0 || distance(p, site.center) <= (size * 0.65).clamp(20.0, 75.0))
                    && result
                        .centers
                        .iter()
                        .zip(&extents)
                        .all(|(c, &r)| distance(p, c.point) >= size + r + OPEN_GAP)
            })
            .map(|p| {
                let relief: f64 = (0..8)
                    .map(|i| {
                        let a = angle + TAU * i as f64 / 8.0;
                        let q = offset(p, a, size * 0.65);
                        if free(q) {
                            block_slope(surface, q, 8.0)
                        } else {
                            1.0
                        }
                    })
                    .sum::<f64>()
                    / 8.0;
                let access = roads
                    .iter()
                    .flat_map(|s| s.path.windows(2))
                    .map(|w| g::distance(p, w[0], w[1]).0)
                    .fold(reach, f64::min);
                let score = relief + (0.25 * distance(p, site.center) + 0.7 * access) / reach;
                (score, p)
            })
            .collect();
        candidates.sort_by(|a, b| a.0.total_cmp(&b.0));
        for (_, p) in candidates.into_iter().take(if extended { 48 } else { 24 }) {
            let Some(mut shape) = outline(p, size, angle, limit, surface, &free, &mut shore) else {
                continue;
            };
            if let Some(mask) = neighbours {
                let Some(piece) = mask
                    .cut_free(&shape)
                    .into_iter()
                    .find(|s| g::contains(s, p))
                else {
                    continue;
                };
                shape = piece;
            }
            if result
                .land
                .iter()
                .any(|s| g::intersection(s, &shape).iter().map(g::area).sum::<f64>() > 0.01)
            {
                continue;
            }
            let targets = access_points(p, &roads, &result.links, &result.centers);
            let roadless_core = result.centers.is_empty() && roads.is_empty();
            let path = targets.into_iter().find_map(|q| {
                if distance(p, q) > (size * 2.0).clamp(55.0, 160.0) {
                    return None;
                }
                let path = if distance(p, q) < 0.5 {
                    vec![p]
                } else {
                    router.route(q, p, cfg.max_lane_grade)?
                };
                let length: f64 = path.windows(2).map(|w| distance(w[0], w[1])).sum();
                (length <= (size * 3.0).clamp(80.0, 220.0)
                    && neighbours.is_none_or(|mask| !mask.refuses(&path)))
                .then_some(path)
            });
            if !roadless_core && path.is_none() {
                continue;
            }
            if let Some(path) = path.filter(|p| p.len() >= 2) {
                result.links.push(Street {
                    widths: vec![PATH_WIDTH; path.len()],
                    path,
                    rank: 3,
                    role: "lane".into(),
                });
            }
            extents.push(
                shape
                    .outer
                    .iter()
                    .map(|&q| distance(p, q))
                    .fold(0.0, f64::max),
            );
            result.centers.push(UrbanCenter {
                id: result.centers.len(),
                point: p,
                weight: g::area(&shape),
            });
            result.land.push(shape);
            break;
        }
        if result.centers.is_empty() {
            return None;
        }
    }
    // Keep the existing trunk between the groups. Composition adds these links
    // outside the cut quarters as well, so frontage can reach the same trail.
    let bounds = result.land.iter().map(g::bbox).fold(
        (site.center.x, site.center.y, site.center.x, site.center.y),
        |(x0, y0, x1, y1), (a, b, c, d)| (x0.min(a), y0.min(b), x1.max(c), y1.max(d)),
    );
    let window = g::rectangle(
        bounds.0 - OPEN_GAP,
        bounds.1 - OPEN_GAP,
        bounds.2 + OPEN_GAP,
        bounds.3 + OPEN_GAP,
    );
    result
        .links
        .extend(roads.iter().flat_map(|road| macroplan::clip(road, &window)));
    Some(result)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_trail_on_a_steep_flank_serves_short_separate_housing_groups() {
        let n = 160;
        let width = 800.0;
        let height: Vec<_> = (0..n * n).map(|i| (i / n) as f32 * 2.0).collect();
        let water = vec![0; n * n];
        let surface = Surface {
            geometry: None,
            width,
            n,
            height: &height,
            water: &water,
            interpolation: Default::default(),
        };
        let site = Site {
            key: "bench".into(),
            name: String::new(),
            population: 312,
            culture: "nomad-camp".into(),
            center: Point { x: 400.0, y: 400.0 },
            radius: 175.0,
            neighbours: vec![],
        };
        let cfg = LayoutConfig {
            hillside_groups: 3,
            programme: crate::urban::ProgrammeContext {
                slope_relax: 0.5,
                ..Default::default()
            },
            ..Default::default()
        };
        let trail = Street {
            path: vec![Point { x: 5.0, y: 400.0 }, Point { x: 795.0, y: 400.0 }],
            widths: vec![4.0; 2],
            rank: 3,
            role: "regional".into(),
        };
        let result = groups(
            &site,
            &cfg,
            surface,
            &[trail],
            None,
            70_000.0,
            &Rng::new("bench"),
        )
        .unwrap();
        assert_eq!(result.land.len(), 3);
        for (i, domain) in result.land.iter().enumerate() {
            let (x0, y0, x1, y1) = g::bbox(domain);
            assert!((x1 - x0).max(y1 - y0) <= 251.0);
            assert!(
                result.land[..i]
                    .iter()
                    .all(|other| g::intersection(domain, other).is_empty())
            );
            let c = result.centers[i].point;
            assert!(result.links.iter().any(|s| {
                s.path
                    .windows(2)
                    .any(|w| g::distance(c, w[0], w[1]).0 < 0.5)
            }));
        }
        assert!(
            result
                .links
                .iter()
                .filter(|s| s.role == "lane")
                .all(|s| routing::path_clear(surface, &s.path, cfg.max_lane_grade))
        );
    }
}
