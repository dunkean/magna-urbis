//! Recursive area cuts for compact lots and constrained recuts.

use super::contacts::{Front, frontage};
use super::cut_geometry::{HalfAreas, HalfCutter, HalfFrame, bounds, dot, length, normal, sub, unit};
use crate::rng::Rng;
use crate::urban::{Morph, Point, Shape};
use crate::urban::geometry::area;

fn minimum_angle(shape: &Shape) -> f64 {
    let mut angle = std::f64::consts::PI;
    for i in 0..shape.outer.len() {
        let p = shape.outer[i];
        let a = unit(sub(
            shape.outer[(i + shape.outer.len() - 1) % shape.outer.len()],
            p,
        ));
        let b = unit(sub(shape.outer[(i + 1) % shape.outer.len()], p));
        let convex_angle = dot(a, b).clamp(-1.0, 1.0).acos();
        let interior_angle = if a.x * b.y - a.y * b.x > 0.0 {
            std::f64::consts::TAU - convex_angle
        } else {
            convex_angle
        };
        angle = angle.min(interior_angle);
    }
    angle
}

/// Recursive area bisection: each cut considers both axes and several area shares,
/// and is kept only when every child is a sound lot (area, width, aspect, angle,
/// its own street). A cell no cut can divide stays whole. Nothing is left over
/// and no bad child is ever drawn, whatever the shape of the ground.
pub(super) fn bisect(
    shape: &Shape,
    axis: Point,
    fronts: &[Front],
    morph: &Morph,
    zone: &str,
    rng: &mut Rng,
) -> Vec<Shape> {
    let [amin, amax] = morph.range("houseArea", zone);
    let amin = amin.max(20.0);
    let amax = amax.max(amin);
    let min_width = (amin.sqrt() * 0.55)
        .max(6.0)
        .max(morph.range("frontage", zone)[0]);
    let chinese = morph.text("plotOp") == "siheyuan";
    let mut queue = vec![shape.clone()];
    let mut done = Vec::new();
    let mut guard = 0;
    while let Some(cell) = queue.pop() {
        guard += 1;
        if guard > 4000 {
            done.push(cell);
            done.extend(queue);
            break;
        }
        let cell_area = area(&cell);
        let target = amin * (amax / amin).powf(rng.float());
        if cell_area <= target * 1.3 {
            done.push(cell);
            continue;
        }
        let v = normal(axis);
        let (u0, u1) = bounds(&cell, axis);
        let (v0, v1) = bounds(&cell, v);
        let directions = if u1 - u0 >= v1 - v0 {
            [(axis, (u0, u1)), (v, (v0, v1))]
        } else {
            [(v, (v0, v1)), (axis, (u0, u1))]
        };
        let fraction = rng
            .fork(&format!("split-position:{guard}"))
            .range(0.42, 0.58);
        // Keep the exhaustive score search if the frame or projected bounds
        // cannot guarantee that the overlay piece areas stay finite.
        let axis_scale = axis.x.abs().max(axis.y.abs());
        let can_prune_score = cell_area.is_finite()
            && cell_area > 0.0
            && fraction.is_finite()
            && (0.5..=2.0).contains(&axis_scale)
            && [u0, u1, v0, v1].into_iter().all(|bound| bound.abs() <= 1e100);
        let validate_piece = |aspect_penalty: f64, p: &Shape| {
            let (len, f) = frontage(p, fronts);
            let (a, b) = bounds(p, axis);
            let (c, d) = bounds(p, v);
            let width = (b - a).min(d - c);
            let aspect = (b - a).max(d - c) / width.max(1e-9);
            if area(p) < amin * 0.55
                || len < 3.5
                || width < min_width
                || aspect > 4.5
                || minimum_angle(p) < if chinese { 12.0_f64.to_radians() } else { 0.35 }
                || (chinese && f.is_none_or(|f| length(sub(f.b, f.a)) < 12.0))
            {
                return None;
            }
            Some(aspect_penalty + (aspect - 2.0).max(0.0) * 0.3)
        };
        let mut best = None;
        let mut score = f64::INFINITY;
        let cutter = HalfCutter::new(&cell);
        // Cut positions split the area at the tried fraction by bisection on
        // the exact half-plane area.
        for (di, (d, (lo, hi))) in directions.into_iter().enumerate() {
            let axis_penalty = di as f64 * 0.35;
            if can_prune_score && axis_penalty >= score {
                break;
            }
            let frame = HalfFrame::with_bounds(&cell, d, (lo, hi));
            let areas = HalfAreas::new(&cell, d);
            for fraction_try in [fraction, 0.5, 0.43, 0.57, 0.36, 0.64] {
                let fraction_penalty = (fraction_try - fraction).abs();
                // Area imbalance and aspect can only raise the score. The
                // original sum order is kept for candidates that can win.
                if can_prune_score && axis_penalty + fraction_penalty >= score {
                    continue;
                }
                let want = cell_area * fraction_try;
                let (mut a, mut b) = (lo, hi);
                for _ in 0..40 {
                    let m = 0.5 * (a + b);
                    if areas.area(m) < want {
                        a = m;
                    } else {
                        b = m;
                    }
                    if b - a < 0.01 {
                        break;
                    }
                }
                let at = 0.5 * (a + b);
                let x = cutter.cut(&frame, at, true);
                // A concave cut may have several disconnected components. Keep
                // those exact pieces only when every component retains access.
                if x.is_empty() {
                    continue;
                }
                let Some(aspect_penalty) = x.iter().try_fold(0.0, validate_piece) else {
                    continue;
                };
                let y = cutter.cut(&frame, at, false);
                if y.is_empty() {
                    continue;
                }
                let Some(aspect_penalty) = y.iter().try_fold(aspect_penalty, validate_piece) else {
                    continue;
                };
                let parts = x.iter().chain(&y);
                let largest = parts.clone().map(area).fold(0.0, f64::max);
                let smallest = parts.map(area).fold(f64::INFINITY, f64::min);
                let s = 0.3 * (largest - smallest) / cell_area
                    + axis_penalty
                    + fraction_penalty
                    + aspect_penalty;
                if s < score {
                    score = s;
                    best = Some(x.into_iter().chain(y).collect::<Vec<_>>());
                }
            }
        }
        if let Some(parts) = best {
            queue.extend(parts);
        } else {
            done.push(cell);
        }
    }
    done
}
