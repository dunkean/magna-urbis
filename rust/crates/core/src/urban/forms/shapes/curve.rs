//! A line smoothed through a few points, read by its length. `Crest` of
//! `web/src/render/shapes/earthBank.ts` smooths the same points the same way.
use crate::urban::Point;

const STEPS: usize = 16;

pub(super) struct Curve {
    points: Vec<Point>,
    arc: Vec<f64>,
}

impl Curve {
    pub fn through(control: &[Point]) -> Curve {
        let at = |i: isize| control[i.clamp(0, control.len() as isize - 1) as usize];
        let mut points = vec![control[0]];
        for i in 0..control.len().saturating_sub(1) as isize {
            let [a, b, c, d] = [at(i - 1), at(i), at(i + 1), at(i + 2)];
            for k in 1..=STEPS {
                let t = k as f64 / STEPS as f64;
                let mix = |p: f64, q: f64, r: f64, s: f64| 0.5 * (2.0 * q + (r - p) * t + (2.0 * p - 5.0 * q + 4.0 * r - s) * t * t + (3.0 * q - p - 3.0 * r + s) * t * t * t);
                points.push(Point { x: mix(a.x, b.x, c.x, d.x), y: mix(a.y, b.y, c.y, d.y) });
            }
        }
        let mut arc = vec![0.0];
        for w in points.windows(2) {
            arc.push(arc[arc.len() - 1] + (w[1].x - w[0].x).hypot(w[1].y - w[0].y));
        }
        Curve { points, arc }
    }
    pub fn length(&self) -> f64 {
        self.arc[self.arc.len() - 1]
    }
    /// The point at `s`, `across` metres to its left.
    pub fn at(&self, s: f64, across: f64) -> Point {
        let last = self.points.len() - 1;
        let i = self.arc.partition_point(|&a| a < s).clamp(1, last);
        let t = ((s - self.arc[i - 1]) / (self.arc[i] - self.arc[i - 1]).max(1e-9)).clamp(0.0, 1.0);
        let way = |j: usize| {
            let (p, q) = (self.points[j.saturating_sub(1)], self.points[(j + 1).min(last)]);
            let n = (q.x - p.x).hypot(q.y - p.y).max(1e-9);
            ((q.x - p.x) / n, (q.y - p.y) / n)
        };
        let (u, v, a, b) = (way(i - 1), way(i), self.points[i - 1], self.points[i]);
        let (x, y) = (u.0 + (v.0 - u.0) * t, u.1 + (v.1 - u.1) * t);
        let n = x.hypot(y).max(1e-9);
        Point { x: a.x + (b.x - a.x) * t - y / n * across, y: a.y + (b.y - a.y) * t + x / n * across }
    }
}
