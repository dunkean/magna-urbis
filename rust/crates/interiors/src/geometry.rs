//! Small convex-friendly polygon tools, in metres. Rings are open: the last point joins the first.
use serde::{Deserialize, Serialize};

#[derive(Clone, Copy, Debug, Default, PartialEq, Serialize, Deserialize)]
pub struct Point {
    pub x: f64,
    pub y: f64,
}

pub fn at(x: f64, y: f64) -> Point {
    Point { x, y }
}
pub fn lerp(a: Point, b: Point, t: f64) -> Point {
    at(a.x + (b.x - a.x) * t, a.y + (b.y - a.y) * t)
}
pub fn step(p: Point, d: Point, t: f64) -> Point {
    at(p.x + d.x * t, p.y + d.y * t)
}
pub fn dist(a: Point, b: Point) -> f64 {
    // Not `hypot`: its care for huge numbers took half the time of a plan.
    let (x, y) = (a.x - b.x, a.y - b.y);
    (x * x + y * y).sqrt()
}
pub fn dir(a: Point, b: Point) -> Point {
    let d = dist(a, b).max(1e-9);
    at((b.x - a.x) / d, (b.y - a.y) / d)
}
pub fn dot(a: Point, b: Point) -> f64 {
    a.x * b.x + a.y * b.y
}
/// Signed distance of `p` to the line `a`→`b`: positive on its left (y up).
pub fn side(a: Point, b: Point, p: Point) -> f64 {
    beside(a, dir(a, b), p)
}
/// The same, along a direction already known.
fn beside(a: Point, d: Point, p: Point) -> f64 {
    d.x * (p.y - a.y) - d.y * (p.x - a.x)
}
fn extent(ring: &[Point]) -> [f64; 4] {
    ring.iter().fold([f64::MAX, f64::MAX, f64::MIN, f64::MIN], |b, p| [b[0].min(p.x), b[1].min(p.y), b[2].max(p.x), b[3].max(p.y)])
}
pub fn to_segment(p: Point, a: Point, b: Point) -> f64 {
    let ab = at(b.x - a.x, b.y - a.y);
    dist(p, step(a, ab, (dot(ab, at(p.x - a.x, p.y - a.y)) / dot(ab, ab).max(1e-18)).clamp(0.0, 1.0)))
}
pub fn edges(ring: &[Point]) -> impl Iterator<Item = (Point, Point)> + '_ {
    (0..ring.len()).map(move |i| (ring[i], ring[(i + 1) % ring.len()]))
}
pub fn signed_area(ring: &[Point]) -> f64 {
    edges(ring).map(|(a, b)| a.x * b.y - b.x * a.y).sum::<f64>() / 2.0
}
pub fn centre(ring: &[Point]) -> Point {
    let (mut x, mut y, mut w) = (0.0, 0.0, 0.0);
    let o = ring[0];
    for (a, b) in edges(ring) {
        let k = (a.x - o.x) * (b.y - o.y) - (b.x - o.x) * (a.y - o.y);
        (x, y, w) = (x + k * (a.x + b.x - 2.0 * o.x), y + k * (a.y + b.y - 2.0 * o.y), w + k);
    }
    if w.abs() < 1e-9 { o } else { at(o.x + x / (3.0 * w), o.y + y / (3.0 * w)) }
}
pub fn contains(ring: &[Point], p: Point) -> bool {
    edges(ring).filter(|(a, b)| (a.y > p.y) != (b.y > p.y) && p.x < (b.x - a.x) * (p.y - a.y) / (b.y - a.y) + a.x).count() % 2 == 1
}
/// The room keeps inside the walls of its body: no edge of it bridges empty ground. The bodies are drawn to the centimetre (`tidy`), and so is this.
pub fn within(body: &[Point], room: &[Point]) -> bool {
    let inside = |p| contains(body, p) || edges(body).any(|(a, b)| to_segment(p, a, b) < 0.03);
    room.len() > 2 && signed_area(room).abs() > 1e-8 && edges(room).all(|(a, b)| inside(a) && inside(lerp(a, b, 0.5)))
}
/// Counter-clockwise, without repeated points or points on a straight run.
pub fn tidy(ring: &[Point]) -> Vec<Point> {
    let mut r: Vec<Point> = vec![];
    for &p in ring {
        if r.last().is_none_or(|&q| dist(p, q) > 0.02) {
            r.push(p);
        }
    }
    while r.len() > 1 && dist(r[0], r[r.len() - 1]) <= 0.02 {
        r.pop();
    }
    let n = r.len();
    let mut r: Vec<Point> = (0..n).filter(|&i| to_segment(r[i], r[(i + n - 1) % n], r[(i + 1) % n]) > 0.01).map(|i| r[i]).collect();
    if r.len() > 2 && signed_area(&r) < 0.0 {
        r.reverse();
    }
    r
}
/// The part of `ring` on the left of `a`→`b`.
pub fn clip(ring: &[Point], a: Point, b: Point) -> Vec<Point> {
    let (mut out, d) = (Vec::with_capacity(ring.len() + 2), dir(a, b));
    for (p, q) in edges(ring) {
        let (s, t) = (beside(a, d, p), beside(a, d, q));
        if s >= 0.0 {
            out.push(p);
        }
        if (s > 0.0 && t < 0.0) || (s < 0.0 && t > 0.0) {
            out.push(lerp(p, q, s / (s - t)));
        }
    }
    out
}
/// Smallest distance between two parallel lines that hold the ring.
pub fn min_width(ring: &[Point]) -> f64 {
    edges(ring).filter(|(a, b)| dist(*a, *b) > 0.3).map(|(a, b)| { let d = dir(a, b); ring.iter().map(|&p| beside(a, d, p)).fold(0.0, f64::max) }).fold(f64::MAX, f64::min)
}
/// A box `w` along `u` by `h` along `v`, from its corner.
pub fn quad(corner: Point, u: Point, v: Point, w: f64, h: f64) -> Vec<Point> {
    let a = step(corner, u, w);
    tidy(&[corner, a, step(a, v, h), step(corner, v, h)])
}
/// Two boxes (convex rings) overlap by more than `slack`.
pub fn overlap(a: &[Point], b: &[Point], slack: f64) -> bool {
    let (e, f) = (extent(a), extent(b));
    e[0] < f[2] && f[0] < e[2] && e[1] < f[3] && f[1] < e[3] && [(a, b), (b, a)].iter().all(|(r, s)| edges(r).all(|(p, q)| { let d = dir(p, q); s.iter().any(|&k| beside(p, d, k) > slack) }))
}
