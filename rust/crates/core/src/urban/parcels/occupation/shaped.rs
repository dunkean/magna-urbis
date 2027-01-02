//! The ground of a home that is no box under a roof (`forms::shapes`): four
//! corners in the lot, along the lane where it is wide enough, else back from
//! it. The massing draws the home on them.
use super::*;
use crate::urban::forms::shapes;

pub(super) fn ground(lot: &Site, d: &Domain, o: &Occupancy) -> Option<Vec<Piece>> {
    let wants = shapes::ground(o.morph.value["arch"]["typology"].as_str()?)?;
    if o.landmark || !matches!(o.function, "domestic" | "mixed") || !o.role.starts_with("dwelling") {
        return None;
    }
    let held = |v: f64, r: [f64; 2]| if v < r[0] { 0.0 } else { v.min(r[1]) };
    let along = |w: f64, t: f64| held(w, wants.long) * held(t, wants.deep);
    // Its front on the lane comes first.
    let back = |w: f64, t: f64| 0.8 * held(w, wants.deep) * held(t, wants.long);
    let [s0, s1, t0, t1] = inscribed_by(&d.b, &lot.main, |w, t| along(w, t).max(back(w, t)))?;
    let (w, t) = (s1 - s0, t1 - t0);
    if along(w, t).max(back(w, t)) <= 0.0 {
        return None;
    }
    let (mut rng, means) = (lot.seed.fork("form-shape"), o.wealth.clamp(0.0, 1.0));
    // The better off dig longer, and a room deeper.
    let long = if wants.fill { wants.long[1] } else { mix(wants.long, (0.08 + 0.75 * means) * rng.range(0.75, 1.3)) };
    let deep = mix(wants.deep, 0.2 + 0.6 * means + rng.range(-0.12, 0.2));
    let (w, t, wide, far) = if along(w, t) >= back(w, t) { (long.min(w), deep.min(t), w, t) } else { (deep.min(w), long.min(t), w, t) };
    let garden = mix(wants.garden, rng.float()).min(far - t);
    let (s, t0) = (s0 + (wide - w) * rng.float(), t0 + garden);
    let f = &lot.main;
    let at = |s: f64, t: f64| add(scale(f.u, s), scale(f.n, t));
    let ring = vec![at(s, t0), at(s + w, t0), at(s + w, t0 + t), at(s, t0 + t)];
    let own = Shape { outer: ring.clone(), holes: vec![] };
    let clear = lot.shape.holes.iter().all(|h| intersection(&own, &Shape { outer: h.clone(), holes: vec![] }).iter().all(|s| area(s) < 0.01));
    clear.then(|| vec![(ring, None, "building")])
}
